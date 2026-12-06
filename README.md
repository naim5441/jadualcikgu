# JadualCikgu AI

JadualCikgu AI is a Bahasa Melayu PWA for configuring a school's teaching allocations, solving weekly timetables and printing branded A3 class schedules. The public demonstration uses fictional data. The live pilot uses invitation-only school workspaces and teacher accounts. Pupils can open a revocable link to read a teacher's latest published timetable and per-lesson notes.

The **Jana jadual dengan AI** workflow searches official Malaysian curriculum sources by programme and grade, then searches for public school data. Administrators can edit and approve individual suggestions, enter remaining data in bulk, review school hours and generate a draft. The solver uses confirmed teaching allocations.

## Screenshots

Mobile views of the school dashboard, teacher timetable and print studio, captured with fictional demo data. [Open the demo](https://erp.fluffyfa.my/jadualcikgu/?demo=1)

<p>
  <img src="docs/screenshots/ringkasan-sekolah.png" width="235" alt="Ringkasan sekolah showing record counts and a class timetable preview">
  <img src="docs/screenshots/jadual-guru.png" width="235" alt="Jadual guru showing the current lesson and day and week controls">
  <img src="docs/screenshots/studio-cetak.png" width="235" alt="Studio cetak showing template selection, class and day filters, and the PDF A3 action">
</p>

## Local setup

Use Python 3.12. From this directory, run:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 8785
```

On PowerShell, activate with `.venv\Scripts\Activate.ps1`. Open [the local app](http://127.0.0.1:8785/jadualcikgu/). Set the variables in [.env.example](.env.example) through your shell or your service manager. The application reads the process environment. Generate a one-time invitation with `python app.py invite` using the same database settings as the server.

Run `python -m unittest discover -s tests -v` for the regression suite. Run `python app.py openapi` to regenerate the [API contract](API.openapi.json). See [architecture](ARCHITECTURE.md), [hosting and recovery](DEPLOYMENT.md), [feature roadmap](ROADMAP.md), [progress](PROGRESS.md) and the [Bahasa Melayu guide](PANDUAN.md).
