from io import BytesIO
from pathlib import Path

from reportlab.lib.colors import Color, HexColor, white
from reportlab.lib.pagesizes import A3, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

ASSETS = Path(__file__).parent / "static"
REGULAR, BOLD = "Noto", "NotoBold"
TEMPLATES = {
    "hijau": ("Klasik Sekolah", "#eff5ee", "#dbeadf"),
    "garis": ("Studio Minimal", "#ffffff", "#ecf0f4"),
    "senja": ("Senja Tropika", "#fff6e9", "#f5dfdd"),
}


def fit(canvas, text, x, y, width, size, color, font=REGULAR):
    while size > 6 and pdfmetrics.stringWidth(text, font, size) > width:
        size -= 0.5
    if pdfmetrics.stringWidth(text, font, size) > width:
        while text and pdfmetrics.stringWidth(text + "…", font, size) > width:
            text = text[:-1]
        text += "…"
    canvas.setFillColor(color)
    canvas.setFont(font, size)
    canvas.drawString(x, y, text)


def render_pdf(data, lessons, name, style, logo):
    from schedule import DAYS, clock, minutes

    for font, file in ((REGULAR, "noto.ttf"), (BOLD, "noto-bold.ttf")):
        if font not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(font, str(ASSETS / file)))

    group = next(group for group in data.groups if group.name == name)
    days = sorted(data.days, key=lambda d: d.day)
    title, background, light = TEMPLATES[style]
    background, light = HexColor(background), HexColor(light)
    accent, ink = HexColor(data.color), HexColor("#172b28")
    muted = HexColor("#42554f")
    ink_on_accent = white if 0.2126 * accent.red + 0.7152 * accent.green + 0.0722 * accent.blue < 0.52 else ink
    if style == "senja":
        accent, ink_on_accent = HexColor("#713f51"), white
    out = BytesIO()
    canvas = Canvas(out, pagesize=landscape(A3), pageCompression=1)
    width, height = landscape(A3)
    canvas.setTitle(f"Jadual Waktu {name} - {data.school}")
    canvas.setFillColor(background)
    canvas.rect(0, 0, width, height, fill=1, stroke=0)
    margin = 44
    text_x = margin + (87 if logo else 20)
    top = height - 40
    if style == "hijau":
        canvas.setFillColor(accent)
        canvas.roundRect(margin, top - 112, width - 2 * margin, 112, 16, fill=1, stroke=0)
        main, subtitle = ink_on_accent, ink_on_accent
    elif style == "garis":
        canvas.setStrokeColor(accent)
        canvas.setLineWidth(2)
        canvas.line(margin, top - 110, width - margin, top - 110)
        main, subtitle = ink, muted
    else:
        canvas.setFillColor(light)
        canvas.roundRect(margin, top - 112, width - 2 * margin, 112, 55, fill=1, stroke=0)
        main, subtitle = accent, ink
    if logo:
        canvas.setFillColor(white)
        canvas.roundRect(margin + 13, top - 85, 59, 59, 10, fill=1, stroke=0)
        canvas.drawImage(ImageReader(BytesIO(logo)), margin + 19, top - 79, 47, 47,
                         preserveAspectRatio=True, anchor="c", mask="auto")
    fit(canvas, f"{data.school.upper()}   /   {data.year}", text_x, top - 33, width - text_x - 245, 12, subtitle, BOLD)
    fit(canvas, f"Jadual Waktu Kelas {name}", text_x, top - 81, width - text_x - 245, 36, main, BOLD)
    fit(canvas, title, width - margin - 153, top - 63, 130, 13, subtitle, BOLD)

    group_lessons = {}
    for entry in lessons:
        item = data.assignments[entry["assignment"]]
        if item.group == name:
            group_lessons[(entry["day"], entry["start"])] = item
    gap = 9
    col = (width - 2 * margin - gap * (len(days) - 1)) / len(days)
    max_rows = max(len(data.periods(d.day)) + (d.break_start < d.break_end) for d in days)
    grid_top, grid_floor = top - 130, 108
    row_height = min(66, (grid_top - grid_floor - 31) / max_rows)
    for index, day in enumerate(days):
        x = margin + index * (col + gap)
        canvas.setFillColor(accent if style != "garis" else ink)
        canvas.roundRect(x, grid_top - 25, col, 25, 5, fill=1, stroke=0)
        fit(canvas, DAYS[day.day], x + 9, grid_top - 17, col - 18, 12,
            ink_on_accent if style != "garis" else white, BOLD)
        starts = [(a, b, False) for a, b in data.periods(day.day)]
        if day.break_start < day.break_end:
            starts.append((minutes(day.break_start), minutes(day.break_end), True))
        for row, (start, end, pause) in enumerate(sorted(starts)):
            bottom = grid_top - 30 - (row + 1) * row_height
            item = group_lessons.get((day.day, start))
            canvas.setFillColor(light if item else white)
            if style == "garis":
                canvas.setStrokeColor(light)
                canvas.roundRect(x, bottom + 2, col, row_height - 3, 2, fill=1, stroke=1)
            else:
                canvas.roundRect(x, bottom + 2, col, row_height - 3, 6, fill=1, stroke=0)
            if row_height < 42:
                label = item.subject if item else ("Rehat" if pause else "·")
                line_y = bottom + (row_height * .63 if item else row_height / 2 - 2)
                fit(canvas, f"{clock(start)}–{clock(end)}  {label}",
                    x + 5, line_y, col - 10, min(8,row_height * .46), ink, BOLD)
                if item:
                    teacher = item.teacher + (f" / {item.room}" if item.room else "")
                    fit(canvas, teacher, x + 5, bottom + row_height * .18, col - 10, min(7,row_height * .43), muted)
                continue
            fit(canvas, f"{clock(start)} - {clock(end)}", x + 8, bottom + row_height - 12, col - 16, 8, muted)
            fit(canvas, item.subject if item else ("Rehat" if pause else "·"),
                x + 8, bottom + row_height - 25, col - 16, 11, ink, BOLD)
            if item:
                fit(canvas, item.teacher + (f" / {item.room}" if item.room else ""),
                    x + 8, bottom + 7, col - 16, 8, muted)

    info = [(k, v) for k, v in [("Guru kelas", group.mentor), ("Ketua kelas", group.leader),
                               ("Penolong", group.assistant), *group.fields.items()] if v]
    canvas.setStrokeColor(Color(0.7, 0.75, 0.72))
    canvas.line(margin, 87, width - margin, 87)
    for index, (label, value) in enumerate(info):
        per_row = 4
        box = (width - 2 * margin) / per_row
        x, y = margin + (index % per_row) * box, 73 - (index // per_row) * 22
        fit(canvas, f"{label.upper()}  /  {value}", x, y, box - 10, 10, ink)
    fit(canvas, "JADUALCIKGU AI", margin, 29, 180, 8, muted, BOLD)
    fit(canvas, "A3  /  LANDSKAP", width - margin - 94, 29, 94, 8, muted, BOLD)
    canvas.showPage()
    canvas.save()
    return out.getvalue()
