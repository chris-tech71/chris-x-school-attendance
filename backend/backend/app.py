import os
import re
from datetime import timedelta
from functools import wraps
from pathlib import Path

import click
from flask import (
    Flask,
    g,
    jsonify,
    render_template,
    request,
    session,
)
from flask_migrate import Migrate
from flask_wtf.csrf import CSRFProtect, generate_csrf
from sqlalchemy.exc import IntegrityError
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

from backend.database import School, SchoolData, User, db


PLATFORM_SUPER_ADMIN = "platform_super_admin"
SCHOOL_ADMIN = "school_admin"
TEACHER = "teacher"

FRONTEND_ROOT = Path(__file__).resolve().parent.parent.parent


def normalize_database_url(url):
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql://", 1)
    return url


def default_database_url():
    database_path = FRONTEND_ROOT / "instance" / "school.db"
    database_path.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{database_path.as_posix()}"


def create_app(test_config=None):
    app = Flask(
        __name__,
        template_folder=str(FRONTEND_ROOT),
        static_folder=str(FRONTEND_ROOT),
        static_url_path="/assets",
    )

    app.config.update(
        SECRET_KEY=os.environ.get(
            "SECRET_KEY",
            "local-development-only-change-this",
        ),
        SQLALCHEMY_DATABASE_URI=normalize_database_url(
            os.environ.get("DATABASE_URL", default_database_url())
        ),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=(
            os.environ.get("SESSION_COOKIE_SECURE", "false").lower() == "true"
        ),
        WTF_CSRF_COOKIE_SECURE=(
            os.environ.get("CSRF_COOKIE_SECURE", "false").lower() == "true"
        ),
        WTF_CSRF_COOKIE_SAMESITE="Lax",
        PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
        WTF_CSRF_COOKIE_NAME="csrftoken",
        WTF_CSRF_HEADERS=["X-CSRFToken"],
        WTF_CSRF_TIME_LIMIT=None,
        MAX_CONTENT_LENGTH=10 * 1024 * 1024,
    )

    if test_config:
        app.config.update(test_config)

    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)

    db.init_app(app)
    Migrate(app, db)
    CSRFProtect(app)

    register_routes(app)
    register_cli_commands(app)
    register_error_handlers(app)

    return app


def api_error(message, status=400):
    return jsonify({"success": False, "message": message}), status


def json_payload():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


def valid_slug(slug):
    return bool(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug))


def role_for_frontend(role):
    if role == SCHOOL_ADMIN:
        return "Admin"
    if role == TEACHER:
        return "Teacher"
    return "Platform Super Admin"


def current_session_user():
    user_id = session.get("user_id")
    if not user_id:
        return None

    user = db.session.get(User, user_id)
    if not user or not user.active:
        return None

    return user


def platform_admin_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        user = current_session_user()

        if not user or user.role != PLATFORM_SUPER_ADMIN:
            return api_error("Platform Super Admin access required.", 403)

        g.current_user = user
        return function(*args, **kwargs)

    return wrapper


def school_member_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        user = current_session_user()
        school_id = session.get("school_id")

        if not user or not school_id or user.school_id != school_id:
            return api_error("Please log in to a school first.", 401)

        school = db.session.get(School, school_id)
        if not school or not school.active:
            return api_error("This school account is inactive.", 403)

        g.current_user = user
        g.current_school = school
        return function(*args, **kwargs)

    return wrapper


def school_admin_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        user = current_session_user()
        school_id = session.get("school_id")

        if not user or not school_id or user.school_id != school_id:
            return api_error("Please log in to a school first.", 401)

        if user.role != SCHOOL_ADMIN:
            return api_error("School Administrator access required.", 403)

        school = db.session.get(School, school_id)
        if not school or not school.active:
            return api_error("This school account is inactive.", 403)

        g.current_user = user
        g.current_school = school
        return function(*args, **kwargs)

    return wrapper


def register_routes(app):
    @app.get("/")
    def home():
        return render_template("index.html")

    @app.get("/platform-admin")
    def platform_admin_page():
        return render_template("super_admin.html")

    @app.get("/api/health")
    def health():
        return jsonify({
            "success": True,
            "message": "CHRIS X School Attendance System is running.",
        })

    @app.post("/api/login")
    def login():
        data = json_payload()
        if data is None:
            return api_error("Invalid request data.")

        school_slug = str(data.get("school_slug", "")).strip().lower()
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))
        requested_role = str(data.get("role", "")).strip()

        if not school_slug or not email or not password:
            return api_error("Enter a school identifier, email and password.")

        school = School.query.filter_by(
            slug=school_slug,
            active=True,
        ).first()

        if not school:
            return api_error("School not found.", 404)

        user = User.query.filter_by(
            email=email,
            school_id=school.id,
            active=True,
        ).first()

        if not user or not check_password_hash(user.password_hash, password):
            return api_error("Incorrect email or password.", 401)

        expected_role = role_for_frontend(user.role)
        if requested_role and requested_role != expected_role:
            return api_error("The selected login role is incorrect.", 403)

        session.clear()
        session.permanent = True
        session["user_id"] = user.id
        session["school_id"] = school.id
        session["role"] = user.role

        return jsonify({
            "success": True,
            "school": {"name": school.name, "slug": school.slug},
            "username": user.username,
            "role": expected_role,
            "csrf_token": generate_csrf(),
        })

    @app.post("/api/logout")
    @school_member_required
    def logout():
        session.clear()
        return jsonify({
            "success": True,
            "message": "Logged out.",
            "csrf_token": generate_csrf(),
        })

    @app.get("/api/me")
    @school_member_required
    def current_user():
        return jsonify({
            "success": True,
            "school": {
                "name": g.current_school.name,
                "slug": g.current_school.slug,
            },
            "username": g.current_user.username,
            "role": role_for_frontend(g.current_user.role),
        })

    @app.get("/api/data")
    @school_member_required
    def get_school_data():
        school_data = SchoolData.query.filter_by(
            school_id=g.current_school.id
        ).first()

        return jsonify({
            "success": True,
            "data": school_data.data if school_data else {},
        })

    @app.put("/api/data")
    @school_member_required
    def update_school_data():
        payload = json_payload()
        if payload is None:
            return api_error("Invalid application data.")

        school_data = SchoolData.query.filter_by(
            school_id=g.current_school.id
        ).first()

        if not school_data:
            school_data = SchoolData(school_id=g.current_school.id, data={})
            db.session.add(school_data)

        if g.current_user.role == SCHOOL_ADMIN:
            school_data.data = payload
        else:
            existing = school_data.data or {}
            allowed_keys = {"attendance", "pendingStudents", "announcements"}
            school_data.data = {
                **existing,
                **{
                    key: payload[key]
                    for key in allowed_keys
                    if key in payload
                },
            }

        db.session.commit()
        return jsonify({"success": True, "message": "School data saved."})

    @app.put("/api/account/password")
    @school_member_required
    def change_password():
        data = json_payload()
        if data is None:
            return api_error("Invalid request data.")

        current_password = str(data.get("current_password", ""))
        new_password = str(data.get("new_password", ""))
        confirm_password = str(data.get("confirm_password", ""))

        if not check_password_hash(
            g.current_user.password_hash,
            current_password,
        ):
            return api_error("The current password is incorrect.", 401)

        if len(new_password) < 8:
            return api_error("The new password must have at least 8 characters.")

        if new_password != confirm_password:
            return api_error("The new passwords do not match.")

        g.current_user.password_hash = generate_password_hash(new_password)
        db.session.commit()
        return jsonify({
            "success": True,
            "message": "Password changed successfully.",
        })

    @app.post("/api/users")
    @school_admin_required
    def create_teacher():
        data = json_payload()
        if data is None:
            return api_error("Invalid request data.")

        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))
        display_name = str(data.get("name", "")).strip()
        class_name = str(data.get("class_name", "")).strip()
        phone = str(data.get("phone", "")).strip()

        if not email or not display_name or len(password) < 8:
            return api_error(
                "Email, teacher name and an 8+ character password are required."
            )

        teacher = User(
            username=email,
            email=email,
            password_hash=generate_password_hash(password),
            role=TEACHER,
            display_name=display_name,
            class_name=class_name,
            phone=phone,
            school_id=g.current_school.id,
        )

        db.session.add(teacher)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            return api_error("That username or email is already in use.", 409)

        return jsonify({
            "success": True,
            "user": {
                "id": teacher.id,
                "username": teacher.username,
                "name": teacher.display_name,
                "email": teacher.email,
                "class_name": teacher.class_name,
                "phone": teacher.phone,
            },
        }), 201

    @app.delete("/api/users/<int:user_id>")
    @school_admin_required
    def delete_teacher(user_id):
        teacher = db.session.get(User, user_id)

        if (
            not teacher
            or teacher.school_id != g.current_school.id
            or teacher.role != TEACHER
        ):
            return api_error("Teacher not found.", 404)

        db.session.delete(teacher)
        db.session.commit()
        return jsonify({"success": True, "message": "Teacher deleted."})

    @app.post("/api/platform/login")
    def platform_login():
        data = json_payload()
        if data is None:
            return api_error("Invalid request data.")

        username = str(data.get("username", "")).strip()
        password = str(data.get("password", ""))

        user = User.query.filter_by(
            username=username,
            role=PLATFORM_SUPER_ADMIN,
            active=True,
        ).first()

        if not user or not check_password_hash(user.password_hash, password):
            return api_error("Incorrect username or password.", 401)

        session.clear()
        session.permanent = True
        session["user_id"] = user.id
        session["role"] = user.role

        return jsonify({
            "success": True,
            "username": user.username,
            "role": "Platform Super Admin",
            "csrf_token": generate_csrf(),
        })

    @app.post("/api/platform/logout")
    @platform_admin_required
    def platform_logout():
        session.clear()
        return jsonify({
            "success": True,
            "message": "Logged out.",
            "csrf_token": generate_csrf(),
        })

    @app.get("/api/platform/me")
    @platform_admin_required
    def platform_me():
        return jsonify({
            "success": True,
            "username": g.current_user.username,
            "role": "Platform Super Admin",
        })

    @app.get("/api/platform/schools")
    @platform_admin_required
    def list_schools():
        schools = School.query.order_by(School.name).all()
        return jsonify({
            "success": True,
            "schools": [
                {
                    "id": school.id,
                    "name": school.name,
                    "slug": school.slug,
                    "active": school.active,
                    "created_at": school.created_at.isoformat(),
                }
                for school in schools
            ],
        })

    @app.post("/api/platform/schools")
    @platform_admin_required
    def create_school():
        data = json_payload()
        if data is None:
            return api_error("Invalid request data.")

        name = str(data.get("name", "")).strip()
        slug = str(data.get("slug", "")).strip().lower()
        admin_email = str(data.get("admin_email", "")).strip().lower()
        admin_password = str(data.get("admin_password", ""))

        if not name or not slug or not valid_slug(slug):
            return api_error("Provide a valid school name and identifier.")

        if (
            not admin_email
            or len(admin_password) < 8
        ):
            return api_error(
                "Provide the school administrator email and an 8+ character password."
            )

        school = School(name=name, slug=slug)
        admin = User(
            username=admin_email,
            email=admin_email,
            password_hash=generate_password_hash(admin_password),
            role=SCHOOL_ADMIN,
            display_name=name,
        )
        school_data = SchoolData(data={})

        db.session.add(school)
        db.session.flush()
        admin.school_id = school.id
        school_data.school_id = school.id
        db.session.add_all([admin, school_data])

        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            return api_error(
                "That school identifier, username or email is already in use.",
                409,
            )

        return jsonify({
            "success": True,
            "school": {
                "id": school.id,
                "name": school.name,
                "slug": school.slug,
                "active": school.active,
            },
        }), 201


def register_cli_commands(app):
    @app.cli.command("create-super-admin")
    @click.argument("username")
    @click.password_option("--password", prompt=True, confirmation_prompt=True)
    def create_super_admin(username, password):
        username = username.strip()

        if not username or len(password) < 8:
            raise click.ClickException(
                "A username and 8+ character password are required."
            )

        if User.query.filter_by(username=username).first():
            raise click.ClickException("That username is already in use.")

        user = User(
            username=username,
            email=f"{username.lower()}@platform.local",
            password_hash=generate_password_hash(password),
            role=PLATFORM_SUPER_ADMIN,
            display_name="Platform Super Admin",
        )
        db.session.add(user)
        db.session.commit()
        click.echo("Platform Super Admin created.")


def register_error_handlers(app):
    @app.errorhandler(404)
    def not_found(error):
        if request.path.startswith("/api/"):
            return api_error("API endpoint not found.", 404)
        return "Page not found.", 404

    @app.errorhandler(403)
    def forbidden(error):
        if request.path.startswith("/api/"):
            return api_error("Access denied.", 403)
        return "Access denied.", 403

    @app.errorhandler(500)
    def server_error(error):
        app.logger.exception("Unhandled server error")
        return api_error("A server error occurred.", 500)


app = create_app()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")))
