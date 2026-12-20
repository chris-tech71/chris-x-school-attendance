import unittest

from werkzeug.security import generate_password_hash

from backend.backend.app import PLATFORM_SUPER_ADMIN, create_app
from backend.database import School, User, db


class SaaSBackendTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app({
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
            "SECRET_KEY": "test-secret",
            "WTF_CSRF_ENABLED": False,
        })
        self.app_context = self.app.app_context()
        self.app_context.push()
        db.create_all()

        super_admin = User(
            username="platformadmin",
            email="platform@example.com",
            password_hash=generate_password_hash("strong-password-123"),
            role=PLATFORM_SUPER_ADMIN,
            display_name="Platform Super Admin",
        )
        db.session.add(super_admin)
        db.session.commit()

        self.client = self.app.test_client()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.app_context.pop()

    def login_platform_admin(self):
        return self.client.post("/api/platform/login", json={
            "username": "platformadmin",
            "password": "strong-password-123",
        })

    def create_school(self, name, slug, admin_username):
        return self.client.post("/api/platform/schools", json={
            "name": name,
            "slug": slug,
            "admin_email": f"{admin_username}@example.com",
            "admin_password": "strong-password-123",
        })

    def login_school_admin(self, slug, username):
        return self.client.post("/api/login", json={
            "school_slug": slug,
            "email": f"{username}@example.com",
            "password": "strong-password-123",
            "role": "Admin",
        })

    def test_public_signup_is_not_available(self):
        response = self.client.post("/api/signup", json={
            "school_name": "Unauthorized School",
        })

        self.assertEqual(response.status_code, 404)

    def test_platform_admin_can_create_school(self):
        self.assertEqual(self.login_platform_admin().status_code, 200)
        response = self.create_school(
            "First School",
            "first-school",
            "firstadmin",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json["school"]["slug"], "first-school")
        self.assertEqual(School.query.count(), 1)

    def test_password_must_be_at_least_eight_characters(self):
        self.login_platform_admin()
        response = self.client.post("/api/platform/schools", json={
            "name": "Short Password School",
            "slug": "short-password-school",
            "admin_email": "short@example.com",
            "admin_password": "1234567",
        })

        self.assertEqual(response.status_code, 400)

    def test_school_data_is_isolated(self):
        self.login_platform_admin()
        self.create_school("First School", "first-school", "firstadmin")
        self.client.post("/api/platform/logout")
        self.login_school_admin("first-school", "firstadmin")

        response = self.client.put("/api/data", json={
            "schoolName": "First School",
            "students": [{"id": "S-1"}],
        })
        self.assertEqual(response.status_code, 200)

        self.client.post("/api/logout")
        self.login_platform_admin()
        self.create_school("Second School", "second-school", "secondadmin")
        self.client.post("/api/platform/logout")
        self.login_school_admin("second-school", "secondadmin")

        response = self.client.get("/api/data")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["data"], {})

    def test_teacher_cannot_modify_admin_data(self):
        self.login_platform_admin()
        self.create_school("First School", "first-school", "firstadmin")
        self.client.post("/api/platform/logout")
        self.login_school_admin("first-school", "firstadmin")

        self.client.put("/api/data", json={
            "schoolName": "Original School",
            "students": [{"id": "S-1"}],
        })
        response = self.client.post("/api/users", json={
            "username": "teacher1",
            "email": "teacher1@example.com",
            "password": "strong-password-123",
            "name": "Teacher One",
            "class_name": "CLASS 1",
            "phone": "0200000000",
        })
        self.assertEqual(response.status_code, 201)

        self.client.post("/api/logout")
        response = self.client.post("/api/login", json={
            "school_slug": "first-school",
            "email": "teacher1@example.com",
            "password": "strong-password-123",
            "role": "Teacher",
        })
        self.assertEqual(response.status_code, 200)

        response = self.client.put("/api/data", json={
            "schoolName": "Hacked School",
            "students": [{"id": "HACKED"}],
            "attendance": {"CLASS 1__2026-12-20": {"S-1": "Present"}},
        })
        self.assertEqual(response.status_code, 200)

        response = self.client.get("/api/data")
        self.assertEqual(response.json["data"]["schoolName"], "Original School")
        self.assertEqual(response.json["data"]["students"], [{"id": "S-1"}])
        self.assertIn("attendance", response.json["data"])

    def test_school_user_can_change_password(self):
        self.login_platform_admin()
        self.create_school("First School", "first-school", "firstadmin")
        self.client.post("/api/platform/logout")
        self.login_school_admin("first-school", "firstadmin")

        response = self.client.put("/api/account/password", json={
            "current_password": "strong-password-123",
            "new_password": "new-strong-password-456",
            "confirm_password": "new-strong-password-456",
        })
        self.assertEqual(response.status_code, 200)

        self.client.post("/api/logout")
        response = self.client.post("/api/login", json={
            "school_slug": "first-school",
            "email": "firstadmin@example.com",
            "password": "new-strong-password-456",
            "role": "Admin",
        })
        self.assertEqual(response.status_code, 200)


if __name__ == "__main__":
    unittest.main()
