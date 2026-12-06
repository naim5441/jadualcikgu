import base64
import csv
from dataclasses import dataclass
from io import BytesIO, StringIO
from itertools import groupby
import os
import re
from statistics import median
import subprocess
from unicodedata import bidirectional

from fastapi import HTTPException
from PIL import Image, ImageOps

from schedule import DAYS
from setup_guide import normalized, present


MAX_IMAGE_BYTES = 1_000_000
MAX_ROWS = 100
TIME = re.compile(r"\b(?:[01]?\d|2[0-3])[:.][0-5]\d\b")
CONTACT = re.compile(r"@|\b(?:0\d[\d -]{7,}|\d{6}-\d{2}-\d{4})\b")
NUMBERING = re.compile(r"^\s*\d{1,3}\s*[.)|:-]?\s+")
ALIASES = {"BM":"Bahasa Melayu","BI":"Bahasa Inggeris","MT":"Matematik","SN":"Sains","SEJ":"Sejarah",
           "PJK":"Pendidikan Jasmani","PSV":"Pendidikan Seni Visual","PI":"Pendidikan Islam"}
COMMON_SUBJECTS = {*ALIASES.values(),"Al-Quran","Jawi","Akidah","Ibadah","Sirah","Adab","Bahasa Arab",
                   "Bahasa Cina","Bahasa Tamil","Pendidikan Moral","Pendidikan Muzik","Geografi","Reka Bentuk dan Teknologi"}
WEEKDAYS = {day.casefold() for day in DAYS} | set("monday tuesday wednesday thursday friday saturday sunday".split())
UNIT = re.compile(r"\b(minit|jam|waktu)\s*(?:per|/|setiap)?\s*(seminggu|minggu(?:an)?|setahun|tahun(?:an)?)\b")


@dataclass(frozen=True)
class Word:
    text: str
    x: int
    y: int
    width: int
    height: int

    @property
    def midpoint(self):
        return self.y + self.height / 2


def read_words(encoded, kind, script, *, alternate=False):
    try:
        raw = base64.b64decode(encoded,validate=True)
        if not raw or len(raw) > MAX_IMAGE_BYTES:
            raise ValueError
        with Image.open(BytesIO(raw),formats=["PNG","JPEG","WEBP"]) as photo:
            if photo.width * photo.height > 4_000_000:
                raise ValueError
            gray = ImageOps.autocontrast(ImageOps.exif_transpose(photo).convert("L"))
            buffer = BytesIO()
            gray.save(buffer,format="PNG")
    except (ValueError,OSError,Image.DecompressionBombError):
        raise HTTPException(422,"Guna gambar PNG, JPG atau WebP yang sah. Pilih gambar lain dan cuba semula.")
    try:
        settings = "3" if alternate else "6" if kind == "teachers" else "11"
        languages = "msa+eng" if script == "rumi" else "msa+eng+ara"
        result = subprocess.run(["tesseract","stdin","stdout","-l",languages,"--psm",settings,"tsv"],
                                input=buffer.getvalue(),capture_output=True,timeout=18,check=True,
                                env={**os.environ,"OMP_THREAD_LIMIT":"1"})
    except subprocess.TimeoutExpired:
        raise HTTPException(504,"Imbasan mengambil masa terlalu lama. Cuba gambar yang difokus pada jadual atau senarai.")
    except (OSError,subprocess.CalledProcessError):
        raise HTTPException(503,"Imbasan gambar tidak tersedia buat masa ini. Cuba lagi sebentar.")
    words = []
    for record in csv.DictReader(StringIO(result.stdout.decode("utf-8",errors="replace")),delimiter="\t",quoting=csv.QUOTE_NONE):
        if record.get("level") == "5" and record.get("text","").strip():
            words.append(Word(record["text"].strip(),*(int(record[key]) for key in ("left","top","width","height"))))
    return words[:3500]


def visual_lines(words):
    bands = []
    for word in sorted(words,key=lambda item:(item.midpoint,item.x)):
        if bands and word.midpoint - bands[-1][0].midpoint <= max(6,min(word.height,bands[-1][0].height) * .65):
            bands[-1].append(word)
        else:
            bands.append([word])
    return [sorted(band,key=lambda word:word.x) for band in bands]


def word_columns(words):
    out = []
    prior = None
    for word in words:
        if prior is None or word.x - prior.x - prior.width > max(24,prior.height * 1.5):
            out.append([])
        out[-1].append(word)
        prior = word
    return out


def column_text(words):
    def right_to_left(word):
        return any(bidirectional(char) in {"R","AL"} for char in word.text)

    return " ".join(word.text for rtl,run in groupby(words,key=right_to_left)
                    for word in (reversed(list(run)) if rtl else run)).strip(" |:")


def catalogue(values):
    return sorted(values,key=lambda value:-len(value))


def named(text, values):
    key = normalized(text)
    return next((name for name in values if present(name,key)),"")


def teacher_rows(lines, known):
    rows = []
    for raw in lines:
        text = NUMBERING.sub("",raw).strip(" •-:|")
        if not text or re.match(r"^(?:senarai|nama |bil\b|sekolah|tahun |jadual|guru kelas\b|disediakan|jumlah)",text,re.I):
            continue
        name = named(text,known)
        if not name:
            name = re.split(r"\s{2,}|\s*\|\s*|\s+\d",text,maxsplit=1)[0].strip(" -,")
        if not CONTACT.search(name) and len(name) <= 100 and len(name.split()) >= 2 and not any(char.isdigit() for char in name):
            rows.append({"name":name,"snippet":raw[:180]})
    unique = {}
    for row in rows:
        unique.setdefault(normalized(row["name"]),row)
    return list(unique.values())


def get_unit(text):
    units = {quantity + ("/minggu" if "minggu" in cadence else "/tahun")
             for quantity,cadence in UNIT.findall(normalized(text))}
    return next(iter(units)) if len(units) == 1 else ""


def syllabus_rows(lines, known):
    rows = []
    header_unit = ""
    for raw in lines:
        text = NUMBERING.sub("",raw).strip(" •-:|")
        if not text:
            continue
        if re.match(r"^(?:senarai|mata pelajaran|subjek\s*(?:[|:]|$)|bil\b|peruntukan|waktu|minit|jam)",text,re.I):
            if UNIT.search(normalized(text)):
                header_unit = get_unit(text)
            continue
        if re.match(r"^(?:sekolah|kurikulum|silibus|sukatan|tahun|tingkatan|jumlah|nota)\b",text,re.I):
            continue
        parts = re.split(r"\s{2,}|\s*\|\s*",text)
        amount_match = re.search(r"(?:[|:–—-]\s*|\s)(\d{1,5})\s*(?=(?:\|\s*)?(?:minit|jam|waktu)\b|$)",text,re.I)
        subject = named(text,known) or (text[:amount_match.start()] if amount_match else parts[0]).strip(" |:-–—")
        if not subject or len(subject) > 100 or CONTACT.search(subject) or not any(ch.isalpha() for ch in subject):
            continue
        unit = get_unit(text) or header_unit
        numeric_columns = sum(bool(re.match(r"^\d+\b",part)) for part in parts)
        amount = int(amount_match.group(1)) if amount_match and unit and numeric_columns <= 1 else None
        rows.append({"subject":subject,"amount":amount if amount and amount <= 10000 else None,
                     "unit":unit if amount and amount <= 10000 else "","snippet":raw[:180]})
    return rows


def lesson_subject(text, subjects):
    subject = named(text,subjects)
    if subject:
        return subject
    words = [word.strip("|:.,;()[]").upper() for word in text.split()]
    return next((ALIASES[word] for word in words if word in ALIASES),"")


def table_allocations(lines, subjects, teachers):
    result = []
    for raw in lines:
        text = NUMBERING.sub("",raw)
        parts = [part.strip() for part in re.split(r"\s{2,}|\s*\|\s*",text) if part.strip()]
        if len(parts) not in (3,4) or not re.fullmatch(r"\d{1,2}(?:\s+waktu)?",parts[2],re.I):
            continue
        subject, teacher = parts[:2]
        count = int(parts[2].split()[0])
        if not 1 <= count <= 50 or CONTACT.search(teacher) or not subject or not teacher:
            continue
        result.append({"subject":lesson_subject(subject,subjects) or subject,"teacher":named(teacher,teachers) or teacher,
                       "count":count,"room":parts[3] if len(parts) == 4 else "","snippet":raw[:180]})
    return result


def is_weekday(word):
    return normalized(word.text.strip(" |:.")) in WEEKDAYS


def grid_sections(bands):
    day_rows = []
    for index, band in enumerate(bands):
        days = [word for word in band if is_weekday(word)]
        if len(days) >= 2:
            return days,bands[index+1:],lambda line: any(TIME.search(word.text) for word in line)
        if is_weekday(band[0]):
            day_rows.append(index)
    if len(day_rows) >= 2:
        for band in reversed(bands[:day_rows[0]]):
            # A time range can occupy several words within the same period heading.
            hours = [part[0] for part in word_columns(band) if TIME.search(" ".join(word.text for word in part))]
            if len(hours) >= 2:
                return hours,bands[day_rows[0]:],lambda line: is_weekday(line[0])
    return [],[],None


def grid_allocations(bands, subjects, teachers, rooms):
    headers,data,is_marker = grid_sections(bands)
    if not headers:
        return []
    centers = [word.x + word.width / 2 for word in headers]
    spacing = median(right-left for left,right in zip(centers,centers[1:]))
    if spacing < 35:
        return []
    edges = [centers[0]-spacing*.52, *((a+b)/2 for a,b in zip(centers,centers[1:])), centers[-1]+spacing*.65]
    markers = [i for i,line in enumerate(data) if is_marker(line)]
    merged = {}
    for start,end in zip(markers,markers[1:]+[len(data)]):
        for left,right in zip(edges,edges[1:]):
            text = " ".join(word.text for line in data[start:end] for word in line if left <= word.x+word.width/2 < right)
            subject = lesson_subject(text,subjects)
            if not subject:
                continue
            teacher = named(text,teachers)
            room = named(text,rooms)
            key = (subject,teacher,room)
            if key in merged:
                merged[key]["count"] += 1
            else:
                merged[key] = {"subject":subject,"teacher":teacher,"room":room,"count":1,"snippet":text[:180]}
    return list(merged.values())


def preview(words, kind, data):
    bands = visual_lines(words)
    lines = ["  ".join(column_text(part) for part in word_columns(band)) for band in bands]
    teachers = catalogue([teacher.name for teacher in data.teachers])
    subjects = catalogue(dict.fromkeys([*data.subjects,*sorted(COMMON_SUBJECTS)]))
    if kind == "teachers":
        rows = teacher_rows(lines,teachers)
    elif kind == "curriculum":
        rows = syllabus_rows(lines,subjects)
    else:
        rows = grid_allocations(bands,subjects,teachers,catalogue(data.rooms))
        if not rows:
            rows = table_allocations(lines,subjects,teachers)
    return {"rows":rows[:MAX_ROWS],"truncated":len(rows)>MAX_ROWS,
            "text":"\n".join(lines)[:12000]}
