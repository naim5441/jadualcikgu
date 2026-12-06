# JadualCikgu AI

JadualCikgu AI helps teachers and school administrators spend less time preparing timetables. The Bahasa Melayu app helps the school research curriculum requirements, plan teaching loads and turn approved allocations into a weekly timetable. Teachers can open their own schedule in **Jadual Saya**, add notes to lessons and share a read-only timetable with pupils.

## How AI helps the school

- **Find school and curriculum information.** In **Jana jadual dengan AI**, administrators can search public school information and look up official Malaysian curriculum sources by programme and grade, including KSSR, KSSM, PPKI and KAFA. They can check the sources and edit individual suggestions before saving them.
- **Review teaching loads.** **Cadangkan agihan dengan AI** uses approved weekly targets and existing teaching records to suggest allocations. The workspace checks the proposed workload against available periods and shows where the administrator needs to supply missing details.
- **Ask planning questions.** Administrators can ask **Pembantu AI** questions such as “How can I balance teaching hours across teachers who cover several classes?”
- **Generate a timetable draft.** The timetable solver uses confirmed allocations and checks for teacher, class and room conflicts. Administrators can review, adjust and publish the draft, then export an A3 class timetable from **Studio cetak**.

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
