from collections import Counter, defaultdict

from pydantic import BaseModel, Field

from schedule import Assignment, Name, Workspace, capacity_conflicts, weekly_capacity
from setup_guide import weekly_periods


class Preference(BaseModel):
    group: Name
    subject: Name
    teacher_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    target: int | None = Field(default=None, ge=1, le=30000)


class Suggestion(BaseModel):
    group: Name
    subject: Name
    teacher_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    count: int = Field(ge=1, le=50)


def draft_data(data, suggestions):
    teacher_names = {teacher.id:teacher.name for teacher in data.teachers}
    subjects = {(item.group,item.subject) for item in data.curriculum if item.year == data.year}
    selected = set()
    for row in suggestions:
        pair = row.group, row.subject
        if pair not in subjects or row.teacher_id not in teacher_names or pair in selected:
            raise ValueError("Pilih satu cadangan bagi setiap kelas dan subjek dalam silibus tahun semasa.")
        selected.add(pair)
        teacher = teacher_names[row.teacher_id]
        prior, room = continuation([item for item in data.assignments
                                    if (item.group,item.subject,item.teacher) == (row.group,row.subject,teacher)])
        if prior:
            if prior.count + row.count > 50:
                raise ValueError("Agihan sedia ada akan melebihi 50 waktu selepas ditambah.")
            prior.count += row.count
        else:
            data.assignments.append(Assignment(group=row.group,subject=row.subject,teacher=teacher,room=room,count=row.count))
    return Workspace.model_validate(data.model_dump())


def continuation(matches):
    if len(matches) == 1:
        return matches[0], matches[0].room
    return next((row for row in matches if not row.room), None), ""


def suggest(data, groups, preferences):
    from ortools.sat.python import cp_model

    selected = set(groups)
    if not selected or not selected <= {group.name for group in data.groups}:
        raise ValueError("Pilih kelas yang masih tersedia dalam rekod sekolah.")
    records = {(row.group,row.subject):row for row in data.curriculum
               if row.year == data.year and row.group in selected}
    settings = {(row.group,row.subject):row for row in preferences}
    teachers = {teacher.id:teacher.name for teacher in data.teachers}
    if len(settings) != len(preferences) or not settings.keys() <= records.keys() or any(
            row.teacher_id and row.teacher_id not in teachers for row in preferences):
        raise ValueError("Pilihan kelas, subjek atau guru telah berubah. Semak pilihan dan cuba lagi.")
    covered = {group for group,_ in records}
    no_syllabus = [group for group in groups if group not in covered]
    conflicts = capacity_conflicts(data)
    if conflicts:
        return {"rows":[],"no_syllabus":no_syllabus,"conflicts":conflicts}
    capacity = weekly_capacity(data)
    loads = Counter()
    provided = Counter()
    known = defaultdict(set)
    assignments = defaultdict(list)
    for item in data.assignments:
        provided[item.group,item.subject] += item.count
        known[item.subject].add(item.teacher)
        assignments[item.group,item.subject,item.teacher].append(item)
        for kind,name in (("group",item.group),("teacher",item.teacher),("room",item.room)):
            if name:
                loads[kind,name] += item.count

    model = cp_model.CpModel()
    usage = defaultdict(list)
    options = {}
    scores = []
    new_assignments = []
    rows = []
    room_limit = capacity["school"]
    for pair,item in records.items():
        group, subject = pair
        setting = settings.get(pair)
        weekly = weekly_periods(item,data.period)
        target = setting.target if setting and setting.target is not None else weekly
        if item.check_weekly and target < weekly:
            raise ValueError(f"{group} · {subject} memerlukan sekurang-kurangnya {weekly} waktu seminggu.")
        existing = provided[pair]
        if target is None and existing and not (setting and setting.teacher_id):
            continue
        if target is not None and target <= existing:
            continue
        remaining = target - existing if target is not None else None
        confirmed = setting.teacher_id if setting else None
        eligible = [identity for identity,name in teachers.items() if identity == confirmed or
                    (not confirmed and name in known[subject])]
        row = {"group":group,"subject":subject,"current":existing,"target":target,"teacher_id":confirmed,
               "need_teacher":not eligible,"status":"review","proposal":None}
        rows.append(row)
        if remaining is None or not eligible:
            continue
        row["status"] = "capacity"
        for identity in eligible:
            teacher = teachers[identity]
            prior,room = continuation(assignments.get((group,subject,teacher),[]))
            needs = [("group",group),("teacher",teacher)]
            if room:
                needs.append(("room",room))
            availability = {key:budget - loads[key] for key,budget in zip(needs,(
                room_limit,capacity["teachers"][teacher],room_limit))}
            if remaining > min(*availability.values(),50-(prior.count if prior else 0)):
                continue
            take = model.new_bool_var("")
            if prior is None:
                new_assignments.append(take)
            options.setdefault(pair,[]).append((take,identity,room,remaining,row))
            for key in needs:
                usage[key].append((take * remaining,availability[key]))
            # Maximize the number of completed subject requirements before preferring spare capacity.
            scores.append((len(records)*room_limit+1 + availability["teacher",teacher]) * take)
    for choices in options.values():
        model.add_at_most_one([choice[0] for choice in choices])
    for terms in usage.values():
        model.add(sum(term for term,_ in terms) <= terms[0][1])
    timed_out = False
    if options:
        model.add(sum(new_assignments) <= 1000-len(data.assignments))
        model.maximize(sum(scores))
        solver = cp_model.CpSolver()
        solver.parameters.num_workers = 1
        solver.parameters.max_time_in_seconds = 2
        outcome = solver.solve(model)
        timed_out = outcome == cp_model.UNKNOWN
        if outcome in (cp_model.FEASIBLE,cp_model.OPTIMAL):
            for choices in options.values():
                for take,identity,room,count,row in choices:
                    if solver.boolean_value(take):
                        row["proposal"] = {"teacher_id":identity,"room":room,"count":count}
                        row["status"] = "suggested"
    teacher_additions = Counter()
    for row in rows:
        if row["proposal"]:
            teacher_additions[row["proposal"]["teacher_id"]] += row["proposal"]["count"]
    for row in rows:
        if row["proposal"]:
            proposal = row["proposal"]
            name = teachers[proposal["teacher_id"]]
            proposal["current_load"] = loads["teacher",name]
            proposal["load"] = proposal["current_load"] + teacher_additions[proposal["teacher_id"]]
            proposal["capacity"] = capacity["teachers"][name]
    return {"rows":rows,"no_syllabus":no_syllabus,"conflicts":conflicts,"timed_out":timed_out}
