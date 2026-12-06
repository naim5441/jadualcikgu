from base64 import b64encode
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
import curriculum_guide
import printing
import provider
import setup_guide
from printing import render_pdf
from schedule import Workspace, capacity_conflicts, demo_data, solve, validate, weekly_capacity


class SolverTest(unittest.TestCase):
    def test_dense_pdf_preserves_slot_end_teacher_and_room(self):
        data = Workspace(school="Sekolah Padat",groups=[{"name":"1 Mawar"}],teachers=[{"name":"Cikgu Nisa"}],
                         subjects=["Sains"],rooms=["Makmal"],period=20,
                         days=[{"day":0,"start":"07:00","end":"19:00","break_start":"10:00","break_end":"10:20"}],
                         assignments=[{"group":"1 Mawar","teacher":"Cikgu Nisa","subject":"Sains","room":"Makmal","count":1}])
        lessons = [{"assignment":0,"day":0,"start":420,"end":440}]
        with patch.object(printing,"fit",wraps=printing.fit) as draw:
            self.assertTrue(render_pdf(data,lessons,"1 Mawar","hijau",None).startswith(b"%PDF-"))
        labels = [call.args[1] for call in draw.call_args_list]
        self.assertIn("07:00–07:20  Sains",labels)
        self.assertIn("Cikgu Nisa / Makmal",labels)

    def test_weekly_capacity_accounts_for_teacher_days_off_and_breaks(self):
        data = Workspace(school="Sekolah Kapasiti", groups=[{"name":"1 Mawar"}],
                         teachers=[{"name":"Cikgu Nisa","days_off":[1]}], rooms=["Makmal"], subjects=["Sains"],
                         days=[{"day":0,"start":"08:00","end":"10:00","break_start":"08:45","break_end":"09:15"},
                               {"day":1,"start":"08:00","end":"10:00","break_start":"09:00","break_end":"09:00"}],
                         assignments=[{"group":"1 Mawar","teacher":"Cikgu Nisa","subject":"Sains","room":"Makmal","count":7}])
        self.assertEqual(weekly_capacity(data),{"school":6,"teachers":{"Cikgu Nisa":2}})
        self.assertEqual(capacity_conflicts(data),[
            {"kind":"Kelas","name":"1 Mawar","total":7,"available":6,"excess":1},
            {"kind":"Guru","name":"Cikgu Nisa","total":7,"available":2,"excess":5},
            {"kind":"Bilik","name":"Makmal","total":7,"available":6,"excess":1},
        ])
        self.assertEqual(solve(data)["status"],"infeasible")

    def test_demo_compiles_and_pdfs_have_expected_format(self):
        data = demo_data()
        result = solve(data)
        self.assertEqual(result["status"], "ready")
        self.assertEqual(len(result["lessons"]), 48)
        validate(data, result["lessons"])
        for theme in ("hijau", "garis", "senja"):
            pdf = render_pdf(data, result["lessons"], data.groups[0].name, theme, None)
            self.assertTrue(pdf.startswith(b"%PDF-"))
            self.assertIn(b"1190.551 841.8898", pdf)

    def test_infeasible_input_identifies_teacher_shortage(self):
        data = demo_data()
        data.teachers[0].days_off = [0,1,2,3,4]
        result = solve(data)
        self.assertEqual(result["status"], "infeasible")
        self.assertTrue(any("Cikgu Hana" in reason for reason in result["reasons"]))

    def test_validation_rejects_double_booking_room(self):
        data = demo_data()
        data.assignments[9].teacher = "Cikgu Zaki"
        result = solve(data)["lessons"]
        first = next(lesson for lesson in result if lesson["assignment"] == 3)
        second = next(lesson for lesson in result if lesson["assignment"] == 9)
        copy = {**second, **{field:first[field] for field in ("day","start","end")}}
        with self.assertRaisesRegex(ValueError, "Bilik Makmal Sains bertindih"):
            validate(data, [first, copy])

    def test_one_teacher_can_teach_different_levels_without_overlaps(self):
        data = Workspace(school="Sekolah Ujian Merentas Tahap", groups=[{"name":"Tahun 1 Alfa"},{"name":"Tahun 4 Beta"}],
                         teachers=[{"name":"Cikgu Aisyah"}], subjects=["Matematik","Sains"],
                         assignments=[{"group":"Tahun 1 Alfa","teacher":"Cikgu Aisyah","subject":"Matematik","count":4},
                                      {"group":"Tahun 4 Beta","teacher":"Cikgu Aisyah","subject":"Sains","count":3}])
        result = solve(data)
        self.assertEqual(result["status"],"ready")
        self.assertEqual(len(result["lessons"]),7)
        self.assertEqual(len({(slot["day"],slot["start"]) for slot in result["lessons"]}),7)
        first = next(slot for slot in result["lessons"] if slot["assignment"] == 0)
        second = {"assignment":1, **{field:first[field] for field in ("day","start","end")}}
        with self.assertRaisesRegex(ValueError, "Guru Cikgu Aisyah bertindih"):
            validate(data,[first,second])


class WorkflowTest(unittest.TestCase):
    def test_allocation_advice_uses_focused_anonymous_capacity_figures(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                base = app.PREFIX + "/api/"
                admin = {"code":app.issue_invite(),"school":"Sekolah Kapasiti Rahsia","email":"capacity@example.test",
                         "password":"a long sample password"}
                draft = {"revision":0,"assignments":[{"group":"Kelas Ujian","teacher":"Cikgu Ujian","room":"Makmal Ujian",
                         "subject":"Subjek Ujian","count":38}],"focus":[["Guru","Cikgu Ujian"]]}
                self.assertEqual(client.post(base+"allocations/advice",json=draft).status_code,401)
                self.assertEqual(client.post(base+"register",json=admin).status_code,200)
                data = Workspace(school=admin["school"],teachers=[{"name":"Cikgu Ujian","days_off":[0,1,2,3]}]).model_dump(mode="json")
                self.assertEqual(client.put(base+"workspace",json={"revision":0,"data":data}).status_code,200)
                with patch.object(provider,"ask",return_value={"answer":"Semak hari guru tidak tersedia."}) as ask:
                    self.assertEqual(client.post(base+"allocations/advice",json=draft).status_code,409)
                    draft["revision"] = 1
                    self.assertEqual(client.post(base+"allocations/advice",json=draft).status_code,200)
                    prompt = ask.call_args.args[0]
                    self.assertIn('"kind": "Guru", "total": 38, "available": 10, "excess": 28',prompt)
                    self.assertNotIn("Ujian",prompt)
                    self.assertNotIn("Rahsia",prompt)
                    self.assertNotIn('"kind": "Kelas"',prompt)
                    draft["assignments"][0]["count"] = 2
                    self.assertEqual(client.post(base+"allocations/advice",json=draft).status_code,200)
                    self.assertEqual(ask.call_count,1)
                self.assertEqual(client.get(base+"workspace").json()["data"]["assignments"],[])

    def test_class_teacher_tracks_roster_renames_and_removals(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                base = app.PREFIX + "/api/"
                admin = {"code":app.issue_invite(),"school":"Sekolah Ujian Guru Kelas","email":"mentor@example.test",
                         "password":"a long sample password"}
                self.assertEqual(client.post(base+"register",json=admin).status_code,200)
                data = Workspace(school=admin["school"],teachers=[{"name":"Cikgu Siti"}],
                                 groups=[{"name":"1 Mawar","mentor":"Cikgu Siti"},
                                         {"name":"1 Melati","mentor":"Cikgu Lama"}]).model_dump(mode="json")
                self.assertEqual(client.put(base+"workspace",json={"revision":0,"data":data}).status_code,200)
                data["teachers"][0]["name"] = "Cikgu Siti Aisyah"
                self.assertEqual(client.put(base+"workspace",json={"revision":1,"data":data}).status_code,200)
                latest = client.get(base+"workspace").json()
                self.assertEqual([group["mentor"] for group in latest["data"]["groups"]],["Cikgu Siti Aisyah","Cikgu Lama"])
                latest["data"]["teachers"].clear()
                self.assertEqual(client.put(base+"workspace",json={"revision":latest["revision"],"data":latest["data"]}).status_code,200)
                groups = client.get(base+"workspace").json()["data"]["groups"]
                self.assertEqual([group["mentor"] for group in groups],["","Cikgu Lama"])

    def test_two_tenants_and_publication(self):
        origin = {"origin":app.ORIGIN}
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers=origin) as client:
                base = app.PREFIX + "/api/"
                self.assertEqual(client.get(base+"workspace").status_code,401)
                first = {"code":app.issue_invite(),"school":"Sekolah Ujian A","email":"a@example.com","password":"a long sample password"}
                self.assertEqual(client.post(base+"register",json=first).status_code,200)
                self.assertEqual(client.post(base+"register",json=first).status_code,403)
                data = demo_data().model_dump()
                self.assertEqual(client.put(base+"workspace",json={"revision":0,"data":data}).status_code,200)
                self.assertEqual(client.put(base+"workspace",json={"revision":0,"data":data}).status_code,409)
                generated = client.post(base+"generate",json={"revision":1})
                self.assertEqual(generated.json()["status"],"ready")
                changed = generated.json()["lessons"][:]
                changed.pop()
                self.assertEqual(client.put(base+"draft",json={"revision":2,"lessons":changed}).status_code,422)
                self.assertEqual(client.post(base+"publish",json={"revision":2}).json(),{"number":1})
                data["groups"][0]["name"] = "Kelas Semasa"
                for allocation in data["assignments"]:
                    if allocation["group"] == "1 Ibnu Sina":
                        allocation["group"] = "Kelas Semasa"
                self.assertEqual(client.put(base+"workspace",json={"revision":3,"data":data}).status_code,200)
                self.assertEqual(client.get(base+"timetable/versions/1").json()["groups"],["1 Ibnu Sina","1 Al-Khawarizmi"])
                pdf = client.get(base+"timetable.pdf",params={"group":"1 Ibnu Sina","version":1})
                self.assertEqual(pdf.headers["content-type"],"application/pdf")
                self.assertEqual(client.get(base+"timetable.pdf",params={"group":"Kelas Semasa","version":1}).status_code,404)
                self.assertEqual(client.post(base+"logout",json={}).status_code,200)
                second = {**first,"code":app.issue_invite(),"school":"Sekolah Ujian B","email":"b@example.com"}
                self.assertEqual(client.post(base+"register",json=second).status_code,200)
                workspace = client.get(base+"workspace").json()
                self.assertEqual(workspace["data"]["school"],"Sekolah Ujian B")
                self.assertEqual(workspace["versions"],[])
                self.assertEqual(client.get(base+"timetable/versions/1").status_code,404)
                self.assertEqual(client.get(base+"timetable.pdf",params={"group":"1 Ibnu Sina","version":1}).status_code,404)
                self.assertEqual(client.post(base+"generate",json={"revision":0},headers={"origin":"https://example.org"}).status_code,403)
                self.assertEqual(client.post(base+"logout",json={}).status_code,200)
                self.assertEqual(client.post(base+"login",json=first).status_code,200)

    def test_provider_returns_links_and_never_executes_them(self):
        results = {"results": [{"url":"https://example.org","title":"<table><tr><td>Source","snippet":"<b>Test</b> evidence"},
                              {"url":"javascript:alert(1)","title":"Invalid"}]}
        with patch.object(provider,"call",return_value=results) as call:
            self.assertEqual(provider.search("Sekolah","Selangor")["sources"],[
                {"url":"https://example.org","title":"Sumber carian (example.org)","description":"Test evidence","domain":"example.org"}])
            self.assertEqual(call.call_args.args[0],"/v1/tools/search")

    def test_missing_key_fails_explicitly(self):
        with patch.object(provider,"key",return_value=""):
            with self.assertRaisesRegex(Exception,"AI belum dikonfigurasi"):
                provider.ask("Berapa waktu diperlukan?")

    def test_guided_discovery_only_accepts_supported_findings(self):
        page = {"url":"https://school.example.test/profil","title":"Profil SK Contoh","domain":"school.example.test",
                "description":"Direktori SK Contoh.", "evidence":"SK Contoh, Putrajaya. Guru kelas: Cikgu Nisa. "
                "1 A: Cikgu Nisa mengajar Matematik, 4 waktu seminggu."}
        allocation = {"group":"1 A","teacher":"Cikgu Nisa","subject":"Matematik","count":4}
        quote = "1 A: Cikgu Nisa mengajar Matematik, 4 waktu seminggu."
        records = [
            {"kind":"school","name":"SK Contoh","source":1,"quote":"Profil SK Contoh"},
            {"kind":"teachers","name":"Cikgu Nisa","source":1,"quote":"Guru kelas: Cikgu Nisa."},
            {"kind":"groups","name":"2 B","source":1,"quote":"Kelas 2 B wujud."},
            {"kind":"teachers","name":"Cikgu Ilham","source":1,"quote":"Guru kelas: Cikgu Nisa."},
            {"kind":"assignments","allocation":{**allocation,"count":5},"source":1,"quote":quote},
            {"kind":"assignments","allocation":allocation,"source":1,"quote":quote},
            {"kind":"rooms","name":"Dewan","source":2,"quote":"Kelas menggunakan Dewan."},
        ]
        completion = {"choices":[{"message":{"content":json.dumps({"records":records})}}]}
        with patch.object(provider,"search_sources",return_value=[page]), patch.object(provider,"call",return_value=completion):
            result = setup_guide.discover("SK Contoh","Putrajaya")
        self.assertEqual([item["kind"] for item in result["findings"]],["school","teachers","assignments"])
        self.assertNotIn("evidence",result["sources"][0])

    def test_teacher_directory_search_accepts_sourced_names_and_omits_contacts(self):
        school = {"url":"https://skcontoh.example.test/guru","domain":"skcontoh.example.test",
                  "title":"Direktori Guru Sekolah Kebangsaan Contoh",
                  "evidence":"Guru: Cikgu Nisa\nGuru: Cikgu Raju\nCikgu Lee: lee@example.test"}
        other = {**school,"url":"https://lain.example.test/guru","title":"Senarai Guru SK Lain"}
        contacts = {**school,"url":"https://www.signalhire.com/companies/school","domain":"www.signalhire.com"}
        rows = [
            {"kind":"teachers","name":"Cikgu Nisa","source":1,"quote":"Guru: Cikgu Nisa"},
            {"kind":"teachers","name":"cikgu nisa","source":1,"quote":"Guru: Cikgu Nisa"},
            {"kind":"teachers","name":"Cikgu Raju","source":1,"quote":"Guru: Cikgu Raju"},
            {"kind":"teachers","name":"Cikgu Lee","source":1,"quote":"Cikgu Lee: lee@example.test"},
            {"kind":"teachers","name":"Cikgu Amin","source":1,"quote":"Guru: Cikgu Amin"},
            {"kind":"school","name":"Sekolah Kebangsaan Contoh","source":1,"quote":"Direktori Guru Sekolah Kebangsaan Contoh"},
        ]
        completion = {"choices":[{"message":{"content":json.dumps({"records":rows})}}]}
        with (patch.object(provider,"search_sources",return_value=[other,contacts,school]) as search,
              patch.object(provider,"call",return_value=completion) as complete):
            result = setup_guide.discover("SK Contoh","Putrajaya",teachers_only=True)
        self.assertEqual([item["name"] for item in result["findings"]],["Cikgu Nisa","Cikgu Raju"])
        self.assertEqual([item["url"] for item in result["sources"]],[school["url"]])
        self.assertTrue(all("guru" in call.args[0] or "teaching staff" in call.args[0] for call in search.call_args_list))
        self.assertEqual(complete.call_count,1)
        self.assertTrue(setup_guide.staff_source("Cahaya Ilmu School", {
            "domain":"www.cahaya-ilmu.edu.my", "title":"Primary staff", "evidence":"Class teacher: Cikgu Nur",
        }))

    def test_guided_generation_requires_confirmation_and_explicit_partial_mode(self):
        origin = {"origin":app.ORIGIN}
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers=origin) as client:
                base = app.PREFIX + "/api/"
                admin = {"code":app.issue_invite(),"school":"Sekolah Panduan","email":"setup@example.test",
                         "password":"a separate guided password"}
                self.assertEqual(client.post(base+"register",json=admin).status_code,200)
                with patch.object(setup_guide,"discover",return_value={"findings":[{},{}]}) as discover:
                    self.assertEqual(client.post(base+"setup/discover",json={"school":"Sekolah Baru"}).status_code,200)
                    self.assertEqual(client.post(base+"setup/discover",json={"school":"Sekolah Baru","teachers_only":True}).status_code,200)
                    discover.assert_called_with("Sekolah Baru","",teachers_only=True)
                current = client.get(base+"workspace").json()
                self.assertEqual(current["data"]["school"],"Sekolah Panduan")
                self.assertEqual(current["revision"],0)
                self.assertEqual(client.post(base+"setup/generate",json={"revision":0}).status_code,422)
                empty = client.post(base+"setup/generate",json={"revision":0,"confirmed":True}).json()
                self.assertEqual(empty["status"],"incomplete")
                empty_early = client.post(base+"setup/generate",json={"revision":0,"confirmed":True,"allow_partial":True}).json()
                self.assertEqual(empty_early["status"],"empty")
                self.assertEqual(client.get(base+"workspace").json()["revision"],0)
                data = demo_data().model_dump()
                assignments = data["assignments"]
                data["assignments"] = assignments[:6]
                self.assertEqual(client.put(base+"workspace",json={"revision":0,"data":data}).status_code,200)
                self.assertFalse(client.get(base+"workspace").json()["setup"]["ready"])
                partial = client.post(base+"setup/generate",json={"revision":1,"confirmed":True}).json()
                self.assertEqual(partial["status"],"incomplete")
                self.assertTrue(any("1 Al-Khawarizmi" in reason for reason in partial["reasons"]))
                self.assertEqual(client.get(base+"workspace").json()["setup"]["unassigned_classes"],["1 Al-Khawarizmi"])
                self.assertEqual(client.post(base+"setup/generate",json={"revision":1,"allow_partial":True}).status_code,422)
                early = client.post(base+"setup/generate",json={"revision":1,"confirmed":True,"allow_partial":True}).json()
                self.assertEqual(early["status"],"ready")
                self.assertEqual(len(early["lessons"]),sum(item["count"] for item in assignments[:6]))
                self.assertEqual(client.get(base+"workspace").json()["versions"],[])
                data["assignments"] = assignments
                self.assertEqual(client.put(base+"workspace",json={"revision":2,"data":data}).status_code,200)
                self.assertTrue(client.get(base+"workspace").json()["setup"]["ready"])
                self.assertEqual(client.post(base+"setup/generate",json={"revision":2,"confirmed":True}).status_code,409)
                done = client.post(base+"setup/generate",json={"revision":3,"confirmed":True}).json()
                self.assertEqual(done["status"],"ready")
                self.assertEqual(len(done["lessons"]),48)
                self.assertEqual(client.get(base+"workspace").json()["versions"],[])

    def test_curriculum_search_requires_official_domain_and_checks_units(self):
        official = {"url":"https://simpeni.islam.gov.my/example","title":"Sukatan KAFA","domain":"simpeni.islam.gov.my",
                    "description":"","evidence":"Tahun 1. Peruntukan minit seminggu. Ibadah – 60. Adab – 30. Akidah – 20."}
        unofficial = {**official,"url":"https://islam.gov.my.example.test/example","domain":"islam.gov.my.example.test"}
        items = [
            {"subject":"Ibadah","quote":"Ibadah – 60","amount":60,"unit":"minit/minggu","unit_quote":"Peruntukan minit seminggu","source":1},
            {"subject":"Adab","quote":"Adab – 30.","amount":30,"unit":"jam/tahun","unit_quote":"Peruntukan minit seminggu","source":1},
            {"subject":"Akidah","quote":"Adab – 30. Akidah – 20.","amount":30,"unit":"minit/minggu","unit_quote":"Peruntukan minit seminggu","source":1},
            {"subject":"Sejarah","quote":"Sejarah – 50","amount":50,"unit":"minit/minggu","source":1},
        ]
        completion = {"choices":[{"message":{"content":json.dumps({"subjects":items})}}]}
        with patch.object(provider,"search_sources",return_value=[unofficial,official]), patch.object(provider,"call",return_value=completion):
            result = curriculum_guide.lookup("kafa","Tahun 1",2026,"Selangor","")
        self.assertTrue(all(not page["domain"].endswith(".test") for page in result["sources"]))
        self.assertEqual([(item["subject"],item["amount"],item["unit"]) for item in result["findings"]],
                         [("Ibadah",60,"minit/minggu"),("Adab",None,None),("Akidah",None,None)])
        self.assertNotIn("evidence",result["sources"][0])

    def test_curriculum_uses_readable_link_titles_without_changing_evidence(self):
        sources = [
            {"url":curriculum_guide.KAFA_RULES_PDF + "#95#99#95", "domain":"simpeni.islam.gov.my",
             "title":r"\begin{array}{l} RM800.00 \quad X \quad \text{Jumlah}", "evidence":"(a) Al-Quran;"},
            {"url":"https://www.islam.gov.my/example.pdf", "domain":"www.islam.gov.my",
             "title":"&lt;table&gt;&lt;tr&gt;&lt;td&gt;Akidah", "evidence":"(b) Akidah;"},
            {"url":"https://jais.gov.my/example", "domain":"jais.gov.my",
             "title":"Panduan Kurikulum &amp; Jadual", "evidence":""},
        ]
        items = [{"subject":"Al-Quran","quote":"(a) Al-Quran;","source":1},
                 {"subject":"Akidah","quote":"(b) Akidah;","source":2}]
        completion = {"choices":[{"message":{"content":json.dumps({"subjects":items})}}]}
        with patch.object(provider,"search_sources",return_value=sources), patch.object(provider,"call",return_value=completion):
            result = curriculum_guide.lookup("kafa","Tahun 1",2026,"","")
        self.assertEqual([page["title"] for page in result["sources"][:3]], [
            "Peraturan Pelaksanaan Program KAFA 2022",
            "Dokumen rasmi KAFA (www.islam.gov.my)",
            "Panduan Kurikulum & Jadual",
        ])
        for finding, item in zip(result["findings"], items, strict=True):
            self.assertEqual(finding["quote"], item["quote"])
            self.assertEqual(result["sources"][finding["source"] - 1]["url"], sources[item["source"] - 1]["url"])

    def test_curriculum_readiness_checks_approved_weekly_target_only(self):
        data = demo_data()
        from schedule import CurriculumSubject
        group = data.groups[0].name
        subject = "Matematik"
        source = {"url":"https://www.moe.gov.my/example","title":"Sukatan"}
        data.curriculum = [CurriculumSubject(group=group,subject=subject,programme="KSSR",level="Tahun 1",year=data.year,
                                             amount=201,unit="minit/minggu",check_weekly=True,source=source)]
        status = setup_guide.review_status(data)
        self.assertFalse(status["ready"])
        self.assertTrue(any(f"{group} · {subject} (5/6 waktu)" in item["message"] for item in status["missing"]))
        self.assertEqual(status["curriculum_gaps"],[{"group":group,"subject":subject,"provided":5,"required":6}])
        lesson = next(item for item in data.assignments if item.group == group and item.subject == subject)
        lesson.count = 6
        self.assertTrue(setup_guide.review_status(data)["ready"])
        data.curriculum[0] = CurriculumSubject(group=group,subject=subject,programme="KSSR",level="Tahun 1",year=data.year,
                                               amount=108,unit="jam/tahun",source=source)
        self.assertTrue(setup_guide.review_status(data)["ready"])

    def test_kssr_legacy_art_subject_uses_current_circular(self):
        pages = [{"url":f"https://www.moe.gov.my/example/{i}","title":"KSSR","domain":"www.moe.gov.my",
                  "description":"","evidence":"Pendidikan Kesenian"} for i in range(10)]
        records = {"subjects":[{"subject":"Pendidikan Kesenian","quote":"Pendidikan Kesenian","source":1}]}
        completion = {"choices":[{"message":{"content":json.dumps(records)}}]}
        with patch.object(provider,"search_sources",side_effect=[pages[:5],pages[5:]]), patch.object(provider,"call",return_value=completion):
            result = curriculum_guide.lookup("kssr","Tahun 1",2026,"","SK")
        self.assertEqual({item["subject"] for item in result["findings"]},{"Pendidikan Seni Visual","Pendidikan Muzik"})
        for item in result["findings"]:
            self.assertEqual(result["sources"][item["source"]-1]["url"],curriculum_guide.KSSR_ART)

    def test_teacher_invitation_photo_private_scope_and_revocable_share(self):
        origin = {"origin":app.ORIGIN}
        email = "teacher@example.test"
        password = "a separate teacher password"
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers=origin) as client:
                base = app.PREFIX + "/api/"
                first = {"code":app.issue_invite(),"school":"Sekolah Ujian","email":"admin@example.test","password":password}
                self.assertEqual(client.post(base+"register",json=first).status_code,200)
                data = demo_data()
                teacher, other = data.teachers[:2]
                saved = client.put(base+"workspace",json={"revision":0,"data":data.model_dump()})
                self.assertEqual(saved.status_code,200)
                planned = client.get(base+"teacher",params={"teacher_id":teacher.id}).json()
                self.assertEqual(planned["allocated_periods"],12)
                self.assertEqual(planned["lessons"],[])
                self.assertIsNone(planned["version"])
                self.assertEqual(client.post(base+"teacher/share",json={"teacher_id":teacher.id}).status_code,422)
                self.assertEqual(client.post(base+"generate",json={"revision":1}).json()["status"],"ready")
                self.assertEqual(client.post(base+"publish",json={"revision":2}).status_code,200)
                next(item for item in data.assignments if item.teacher == teacher.name).count += 1
                self.assertEqual(client.put(base+"workspace",json={"revision":3,"data":data.model_dump()}).status_code,200)
                code = client.post(base+"teacher/invite",json={"teacher_id":teacher.id,"email":email}).json()["token"]
                client.post(base+"logout",json={})
                self.assertEqual(client.post(base+"teacher/register",json={"code":code,"email":first["email"],"password":password}).status_code,403)
                self.assertEqual(client.post(base+"teacher/register",json={"code":code,"email":email,"password":password}).status_code,200)
                self.assertEqual(client.post(base+"teacher/register",json={"code":code,"email":email,"password":password}).status_code,403)
                self.assertEqual(client.get(base+"me").json()["role"],"teacher")
                self.assertEqual(client.get(base+"workspace").status_code,403)
                self.assertEqual(client.get(base+"teacher",params={"teacher_id":other.id}).status_code,403)
                self.assertEqual(client.post(base+"assistant",json={"question":"Please generate a timetable"}).status_code,403)
                image = b64encode((app.ROOT/"static"/"icon-192.png").read_bytes()).decode()
                self.assertEqual(client.put(base+"teacher/photo",json={"image":image}).status_code,200)
                self.assertEqual(client.get(base+"teacher/photo").headers["content-type"],"image/png")
                teacher_page = client.get(base+"teacher").json()
                self.assertEqual(teacher_page["allocated_periods"],13)
                self.assertEqual(len(teacher_page["lessons"]),12)
                self.assertTrue(all(lesson["subject"] == "Bahasa Melayu" for lesson in teacher_page["lessons"]))
                first_slot = teacher_page["lessons"][0]
                note = {"version":teacher_page["version"],"day":first_slot["day"],"start":first_slot["start"],
                        "note":"Bawa buku latihan 2."}
                self.assertEqual(client.put(base+"teacher/note",json={**note,"version":2}).status_code,409)
                self.assertEqual(client.put(base+"teacher/note",params={"teacher_id":other.id},json=note).status_code,403)
                self.assertEqual(client.put(base+"teacher/note",json=note).status_code,200)
                shared = client.post(base+"teacher/share",json={}).json()["token"]
                replaced = client.post(base+"teacher/share",json={}).json()["token"]
                client.post(base+"logout",json={})
                self.assertEqual(client.get(base+"teacher/photo").status_code,401)
                self.assertEqual(client.put(base+"teacher/note",json=note).status_code,401)
                self.assertEqual(client.get(base+"shared",headers={"X-Jadual-Share":shared}).status_code,404)
                view = client.get(base+"shared",headers={"X-Jadual-Share":replaced}).json()
                self.assertEqual(view["lessons"][0]["note"],note["note"])
                self.assertEqual(view["lessons"][1:],teacher_page["lessons"][1:])
                self.assertNotIn("photo",view)
                self.assertNotIn("allocated_periods",view)
                self.assertNotIn("id",view["teacher"])
                self.assertEqual(client.post(base+"login",json={"email":email,"password":password}).status_code,200)
                self.assertEqual(client.put(base+"teacher/note",json={**note,"note":""}).status_code,200)
                self.assertEqual(client.get(base+"shared",headers={"X-Jadual-Share":replaced}).json()["lessons"][0]["note"],"")
                self.assertEqual(client.delete(base+"teacher/share").status_code,200)
                self.assertEqual(client.get(base+"shared",headers={"X-Jadual-Share":replaced}).status_code,404)
                self.assertEqual(client.delete(base+"teacher/photo").status_code,200)
                self.assertEqual(client.get(base+"teacher/photo").status_code,404)

    def test_owner_can_grant_and_revoke_admin_access_for_activated_teachers(self):
        clients = {"base_url":app.ORIGIN,"headers":{"origin":app.ORIGIN}}
        base = app.PREFIX + "/api/"
        password = "a grants testing password"
        email = "grants-teacher@example.test"
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with (TestClient(app.app,**clients) as owner, TestClient(app.app,**clients) as other_owner,
                  TestClient(app.app,**clients) as teacher):
                for client,address,school in ((owner,"grants-owner@example.test","Sekolah Akses"),
                                               (other_owner,"grants-other@example.test","Sekolah Lain")):
                    self.assertEqual(client.post(base+"register",json={"code":app.issue_invite(),"school":school,
                        "email":address,"password":password}).status_code,200)
                data = Workspace(school="Sekolah Akses",teachers=[{"name":"Cikgu Hana"},{"name":"Cikgu Amir"}])
                teacher_id, other_id = (item.id for item in data.teachers)
                access = base + "teacher/admin-access"
                grant = {"teacher_id":teacher_id,"enabled":True}
                self.assertTrue(owner.get(base+"me").json()["can_manage_access"])
                self.assertEqual(owner.put(base+"workspace",json={"revision":0,"data":data.model_dump()}).status_code,200)
                self.assertEqual(owner.put(access,json=grant).status_code,404)
                invitation = owner.post(base+"teacher/invite",json={"teacher_id":teacher_id,"email":email})
                self.assertEqual(teacher.post(base+"teacher/register",json={"code":invitation.json()["token"],
                    "email":email,"password":password}).status_code,200)
                self.assertEqual(teacher.put(access,json=grant).status_code,403)
                self.assertEqual(other_owner.put(access,json=grant).status_code,404)
                self.assertEqual(teacher.get(base+"workspace").status_code,403)

                self.assertEqual(owner.put(access,json=grant).json(),{"admin_access":True})
                self.assertEqual(owner.put(access,json=grant).status_code,200)
                self.assertEqual(teacher.get(base+"me").json(),{"role":"admin","email":email,
                    "teacher_id":teacher_id,"can_manage_access":False})
                space = teacher.get(base+"workspace").json()
                self.assertEqual(space["data"]["school"],"Sekolah Akses")
                space["data"]["location"] = "Selangor"
                self.assertEqual(teacher.put(base+"workspace",json={"revision":space["revision"],"data":space["data"]}).status_code,200)
                own_view = teacher.get(base+"teacher").json()
                self.assertEqual(own_view["teacher"]["id"],teacher_id)
                self.assertTrue(own_view["account"])
                self.assertTrue(own_view["admin_access"])
                self.assertEqual(owner.post(base+"teacher/invite",json={"teacher_id":teacher_id,
                    "email":"grants-duplicate@example.test"}).status_code,409)
                self.assertEqual(teacher.get(base+"teacher",params={"teacher_id":other_id}).status_code,200)
                self.assertEqual(teacher.put(access,json={**grant,"teacher_id":other_id}).status_code,403)

                self.assertEqual(owner.put(access,json={**grant,"enabled":False}).json(),{"admin_access":False})
                self.assertEqual(teacher.get(base+"me").json()["role"],"teacher")
                self.assertEqual(teacher.get(base+"workspace").status_code,403)
                self.assertEqual(teacher.get(base+"teacher",params={"teacher_id":other_id}).status_code,403)
                self.assertEqual(teacher.get(base+"teacher").json()["teacher"]["id"],teacher_id)

                self.assertEqual(owner.put(access,json=grant).status_code,200)
                space = owner.get(base+"workspace").json()
                space["data"]["teachers"] = [item for item in space["data"]["teachers"] if item["id"] != teacher_id]
                self.assertEqual(owner.put(base+"workspace",json={"revision":space["revision"],"data":space["data"]}).status_code,200)
                self.assertEqual(teacher.get(base+"me").status_code,401)
                self.assertEqual(owner.get(base+"workspace").status_code,200)

    def test_initialization_migrates_existing_admin_and_teacher_accounts(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with app.db() as cx:
                cx.executescript((app.ROOT/"migration.sql").read_text(encoding="utf-8"))
                cx.execute("INSERT INTO workspaces (id,data) VALUES (?,?)", ("old",demo_data().model_dump_json()))
                cx.execute("INSERT INTO accounts VALUES ('one','legacy@example.test','example','old')")
                for number in (2,3):
                    cx.executescript((app.ROOT/f"migration-{number}.sql").read_text(encoding="utf-8"))
                cx.execute("INSERT INTO accounts VALUES ('two','legacy-teacher@example.test','example','old','teacher',?)",
                           (demo_data().teachers[0].id,))
                cx.execute("INSERT INTO sessions VALUES ('legacy-session','two',2000000000)")
            app.initialize()
            with app.db() as cx:
                self.assertEqual(cx.execute("PRAGMA user_version").fetchone()[0],4)
                roles = cx.execute("SELECT role,admin_access FROM accounts ORDER BY id").fetchall()
                self.assertEqual([tuple(row) for row in roles],[("admin",0),("teacher",0)])
                self.assertEqual(cx.execute("SELECT account FROM sessions WHERE digest='legacy-session'").fetchone()[0],"two")


if __name__ == "__main__":
    unittest.main()
