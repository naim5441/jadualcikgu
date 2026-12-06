from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import allocation_guide
import app
from schedule import Workspace, capacity_conflicts


SOURCE = {"title":"Sukatan ujian","url":"https://www.moe.gov.my/example"}


def syllabus(group, subject="Sains", amount=3, unit="waktu/minggu", year=2026, minimum=True):
    return {"group":group,"subject":subject,"programme":"KSSR","level":"Tahun 1","source":SOURCE,
            "year":year,"amount":amount,"unit":unit,"check_weekly":minimum}


def workspace():
    return Workspace(
        school="Sekolah QA Cadangan Agihan",year=2026,period=30,
        days=[{"day":day,"start":"08:00","end":"10:00","break_start":"09:00","break_end":"09:00"} for day in [0,1]],
        groups=[{"name":name} for name in ["1 Alfa","1 Beta","2 Delta","3 Lama"]],
        teachers=[{"name":"Cikgu Nisa","days_off":[1]},{"name":"Cikgu Devi"},{"name":"Cikgu Fauzi"}],
        subjects=["Sains","Bahasa Melayu","Matematik"],rooms=["Makmal"],
        assignments=[{"group":"1 Alfa","subject":"Sains","teacher":"Cikgu Nisa","count":2,"room":"Makmal"},
                     {"group":"1 Alfa","subject":"Sains","teacher":"Cikgu Devi","count":1}],
        curriculum=[syllabus("1 Alfa",amount=120,unit="minit/minggu"),syllabus("1 Beta"),
                    syllabus("2 Delta","Bahasa Melayu",amount=120,unit="jam/tahun",minimum=False),
                    syllabus("3 Lama","Matematik",year=2025)])


class AllocationGuideTests(unittest.TestCase):
    def test_capacity_history_approved_weekly_and_missing_information(self):
        data = workspace()
        result = allocation_guide.suggest(data,["1 Alfa","1 Beta","2 Delta","3 Lama"],[])
        alpha,beta,delta = result["rows"]
        self.assertEqual(result["no_syllabus"],["3 Lama"])
        self.assertEqual((alpha["current"],alpha["target"],alpha["proposal"]["count"]),(3,4,1))
        self.assertEqual(beta["proposal"]["teacher_id"],data.teachers[1].id)
        self.assertEqual(beta["proposal"]["count"],3)
        self.assertTrue(delta["need_teacher"])
        self.assertIsNone(delta["target"])
        self.assertIsNone(delta["proposal"])
        override = allocation_guide.Preference(group="2 Delta",subject="Bahasa Melayu",teacher_id=data.teachers[2].id,target=2)
        final = allocation_guide.suggest(data,["2 Delta"],[override])["rows"][0]["proposal"]
        self.assertEqual((final["count"],final["teacher_id"],final["load"]),(2,data.teachers[2].id,2))
        self.assertEqual(len(data.assignments),2)

    def test_two_rows_share_remaining_capacity_and_room_is_retained(self):
        data = workspace()
        nisa = data.teachers[0]
        preferences = [allocation_guide.Preference(group=name,subject="Sains",teacher_id=nisa.id)
                       for name in ("1 Alfa","1 Beta")]
        alpha,beta = allocation_guide.suggest(data,["1 Alfa","1 Beta"],preferences)["rows"]
        self.assertEqual(alpha["proposal"]["room"],"Makmal")
        self.assertEqual(beta["status"],"capacity")
        result = allocation_guide.draft_data(data.model_copy(deep=True),[
            allocation_guide.Suggestion(group="1 Alfa",subject="Sains",teacher_id=nisa.id,count=1)])
        self.assertEqual([item.count for item in result.assignments],[3,1])
        self.assertEqual(result.assignments[0].room,"Makmal")
        self.assertEqual(capacity_conflicts(result),[])
        self.assertEqual([item.count for item in data.assignments],[2,1])
        with self.assertRaisesRegex(ValueError,"memerlukan sekurang-kurangnya 4"):
            allocation_guide.suggest(data,["1 Alfa"],[preferences[0].model_copy(update={"target":3})])

    def test_confirmation_is_atomic_and_requires_current_workspace(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                api = app.PREFIX + "/api/"
                payload = {"groups":["1 Beta"],"revision":1}
                self.assertEqual(client.post(api+"allocations/suggest",json=payload).status_code,401)
                self.assertEqual(client.post(api+"register",json={"code":app.issue_invite(),"school":"Sekolah QA",
                    "email":"allocations@example.test","password":"school test password"}).status_code,200)
                data = workspace()
                self.assertEqual(client.put(api+"workspace",json={"revision":0,"data":data.model_dump()}).status_code,200)
                suggested = client.post(api+"allocations/suggest",json=payload).json()["rows"][0]["proposal"]
                self.assertEqual(client.get(api+"workspace").json()["revision"],1)
                selected = {"group":"1 Beta","subject":"Sains","teacher_id":suggested["teacher_id"],"count":suggested["count"]}
                for row in ({**selected,"group":"Kelas Sekolah Lain"},
                            {**selected,"teacher_id":"f"*32}, {**selected,"count":8}):
                    result = client.post(api+"allocations/confirm",json={"revision":1,"suggestions":[row]})
                    self.assertEqual(result.status_code,422)
                self.assertEqual(len(client.get(api+"workspace").json()["data"]["assignments"]),2)
                response = client.post(api+"allocations/confirm",json={"revision":1,"suggestions":[selected]})
                self.assertEqual(response.json(),{"saved":1})
                self.assertEqual(client.post(api+"allocations/confirm",json={"revision":1,"suggestions":[selected]}).status_code,409)
                saved = client.get(api+"workspace").json()
                self.assertEqual(saved["data"]["assignments"][:2],[item.model_dump() for item in data.assignments])
                self.assertEqual(saved["lessons"],[])
                self.assertEqual(saved["versions"],[])
                generated = client.post(api+"setup/generate",json={"revision":2,"confirmed":True,"allow_partial":True}).json()
                self.assertEqual(generated["status"],"ready")
                self.assertEqual(len(generated["lessons"]),6)

    def test_confirmation_rejects_clashes_weekly_totals_cannot_detect(self):
        data = workspace()
        nisa, devi, _ = data.teachers
        devi.days_off = [1]
        data.assignments[0].count = 4
        data.assignments.pop()
        suggestion = allocation_guide.Suggestion(group="1 Alfa",subject="Sains",teacher_id=devi.id,count=1)
        updated = allocation_guide.draft_data(data.model_copy(deep=True),[suggestion])
        self.assertEqual(capacity_conflicts(updated),[])
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"db"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                api = app.PREFIX + "/api/"
                self.assertEqual(client.post(api+"register",json={"code":app.issue_invite(),"school":data.school,
                    "email":"clash@example.test","password":"school test password"}).status_code,200)
                self.assertEqual(client.put(api+"workspace",json={"revision":0,"data":data.model_dump()}).status_code,200)
                response = client.post(api+"allocations/confirm",json={"revision":1,"suggestions":[suggestion.model_dump()]})
                self.assertEqual(response.status_code,422)
                self.assertIn("Tiada penyelesaian",response.json()["detail"])
                self.assertEqual(client.get(api+"workspace").json()["data"]["assignments"][0]["teacher"],nisa.name)
                self.assertEqual(client.get(api+"workspace").json()["revision"],1)
