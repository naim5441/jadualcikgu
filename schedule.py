from collections import Counter, defaultdict
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import NAMESPACE_OID, uuid5
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field, StringConstraints, model_validator

DAYS = ["Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu", "Ahad"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")]


def minutes(value):
    hours, mins = value.split(":")
    return int(hours) * 60 + int(mins)


def clock(value):
    return f"{value // 60:02}:{value % 60:02}"


class Day(BaseModel):
    day: int = Field(ge=0, le=6)
    start: Clock = "07:30"
    end: Clock = "13:00"
    break_start: Clock = "10:00"
    break_end: Clock = "10:30"

    @model_validator(mode="after")
    def window(self):
        if not self.start < self.break_start <= self.break_end < self.end:
            raise ValueError("Semak waktu mula, rehat dan tamat.")
        if minutes(self.end) - minutes(self.start) > 720:
            raise ValueError("Hari persekolahan melebihi 12 jam.")
        return self


class Group(BaseModel):
    name: Name
    mentor: Short = ""
    leader: Short = ""
    assistant: Short = ""
    fields: dict[Name, Short] = Field(default_factory=dict, max_length=4)


class Teacher(BaseModel):
    name: Name
    id: str = Field(default="", pattern=r"^(?:[a-f0-9]{32})?$")
    days_off: list[int] = Field(default_factory=list, max_length=7)

    @model_validator(mode="after")
    def valid_days(self):
        if not self.id:
            self.id = uuid5(NAMESPACE_OID, self.name).hex
        if any(day not in range(7) for day in self.days_off):
            raise ValueError("Hari ketidaktersediaan tidak sah.")
        return self


class Assignment(BaseModel):
    group: Name
    teacher: Name
    subject: Name
    room: Short = ""
    count: int = Field(ge=1, le=50)


class ReviewedSource(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def web_link(self):
        parsed = urlsplit(self.url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Pautan sumber tidak sah.")
        return self


CurriculumUnit = Literal["minit/minggu", "jam/minggu", "waktu/minggu", "minit/tahun", "jam/tahun", "waktu/tahun"]


class ScannedSource(BaseModel):
    kind: Literal["scan"]
    title: str = Field(min_length=1, max_length=200)


class CurriculumSubject(BaseModel):
    group: Name
    subject: Name
    programme: Name
    level: Name
    year: int = Field(ge=2020, le=2100)
    source: ReviewedSource | ScannedSource
    amount: int | None = Field(default=None, ge=1, le=10000)
    unit: CurriculumUnit | None = None
    check_weekly: bool = False

    @model_validator(mode="after")
    def allocation_unit(self):
        if (self.amount is None) != (self.unit is None):
            raise ValueError("Isi peruntukan bersama unit masa.")
        if self.check_weekly and (self.unit is None or not self.unit.endswith("/minggu")):
            raise ValueError("Semakan minimum hanya tersedia untuk peruntukan mingguan.")
        return self


class Workspace(BaseModel):
    school: Name
    year: int = Field(default_factory=lambda: datetime.now(ZoneInfo("Asia/Kuala_Lumpur")).year, ge=2020, le=2100)
    location: Short = ""
    source: str = Field(default="", max_length=1000)
    reviewed_sources: list[ReviewedSource] = Field(default_factory=list, max_length=50)
    curriculum: list[CurriculumSubject] = Field(default_factory=list, max_length=600)
    color: str = Field(default="#254d43", pattern=r"^#[0-9a-fA-F]{6}$")
    period: int = Field(default=30, ge=20, le=90)
    ai_context: bool = False
    days: list[Day] = Field(default_factory=lambda: [Day(day=day) for day in range(5)], min_length=1, max_length=7)
    groups: list[Group] = Field(default_factory=list, max_length=60)
    teachers: list[Teacher] = Field(default_factory=list, max_length=150)
    subjects: list[Name] = Field(default_factory=list, max_length=100)
    rooms: list[Name] = Field(default_factory=list, max_length=100)
    assignments: list[Assignment] = Field(default_factory=list, max_length=1000)

    @model_validator(mode="after")
    def references(self):
        keys = ([day.day for day in self.days], [g.name for g in self.groups],
                [t.name for t in self.teachers], self.subjects, self.rooms, [t.id for t in self.teachers])
        if any(len(values) != len(set(values)) for values in keys):
            raise ValueError("Nama atau hari yang sama dimasukkan lebih daripada sekali.")
        for item in self.assignments:
            if item.group not in keys[1] or item.teacher not in keys[2] or item.subject not in keys[3]:
                raise ValueError("Agihan mesti merujuk kepada kelas, guru dan subjek yang wujud.")
            if item.room and item.room not in self.rooms:
                raise ValueError("Bilik dalam agihan mesti wujud.")
        labels = {(item.group, item.teacher, item.subject, item.room) for item in self.assignments}
        if len(labels) != len(self.assignments):
            raise ValueError("Gabungkan agihan pendua dan masukkan jumlah waktu.")
        curriculum_keys = {(item.group, item.subject) for item in self.curriculum}
        if len(curriculum_keys) != len(self.curriculum):
            raise ValueError("Hanya satu rekod silibus boleh digunakan bagi setiap kelas dan subjek.")
        if any(group not in keys[1] or subject not in keys[3] for group,subject in curriculum_keys):
            raise ValueError("Buang rujukan silibus yang berkaitan sebelum membuang subjek atau kelas.")
        if self.source and not self.source.startswith(("https://", "http://")):
            raise ValueError("Pautan sumber mesti bermula dengan http:// atau https://.")
        if any(not self.periods(day.day) for day in self.days):
            raise ValueError("Setiap hari perlu mempunyai sekurang-kurangnya satu waktu.")
        return self

    def periods(self, day):
        config = next(d for d in self.days if d.day == day)
        start, end, pause, resume = map(minutes, (config.start, config.end, config.break_start, config.break_end))
        windows = [(start, end)] if pause == resume else [(start, pause), (resume, end)]
        return [(t, t + self.period) for a, b in windows for t in range(a, b - self.period + 1, self.period)]

    def slots(self):
        return [(day.day, start, end) for day in sorted(self.days, key=lambda d: d.day)
                for start, end in self.periods(day.day)]


def weekly_capacity(data: Workspace, slots=None):
    slots = data.slots() if slots is None else slots
    per_day = Counter(day for day, _, _ in slots)
    return {"school":len(slots), "teachers":{
        teacher.name: len(slots) - sum(per_day[day] for day in set(teacher.days_off))
        for teacher in data.teachers
    }}


def capacity_conflicts(data: Workspace, assignments=None, slots=None):
    capacity = weekly_capacity(data, slots)
    workload = Counter()
    for item in data.assignments if assignments is None else assignments:
        for kind, name in (("Kelas", item.group), ("Guru", item.teacher), ("Bilik", item.room)):
            if name:
                workload[kind, name] += item.count
    conflicts = []
    for (kind, name), total in workload.items():
        available = capacity["teachers"].get(name, capacity["school"]) if kind == "Guru" else capacity["school"]
        if total > available:
            conflicts.append({"kind":kind, "name":name, "total":total, "available":available, "excess":total-available})
    return conflicts


def solve(data: Workspace, *, spread=True):
    from ortools.sat.python import cp_model

    if not data.assignments:
        return {"status": "empty", "message": "Masukkan sekurang-kurangnya satu agihan mengajar."}
    slots = data.slots()
    if len(data.assignments) * len(slots) > 42000:
        return {"status": "limit", "message": "Saiz jadual melebihi had rintis. Kurangkan agihan atau waktu dan cuba lagi."}
    conflicts = capacity_conflicts(data, slots=slots)
    if conflicts:
        reasons = [f"{row['kind']} {row['name']}: {row['total']} waktu diperlukan, {row['available']} tersedia."
                   for row in conflicts]
        return {"status": "infeasible", "message": "Keperluan melebihi waktu tersedia.", "reasons": reasons}

    days_off = {teacher.name: set(teacher.days_off) for teacher in data.teachers}
    model = cp_model.CpModel()
    entries = []
    clashes = defaultdict(list)
    penalties = []
    for index, item in enumerate(data.assignments):
        variables = []
        by_day = defaultdict(list)
        for day, start, end in slots:
            if day in days_off[item.teacher]:
                continue
            variable = model.new_bool_var(f"p{index}_{day}_{start}")
            variables.append(variable)
            by_day[day].append(variable)
            entries.append((variable, index, day, start, end))
            for kind, name in (("class", item.group), ("teacher", item.teacher), ("room", item.room)):
                if name:
                    clashes[kind, name, day, start].append(variable)
        model.add(sum(variables) == item.count)
        if spread:
            for daily in by_day.values():
                excess = model.new_int_var(0, len(daily), "")
                model.add(excess >= sum(daily) - 1)
                penalties.append(excess)
    for variables in clashes.values():
        if len(variables) > 1:
            model.add_at_most_one(variables)
    if penalties:
        model.minimize(sum(penalties))
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_time_in_seconds = 6
    result = solver.solve(model)
    if result == cp_model.INFEASIBLE:
        return {"status": "infeasible", "message": "Tiada penyelesaian. Semak pertindihan agihan guru, bilik dan hari tidak tersedia."}
    if result not in (cp_model.FEASIBLE, cp_model.OPTIMAL):
        return {"status": "timeout", "message": "Masa carian tamat sebelum jadual lengkap ditemui."}
    lessons = [dict(assignment=i, day=d, start=s, end=e) for v, i, d, s, e in entries if solver.boolean_value(v)]
    validate(data, lessons)
    return {"status": "ready", "lessons": sorted(lessons, key=lambda x: (x["day"], x["start"], x["assignment"]))}


class Placement(BaseModel):
    assignment: int = Field(ge=0)
    day: int = Field(ge=0, le=6)
    start: int = Field(ge=0, lt=1440)
    end: int = Field(ge=1, le=1440)


def validate(data, lessons):
    occupied = set()
    available = set(data.slots())
    days_off = {t.name: t.days_off for t in data.teachers}
    counts = Counter()
    for lesson in lessons:
        index, day, start, end = [lesson[k] for k in ("assignment", "day", "start", "end")]
        if index not in range(len(data.assignments)) or (day, start, end) not in available:
            raise ValueError("Waktu atau agihan tidak sah.")
        item = data.assignments[index]
        if day in days_off[item.teacher]:
            raise ValueError(f"Guru {item.teacher} tidak tersedia pada hari {DAYS[day]}.")
        counts[index] += 1
        for kind, name in (("Kelas", item.group), ("Guru", item.teacher), ("Bilik", item.room)):
            if name:
                key = (day, start, kind, name)
                if key in occupied:
                    raise ValueError(f"{kind} {name} bertindih pada {DAYS[day]} jam {clock(start)}.")
                occupied.add(key)
    if any(counts[i] != item.count for i, item in enumerate(data.assignments)):
        raise ValueError("Bilangan waktu mengajar tidak sepadan dengan agihan.")


def demo_data():
    return Workspace(
        school="SK Seri Bintang", year=2026, location="Data rekaan", color="#285447", period=40,
        groups=[Group(name="1 Ibnu Sina", mentor="Cikgu Hana", leader="Amir", assistant="Nadia"),
                Group(name="1 Al-Khawarizmi", mentor="Cikgu Zaki")],
        teachers=[Teacher(name=n) for n in ("Cikgu Hana", "Cikgu Zaki", "Cikgu Aina", "Cikgu Haris")],
        subjects=["Bahasa Melayu", "Bahasa Inggeris", "Matematik", "Sains", "Pendidikan Seni", "Pendidikan Jasmani"],
        rooms=["Makmal Sains"],
        days=[Day(day=i, end="12:30" if i == 4 else "13:00", break_start="09:30", break_end="10:00")
              for i in range(5)],
        assignments=[Assignment(group=g, teacher=t, subject=s, count=c, room=r)
                     for g in ("1 Ibnu Sina", "1 Al-Khawarizmi")
                     for t, s, c, r in [("Cikgu Hana", "Bahasa Melayu", 6, ""), ("Cikgu Aina", "Bahasa Inggeris", 5, ""),
                                       ("Cikgu Zaki", "Matematik", 5, ""), ("Cikgu Haris", "Sains", 4, "Makmal Sains"),
                                       ("Cikgu Haris", "Pendidikan Seni", 2, ""), ("Cikgu Aina", "Pendidikan Jasmani", 2, "")]],
    )


Template = Literal["hijau", "garis", "senja"]
