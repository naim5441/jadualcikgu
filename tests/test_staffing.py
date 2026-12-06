from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
import staffing
from schedule import Workspace


def school(*, teachers=None, assignments=None, levels=("Tahun 1", "Tahun 1")):
    groups = ["1 Alfa", "1 Beta"]
    return Workspace(
        school="Sekolah Semakan", year=2026, period=30,
        days=[{"day":0,"start":"08:00","end":"10:00","break_start":"09:00","break_end":"09:00"}],
        groups=[{"name":group} for group in groups], subjects=["Sains","Matematik"],
        teachers=teachers if teachers is not None else [{"name":"Cikgu Lina"}],
        assignments=assignments if assignments is not None else [
            {"group":group,"subject":"Sains","teacher":"Cikgu Lina","count":4} for group in groups],
        curriculum=[
            {"group":group,"subject":"Sains","programme":"KSSR","level":level,"year":2026,
             "amount":4,"unit":"waktu/minggu","check_weekly":True,
             "source":{"title":"Sukatan ujian","url":"https://www.moe.gov.my/example"}}
            for group,level in zip(groups,levels)],
    )


class StaffingTests(unittest.TestCase):
    def test_subject_capacity_shortage_and_merge_forecast(self):
        data = school(teachers=[{"name":"Cikgu Lina"},{"name":"Cikgu Faiz"}])
        before = data.model_dump()
        result = staffing.review(data, include_merges=True)
        self.assertEqual(result["required_periods"],8)
        self.assertEqual(result["available_periods"],8)
        self.assertEqual(result["shortage_periods"],4)
        self.assertEqual(result["minimum_extra_teachers"],1)
        self.assertEqual(result["merges"],[{
            "subject":"Sains","groups":["1 Alfa","1 Beta"],"teacher":"Cikgu Lina",
            "same_level":True,"saved_periods":4,"shortage_after":0}])
        self.assertEqual(data.model_dump(),before)

    def test_no_teachers_or_assignments_uses_approved_targets(self):
        data = school(teachers=[], assignments=[])
        result = staffing.review(data, include_merges=True)
        self.assertEqual(result["shortage_periods"],8)
        self.assertEqual(result["minimum_extra_teachers"],2)
        self.assertEqual(result["unconfirmed_subjects"],["Sains"])
        self.assertEqual(result["merges"][0]["shortage_after"],4)
        self.assertEqual(result["merges"][0]["teacher"],"")

    def test_qualified_teachers_use_shared_capacity_and_unavailable_days(self):
        data = school(teachers=[{"name":"Cikgu Lina"},{"name":"Cikgu Faiz","days_off":[0]},{"name":"Cikgu Imran"}],
                      assignments=[
                          {"group":"1 Alfa","subject":"Sains","teacher":"Cikgu Lina","count":4},
                          {"group":"1 Beta","subject":"Sains","teacher":"Cikgu Faiz","count":1},
                          {"group":"1 Beta","subject":"Matematik","teacher":"Cikgu Lina","count":1}])
        result = staffing.review(data)
        self.assertEqual(result["available_periods"],8)
        self.assertEqual(result["shortage_periods"],5)
        self.assertEqual(result["minimum_extra_teachers"],2)

    def test_reallocating_to_a_recorded_teacher_can_avoid_extra_hires(self):
        data = school(teachers=[{"name":"Cikgu Lina"},{"name":"Cikgu Faiz"}])
        data.assignments[1].teacher = "Cikgu Faiz"
        data.assignments[1].count = 2
        data.assignments[0].count = 5
        data.curriculum[0].amount = 4
        data.curriculum[1].amount = 3
        result = staffing.review(data)
        self.assertEqual(result["overloaded_teachers"],1)
        self.assertEqual(result["shortage_periods"],0)
        self.assertEqual(result["minimum_extra_teachers"],0)

    def test_excludes_different_levels_and_labels_unverified_level(self):
        different = school(levels=("Tahun 1","Tahun 2"))
        self.assertEqual(staffing.review(different,include_merges=True)["merges"],[])
        different.curriculum.pop()
        result = staffing.review(different, include_merges=True)
        self.assertFalse(result["merges"][0]["same_level"])
        self.assertEqual(result["merges"][0]["saved_periods"],4)

    def test_unconfirmed_weekly_target_and_subject_are_distinct(self):
        data = school(teachers=[{"name":"Cikgu Lina"},{"name":"Cikgu Faiz"}], assignments=[])
        data.curriculum[0].check_weekly = False
        result = staffing.review(data, include_merges=True)
        self.assertEqual(result["shortage_periods"],0)
        self.assertEqual(result["unconfirmed_subjects"],["Sains"])
        self.assertEqual(result["unknown_targets"],1)
        self.assertEqual(result["merges"],[])

    def test_preview_and_infeasibility_stay_in_the_current_workspace(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"test.sqlite"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                api = app.PREFIX + "/api/"
                merges = api + "allocations/merges"
                self.assertEqual(client.post(merges,json={"revision":1}).status_code,401)
                for index in range(2):
                    registration = {"code":app.issue_invite(),"school":"Sekolah Semakan",
                                    "email":f"school{index}@example.test","password":"test only staffing"}
                    self.assertEqual(client.post(api+"register",json=registration).status_code,200)
                    data = school() if index == 0 else Workspace(school="Sekolah Lain")
                    self.assertEqual(client.put(api+"workspace",json={"revision":0,"data":data.model_dump()}).status_code,200)
                    saved = client.get(api+"workspace").json()
                    self.assertEqual(saved["staffing"]["minimum_extra_teachers"],int(index == 0))
                    preview = client.post(merges,json={"revision":1}).json()
                    self.assertEqual(len(preview["merges"]),int(index == 0))
                    result = client.post(api+"generate",json={"revision":1}).json()
                    self.assertEqual(result["status"],"infeasible" if index == 0 else "empty")
                    self.assertEqual(result["staffing"]["shortage_periods"],4 if index == 0 else 0)
                    self.assertEqual(client.post(merges,json={"revision":0}).status_code,409)
                    self.assertEqual(client.get(api+"workspace").json(),saved)
                    client.cookies.clear()
