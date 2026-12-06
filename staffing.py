from collections import Counter, defaultdict
from itertools import combinations

from ortools.graph.python.max_flow import SimpleMaxFlow

from schedule import capacity_conflicts, weekly_capacity
from setup_guide import weekly_periods


def _shortage(demand, eligible, available):
    school_gap = max(0, sum(demand.values()) - sum(available.values()))
    matched_subjects = [subject for subject, count in demand.items() if count and eligible[subject]]
    if not matched_subjects:
        return school_gap

    # Share each teacher's weekly capacity across all subjects they already teach.
    flow = SimpleMaxFlow()
    teachers = {teacher: node for node, teacher in enumerate(available, 2 + len(matched_subjects))}
    for teacher, node in teachers.items():
        flow.add_arc_with_capacity(node, 1, available[teacher])
    for node, subject in enumerate(matched_subjects, 2):
        flow.add_arc_with_capacity(0, node, demand[subject])
        for teacher in sorted(eligible[subject]):
            flow.add_arc_with_capacity(node, teachers[teacher], demand[subject])
    flow.solve(0, 1)
    matched_gap = sum(demand[subject] for subject in matched_subjects) - flow.optimal_flow()
    return max(school_gap, matched_gap)


def review(data, *, include_merges=False):
    needs = Counter()
    eligible = defaultdict(set)
    assigned = defaultdict(Counter)
    for item in data.assignments:
        key = (item.group, item.subject)
        needs[key] += item.count
        assigned[key][item.teacher] += item.count
        eligible[item.subject].add(item.teacher)
    levels = {}
    unknown_targets = []
    for item in data.curriculum:
        if item.year != data.year:
            continue
        key = (item.group, item.subject)
        levels[key] = (item.programme.casefold(), item.level.casefold())
        if item.check_weekly:
            needs[key] = max(needs[key], weekly_periods(item, data.period))
        elif not needs[key]:
            unknown_targets.append(key)

    demand = Counter()
    for (_, subject), count in needs.items():
        demand[subject] += count
    capacity = weekly_capacity(data)
    school_slots, available = capacity["school"], capacity["teachers"]
    shortage = _shortage(demand, eligible, available)
    overloaded = [row for row in capacity_conflicts(data) if row["kind"] == "Guru"]
    counted_classes = {group for group, _ in needs}
    result = {
        "required_periods": sum(demand.values()),
        "available_periods": sum(available.values()),
        "school_slots": school_slots,
        "shortage_periods": shortage,
        "minimum_extra_teachers": (shortage + school_slots - 1) // school_slots,
        "overloaded_teachers": len(overloaded),
        "unconfirmed_subjects": sorted(subject for subject in demand if not eligible[subject]),
        "unknown_targets": len(unknown_targets),
        "classes_without_targets": sum(group.name not in counted_classes for group in data.groups),
    }
    if include_merges:
        excess = {row["name"]: row["excess"] for row in overloaded}
        result["merges"] = _merges(needs, levels, assigned, demand, eligible, available, shortage, excess)
    return result


def _merges(needs, levels, assigned, demand, eligible, available, shortage, excess):
    if not (shortage or excess):
        return []
    by_subject = defaultdict(list)
    for group, subject in needs:
        by_subject[subject].append(group)

    candidates = []
    for subject, groups in by_subject.items():
        for first, second in combinations(sorted(groups), 2):
            left, right = (first, subject), (second, subject)
            left_level, right_level = levels.get(left), levels.get(right)
            if left_level and right_level and left_level != right_level:
                continue
            same_level = bool(left_level and right_level)
            shared = assigned[left] & assigned[right]
            teacher = max((name for name in shared if available[name]),
                          key=lambda name: (min(shared[name], excess.get(name, 0)), shared[name], name),
                          default="")
            saving = min(needs[left], needs[right]) if same_level else shared[teacher]
            relief = min(shared[teacher], excess.get(teacher, 0))
            if saving and (shortage or relief):
                candidates.append((relief, same_level, saving, subject, first, second, teacher))

    # Rank a short list of independent options. No staffing changes are written.
    candidates.sort(key=lambda row: (-row[0], not row[1], -row[2], *row[3:6]))
    options = []
    forecasts = {}
    used = set()
    for relief, same_level, saving, subject, first, second, teacher in candidates:
        if (subject, first) in used or (subject, second) in used:
            continue
        key = (subject, saving)
        if key not in forecasts:
            if len(forecasts) >= 24:
                break
            forecasts[key] = _shortage({**demand, subject: demand[subject] - saving}, eligible, available)
        remaining = forecasts[key]
        if remaining == shortage and not relief:
            continue
        options.append({"subject": subject, "groups": [first, second], "teacher": teacher,
                        "same_level": same_level, "saved_periods": saving, "shortage_after": remaining})
        used.update(((subject, first), (subject, second)))
        if len(options) == 4:
            break
    return options
