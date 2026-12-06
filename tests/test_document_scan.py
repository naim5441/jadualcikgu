from base64 import b64encode
from io import BytesIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

import app
import document_scan
from schedule import Workspace
from setup_guide import review_status


def line(y, *parts):
    words = []
    for x,text in parts:
        for value in text.split():
            width = len(value)*10
            words.append(document_scan.Word(value,x,y,width,20))
            x += width + 8
    return words


class DocumentScanTests(unittest.TestCase):
    def setUp(self):
        self.data = Workspace(school="Sekolah Foto",year=2026,subjects=["Sains","Matematik"],
                              teachers=[{"name":"Cikgu Hana"},{"name":"Cikgu Haris"}])

    def test_teacher_rows_filter_headings_and_keep_existing_spelling(self):
        words = line(10,(35,"SENARAI GURU")) + line(50,(35,"1. Cikgu Hana")) + line(80,(35,"2. Cikgu Amir"))
        words += line(110,(35,"1. CIKGU HANA")) + line(140,(35,"guru@example.invalid"))
        result = document_scan.preview(words,"teachers",self.data)
        self.assertEqual([row["name"] for row in result["rows"]],["Cikgu Hana","Cikgu Amir"])

    def test_curriculum_preserves_annual_units_and_skips_ambiguous_columns(self):
        words = line(10,(30,"Mata pelajaran"),(340,"Jam setahun")) + line(45,(30,"Matematik"),(340,"96"))
        words += line(70,(30,"Mata pelajaran"),(340,"Jam setahun"),(520,"Minit seminggu"))
        words += line(105,(30,"Sains"),(340,"72"),(520,"60"))
        words += line(140,(30,"Mata pelajaran"),(340,"Jam setahun"),(520,"Kod"))
        words += line(175,(30,"Sejarah"),(340,"48"),(520,"10"))
        result = document_scan.preview(words,"curriculum",self.data)
        self.assertEqual([(row["subject"],row["amount"],row["unit"]) for row in result["rows"]],
                         [("Matematik",96,"jam/tahun"),("Sains",None,""),("Sejarah",None,"")])

    def test_grid_counts_repeated_lessons_without_guessing_missing_teacher(self):
        words = line(10,(160,"Isnin"),(400,"Selasa"))
        words += line(50,(5,"07:30"),(130,"Sains"),(372,"Matematik"))
        words += line(75,(130,"Cikgu Hana"),(372,"Cikgu Haris"))
        words += line(115,(5,"08:00"),(130,"Sains"),(372,"Matematik"))
        words += line(138,(130,"Cikgu Hana"))
        result = document_scan.preview(words,"timetable",self.data)
        self.assertEqual([(row["subject"],row["teacher"],row["count"]) for row in result["rows"]],
                         [("Sains","Cikgu Hana",2),("Matematik","Cikgu Haris",1),("Matematik","",1)])

    def test_grid_accepts_weekdays_as_rows(self):
        words = line(10,(180,"07:30"),(410,"08:00"),(640,"08:30"))
        words += line(50,(12,"Isnin"),(166,"Sains"),(400,"Sains"))
        words += line(78,(166,"Cikgu Hana"),(400,"Cikgu Hana"))
        words += line(115,(12,"Selasa"),(166,"Matematik"))
        words += line(143,(166,"Cikgu Haris"))
        result = document_scan.preview(words,"timetable",self.data)
        self.assertEqual([(row["subject"],row["teacher"],row["count"]) for row in result["rows"]],
                         [("Sains","Cikgu Hana",2),("Matematik","Cikgu Haris",1)])

    def test_jawi_text_keeps_words_in_reading_order(self):
        words = line(10,(35,"ڤلاجرن سوكاتن"))
        self.assertEqual(document_scan.preview(words,"curriculum",self.data)["text"],"سوكاتن ڤلاجرن")

    def test_scanned_curriculum_keeps_annual_data_out_of_weekly_minimum(self):
        data = Workspace(school="Sekolah Foto",year=2026,groups=[{"name":"1 Mawar"}],subjects=["Sains"],
                         curriculum=[{"group":"1 Mawar","subject":"Sains","programme":"KSSR","level":"Tahun 1",
                                      "year":2026,"amount":96,"unit":"jam/tahun",
                                      "source":{"kind":"scan","title":"Imbasan dokumen sekolah"}}])
        restored = Workspace.model_validate_json(data.model_dump_json())
        self.assertEqual(restored.curriculum[0].source.kind,"scan")
        self.assertEqual(review_status(restored)["weekly_minima"],[])

    def test_scan_requires_admin_and_does_not_write_workspace(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"qa.sqlite3"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                root = app.PREFIX + "/api/"
                payload = {"kind":"teachers","image":"AQ=="}
                self.assertEqual(client.post(root+"setup/scan",json=payload).status_code,401)
                self.assertEqual(client.post(root+"register",json={"code":app.issue_invite(),"school":"Sekolah Foto",
                    "email":"owner@example.invalid","password":"correct horse battery"}).status_code,200)
                self.assertEqual(client.post(root+"setup/scan",json=payload).status_code,422)
                before = client.get(root+"workspace").json()
                with patch.object(document_scan,"read_words",return_value=line(25,(50,"Cikgu Hana"))) as ocr:
                    result = client.post(root+"setup/scan",json=payload)
                ocr.assert_called_once_with(payload["image"],"teachers","auto")
                self.assertEqual(result.json()["rows"][0]["name"],"Cikgu Hana")
                self.assertEqual(before,client.get(root+"workspace").json())

    def test_ocr_failure_keeps_user_facing_error(self):
        photo = BytesIO()
        Image.new("RGB",(100,100),"white").save(photo,"PNG")
        with patch.object(document_scan.subprocess,"run",side_effect=FileNotFoundError):
            with self.assertRaisesRegex(Exception,"Imbasan gambar tidak tersedia"):
                document_scan.read_words(b64encode(photo.getvalue()).decode(),"teachers","rumi")
