from collections import Counter, defaultdict

from ortools.graph.python.min_cost_flow import SimpleMinCostFlow


def _match(missing, free, subjects):
    requested = min(len(missing), len(free))
    if not requested:
        return {}

    flow = SimpleMinCostFlow()
    flow.set_node_supply(0, requested)
    flow.set_node_supply(1, -requested)
    teacher_base = 2 + len(missing)
    for rank in range(len(free)):
        flow.add_arc_with_capacity_and_unit_cost(teacher_base + rank, 1, 1, 0)

    # Maximise coverage, then subject matches, then prefer lighter daily loads.
    unfamiliar = requested * len(free) + 1
    arcs = {}
    for index, (item, _) in enumerate(missing):
        slot = 2 + index
        flow.add_arc_with_capacity_and_unit_cost(0, slot, 1, 0)
        for rank, teacher in enumerate(free):
            cost = rank + (0 if item.subject in subjects[teacher] else unfamiliar)
            arc = flow.add_arc_with_capacity_and_unit_cost(slot, teacher_base + rank, 1, cost)
            arcs[arc] = (index, teacher)
    if flow.solve() != flow.OPTIMAL:
        raise RuntimeError("Unable to match relief teachers")
    return dict(pair for arc, pair in arcs.items() if flow.flow(arc))


def suggest(timetable, current_teachers, lessons, day, absent):
    current = {teacher.id: teacher for teacher in current_teachers}
    teacher_ids = {teacher.name: teacher.id for teacher in timetable.teachers}
    available = {teacher.id for teacher in timetable.teachers if teacher.id in current
                 and teacher.id not in absent and day not in teacher.days_off
                 and day not in current[teacher.id].days_off}

    subjects = defaultdict(set)
    for item in timetable.assignments:
        subjects[teacher_ids[item.teacher]].add(item.subject)

    periods = defaultdict(list)
    daily_load = Counter()
    for lesson in lessons:
        if lesson["day"] == day:
            item = timetable.assignments[lesson["assignment"]]
            teacher_id = teacher_ids[item.teacher]
            periods[lesson["start"], lesson["end"]].append((item, teacher_id))
            daily_load[teacher_id] += 1

    suggestions = []
    for (start, end), scheduled in sorted(periods.items()):
        busy = {teacher_id for _, teacher_id in scheduled}
        missing = sorted((entry for entry in scheduled if entry[1] in absent), key=lambda entry: entry[0].group)
        if not missing:
            continue
        free = sorted(available - busy, key=lambda key: (daily_load[key], current[key].name.casefold(), key))
        matches = _match(missing, free, subjects)
        for index, (item, teacher_id) in enumerate(missing):
            replacement_id = matches.get(index)
            replacement = None
            if replacement_id:
                daily_load[replacement_id] += 1
                replacement = {"teacher": current[replacement_id].name,
                               "same_subject": item.subject in subjects[replacement_id]}
            suggestions.append({"start": start, "end": end, "group": item.group, "subject": item.subject,
                                "room": item.room, "absent": current[teacher_id].name, "replacement": replacement})
    return suggestions
