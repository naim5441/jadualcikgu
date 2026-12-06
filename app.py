import base64
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime
from hashlib import scrypt, sha256
from hmac import compare_digest
from io import BytesIO
import json
import os
from pathlib import Path
import re
from secrets import token_urlsafe
import sqlite3
from threading import BoundedSemaphore, Lock
from time import time
from typing import Annotated, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

import provider
import setup_guide
import curriculum_guide
import document_scan
import allocation_guide
import relief
import staffing
from printing import render_pdf
from schedule import Assignment, Name, Placement, Template, Workspace, capacity_conflicts, demo_data, solve, validate, weekly_capacity

ROOT = Path(__file__).resolve().parent
DB = Path(os.getenv("DATABASE_PATH", ROOT / "data" / "jadualcikgu.db"))
PREFIX = os.getenv("APP_PREFIX", "/jadualcikgu").rstrip("/")
ORIGIN = os.getenv("APP_ORIGIN", "http://127.0.0.1:8785").rstrip("/")
COOKIE = "jadualcikgu_session"
VERSION = "0.3.24"
SESSION_DURATION = 8 * 3600
solver_gate = BoundedSemaphore(1)
print_gate = BoundedSemaphore(1)
ocr_gate = BoundedSemaphore(1)
ai_gate = BoundedSemaphore(2)
auth_gate = BoundedSemaphore(2)
attempts = {}
attempts_lock = Lock()
demo = demo_data()
demo_lessons = []
Image.MAX_IMAGE_PIXELS = 4_000_000


@contextmanager
def db():
    connection = sqlite3.connect(DB, timeout=4)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with db() as cx:
        cx.execute("PRAGMA journal_mode=WAL")
        version = cx.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            cx.executescript((ROOT / "migration.sql").read_text(encoding="utf-8"))
        if version < 2:
            cx.executescript((ROOT / "migration-2.sql").read_text(encoding="utf-8"))
        if version < 3:
            cx.executescript((ROOT / "migration-3.sql").read_text(encoding="utf-8"))
        if version < 4:
            cx.executescript((ROOT / "migration-4.sql").read_text(encoding="utf-8"))
        if version > 4:
            raise RuntimeError("Database schema is newer than this application")


def digest(token):
    return sha256(token.encode()).hexdigest()


def issue_invite():
    initialize()
    token = token_urlsafe(32)
    with db() as cx:
        cx.execute("DELETE FROM invites WHERE expiry < ?", (time(),))
        cx.execute("INSERT INTO invites VALUES (?, ?)", (digest(token), int(time()) + 86400))
    return token


@asynccontextmanager
async def lifespan(_):
    global demo_lessons
    initialize()
    demo_lessons = solve(demo)["lessons"]
    yield


app = FastAPI(title="JadualCikgu AI", version=VERSION, lifespan=lifespan,
              docs_url=None, redoc_url=None, openapi_url=None)
router = APIRouter(prefix=PREFIX)


@app.middleware("http")
async def security(request, next_handler):
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("origin") != ORIGIN:
        return JSONResponse({"detail": "Asal permintaan tidak dibenarkan."}, 403)
    try:
        if int(request.headers.get("content-length", "0")) > 1_500_000:
            return JSONResponse({"detail": "Fail atau borang terlalu besar."}, 413)
    except ValueError:
        return JSONResponse({"detail": "Permintaan tidak sah."}, 400)
    response = await next_handler(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; "
        "connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def bad_input(_, exc):
    messages = [error["msg"].removeprefix("Value error, ") for error in exc.errors()[:3]]
    return JSONResponse({"detail": "Semak input. " + " ".join(messages)}, 422)


@contextmanager
def bounded(gate):
    if not gate.acquire(blocking=False):
        raise HTTPException(429, "Sistem sedang memproses permintaan lain. Cuba sebentar lagi.")
    try:
        yield
    finally:
        gate.release()


def auth_limit(key):
    now = int(time() // 60)
    with attempts_lock:
        if attempts.get("minute") != now:
            attempts.clear()
            attempts["minute"] = now
        if attempts.get(key, 0) >= 7 or attempts.get("total", 0) >= 40:
            raise HTTPException(429, "Terlalu banyak cubaan. Cuba lagi dalam seminit.")
        attempts[key] = attempts.get(key, 0) + 1
        attempts["total"] = attempts.get("total", 0) + 1


def password_hash(password, salt=None):
    salt = salt or os.urandom(16)
    hashed = scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
    return f"{salt.hex()}:{hashed.hex()}"


def account(request: Request):
    token = request.cookies.get(COOKIE, "")
    if len(token) == 43:
        with db() as cx:
            row = cx.execute("""SELECT a.id, a.email, a.workspace, a.role, a.teacher_id, a.admin_access FROM accounts a
                JOIN sessions s ON s.account=a.id WHERE s.digest=? AND s.expiry>?""", (digest(token), time())).fetchone()
            if row:
                return row
    raise HTTPException(401, "Sila log masuk.")


def has_admin_access(user):
    return user["role"] == "admin" or bool(user["admin_access"])


def admin(user=Depends(account)):
    if not has_admin_access(user):
        raise HTTPException(403, "Tindakan ini memerlukan akses pentadbir.")
    return user


def session(cx, user, response):
    token = token_urlsafe(32)
    cx.execute("DELETE FROM sessions WHERE expiry < ?", (time(),))
    cx.execute("INSERT INTO sessions VALUES (?, ?, ?)", (digest(token), user, int(time()) + SESSION_DURATION))
    response.set_cookie(COOKIE, token, max_age=SESSION_DURATION, httponly=True,
                        secure=ORIGIN.startswith("https://"), samesite="strict", path=PREFIX + "/")


class Credentials(BaseModel):
    email: str = Field(max_length=160)
    password: str = Field(min_length=12, max_length=128)


class Registration(Credentials):
    code: str = Field(min_length=43, max_length=43)
    school: str = Field(min_length=1, max_length=100)


class Revision(BaseModel):
    revision: int = Field(ge=0)


class Save(Revision):
    data: Workspace


class AllocationAdvice(Revision):
    assignments: list[Assignment] = Field(max_length=1000)
    focus: list[tuple[Literal["Kelas", "Guru", "Bilik"], Name]] = Field(default_factory=list, max_length=8)


class SuggestAllocations(Revision):
    groups: list[Name] = Field(min_length=1,max_length=60)
    preferences: list[allocation_guide.Preference] = Field(default_factory=list,max_length=600)


class ConfirmAllocations(Revision):
    suggestions: list[allocation_guide.Suggestion] = Field(min_length=1,max_length=600)


class ReliefPreview(Revision):
    day: date
    absent: list[Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]] = Field(min_length=1, max_length=150)


class Edit(Revision):
    lessons: list[Placement] = Field(max_length=5000)


class Ask(BaseModel):
    question: str = Field(min_length=3, max_length=850)


class Discover(BaseModel):
    school: str = Field(min_length=3, max_length=100)
    location: str = Field(default="", max_length=100)


class SetupDiscover(Discover):
    teachers_only: bool = False


class ConfirmedGeneration(Revision):
    confirmed: Literal[True]
    allow_partial: bool = False


class CurriculumSearch(BaseModel):
    programme: str = Field(max_length=35)
    level: str = Field(max_length=25)
    year: int = Field(ge=2020, le=2100)
    state: str = Field(default="", max_length=45)
    variant: str = Field(default="", max_length=55)


class DocumentScan(BaseModel):
    kind: Literal["teachers","curriculum","timetable"]
    image: str = Field(min_length=1,max_length=1_333_336)
    script: Literal["auto","rumi","jawi"] = "auto"


class Upload(Revision):
    image: str = Field(max_length=1_400_000)


class TeacherTarget(BaseModel):
    teacher_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")


class TeacherInvite(TeacherTarget):
    email: str = Field(max_length=160)


class TeacherAdminAccess(BaseModel):
    teacher_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    enabled: bool = Field(strict=True)


class TeacherRegistration(Credentials):
    code: str = Field(min_length=43, max_length=43)


class TeacherPhoto(BaseModel):
    image: str = Field(max_length=1_400_000)


class TeacherNote(BaseModel):
    version: int = Field(ge=1)
    day: int = Field(ge=0, le=6)
    start: int = Field(ge=0, lt=1440)
    note: str = Field(max_length=1500)


@router.post("/api/register")
def register(value: Registration, response: Response):
    email = value.email.strip().lower()
    auth_limit(email)
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or not value.school.strip():
        raise HTTPException(422, "Masukkan alamat e-mel dan nama sekolah yang sah.")
    with db() as cx:
        invite = cx.execute("SELECT 1 FROM invites WHERE digest=? AND expiry>?", (digest(value.code), time())).fetchone()
    if not invite:
        raise HTTPException(403, "Kod jemputan tamat tempoh atau telah digunakan.")
    with bounded(auth_gate):
        hashed = password_hash(value.password)
    user, school = uuid4().hex, uuid4().hex
    with db() as cx:
        if not cx.execute("DELETE FROM invites WHERE digest=? AND expiry>?", (digest(value.code), time())).rowcount:
            raise HTTPException(403, "Kod jemputan tamat tempoh atau telah digunakan.")
        if cx.execute("SELECT 1 FROM accounts WHERE email=?", (email,)).fetchone():
            raise HTTPException(409, "E-mel ini sudah mempunyai akaun.")
        cx.execute("INSERT INTO workspaces (id, data) VALUES (?, ?)", (school, Workspace(school=value.school).model_dump_json()))
        cx.execute("INSERT INTO accounts (id,email,password,workspace) VALUES (?, ?, ?, ?)", (user, email, hashed, school))
        session(cx, user, response)
    return {"ok": True}


@router.post("/api/login")
def login(value: Credentials, response: Response):
    email = value.email.strip().lower()
    auth_limit(email)
    with db() as cx:
        user = cx.execute("SELECT id, password FROM accounts WHERE email=?", (email,)).fetchone()
        expected = user["password"] if user else "0" * 32 + ":" + "0" * 128
        with bounded(auth_gate):
            provided = password_hash(value.password, bytes.fromhex(expected.split(":")[0]))
        if not compare_digest(expected, provided) or user is None:
            raise HTTPException(401, "E-mel atau kata laluan tidak sah.")
        session(cx, user["id"], response)
    return {"ok": True}


@router.post("/api/logout")
def logout(request: Request, response: Response):
    with db() as cx:
        cx.execute("DELETE FROM sessions WHERE digest=?", (digest(request.cookies.get(COOKIE, "")),))
    response.delete_cookie(COOKIE, path=PREFIX + "/", secure=ORIGIN.startswith("https://"), samesite="strict")
    return {"ok": True}


def read(c, user):
    return c.execute("SELECT * FROM workspaces WHERE id=?", (user["workspace"],)).fetchone()


def revision(current, expected):
    if current["revision"] != expected:
        raise HTTPException(409, "Ruang kerja telah berubah. Muat semula sebelum meneruskan.")


@router.get("/api/me")
def whoami(user=Depends(account)):
    return {"role": "admin" if has_admin_access(user) else "teacher", "email": user["email"],
            "teacher_id": user["teacher_id"], "can_manage_access": user["role"] == "admin"}


@router.get("/api/workspace")
def workspace(user=Depends(admin)):
    with db() as cx:
        current = read(cx, user)
        versions = cx.execute("SELECT number, created FROM published WHERE workspace=? ORDER BY number DESC LIMIT 20",
                              (user["workspace"],)).fetchall()
    data = Workspace.model_validate_json(current["data"])
    return {"data": data.model_dump(), "revision": current["revision"], "email": user["email"],
            "lessons": json.loads(current["draft"]) if current["draft"] else [], "logo": bool(current["logo"]),
            "versions": [dict(row) for row in versions], "ai": provider.configured(),
            "setup": setup_guide.review_status(data), "capacity":weekly_capacity(data), "staffing":staffing.review(data),
            "programmes":curriculum_guide.catalogue()}


@router.put("/api/workspace")
def save(value: Save, user=Depends(admin)):
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        current = read(cx, user)
        revision(current, value.revision)
        old = Workspace.model_validate_json(current["data"])
        teachers_by_id = {teacher.id: teacher.name for teacher in value.data.teachers}
        previous_teacher_ids = {teacher.name: teacher.id for teacher in old.teachers}
        current_teacher_names = set(teachers_by_id.values())
        for group in value.data.groups:
            if group.mentor not in current_teacher_names and group.mentor in previous_teacher_ids:
                group.mentor = teachers_by_id.get(previous_teacher_ids[group.mentor], "")
        removed_teachers = set(previous_teacher_ids.values()) - teachers_by_id.keys()
        for teacher_id in removed_teachers:
            prune_teacher_access(cx, user["workspace"], teacher_id)
        schedule_keys = {"period", "days", "assignments", "teachers"}
        changed = any(getattr(old, key) != getattr(value.data, key) for key in schedule_keys)
        cx.execute("UPDATE workspaces SET data=?, draft=?, revision=revision+1 WHERE id=?",
                   (value.data.model_dump_json(), None if changed else current["draft"], user["workspace"]))
    return {"ok": True}


def sanitized_image(encoded):
    try:
        binary = base64.b64decode(encoded, validate=True)
        with Image.open(BytesIO(binary), formats=["PNG", "JPEG", "WEBP"]) as picture:
            if picture.width * picture.height > 4_000_000:
                raise ValueError
            clean = ImageOps.exif_transpose(picture).convert("RGBA")
            clean.thumbnail((400, 400))
            output = BytesIO()
            clean.save(output, "PNG")
    except (ValueError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Pilih fail PNG, JPG atau WebP yang sah di bawah 1 MB.")
    return output.getvalue()


@router.post("/api/logo")
def logo(value: Upload, user=Depends(admin)):
    image = sanitized_image(value.image)
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        revision(read(cx, user), value.revision)
        cx.execute("UPDATE workspaces SET logo=?, revision=revision+1 WHERE id=?", (image, user["workspace"]))
    return {"ok": True}


@router.get("/api/logo")
def school_logo(user=Depends(admin)):
    with db() as cx:
        binary = read(cx, user)["logo"]
    if not binary:
        raise HTTPException(404)
    return Response(binary, media_type="image/png")


@router.post("/api/generate")
def generate(value: Revision, user=Depends(admin)):
    return generate_draft(value.revision, user)


@router.post("/api/setup/generate")
def setup_generate(value: ConfirmedGeneration, user=Depends(admin)):
    return generate_draft(value.revision, user, require_complete=not value.allow_partial)


def generate_draft(expected, user, *, require_complete=False):
    with db() as cx:
        current = read(cx, user)
        revision(current, expected)
    data = Workspace.model_validate_json(current["data"])
    if require_complete:
        readiness = setup_guide.review_status(data)
        if not readiness["ready"]:
            return {"status": "incomplete", "message": "Lengkapkan maklumat dahulu.",
                    "reasons": [gap["message"] for gap in readiness["missing"]], "staffing":staffing.review(data)}
    with bounded(solver_gate):
        result = solve(data)
    if result["status"] == "ready":
        store_draft(expected, result["lessons"], user)
    elif result["status"] in ("empty", "infeasible"):
        result["staffing"] = staffing.review(data)
    return result


def store_draft(expected, lessons, user):
    with db() as cx:
        result = cx.execute("UPDATE workspaces SET draft=?, revision=revision+1 WHERE id=? AND revision=?",
                            (json.dumps(lessons), user["workspace"], expected))
        if not result.rowcount:
            raise HTTPException(409, "Ruang kerja telah berubah. Muat semula sebelum meneruskan.")


def check_lessons(data, lessons):
    if not lessons:
        raise HTTPException(422, "Jana jadual sebelum meneruskan.")
    try:
        validate(data, lessons)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.put("/api/draft")
def edit(value: Edit, user=Depends(admin)):
    with db() as cx:
        current = read(cx, user)
    revision(current, value.revision)
    lessons = [item.model_dump() for item in value.lessons]
    check_lessons(Workspace.model_validate_json(current["data"]), lessons)
    store_draft(value.revision, lessons, user)
    return {"ok": True}


@router.post("/api/publish")
def publish(value: Revision, user=Depends(admin)):
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        current = read(cx, user)
        revision(current, value.revision)
        check_lessons(Workspace.model_validate_json(current["data"]), json.loads(current["draft"] or "[]"))
        number = cx.execute("SELECT coalesce(max(number),0)+1 FROM published WHERE workspace=?",
                            (user["workspace"],)).fetchone()[0]
        cx.execute("INSERT INTO published VALUES (?, ?, ?, ?, ?, ?)",
                   (user["workspace"], number, int(time()), current["data"], current["draft"], current["logo"]))
        cx.execute("UPDATE workspaces SET revision=revision+1 WHERE id=?", (user["workspace"],))
    return {"number": number}


def ai_budget(user):
    date = datetime.now(ZoneInfo("Asia/Kuala_Lumpur")).date().isoformat()
    with db() as cx:
        count = cx.execute("""INSERT INTO usage VALUES (?, ?, 1)
            ON CONFLICT(workspace,date) DO UPDATE SET calls=calls+1 WHERE calls<35""", (user["workspace"], date))
        if not count.rowcount:
            raise HTTPException(429, "Had 35 permintaan AI sehari untuk ruang kerja ini telah dicapai.")


@router.post("/api/assistant")
def assistant(value: Ask, user=Depends(admin)):
    with db() as cx:
        current = read(cx, user)
    data = Workspace.model_validate_json(current["data"])
    stats = None
    if data.ai_context:
        stats = {"teachers": len(data.teachers), "classes": len(data.groups), "subjects": len(data.subjects),
                 "weekly_lessons_requested": sum(a.count for a in data.assignments),
                 "lessons_in_draft": len(json.loads(current["draft"] or "[]")), "duration_minutes": data.period}
    with bounded(ai_gate):
        ai_budget(user)
        return provider.ask(value.question, stats)


@router.post("/api/allocations/advice")
def allocation_advice(value: AllocationAdvice, user=Depends(admin)):
    with db() as cx:
        current = read(cx, user)
        revision(current, value.revision)
    data = Workspace.model_validate_json(current["data"])
    conflicts = capacity_conflicts(data, value.assignments)
    if value.focus:
        focus = set(value.focus)
        conflicts = [row for row in conflicts if (row["kind"],row["name"]) in focus]
    if not conflicts:
        return {"answer":"Jumlah waktu dalam semakan ini masih dalam kapasiti mingguan."}
    counts = [{key:row[key] for key in ("kind","total","available","excess")} for row in conflicts[:8]]
    question = (
        "Beri 2 atau 3 cadangan ringkas dalam Bahasa Melayu mudah untuk pentadbir sekolah membaiki "
        "lebihan waktu mingguan yang dikira sistem. Guna teks biasa, satu langkah pada setiap baris. "
        "Fakta: " + json.dumps(counts, ensure_ascii=False) + ". "
        "Gunakan angka itu sahaja. Menukar guru tidak menyelesaikan lebihan jumlah waktu kelas atau bilik. "
        "Untuk guru, cadangkan menyemak hari tidak tersedia atau memilih guru lain yang sesuai dengan subjek. "
        "Untuk bilik, cadangkan bilik lain yang sesuai. Untuk kelas, cadangkan semak waktu sekolah atau agihan pendua. "
        "Semak minimum silibus sebelum mengurangkan waktu. Jangan cadangkan mengubah jadual tanpa pengesahan, "
        "dan jangan mendakwa cadangan pasti menghapuskan pertindihan jadual."
    )
    with bounded(ai_gate):
        ai_budget(user)
        return provider.ask(question)


@router.post("/api/allocations/merges")
def suggest_merges(value: Revision, user=Depends(admin)):
    with db() as cx:
        current = read(cx, user)
        revision(current, value.revision)
    data = Workspace.model_validate_json(current["data"])
    with bounded(solver_gate):
        return staffing.review(data, include_merges=True)


@router.post("/api/allocations/suggest")
def suggest_allocations(value: SuggestAllocations, user=Depends(admin)):
    with db() as cx:
        current = read(cx,user)
        revision(current,value.revision)
    data = Workspace.model_validate_json(current["data"])
    try:
        with bounded(solver_gate):
            return allocation_guide.suggest(data,list(dict.fromkeys(value.groups)),value.preferences)
    except ValueError as exc:
        raise HTTPException(422,str(exc))


@router.post("/api/allocations/confirm")
def confirm_allocations(value: ConfirmAllocations, user=Depends(admin)):
    with db() as cx:
        current = read(cx,user)
        revision(current,value.revision)
    data = Workspace.model_validate_json(current["data"])
    try:
        updated = allocation_guide.draft_data(data,value.suggestions)
    except ValueError as exc:
        raise HTTPException(422,str(exc))
    with bounded(solver_gate):
        result = solve(updated,spread=False)
    if result["status"] != "ready":
        reasons = " ".join([result["message"], *result.get("reasons",[])[:3]])
        raise HTTPException(422,reasons + " Semak pilihan guru, bilik atau waktu dan cuba lagi.")
    with db() as cx:
        saved = cx.execute("UPDATE workspaces SET data=?, draft=NULL, revision=revision+1 WHERE id=? AND revision=?",
                           (updated.model_dump_json(),user["workspace"],value.revision))
        if not saved.rowcount:
            raise HTTPException(409,"Ruang kerja telah berubah. Muat semula sebelum meneruskan.")
    return {"saved":len(value.suggestions)}


@router.post("/api/discover")
def discover(value: Discover, user=Depends(admin)):
    with bounded(ai_gate):
        ai_budget(user)
        return provider.search(value.school, value.location)


@router.post("/api/setup/discover")
def setup_discover(value: SetupDiscover, user=Depends(admin)):
    school, location = value.school.strip(), value.location.strip()
    if len(school) < 3:
        raise HTTPException(422, "Masukkan nama sekolah yang lengkap.")
    with bounded(ai_gate):
        ai_budget(user)
        return setup_guide.discover(school, location, teachers_only=value.teachers_only)


@router.post("/api/setup/curriculum")
def curriculum(value: CurriculumSearch, user=Depends(admin)):
    with bounded(ai_gate):
        ai_budget(user)
        return curriculum_guide.lookup(value.programme, value.level, value.year, value.state.strip(), value.variant.strip())


@router.get("/api/demo")
def demonstration():
    return {"data": demo.model_dump(), "lessons": demo_lessons}


@router.post("/api/setup/scan")
def scan_document(value: DocumentScan, user=Depends(admin)):
    with db() as cx:
        current = read(cx,user)
    data = Workspace.model_validate_json(current["data"])
    with bounded(ocr_gate):
        words = document_scan.read_words(value.image,value.kind,value.script)
        result = document_scan.preview(words,value.kind,data)
        if value.kind == "timetable" and words and not result["rows"]:
            try:
                alternate = document_scan.read_words(value.image,value.kind,value.script,alternate=True)
            except HTTPException as error:
                if error.status_code != 504:
                    raise
            else:
                alternate_result = document_scan.preview(alternate,value.kind,data)
                if alternate_result["rows"]:
                    result = alternate_result
    return result


def pdf(data, lessons, logo, group, template):
    if not lessons or not any(item.name == group for item in data.groups):
        raise HTTPException(404, "Jadual kelas belum tersedia.")
    with bounded(print_gate):
        binary = render_pdf(data, lessons, group, template, logo)
    return Response(binary, media_type="application/pdf", headers={
        "Content-Disposition": 'attachment; filename="jadual-kelas-a3.pdf"'
    })


@router.get("/api/demo.pdf")
def demo_pdf(group: str, template: Template = "hijau"):
    return pdf(demo, demo_lessons, None, group, template)


def published_version(cx, user, version):
    if not 1 <= version <= 2**63 - 1:
        raise HTTPException(404, "Versi ini tidak tersedia.")
    row = cx.execute("SELECT data, logo, lessons FROM published WHERE workspace=? AND number=?",
                     (user["workspace"], version)).fetchone()
    if not row:
        raise HTTPException(404, "Versi ini tidak tersedia.")
    return row


@router.get("/api/timetable/versions/{version}")
def version_classes(version: int, user=Depends(admin)):
    with db() as cx:
        data = Workspace.model_validate_json(published_version(cx, user, version)["data"])
    return {"groups":[group.name for group in data.groups]}


def latest_publication(cx, workspace_id):
    return cx.execute("""SELECT number, data, lessons FROM published WHERE workspace=?
                         ORDER BY number DESC LIMIT 1""", (workspace_id,)).fetchone()


@router.post("/api/timetable/relief")
def relief_preview(value: ReliefPreview, user=Depends(admin)):
    with db() as cx:
        cx.execute("BEGIN")
        current = read(cx, user)
        revision(current, value.revision)
        published = latest_publication(cx, user["workspace"])
    data = Workspace.model_validate_json(current["data"])
    absent = set(value.absent)
    if not absent <= {teacher.id for teacher in data.teachers}:
        raise HTTPException(422, "Pilih guru daripada rekod sekolah ini.")

    weekday = value.day.weekday()
    timetable = Workspace.model_validate_json(published["data"]) if published else data
    lessons = json.loads((published["lessons"] if published else current["draft"]) or "[]")
    if not lessons:
        return {"status":"no_schedule","slots":[]}
    if not any(config.day == weekday for config in timetable.days):
        status, slots = "no_school", []
    else:
        with bounded(solver_gate):
            slots = relief.suggest(timetable, data.teachers, lessons, weekday, absent)
        status = "ready" if slots else "no_lessons"
    return {"status":status,"slots":slots,"version":published["number"] if published else None,
            "day":value.day.isoformat()}


@router.get("/api/timetable.pdf")
def workspace_pdf(group: str, template: Template = "hijau", version: int | None = None, user=Depends(admin)):
    with db() as cx:
        if version is None:
            current = read(cx, user)
            lessons = current["draft"]
        else:
            current = published_version(cx, user, version)
            lessons = current["lessons"]
    return pdf(Workspace.model_validate_json(current["data"]), json.loads(lessons or "[]"), current["logo"], group, template)


def prune_teacher_access(cx, workspace_id, teacher_id):
    values = (workspace_id, teacher_id)
    cx.execute("""DELETE FROM sessions WHERE account IN
        (SELECT id FROM accounts WHERE workspace=? AND teacher_id=? AND role='teacher')""", values)
    cx.execute("DELETE FROM accounts WHERE workspace=? AND teacher_id=? AND role='teacher'", values)
    cx.execute("DELETE FROM teacher_invites WHERE workspace=? AND teacher_id=?", values)
    cx.execute("DELETE FROM teacher_shares WHERE workspace=? AND teacher_id=?", values)
    cx.execute("DELETE FROM teacher_photos WHERE workspace=? AND teacher_id=?", values)
    cx.execute("DELETE FROM teacher_notes WHERE workspace=? AND teacher_id=?", values)


def available_teacher(cx, workspace_id, teacher_id):
    record = cx.execute("SELECT data FROM workspaces WHERE id=?", (workspace_id,)).fetchone()
    data = Workspace.model_validate_json(record["data"])
    teacher = next((t for t in data.teachers if t.id == teacher_id), None)
    if not teacher:
        raise HTTPException(404, "Profil guru tidak dijumpai.")
    return data, teacher


def teacher_target(user, teacher_id):
    if not has_admin_access(user):
        if teacher_id and teacher_id != user["teacher_id"]:
            raise HTTPException(403, "Akses dihadkan kepada profil anda.")
        return user["teacher_id"]
    if teacher_id or user["teacher_id"]:
        return teacher_id or user["teacher_id"]
    raise HTTPException(422, "Pilih guru dahulu.")


def teacher_schedule(cx, workspace_id, teacher_id, *, shared=False):
    data, teacher = available_teacher(cx, workspace_id, teacher_id)
    version = latest_publication(cx, workspace_id)
    lessons = []
    timetable = data
    if version:
        timetable = Workspace.model_validate_json(version["data"])
        published_teacher = next((item for item in timetable.teachers if item.id == teacher_id), None)
        if published_teacher:
            rows = cx.execute("SELECT day,start,note FROM teacher_notes WHERE workspace=? AND teacher_id=? AND version=?",
                              (workspace_id, teacher_id, version["number"]))
            notes = {(row["day"], row["start"]):row["note"] for row in rows}
            for slot in json.loads(version["lessons"]):
                allocation = timetable.assignments[slot["assignment"]]
                if allocation.teacher == published_teacher.name:
                    lessons.append({**{key:slot[key] for key in ("day", "start", "end")},
                                    "subject":allocation.subject, "group":allocation.group, "room":allocation.room,
                                    "note":notes.get((slot["day"], slot["start"]), "")})
    result = {"teacher": {"name":teacher.name}, "school":timetable.school, "year":timetable.year,
              "color":timetable.color, "days":[day.model_dump() for day in timetable.days],
              "period":timetable.period, "lessons":lessons, "version":version["number"] if version else None}
    if shared:
        return result
    photo = cx.execute("SELECT 1 FROM teacher_photos WHERE workspace=? AND teacher_id=?",
                       (workspace_id, teacher_id)).fetchone()
    shared_link = cx.execute("SELECT expiry FROM teacher_shares WHERE workspace=? AND teacher_id=? AND expiry>?",
                             (workspace_id, teacher_id, time())).fetchone()
    enrolled = cx.execute("SELECT admin_access FROM accounts WHERE workspace=? AND teacher_id=? AND role='teacher'",
                          (workspace_id, teacher_id)).fetchone()
    result.update({"photo":bool(photo), "share":bool(shared_link),
                   "share_expiry":shared_link["expiry"] if shared_link else None, "account":bool(enrolled),
                   "admin_access":bool(enrolled and enrolled["admin_access"]),
                   "allocated_periods":sum(item.count for item in data.assignments if item.teacher == teacher.name)})
    result["teacher"]["id"] = teacher.id
    return result


@router.get("/api/teacher")
def teacher_view(teacher_id: str | None = None, user=Depends(account)):
    with db() as cx:
        return teacher_schedule(cx, user["workspace"], teacher_target(user, teacher_id))


@router.put("/api/teacher/admin-access")
def set_teacher_admin_access(value: TeacherAdminAccess, user=Depends(account)):
    if user["role"] != "admin":
        raise HTTPException(403, "Hanya pemilik ruang kerja boleh mengubah akses pentadbir.")
    with db() as cx:
        updated = cx.execute("""UPDATE accounts SET admin_access=? WHERE workspace=? AND teacher_id=? AND role='teacher'""",
                             (int(value.enabled), user["workspace"], value.teacher_id))
        if not updated.rowcount:
            raise HTTPException(404, "Akaun guru aktif tidak dijumpai di sekolah ini.")
    return {"admin_access": value.enabled}


@router.put("/api/teacher/note")
def save_teacher_note(value: TeacherNote, teacher_id: str | None = None, user=Depends(account)):
    selected = teacher_target(user, teacher_id)
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        timetable = teacher_schedule(cx, user["workspace"], selected, shared=True)
        if timetable["version"] != value.version:
            raise HTTPException(409, "Versi jadual telah berubah. Muat semula jadual sebelum menyimpan nota.")
        if not any(slot["day"] == value.day and slot["start"] == value.start for slot in timetable["lessons"]):
            raise HTTPException(404, "Slot mengajar tidak dijumpai dalam jadual guru ini.")
        key = (user["workspace"], selected, value.version, value.day, value.start)
        note = value.note.strip()
        if note:
            cx.execute("""INSERT INTO teacher_notes VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (workspace, teacher_id, version, day, start)
                DO UPDATE SET note=excluded.note""", (*key, note))
        else:
            cx.execute("""DELETE FROM teacher_notes WHERE workspace=? AND teacher_id=?
                AND version=? AND day=? AND start=?""", key)
    return {"ok":True}


@router.get("/api/teacher/photo")
def teacher_photo(teacher_id: str | None = None, user=Depends(account)):
    selected = teacher_target(user, teacher_id)
    with db() as cx:
        available_teacher(cx, user["workspace"], selected)
        photo = cx.execute("SELECT image FROM teacher_photos WHERE workspace=? AND teacher_id=?",
                           (user["workspace"], selected)).fetchone()
    if not photo:
        raise HTTPException(404, "Foto profil tidak ditemui.")
    return Response(photo["image"], media_type="image/png")


@router.put("/api/teacher/photo")
def upload_teacher_photo(value: TeacherPhoto, teacher_id: str | None = None, user=Depends(account)):
    selected = teacher_target(user, teacher_id)
    image = sanitized_image(value.image)
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        available_teacher(cx, user["workspace"], selected)
        cx.execute("""INSERT INTO teacher_photos VALUES (?, ?, ?) ON CONFLICT (workspace, teacher_id)
                   DO UPDATE SET image=excluded.image""", (user["workspace"], selected, image))
    return {"ok": True}


@router.delete("/api/teacher/photo")
def delete_teacher_photo(teacher_id: str | None = None, user=Depends(account)):
    selected = teacher_target(user, teacher_id)
    with db() as cx:
        available_teacher(cx, user["workspace"], selected)
        cx.execute("DELETE FROM teacher_photos WHERE workspace=? AND teacher_id=?", (user["workspace"], selected))
    return {"ok": True}


@router.post("/api/teacher/invite")
def invite_teacher(value: TeacherInvite, user=Depends(admin)):
    selected = teacher_target(user, value.teacher_id)
    email = value.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(422, "Masukkan alamat e-mel guru yang sah.")
    token = token_urlsafe(32)
    expiry = int(time()) + 86400
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        available_teacher(cx, user["workspace"], selected)
        used = cx.execute("""SELECT 1 FROM accounts WHERE email=? OR
            (workspace=? AND teacher_id=? AND role='teacher')""", (email, user["workspace"], selected)).fetchone()
        if used:
            raise HTTPException(409, "E-mel atau guru ini sudah mempunyai akaun.")
        cx.execute("""INSERT INTO teacher_invites VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (workspace,teacher_id) DO UPDATE SET
            digest=excluded.digest, email=excluded.email, expiry=excluded.expiry""",
                   (digest(token), user["workspace"], selected, email, expiry))
    return {"token":token, "expiry":expiry}


@router.post("/api/teacher/register")
def register_teacher(value: TeacherRegistration, response: Response):
    email = value.email.strip().lower()
    auth_limit(email)
    token_digest = digest(value.code)
    with db() as cx:
        invite = cx.execute("SELECT 1 FROM teacher_invites WHERE digest=? AND expiry>? AND email=?",
                            (token_digest, time(), email)).fetchone()
    if not invite:
        raise HTTPException(403, "Jemputan tidak sah, tamat tempoh atau mempunyai e-mel yang berbeza.")
    with bounded(auth_gate):
        hashed = password_hash(value.password)
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        invite = cx.execute("DELETE FROM teacher_invites WHERE digest=? AND expiry>? AND email=? RETURNING *",
                            (token_digest, time(), email)).fetchone()
        if not invite:
            raise HTTPException(403, "Jemputan tidak lagi tersedia.")
        available_teacher(cx, invite["workspace"], invite["teacher_id"])
        user_id = uuid4().hex
        try:
            cx.execute("INSERT INTO accounts (id,email,password,workspace,role,teacher_id) VALUES (?, ?, ?, ?, 'teacher', ?)",
                       (user_id, email, hashed, invite["workspace"], invite["teacher_id"]))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "E-mel atau guru ini sudah mempunyai akaun.")
        session(cx, user_id, response)
    return {"ok": True}


@router.post("/api/teacher/share")
def share_teacher(value: TeacherTarget, user=Depends(account)):
    selected = teacher_target(user, value.teacher_id)
    token = token_urlsafe(32)
    expiry = int(time()) + 30 * 86400
    with db() as cx:
        cx.execute("BEGIN IMMEDIATE")
        if not teacher_schedule(cx, user["workspace"], selected, shared=True)["lessons"]:
            raise HTTPException(422, "Terbitkan jadual dengan waktu mengajar guru ini terlebih dahulu.")
        cx.execute("""INSERT INTO teacher_shares VALUES (?, ?, ?, ?) ON CONFLICT (workspace,teacher_id)
                   DO UPDATE SET digest=excluded.digest, expiry=excluded.expiry""",
                   (digest(token), user["workspace"], selected, expiry))
    return {"token":token, "expiry":expiry}


@router.delete("/api/teacher/share")
def revoke_teacher_share(teacher_id: str | None = None, user=Depends(account)):
    selected = teacher_target(user, teacher_id)
    with db() as cx:
        available_teacher(cx, user["workspace"], selected)
        cx.execute("DELETE FROM teacher_shares WHERE workspace=? AND teacher_id=?", (user["workspace"], selected))
    return {"ok": True}


@router.get("/api/shared")
def public_teacher_share(x_jadual_share: str = Header(default="")):
    error = HTTPException(404, "Pautan jadual tidak sah, tamat tempoh atau sudah dibatalkan.")
    if len(x_jadual_share) != 43:
        raise error
    with db() as cx:
        cx.execute("BEGIN")
        link = cx.execute("SELECT * FROM teacher_shares WHERE digest=? AND expiry>?",
                          (digest(x_jadual_share), time())).fetchone()
        if not link:
            raise error
        result = teacher_schedule(cx, link["workspace"], link["teacher_id"], shared=True)
        if not result["lessons"]:
            raise error
        return result


@router.get("/api/health")
def health():
    with db() as cx:
        cx.execute("SELECT id FROM workspaces LIMIT 1").fetchone()
    return {"status": "ok", "version": VERSION, "database": "ready"}


@router.get("/", include_in_schema=False)
def home():
    return FileResponse(ROOT / "static" / "index.html")


@router.get("/kongsi/", include_in_schema=False)
def share_page():
    markup = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(markup.replace('="./', '="../'))


@router.get("/{asset}", include_in_schema=False)
def static(asset: str):
    if asset not in {"app.js", "scan.js", "personal-schedule.js", "style.css", "manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png",
                     "noto.ttf", "noto-bold.ttf", "demo-hana.webp", "demo-zaki.webp", "demo-aina.webp", "demo-haris.webp"}:
        raise HTTPException(404)
    return FileResponse(ROOT / "static" / asset)


app.include_router(router)


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["invite"]:
        print(issue_invite())
    elif sys.argv[1:] == ["openapi"]:
        print(json.dumps(app.openapi(), ensure_ascii=True, indent=2))
    else:
        raise SystemExit("Usage: python app.py invite|openapi")
