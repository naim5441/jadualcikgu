from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
from relief import suggest
from schedule import Workspace, validate


def school():
    return Workspace(
        school="Sekolah Guru Ganti", year=2026,
        days=[{"day":day,"start":"08:00","end":"10:00","break_start":"09:00","break_end":"09:00"}
              for day in [0,1]],
        groups=[{"name":name} for name in ["1 Alfa","1 Beta","1 Cemerlang"]],
        subjects=["Matematik","Sains"],
        rooms=["Makmal"],
        teachers=[{"name":name} for name in ["Cikgu Hana","Cikgu Intan","Cikgu Amir","Cikgu Badrul","Cikgu Farah"]]
                 + [{"name":"Cikgu Zaidi","days_off":[0]},{"name":"Cikgu Afiq"}],
        assignments=[
            {"group":"1 Alfa","subject":"Matematik","teacher":"Cikgu Hana","count":2},
            {"group":"1 Beta","subject":"Sains","teacher":"Cikgu Intan","count":1,"room":"Makmal"},
            {"group":"1 Cemerlang","subject":"Matematik","teacher":"Cikgu Badrul","count":1},
            {"group":"1 Cemerlang","subject":"Matematik","teacher":"Cikgu Amir","count":1},
            {"group":"1 Cemerlang","subject":"Sains","teacher":"Cikgu Amir","count":1},
            {"group":"1 Cemerlang","subject":"Sains","teacher":"Cikgu Farah","count":1},
            {"group":"1 Cemerlang","subject":"Sains","teacher":"Cikgu Zaidi","count":1},
        ])


def schedule():
    return [dict(assignment=index, day=day, start=start, end=start + 30) for index, day, start in [
        (0,0,480),(0,0,570),(1,0,480),(2,0,510),(3,0,540),(4,0,570),(5,0,480),(6,1,480)]]


class ReliefTests(unittest.TestCase):
    def test_matches_subjects_without_double_booking_or_suggesting_busy_staff(self):
        data, lessons = school(), schedule()
        validate(data, lessons)
        absent = {teacher.id for teacher in data.teachers[:2]}
        result = suggest(data, data.teachers, lessons, 0, absent)
        self.assertEqual([(row["start"], row["group"]) for row in result],
                         [(480,"1 Alfa"),(480,"1 Beta"),(570,"1 Alfa")])
        self.assertEqual(result[0]["replacement"], {"teacher":"Cikgu Badrul","same_subject":True})
        self.assertEqual(result[1]["replacement"], {"teacher":"Cikgu Amir","same_subject":True})
        self.assertEqual(result[1]["room"], "Makmal")
        self.assertEqual(result[2]["replacement"], {"teacher":"Cikgu Badrul","same_subject":True})

    def test_current_roster_availability_and_subject_fallback(self):
        data = school()
        current = data.model_copy(deep=True)
        current.teachers[2].days_off = [0]
        current.teachers[3].name = "Cikgu Badrul Rahman"
        absent = {teacher.id for teacher in data.teachers[:2]}
        result = suggest(data, current.teachers, schedule(), 0, absent)
        self.assertEqual(result[0]["replacement"], {"teacher":"Cikgu Badrul Rahman","same_subject":True})
        self.assertEqual(result[1]["replacement"], {"teacher":"Cikgu Afiq","same_subject":False})
        absent.add(current.teachers[-1].id)
        result = suggest(data, current.teachers, schedule(), 0, absent)
        self.assertIsNone(result[1]["replacement"])

    def test_scheduled_teacher_matches_are_prioritised_with_only_one_free_teacher(self):
        data = school()
        absent = {teacher.id for teacher in data.teachers[:2]}
        removed = {"Cikgu Badrul","Cikgu Afiq"}
        current = [teacher for teacher in data.teachers if teacher.name not in removed]
        result = suggest(data, current, schedule(), 0, absent)
        active = [row for row in result[:2] if row["replacement"]]
        self.assertEqual(len(active),1)
        self.assertTrue(active[0]["replacement"]["same_subject"])
        self.assertEqual(active[0]["replacement"]["teacher"],"Cikgu Amir")

    def test_preview_is_read_only_and_prefers_published_schedule(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(app,"DB",Path(directory)/"test.sqlite"):
            with TestClient(app.app,base_url=app.ORIGIN,headers={"origin":app.ORIGIN}) as client:
                api = app.PREFIX + "/api/"
                data = school()
                payload = {"revision":1,"day":"2026-12-07","absent":[teacher.id for teacher in data.teachers[:2]]}
                endpoint = api + "timetable/relief"
                self.assertEqual(client.post(endpoint,json=payload).status_code,401)
                registration = {"code":app.issue_invite(),"school":data.school,
                                "email":"relief@example.test","password":"test only relief"}
                self.assertEqual(client.post(api+"register",json=registration).status_code,200)
                self.assertEqual(client.put(api+"workspace",json={"revision":0,"data":data.model_dump()}).status_code,200)
                self.assertEqual(client.post(endpoint,json=payload).json()["status"],"no_schedule")
                self.assertEqual(client.put(api+"draft",json={"revision":1,"lessons":schedule()}).status_code,200)
                payload["revision"] = 2
                draft = client.post(endpoint,json=payload).json()
                self.assertEqual(draft["status"],"ready")
                self.assertIsNone(draft["version"])
                self.assertEqual(client.post(api+"publish",json={"revision":2}).json(),{"number":1})
                edited = schedule()
                edited[0].update(start=510,end=540)
                self.assertEqual(client.put(api+"draft",json={"revision":3,"lessons":edited}).status_code,200)
                payload["revision"] = 4
                saved = client.get(api+"workspace").json()
                result = client.post(endpoint,json=payload).json()
                self.assertEqual(result["version"],1)
                self.assertEqual(result["slots"],draft["slots"])
                self.assertEqual(client.post(endpoint,json={**payload,"revision":3}).status_code,409)
                self.assertEqual(client.post(endpoint,json={**payload,"day":"2026-12-06"}).json()["status"],"no_school")
                self.assertEqual(client.post(endpoint,json={**payload,"day":"2026-12-08"}).json()["status"],"no_lessons")
                self.assertEqual(client.get(api+"workspace").json(),saved)
                client.cookies.clear()
                registration.update(code=app.issue_invite(),email="other@example.test")
                self.assertEqual(client.post(api+"register",json=registration).status_code,200)
                self.assertEqual(client.post(endpoint,json={**payload,"revision":0}).status_code,422)
