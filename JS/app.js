


"use strict";

/* =========================================
   CHRIS X SCHOOL ATTENDANCE SYSTEM
   MULTI-SCHOOL ATTENDANCE MANAGEMENT PLATFORM
========================================= */

/* =========================================
   1. GENERAL SETTINGS
========================================= */

const SCHOOL_CLASSES = [
    "CRECHE",
    "NURSERY",
    "K.G.1",
    "K.G.2",
    "CLASS 1",
    "CLASS 2",
    "CLASS 3",
    "CLASS 4",
    "CLASS 5",
    "CLASS 6",
    "CLASS 7",
    "CLASS 8",
    "CLASS 9"
];

const STORAGE_KEY = "chrisXSchoolData";

const $ = id => document.getElementById(id);

function on(id, eventName, callback) {
    const element = $(id);

    if (element) {
        element.addEventListener(eventName, callback);
    }
}

function getCsrfToken() {
    const tokenElement = document.querySelector('meta[name="csrf-token"]');
    return tokenElement ? tokenElement.content : "";
}

async function apiRequest(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = {
        ...(options.headers || {}),
    };

    if (method !== "GET" && method !== "HEAD") {
        headers["X-CSRFToken"] = getCsrfToken();
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
        ...options,
        method,
        headers,
        credentials: "same-origin",
        body:
            options.body && typeof options.body === "object"
                ? JSON.stringify(options.body)
                : options.body,
    });

    let payload;

    try {
        payload = await response.json();
    } catch (error) {
        throw new Error("The server returned an invalid response.");
    }

    if (payload.csrf_token) {
        const csrfMeta = document.querySelector('meta[name="csrf-token"]');
        if (csrfMeta) csrfMeta.content = payload.csrf_token;
    }

    if (!response.ok) {
        throw new Error(payload.message || "The request could not be completed.");
    }

    return payload;
}

function todayString() {
    const date = new Date();

    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function safeText(value) {
    return String(value === null || value === undefined ? "" : value)
        .replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
        })[character]);
}

/* Academic year starts in September.
   Example: September 2026 - August 2027
   = 2026/2027
*/

function getAcademicYear() {
    const date = new Date();
    const year = date.getFullYear();
    const month = date.getMonth();

    const startYear = month >= 8 ? year : year - 1;

    return `${startYear}/${startYear + 1}`;
}

function getGESCalendar() {
    const [startYear, endYear] =
        getAcademicYear().split("/").map(Number);

    return {
        term1: {
            name: "Term 1",
            start: `${startYear}-09-01`,
            end: `${startYear}-12-15`
        },
        term2: {
            name: "Term 2",
            start: `${endYear}-01-08`,
            end: `${endYear}-04-04`
        },
        term3: {
            name: "Term 3",
            start: `${endYear}-04-22`,
            end: `${endYear}-07-18`
        }
    };
}

function getCurrentGESTerm(dateValue = todayString()) {
    if (!data || !data.academicCalendar) return null;

    return Object.values(data.academicCalendar).find(term =>
        term.start &&
        term.end &&
        dateValue >= term.start &&
        dateValue <= term.end
    ) || null;
}

/* =========================================
   2. DEFAULT SCHOOL DATA
========================================= */

function emptyData() {
    return {
        schoolName: "My School",
        academicYear: getAcademicYear(),
        academicCalendar: getGESCalendar(),

        students: [],

        teachers: [],
        pendingStudents: [],
        archivedStudents: [],
        promotionHistory: [],
        academicActivities: [],
        announcements: [],
        promotedAcademicYears: [],
        attendance: {}
    };
}

/* =========================================
   3. LOAD AND SAVE DATA
========================================= */

function normalizeData(parsed) {
    parsed = parsed && typeof parsed === "object" ? parsed : {};
    const defaults = emptyData();

    return {
        ...defaults,
        ...parsed,

        academicCalendar:
            parsed.academicCalendar &&
                typeof parsed.academicCalendar === "object"
                ? {
                    ...getGESCalendar(),
                    ...parsed.academicCalendar
                }
                : getGESCalendar(),

        students: Array.isArray(parsed.students)
            ? parsed.students
            : defaults.students,

        teachers: Array.isArray(parsed.teachers)
            ? parsed.teachers
            : [],

        pendingStudents: Array.isArray(parsed.pendingStudents)
            ? parsed.pendingStudents
            : [],

        archivedStudents: Array.isArray(parsed.archivedStudents)
            ? parsed.archivedStudents
            : [],

        promotionHistory: Array.isArray(parsed.promotionHistory)
            ? parsed.promotionHistory
            : [],

        academicActivities: Array.isArray(parsed.academicActivities)
            ? parsed.academicActivities
            : [],

        announcements: Array.isArray(parsed.announcements)
            ? parsed.announcements.map(announcement => ({
                ...announcement,
                readBy: Array.isArray(announcement.readBy)
                    ? announcement.readBy
                    : []
            }))
            : [],

        promotedAcademicYears: Array.isArray(parsed.promotedAcademicYears)
            ? parsed.promotedAcademicYears
            : [],

        attendance:
            parsed.attendance &&
                typeof parsed.attendance === "object"
                ? parsed.attendance
                : {}
    };
}

function storageKey() {
    return currentSchoolSlug
        ? `${STORAGE_KEY}:${currentSchoolSlug}`
        : STORAGE_KEY;
}

let currentSchoolSlug = "";

function loadData() {
    try {
        const saved = window.localStorage.getItem(storageKey());

        if (!saved) {
            return emptyData();
        }

        return normalizeData(JSON.parse(saved));

    } catch (error) {
        console.error("Data loading error:", error);
        return emptyData();
    }
}

let currentRole = "";
let currentUsername = "";
let data = loadData();

async function loadServerData(schoolName) {
    const payload = await apiRequest("/api/data");
    const serverData = payload.data || {};

    data = normalizeData(serverData);

    if (!serverData.schoolName) {
        data.schoolName = schoolName;
    }

    try {
        window.localStorage.setItem(
            storageKey(),
            JSON.stringify(data)
        );
    } catch (error) {
        console.info("Browser storage is unavailable; using server data.");
    }

    renderAll();
}

async function syncDataToServer() {
    if (!currentSchoolSlug) return;

    try {
        await apiRequest("/api/data", {
            method: "PUT",
            body: data,
        });
    } catch (error) {
        console.error("Server data save error:", error);
    }
}

function saveData() {
    try {
        synchronizeStudentAssignments();
        window.localStorage.setItem(
            storageKey(),
            JSON.stringify(data)
        );

    } catch (error) {
        console.info("Browser storage is unavailable; using server data.");
    }

    void syncDataToServer();
    return true;
}

/* =========================================
   4. PERMISSION CHECKS
========================================= */

function isAdmin() {
    return currentRole === "Admin";
}

function getLoggedInTeacher() {
    if (isAdmin()) return null;

    const username = currentUsername.trim().toLowerCase();

    return data.teachers.find(teacher =>
        (teacher.username && teacher.username.toLowerCase() === username) ||
        teacher.name.toLowerCase() === username ||
        teacher.email.toLowerCase() === username
    ) || null;
}

function requireAdmin() {
    if (!isAdmin()) {
        alert("Only the Administrator can perform this action.");
        return false;
    }

    return true;
}

function updatePermissions() {
    document.querySelectorAll(".admin-only").forEach(element => {
        element.classList.toggle("hidden", !isAdmin());
    });

    document.querySelectorAll(".teacher-only").forEach(element => {
        element.classList.toggle(
            "hidden",
            isAdmin() || !getLoggedInTeacher()
        );
    });
}

/* =========================================
   5. CLASS MENU SETUP
========================================= */

function fillClassSelect(id, includeAll = false) {
    const select = $(id);

    if (!select) return;

    const previousValue = select.value;

    select.innerHTML = includeAll
        ? '<option value="">All Classes</option>'
        : '<option value="">Select Class</option>';

    SCHOOL_CLASSES.forEach(className => {
        const option = document.createElement("option");

        option.value = className;
        option.textContent = className;

        select.appendChild(option);
    });

    if (
        [...select.options].some(
            option => option.value === previousValue
        )
    ) {
        select.value = previousValue;
    }
}

function setupClassMenus() {
    fillClassSelect("attendanceClass");
    fillClassSelect("studentFilterClass", true);
    fillClassSelect("studentClass");
    fillClassSelect("teacherClass");
    fillClassSelect("reportClass", true);
    fillStudentTeacherSelect();
}

function getStudentTeacher(student) {
    if (!student) return null;

    if (student.assignedTeacherId) {
        const teacher = data.teachers.find(
            item => item.id === student.assignedTeacherId
        );
        if (teacher) return teacher;
    }

    return data.teachers.find(
        teacher => teacher.className === student.className
    ) || null;
}

function getTeacherForClass(className) {
    return data.teachers.find(
        teacher => teacher.className === className
    ) || null;
}

function synchronizeStudentAssignments() {
    const collections = [
        data.students,
        data.pendingStudents,
        data.archivedStudents
    ];

    collections.forEach(collection => {
        collection.forEach(student => {
            const teacher = getTeacherForClass(student.className);
            student.assignedTeacherId = teacher ? teacher.id : "";
        });
    });
}

function applyAutomaticAcademicPromotion() {
    if (
        !data.academicCalendar ||
        !data.academicCalendar.term3 ||
        !data.academicCalendar.term3.end
    ) return false;

    const today = todayString();
    const academicYear = data.academicYear;

    if (
        today < data.academicCalendar.term3.end ||
        data.promotedAcademicYears.includes(academicYear)
    ) {
        return false;
    }

    const promotedAt = new Date().toISOString();
    const history = [];

    data.students.forEach(student => {
        const nextClass = getNextClass(student.className);

        if (!nextClass) return;

        history.push({
            studentId: student.id,
            studentName: student.name,
            fromClass: student.className,
            toClass: nextClass,
            period: "Automatic End of Academic Year",
            academicYear,
            promotedAt
        });

        student.className = nextClass;
    });

    if (history.length) {
        data.promotionHistory.push(...history);
    }

    data.promotedAcademicYears.push(academicYear);
    synchronizeStudentAssignments();
    return history.length > 0;
}

function getTeacherName(student) {
    const studentTeacher = getStudentTeacher(student);
    return studentTeacher ? studentTeacher.name : "Unassigned";
}

function fillStudentTeacherSelect(className = "", selectedId = "") {
    const select = $("studentTeacher");
    if (!select) return;

    const classTeacher = getTeacherForClass(className);
    const teacherId = classTeacher ? classTeacher.id : (selectedId || "");

    select.innerHTML = '<option value="">Select Teacher</option>';

    if (classTeacher) {
        const option = document.createElement("option");
        option.value = classTeacher.id;
        option.textContent = `${classTeacher.name} - ${classTeacher.className}`;
        select.appendChild(option);
    }

    select.value =
        [...select.options].some(option => option.value === teacherId)
            ? teacherId
            : "";
    select.disabled = true;
}

function applyAssignedClassRestrictions() {
    const teacher = getLoggedInTeacher();
    if (!teacher) return;

    if ($("attendanceClass")) {
        $("attendanceClass").innerHTML =
            `<option value="${safeText(teacher.className || "")}">${safeText(teacher.className || "No Class Assigned")}</option>`;
        $("attendanceClass").value = teacher.className || "";
        $("attendanceClass").disabled = true;
    }

    if ($("studentFilterClass")) {
        $("studentFilterClass").innerHTML =
            `<option value="${safeText(teacher.className || "")}">${safeText(teacher.className || "No Class Assigned")}</option>`;
        $("studentFilterClass").value = teacher.className || "";
        $("studentFilterClass").disabled = true;
    }

    if ($("reportClass")) {
        $("reportClass").innerHTML =
            `<option value="${safeText(teacher.className || "")}">${safeText(teacher.className || "No Class Assigned")}</option>`;
        $("reportClass").value = teacher.className || "";
        $("reportClass").disabled = true;
    }
}

/* =========================================
   6. LOGIN
========================================= */

function showApplication(payload) {
    currentUsername = payload.username;
    currentRole = payload.role;
    currentSchoolSlug = payload.school.slug;

    $("loginPage").classList.add("hidden");
    $("app").classList.remove("hidden");

    $("userDisplay").textContent =
        `${currentUsername} (${currentRole})`;

    setupClassMenus();
    updatePermissions();
    applyAssignedClassRestrictions();

    showPage("dashboard");
}

async function restoreSession() {
    try {
        const payload = await apiRequest("/api/me");
        currentSchoolSlug = payload.school.slug;
        await loadServerData(payload.school.name);
        showApplication(payload);
    } catch (error) {
        console.info("No active school session.");
    }
}

on("loginForm", "submit", async event => {
    event.preventDefault();

    try {
        const payload = await apiRequest("/api/login", {
            method: "POST",
            body: {
                school_slug: $("schoolSlug").value.trim(),
                email: $("email").value.trim(),
                password: $("password").value,
                role: $("role").value,
            },
        });

        currentSchoolSlug = payload.school.slug;
        await loadServerData(payload.school.name);
        showApplication(payload);
    } catch (error) {
        alert(error.message);
    }
});

/* =========================================
   7. LOGOUT
========================================= */

on("logoutBtn", "click", async () => {
    try {
        await apiRequest("/api/logout", { method: "POST" });
    } catch (error) {
        console.error("Logout error:", error);
    }

    currentRole = "";
    currentUsername = "";
    currentSchoolSlug = "";

    $("app").classList.add("hidden");
    $("loginPage").classList.remove("hidden");

    $("password").value = "";
    $("email").value = "";

    setupClassMenus();

    const studentPanel = $("studentFormPanel");
    if (studentPanel) studentPanel.hidden = true;

    const teacherForm = $("teacherForm");
    if (teacherForm) teacherForm.hidden = true;
});

on("changePasswordBtn", "click", () => {
    showPage("changePassword");
});

on("changePasswordForm", "submit", async event => {
    event.preventDefault();

    const currentPassword = $("currentPassword").value;
    const newPassword = $("newPassword").value;
    const confirmPassword = $("confirmPassword").value;

    if (newPassword !== confirmPassword) {
        $("changePasswordMessage").textContent =
            "The new passwords do not match.";
        return;
    }

    try {
        const payload = await apiRequest("/api/account/password", {
            method: "PUT",
            body: {
                current_password: currentPassword,
                new_password: newPassword,
                confirm_password: confirmPassword,
            },
        });

        $("changePasswordForm").reset();
        $("changePasswordMessage").textContent = payload.message;
    } catch (error) {
        $("changePasswordMessage").textContent = error.message;
    }
});

/* =========================================
   8. PAGE NAVIGATION
========================================= */

function showPage(pageName) {
    if (pageName === "teachers" && !isAdmin()) {
        alert("You do not have permission to open this page.");
        return;
    }

    if (pageName === "studentApprovals" && !isAdmin()) {
        alert("Only the Administrator can approve student registrations.");
        return;
    }

    if (
        (pageName === "studentPromotion" ||
            pageName === "studentRecords") &&
        !isAdmin()
    ) {
        alert("Only the Administrator can manage student promotion and records.");
        return;
    }

    if (pageName === "settings" && !isAdmin()) {
        alert("Only the Administrator can open Settings.");
        return;
    }

    if (pageName === "gesCalendar" && !isAdmin()) {
        alert("Only the Administrator can manage GES academic activities.");
        return;
    }

    if (pageName === "announcements" && !isAdmin()) {
        alert("Only the Administrator can manage announcements.");
        return;
    }

    document.querySelectorAll(".page").forEach(page => {
        page.classList.toggle(
            "active",
            page.id === pageName
        );
    });

    document.querySelectorAll(".nav-link").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === pageName
        );
    });

    const activeSubLink = document.querySelector(
        `.nav-submenu [data-page="${pageName}"]`
    );

    if (activeSubLink) {
        const group = activeSubLink.closest(".nav-group");
        const submenu = group ? group.querySelector(".nav-submenu") : null;
        const parent = group ? group.querySelector(".nav-parent") : null;

        if (submenu) submenu.hidden = false;
        if (parent) parent.setAttribute("aria-expanded", "true");
    }

    if ($("sidebar")) {
        $("sidebar").classList.remove("open");
        $("sidebar").setAttribute("aria-hidden", "true");
    }

    const menuToggle = $("menuToggle");
    if (menuToggle) {
        menuToggle.setAttribute("aria-expanded", "false");
    }

    if (pageName === "attendance") renderAttendance();
    if (pageName === "students") renderStudents();
    if (pageName === "teachers") renderTeachers();
    if (pageName === "studentApprovals") renderStudentApprovals();
    if (pageName === "studentPromotion") renderPromotionPreview();
    if (pageName === "studentRecords") renderArchivedStudents();
    if (pageName === "classes") renderClasses();
    if (pageName === "reports") renderReports();
    if (pageName === "gesCalendar") renderAcademicActivities();
    if (pageName === "academicSchedule") {
        markVisibleAnnouncementsRead();
        renderTeacherAcademicSchedule();
        renderTeacherAnnouncements();
    }
    if (pageName === "announcements") {
        fillAnnouncementAudience();
        renderAnnouncements();
    }
    if (pageName === "dashboard") renderDashboard();
}

document.querySelectorAll(".nav-link").forEach(button => {
    button.addEventListener("click", () => {
        if (button.dataset.page) {
            showPage(button.dataset.page);
        }
    });
});

document.querySelectorAll(".nav-parent").forEach(button => {
    button.addEventListener("click", () => {
        const group = button.closest(".nav-group");
        const submenu = group ? group.querySelector(".nav-submenu") : null;
        if (!submenu) return;

        const isOpen = !submenu.hidden;
        submenu.hidden = isOpen;
        button.setAttribute("aria-expanded", isOpen ? "false" : "true");
    });
});

on("openUnreadAnnouncementsBtn", "click", () => {
    showPage("academicSchedule");
});

on("menuToggle", "click", () => {
    const sidebar = $("sidebar");
    if (!sidebar) return;

    const isOpen = sidebar.classList.toggle("open");
    sidebar.setAttribute("aria-hidden", isOpen ? "false" : "true");
    $("menuToggle").setAttribute("aria-expanded", isOpen ? "true" : "false");
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && $("sidebar")) {
        $("sidebar").classList.remove("open");
        $("sidebar").setAttribute("aria-hidden", "true");
        $("menuToggle").setAttribute("aria-expanded", "false");
    }
});

/* =========================================
   9. STUDENT MANAGEMENT
========================================= */

function renderStudents() {
    const search = $("studentSearch").value
        .trim()
        .toLowerCase();

    const loggedInTeacher = getLoggedInTeacher();
    const assignedClass = loggedInTeacher ? loggedInTeacher.className : "";
    const selectedClass = isAdmin()
        ? $("studentFilterClass").value
        : assignedClass;

    if (loggedInTeacher) {
        $("studentFilterClass").value = assignedClass;
        $("studentFilterClass").disabled = true;
    } else {
        $("studentFilterClass").disabled = false;
    }

    const students = data.students.filter(student => {
        const name = String(student.name || "").toLowerCase();
        const id = String(student.id || "").toLowerCase();

        const matchesSearch =
            name.includes(search) ||
            id.includes(search);

        const matchesClass =
            !selectedClass ||
            student.className === selectedClass;

        const matchesTeacher =
            isAdmin() ||
            (loggedInTeacher &&
                getStudentTeacher(student) &&
                getStudentTeacher(student).id === loggedInTeacher.id);

        return matchesSearch && matchesClass && matchesTeacher;
    });

    $("studentsTable").innerHTML = students.length
        ? students.map(student => `
            <tr>
                <td>${safeText(student.id)}</td>
                <td>${safeText(student.name)}</td>
                <td>${safeText(student.className)}</td>
                <td>${safeText(getTeacherName(student))}</td>
                <td>${safeText(student.guardian || "—")}</td>
                <td>${safeText(student.phone || "—")}</td>
                <td>${safeText(student.admissionType || "Returning")}</td>

                <td>
                    ${isAdmin()
                ? `
                            <button
                                class="btn primary"
                                data-edit-student="${safeText(student.id)}">
                                Edit
                            </button>

                            <button
                                class="btn danger"
                                data-delete-student="${safeText(student.id)}">
                                Archive
                            </button>
                        `
                : `<span>${safeText(getTeacherName(student))}</span>`
            }
                </td>
            </tr>
        `).join("")
        : '<tr><td colspan="8">No students found.</td></tr>';

    renderTeacherPendingStudents();
}

function renderTeacherPendingStudents() {
    const table = $("teacherPendingStudentsTable");
    if (!table) return;

    const loggedInTeacher = getLoggedInTeacher();
    if (isAdmin() || !loggedInTeacher) {
        table.innerHTML =
            '<tr><td colspan="5">Only assigned teachers can view pending students.</td></tr>';
        return;
    }

    const pending = data.pendingStudents.filter(student =>
        student.assignedTeacherId === loggedInTeacher.id ||
        student.submittedBy &&
        student.submittedBy.toLowerCase() === loggedInTeacher.name.toLowerCase()
    );

    table.innerHTML = pending.length
        ? pending.map(student => `
            <tr>
                <td>${safeText(student.id)}</td>
                <td>${safeText(student.name)}</td>
                <td>${safeText(student.className)}</td>
                <td>${safeText(student.guardian || "—")}</td>
                <td><span class="status pending">Pending Approval</span></td>
            </tr>
        `).join("")
        : '<tr><td colspan="5">No student requests are pending.</td></tr>';
}

/* Add student button.
   Both Admin and Teacher can register students.
*/

on("addStudentBtn", "click", () => {
    if (!isAdmin() && !getLoggedInTeacher()) {
        alert("Only registered teachers or the administrator can add students.");
        return;
    }

    $("studentForm").reset();

    $("originalStudentId").value = "";
    $("studentFormTitle").textContent = "Add Student";

    $("studentId").disabled = false;
    $("studentFormPanel").hidden = false;

    const loggedInTeacher = getLoggedInTeacher();
    if (loggedInTeacher) {
        $("studentClass").value = loggedInTeacher.className || "";
        $("studentClass").disabled = true;
        $("studentAdmissionType").value = "Returning";
        $("studentAdmissionType").disabled = true;
    } else {
        $("studentClass").disabled = false;
        $("studentAdmissionType").disabled = false;
    }

    fillStudentTeacherSelect($("studentClass").value);

    $("studentFormPanel").scrollIntoView({
        behavior: "smooth"
    });
});

on("cancelStudentBtn", "click", () => {
    $("studentFormPanel").hidden = true;
});

on("studentClass", "change", () => {
    fillStudentTeacherSelect($("studentClass").value);
});

/* Student table actions */

on("studentsTable", "click", event => {
    const editButton = event.target.closest(
        "[data-edit-student]"
    );

    const deleteButton = event.target.closest(
        "[data-delete-student]"
    );

    if (editButton) {
        if (!requireAdmin()) return;

        const id = editButton.dataset.editStudent;

        const student = data.students.find(
            item => item.id === id
        );

        if (!student) return;

        $("originalStudentId").value = student.id;
        $("studentId").value = student.id;

        $("studentId").disabled = true;

        $("studentName").value = student.name;
        $("studentClass").value = student.className;
        $("studentAdmissionType").value =
            student.admissionType || "Returning";
        $("studentAdmissionType").disabled = false;

        $("guardianName").value = student.guardian || "";
        $("guardianPhone").value = student.phone || "";
        fillStudentTeacherSelect(
            student.className,
            student.assignedTeacherId || ""
        );

        $("studentFormTitle").textContent = "Edit Student";

        $("studentFormPanel").hidden = false;

        $("studentFormPanel").scrollIntoView({
            behavior: "smooth"
        });
    }

    if (deleteButton) {
        if (!requireAdmin()) return;

        const id = deleteButton.dataset.deleteStudent;

        const student = data.students.find(
            item => item.id === id
        );

        if (!student) return;

        if (!confirm(`Archive ${student.name}? The record can be restored or permanently deleted later.`)) {
            return;
        }

        data.archivedStudents.push({
            ...student,
            archivedAt: new Date().toISOString()
        });

        data.students = data.students.filter(item => item.id !== id);

        Object.keys(data.attendance).forEach(key => {
            delete data.attendance[key][id];
        });

        if (saveData()) {
            renderAll();
            alert("Student archived successfully.");
        }
    }
});

/* Save student */

on("studentForm", "submit", event => {
    event.preventDefault();

    const originalId = $("originalStudentId").value;

    if (originalId && !requireAdmin()) {
        return;
    }

    const id = $("studentId").value.trim();
    const name = $("studentName").value.trim();
    const className = $("studentClass").value;

    const guardian = $("guardianName").value.trim();
    const phone = $("guardianPhone").value.trim();
    const admissionType = isAdmin()
        ? $("studentAdmissionType").value
        : "Returning";
    const assignedTeacher = getTeacherForClass(className);
    const assignedTeacherId = assignedTeacher ? assignedTeacher.id : "";

    if (!id || !name || !className || !assignedTeacherId) {
        alert("Complete all required fields, including the assigned teacher.");
        return;
    }

    const duplicate =
        data.students.some(student =>
            student.id.toLowerCase() === id.toLowerCase() &&
            student.id !== originalId
        ) ||
        data.pendingStudents.some(student =>
            student.id.toLowerCase() === id.toLowerCase()
        );

    if (duplicate) {
        alert("That student ID already exists.");
        return;
    }

    const student = {
        id,
        name,
        className,
        assignedTeacherId,
        admissionType,
        guardian,
        phone
    };

    if (originalId) {
        data.students = data.students.map(item =>
            item.id === originalId ? student : item
        );
    } else if (!isAdmin()) {
        data.pendingStudents.push({
            ...student,
            submittedBy: currentUsername || "Teacher",
            submittedAt: new Date().toISOString()
        });
    } else {
        data.students.push(student);
    }

    if (saveData()) {
        $("studentFormPanel").hidden = true;
        $("studentId").disabled = false;

        $("studentForm").reset();

        $("originalStudentId").value = "";

        renderAll();

        if (!originalId && !isAdmin()) {
            alert("Student submitted successfully. Administrator approval is required.");
        } else {
            alert(
                originalId
                    ? "Student updated successfully."
                    : "Student registered successfully."
            );
        }
    }
});

on("studentSearch", "input", renderStudents);
on("studentFilterClass", "change", renderStudents);

/* =========================================
   STUDENT APPROVALS
========================================= */

function renderStudentApprovals() {
    if (!isAdmin()) {
        $("studentApprovalsTable").innerHTML =
            '<tr><td colspan="8">Administrator access required.</td></tr>';
        return;
    }

    $("studentApprovalsTable").innerHTML = data.pendingStudents.length
        ? data.pendingStudents.map(student => `
            <tr>
                <td>${safeText(student.id)}</td>
                <td>${safeText(student.name)}</td>
                <td>${safeText(student.className)}</td>
                <td>${safeText(student.guardian || "—")}</td>
                <td>${safeText(student.phone || "—")}</td>
                <td>${safeText(getTeacherName(student))}</td>
                <td>${safeText(student.submittedBy || "Teacher")}</td>
                <td>
                    <button
                        class="btn primary"
                        data-approve-student="${safeText(student.id)}">
                        Approve
                    </button>
                    <button
                        class="btn danger"
                        data-reject-student="${safeText(student.id)}">
                        Reject
                    </button>
                </td>
            </tr>
        `).join("")
        : '<tr><td colspan="8">No student registrations are waiting for approval.</td></tr>';
}

on("studentApprovalsTable", "click", event => {
    const approveButton = event.target.closest("[data-approve-student]");
    const rejectButton = event.target.closest("[data-reject-student]");

    if (!approveButton && !rejectButton) return;
    if (!requireAdmin()) return;

    const id = approveButton
        ? approveButton.dataset.approveStudent
        : rejectButton.dataset.rejectStudent;

    const pending = data.pendingStudents.find(student => student.id === id);
    if (!pending) return;

    if (approveButton) {
        const alreadyApproved = data.students.some(student => student.id === id);

        if (alreadyApproved) {
            alert("This student ID is already approved.");
            return;
        }

        data.students.push({
            id: pending.id,
            name: pending.name,
            className: pending.className,
            assignedTeacherId: pending.assignedTeacherId || "",
            guardian: pending.guardian,
            phone: pending.phone
        });

        data.pendingStudents = data.pendingStudents.filter(student => student.id !== id);

        if (saveData()) {
            renderAll();
            alert(`${pending.name} was approved and registered.`);
        }
    } else {
        if (!confirm(`Reject ${pending.name}'s registration?`)) return;

        data.pendingStudents = data.pendingStudents.filter(student => student.id !== id);

        if (saveData()) {
            renderAll();
            alert("Student registration rejected.");
        }
    }
});

/* =========================================
   STUDENT PROMOTION AND RECORDS
========================================= */

function getNextClass(className) {
    const index = SCHOOL_CLASSES.indexOf(className);

    if (index < 0 || index === SCHOOL_CLASSES.length - 1) {
        return "";
    }

    return SCHOOL_CLASSES[index + 1];
}

function renderPromotionPreview() {
    if (!isAdmin()) return;

    const promotable = data.students.filter(student =>
        getNextClass(student.className)
    );

    $("promotionPreviewTable").innerHTML = promotable.length
        ? promotable.map(student => `
            <tr>
                <td>${safeText(student.id)}</td>
                <td>${safeText(student.name)}</td>
                <td>${safeText(student.className)}</td>
                <td>${safeText(getNextClass(student.className))}</td>
            </tr>
        `).join("")
        : '<tr><td colspan="4">No approved students are eligible for promotion.</td></tr>';
}

on("promotionPeriod", "change", renderPromotionPreview);

on("promoteStudentsBtn", "click", () => {
    if (!requireAdmin()) return;

    const period = $("promotionPeriod").value;
    const promotable = data.students.filter(student =>
        getNextClass(student.className)
    );

    if (!promotable.length) {
        alert("No approved students are eligible for promotion.");
        return;
    }

    if (!confirm(
        `Promote ${promotable.length} student(s) to the next class at ${period}?`
    )) {
        return;
    }

    const promotedAt = new Date().toISOString();

    const history = promotable.map(student => ({
        studentId: student.id,
        studentName: student.name,
        fromClass: student.className,
        toClass: getNextClass(student.className),
        period,
        promotedAt
    }));

    data.students = data.students.map(student => ({
        ...student,
        className: getNextClass(student.className) || student.className
    }));
    data.promotionHistory.push(...history);

    if (saveData()) {
        renderAll();
        alert("Students promoted successfully.");
    }
});

function renderArchivedStudents() {
    if (!isAdmin()) return;

    $("archivedStudentsTable").innerHTML = data.archivedStudents.length
        ? data.archivedStudents.map(student => `
            <tr>
                <td>${safeText(student.id)}</td>
                <td>${safeText(student.name)}</td>
                <td>${safeText(student.className)}</td>
                <td>${student.archivedAt
                ? safeText(new Date(student.archivedAt).toLocaleDateString())
                : "—"}</td>
                <td>
                    <button
                        class="btn secondary"
                        data-restore-student="${safeText(student.id)}">
                        Restore
                    </button>
                    <button
                        class="btn danger"
                        data-permanent-delete-student="${safeText(student.id)}">
                        Permanently Delete
                    </button>
                </td>
            </tr>
        `).join("")
        : '<tr><td colspan="5">No archived student records.</td></tr>';
}

on("archivedStudentsTable", "click", event => {
    const restoreButton = event.target.closest("[data-restore-student]");
    const deleteButton = event.target.closest("[data-permanent-delete-student]");

    if (!restoreButton && !deleteButton) return;
    if (!requireAdmin()) return;

    const id = restoreButton
        ? restoreButton.dataset.restoreStudent
        : deleteButton.dataset.permanentDeleteStudent;

    const student = data.archivedStudents.find(item => item.id === id);
    if (!student) return;

    if (restoreButton) {
        if (!confirm(`Restore ${student.name} to the active student list?`)) return;

        data.students.push({
            id: student.id,
            name: student.name,
            className: student.className,
            assignedTeacherId: student.assignedTeacherId || "",
            guardian: student.guardian || "",
            phone: student.phone || ""
        });
        data.archivedStudents = data.archivedStudents.filter(item => item.id !== id);

        if (saveData()) {
            renderAll();
            alert("Student restored successfully.");
        }
    } else {
        if (!confirm(
            `PERMANENTLY delete ${student.name} and their stored record? This cannot be undone.`
        )) return;

        data.archivedStudents = data.archivedStudents.filter(item => item.id !== id);

        if (saveData()) {
            renderAll();
            alert("Student record permanently deleted.");
        }
    }
});

/* =========================================
   10. ATTENDANCE MANAGEMENT
========================================= */

function attendanceKey(className, date) {
    return `${className}__${date}`;
}

function renderAttendance() {
    if (!$("attendanceDate").value) {
        $("attendanceDate").value = todayString();
    }

    const loggedInTeacher = getLoggedInTeacher();
    const className = isAdmin()
        ? $("attendanceClass").value
        : (loggedInTeacher ? loggedInTeacher.className : "");

    if (!isAdmin() && loggedInTeacher) {
        $("attendanceClass").value = loggedInTeacher.className || "";
        $("attendanceClass").disabled = true;
    }
    const date = $("attendanceDate").value;

    const saved =
        data.attendance[attendanceKey(className, date)] || {};

    const students = data.students.filter(student =>
        student.className === className &&
        (isAdmin() ||
            getStudentTeacher(student) &&
            getStudentTeacher(student).id === loggedInTeacher.id)
    );

    $("attendanceTable").innerHTML = students.length
        ? students.map((student, index) => {
            const status = saved[student.id] || "";

            return `
                <tr>
                    <td>${index + 1}</td>
                    <td>${safeText(student.id)}</td>
                    <td>${safeText(student.name)}</td>

                    ${["Present", "Absent", "Late"].map(value => `
                        <td>
                            <input
                                class="attendance-radio"
                                type="radio"
                                name="status_${safeText(student.id)}"
                                value="${value}"
                                ${status === value ? "checked" : ""}
                                aria-label="${value} for ${safeText(student.name)}"
                            >
                        </td>
                    `).join("")}
                </tr>
            `;
        }).join("")
        : '<tr><td colspan="6">No students in this class. Add students first.</td></tr>';
}

on("attendanceClass", "change", renderAttendance);
on("attendanceDate", "change", renderAttendance);

on("saveAttendance", "click", () => {
    const loggedInTeacher = getLoggedInTeacher();
    const className = isAdmin()
        ? $("attendanceClass").value
        : (loggedInTeacher ? loggedInTeacher.className : "");
    const date = $("attendanceDate").value;

    if (!className || !date) {
        alert("Select a class and date.");
        return;
    }

    const students = data.students.filter(student =>
        student.className === className &&
        (isAdmin() ||
            getStudentTeacher(student) &&
            getStudentTeacher(student).id === loggedInTeacher.id)
    );

    if (!students.length) {
        alert("There are no students in this class.");
        return;
    }

    const records = {};
    let unmarked = 0;

    students.forEach(student => {
        const selected = document.querySelector(
            `input[name="status_${CSS.escape(student.id)}"]:checked`
        );

        if (selected) {
            records[student.id] = selected.value;
        } else {
            unmarked++;
        }
    });

    if (
        unmarked &&
        !confirm(
            `${unmarked} student(s) are unmarked. Save anyway?`
        )
    ) {
        return;
    }

    data.attendance[attendanceKey(className, date)] = records;

    if (saveData()) {
        alert("Attendance saved successfully.");

        renderAll();
        renderAttendance();
    }
});

/* =========================================
   11. TEACHER MANAGEMENT
========================================= */

on("addTeacherBtn", "click", () => {
    if (!requireAdmin()) return;

    $("teacherForm").reset();
    $("teacherForm").hidden = false;

    $("teacherForm").scrollIntoView({
        behavior: "smooth"
    });
});

on("cancelTeacherBtn", "click", () => {
    $("teacherForm").hidden = true;
});

on("teacherForm", "submit", async event => {
    event.preventDefault();

    if (!requireAdmin()) return;

    const name = $("teacherName").value.trim();
    const email = $("teacherEmail").value.trim();
    const password = $("teacherPassword").value;
    const className = $("teacherClass").value;
    const phone = $("teacherPhone").value.trim();

    if (!name || !email || password.length < 8) {
        alert("Enter the teacher's name, email and an 8+ character password.");
        return;
    }

    const duplicate = data.teachers.some(teacher =>
        teacher.email.toLowerCase() === email.toLowerCase()
    );

    if (duplicate) {
        alert("That teacher email already exists.");
        return;
    }

    try {
        const payload = await apiRequest("/api/users", {
            method: "POST",
            body: {
                username: email,
                email,
                password,
                name,
                class_name: className,
                phone,
            },
        });

        data.teachers.push({
            id: payload.user.id,
            username: payload.user.username,
            name: payload.user.name,
            email: payload.user.email,
            className: payload.user.class_name,
            phone: payload.user.phone
        });

        if (saveData()) {
            $("teacherForm").reset();
            $("teacherForm").hidden = true;

            renderAll();
            alert("Teacher account created successfully.");
        }
    } catch (error) {
        alert(error.message);
    }
});

function renderTeachers() {
    if (!isAdmin()) {
        $("teachersTable").innerHTML =
            '<tr><td colspan="5">Administrator access required.</td></tr>';

        return;
    }

    $("teachersTable").innerHTML = data.teachers.length
        ? data.teachers.map(teacher => `
            <tr>
                <td>${safeText(teacher.name)}</td>
                <td>${safeText(teacher.email)}</td>
                <td>${safeText(teacher.className || "—")}</td>
                <td>${safeText(teacher.phone || "—")}</td>

                <td>
                    <button
                        class="btn danger"
                        data-delete-teacher="${safeText(teacher.id)}">
                        Delete
                    </button>
                </td>
            </tr>
        `).join("")
        : '<tr><td colspan="5">No teachers registered.</td></tr>';
}

on("teachersTable", "click", async event => {
    const button = event.target.closest(
        "[data-delete-teacher]"
    );

    if (!button) return;
    if (!requireAdmin()) return;

    const id = button.dataset.deleteTeacher;

    const teacher = data.teachers.find(
        item => item.id === id
    );

    if (!teacher) return;

    if (confirm(`Delete ${teacher.name}?`)) {
        const serverId = Number(id);

        try {
            if (Number.isInteger(serverId)) {
                await apiRequest(`/api/users/${serverId}`, {
                    method: "DELETE",
                });
            }
        } catch (error) {
            alert(error.message);
            return;
        }

        data.teachers = data.teachers.filter(
            item => item.id !== id
        );

        if (saveData()) {
            renderAll();
            alert("Teacher deleted successfully.");
        }
    }
});

/* =========================================
   12. CLASSES
========================================= */

function renderClasses() {
    const loggedInTeacher = getLoggedInTeacher();
    const visibleClasses = isAdmin()
        ? SCHOOL_CLASSES
        : SCHOOL_CLASSES.filter(className =>
            loggedInTeacher &&
            loggedInTeacher.className === className
        );

    $("classesGrid").innerHTML = visibleClasses.map(className => {
        const count = data.students.filter(student =>
            student.className === className &&
            (isAdmin() ||
                getStudentTeacher(student) &&
                getStudentTeacher(student).id === loggedInTeacher.id)
        ).length;

        return `
            <article class="class-card">
                <h2>${safeText(className)}</h2>

                <p>${count} student(s)</p>

                <button
                    class="btn primary"
                    data-take-attendance="${safeText(className)}">
                    Take Attendance
                </button>
            </article>
        `;
    }).join("");
}

on("classesGrid", "click", event => {
    const button = event.target.closest(
        "[data-take-attendance]"
    );

    if (!button) return;

    $("attendanceClass").value =
        button.dataset.takeAttendance;

    showPage("attendance");
    renderAttendance();
});

/* =========================================
   13. DASHBOARD
========================================= */

function renderDashboard() {
    updateUnreadAnnouncementUI();
    const today = todayString();
    const loggedInTeacher = getLoggedInTeacher();
    const visibleStudents = isAdmin()
        ? data.students
        : data.students.filter(student =>
            loggedInTeacher &&
            getStudentTeacher(student) &&
            getStudentTeacher(student).id === loggedInTeacher.id
        );

    let marked = 0;
    let present = 0;
    let absent = 0;

    Object.entries(data.attendance).forEach(([key, records]) => {
        if (!key.endsWith("__" + today)) return;

        Object.entries(records).forEach(([studentId, status]) => {
            if (!visibleStudents.some(student => student.id === studentId)) {
                return;
            }

            marked++;

            if (status === "Present") present++;
            if (status === "Absent") absent++;
        });
    });

    $("totalStudents").textContent = visibleStudents.length;
    $("markedToday").textContent = marked;
    $("presentToday").textContent = present;
    $("absentToday").textContent = absent;

    $("todayDate").textContent =
        new Date().toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
            year: "numeric"
        });

    const currentTerm = getCurrentGESTerm(today);
    $("currentTerm").textContent =
        currentTerm ? currentTerm.name : "Vacation";

    $("recentStudents").innerHTML = visibleStudents.length
        ? [...visibleStudents]
            .slice(-5)
            .reverse()
            .map(student => `
                <tr>
                    <td>${safeText(student.id)}</td>
                    <td>${safeText(student.name)}</td>
                    <td>${safeText(student.className)}</td>
                </tr>
            `).join("")
        : '<tr><td colspan="3">No students registered.</td></tr>';

    const assignmentRows = data.teachers.length
        ? data.teachers.map(teacher => {
            const studentCount = data.students.filter(student =>
                getStudentTeacher(student) &&
                getStudentTeacher(student).id === teacher.id
            ).length;

            return `
                <tr>
                    <td>${safeText(teacher.name)}</td>
                    <td>${safeText(teacher.className || "All Classes")}</td>
                    <td>${studentCount}</td>
                </tr>
            `;
        }).join("")
        : '<tr><td colspan="3">No teachers assigned.</td></tr>';

    $("teacherAssignmentTable").innerHTML = assignmentRows;

    $("classOverview").innerHTML =
        SCHOOL_CLASSES
            .filter(className =>
                isAdmin() ||
                !loggedInTeacher ||
                className === loggedInTeacher.className
            )
            .map(className => {
                const total = visibleStudents.filter(student =>
                    student.className === className
                ).length;

                const records =
                    data.attendance[
                    attendanceKey(className, today)
                    ] || {};

                const classMarked = Object.keys(records).length;

                const percentage = total
                    ? Math.min(100, Math.round(classMarked / total * 100))
                    : 0;

                return `
                <div style="margin-bottom:14px">
                    <strong>${safeText(className)}</strong>

                    <span style="float:right">
                        ${classMarked}/${total} marked
                    </span>

                    <div style="
                        height:8px;
                        background:#e8edf4;
                        border-radius:8px;
                        margin-top:6px
                    ">
                        <div style="
                            height:8px;
                            width:${percentage}%;
                            background:#164b87;
                            border-radius:8px
                        "></div>
                    </div>
                </div>
            `;
            }).join("");
}

/* =========================================
   14. REPORTS
========================================= */

function getReportRows() {
    const loggedInTeacher = getLoggedInTeacher();
    const selectedClass = isAdmin()
        ? $("reportClass").value
        : (loggedInTeacher ? loggedInTeacher.className : "");
    const selectedDate = $("reportDate").value;

    const rows = [];

    Object.entries(data.attendance).forEach(([key, records]) => {
        const [className, date] = key.split("__");

        if (selectedClass && className !== selectedClass) {
            return;
        }

        if (selectedDate && date !== selectedDate) {
            return;
        }

        Object.entries(records).forEach(([studentId, status]) => {
            const student = data.students.find(item =>
                item.id === studentId
            );

            if (student) {
                if (
                    !isAdmin() &&
                    (!loggedInTeacher ||
                        getStudentTeacher(student) &&
                        getStudentTeacher(student).id !== loggedInTeacher.id)
                ) {
                    return;
                }

                rows.push({
                    date,
                    className,
                    student,
                    status
                });
            }
        });
    });

    return rows.sort((a, b) =>
        b.date.localeCompare(a.date)
    );
}

function renderReports() {
    const rows = getReportRows();

    $("reportsTable").innerHTML = rows.length
        ? rows.map(row => `
            <tr>
                <td>${safeText(row.date)}</td>
                <td>${safeText(row.className)}</td>
                <td>${safeText(row.student.id)}</td>
                <td>${safeText(row.student.name)}</td>
                <td>${safeText(row.status)}</td>
            </tr>
        `).join("")
        : '<tr><td colspan="5">No attendance records found.</td></tr>';
}

on("reportClass", "change", renderReports);
on("reportDate", "change", renderReports);

/* =========================================
   TEACHER SCHEDULE AND ANNOUNCEMENTS
========================================= */

function renderTeacherAcademicSchedule() {
    const table = $("teacherActivitiesTable");
    if (!table) return;

    const activities = data.academicActivities
        .filter(activity =>
            activity.academicYear === data.academicYear
        )
        .sort((a, b) =>
            a.startDate.localeCompare(b.startDate)
        );

    table.innerHTML = activities.length
        ? activities.map(activity => `
            <tr>
                <td>${safeText(activity.scope)}</td>
                <td>${safeText(activity.title)}</td>
                <td>${safeText(activity.startDate)} to ${safeText(activity.endDate)}</td>
                <td>${safeText(activity.description || "—")}</td>
            </tr>
        `).join("")
        : '<tr><td colspan="4">No academic activities have been published.</td></tr>';
}

function getVisibleTeacherAnnouncements() {
    if (isAdmin()) return [];

    const teacher = getLoggedInTeacher();
    if (!teacher) return [];

    return data.announcements
        .filter(item =>
            item.audience === "All Teachers" ||
            item.audience === teacher.className
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function getUnreadAnnouncementCount() {
    const teacher = getLoggedInTeacher();
    if (!teacher) return 0;

    return getVisibleTeacherAnnouncements().filter(item =>
        !(item.readBy || []).includes(teacher.id)
    ).length;
}

function updateUnreadAnnouncementUI() {
    const unreadCount = getUnreadAnnouncementCount();
    const badge = $("unreadAnnouncementBadge");
    const prompt = $("unreadAnnouncementPrompt");
    const promptTitle = $("unreadAnnouncementPromptTitle");

    if (badge) {
        badge.textContent = String(unreadCount);
        badge.classList.toggle("hidden", unreadCount === 0);
    }

    if (prompt) {
        prompt.classList.toggle("hidden", unreadCount === 0);

        if (promptTitle) {
            promptTitle.textContent = unreadCount === 1
                ? "You have 1 unread announcement"
                : `You have ${unreadCount} unread announcements`;
        }
    }
}

function markVisibleAnnouncementsRead() {
    const teacher = getLoggedInTeacher();
    if (!teacher) return false;

    let changed = false;

    getVisibleTeacherAnnouncements().forEach(item => {
        item.readBy = Array.isArray(item.readBy) ? item.readBy : [];

        if (!item.readBy.includes(teacher.id)) {
            item.readBy.push(teacher.id);
            changed = true;
        }
    });

    if (changed) saveData();
    updateUnreadAnnouncementUI();
    return changed;
}

function renderTeacherAnnouncements() {
    const table = $("teacherAnnouncementsTable");
    if (!table) return;

    if (isAdmin()) {
        table.innerHTML =
            '<tr><td colspan="3">Open the Announcements page to manage notices.</td></tr>';
        return;
    }

    const teacher = getLoggedInTeacher();
    const announcements = getVisibleTeacherAnnouncements();

    table.innerHTML = announcements.length
        ? announcements.map(item => `
            <tr>
                <td>${safeText(item.createdDate)}</td>
                <td>${safeText(item.title)}</td>
                <td>${safeText(item.message)}</td>
            </tr>
        `).join("")
        : '<tr><td colspan="3">No announcements are available.</td></tr>';
}

function fillAnnouncementAudience() {
    const select = $("announcementAudience");
    if (!select) return;

    const previousValue = select.value;
    select.innerHTML =
        '<option value="All Teachers">All Teachers</option>';

    SCHOOL_CLASSES.forEach(className => {
        const hasTeacher = data.teachers.some(
            teacher => teacher.className === className
        );
        if (!hasTeacher) return;

        const option = document.createElement("option");
        option.value = className;
        option.textContent = `${className} Teachers`;
        select.appendChild(option);
    });

    if (
        [...select.options].some(
            option => option.value === previousValue
        )
    ) {
        select.value = previousValue;
    }
}

function renderAnnouncements() {
    if (!isAdmin()) return;

    const announcements = [...data.announcements].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt)
    );

    $("announcementsTable").innerHTML = announcements.length
        ? announcements.map(item => `
            <tr>
                <td>${safeText(item.createdDate)}</td>
                <td>${safeText(item.audience)}</td>
                <td>${safeText(item.title)}</td>
                <td>${safeText(item.message)}</td>
                <td>
                    <button
                        class="btn danger"
                        data-delete-announcement="${safeText(item.id)}">
                        Delete
                    </button>
                </td>
            </tr>
        `).join("")
        : '<tr><td colspan="5">No announcements have been published.</td></tr>';
}

on("announcementForm", "submit", event => {
    event.preventDefault();
    if (!requireAdmin()) return;

    const audience = $("announcementAudience").value;
    const title = $("announcementTitle").value.trim();
    const message = $("announcementMessage").value.trim();

    if (!audience || !title || !message) {
        alert("Select an audience and complete the title and message.");
        return;
    }

    const now = new Date();
    data.announcements.push({
        id: "ANN-" + now.getTime(),
        audience,
        title,
        message,
        readBy: [],
        createdAt: now.toISOString(),
        createdDate: now.toLocaleDateString()
    });

    if (saveData()) {
        $("announcementForm").reset();
        fillAnnouncementAudience();
        renderAnnouncements();
        alert("Announcement published.");
    }
});

on("cancelAnnouncementBtn", "click", () => {
    $("announcementForm").reset();
    fillAnnouncementAudience();
});

on("announcementsTable", "click", event => {
    const button = event.target.closest("[data-delete-announcement]");
    if (!button) return;
    if (!requireAdmin()) return;

    const id = button.dataset.deleteAnnouncement;
    const announcement = data.announcements.find(item => item.id === id);
    if (!announcement) return;

    if (confirm(`Delete "${announcement.title}"?`)) {
        data.announcements =
            data.announcements.filter(item => item.id !== id);

        if (saveData()) {
            renderAnnouncements();
            alert("Announcement deleted.");
        }
    }
});

/* =========================================
   GES ACADEMIC ACTIVITIES
========================================= */

function renderAcademicActivities() {
    if (!isAdmin()) return;

    const scope = $("activityFilterScope").value;
    const activities = data.academicActivities
        .filter(activity => !scope || activity.scope === scope)
        .sort((a, b) => {
            if (a.startDate !== b.startDate) {
                return a.startDate.localeCompare(b.startDate);
            }
            return a.scope.localeCompare(b.scope);
        });

    $("academicActivitiesTable").innerHTML = activities.length
        ? activities.map(activity => `
            <tr>
                <td>${safeText(activity.academicYear)}</td>
                <td>${safeText(activity.scope)}</td>
                <td>${safeText(activity.title)}</td>
                <td>${safeText(activity.startDate)} to ${safeText(activity.endDate)}</td>
                <td>${safeText(activity.description || "—")}</td>
                <td>
                    <button
                        class="btn primary"
                        data-edit-academic-activity="${safeText(activity.id)}">
                        Edit
                    </button>
                    <button
                        class="btn danger"
                        data-delete-academic-activity="${safeText(activity.id)}">
                        Delete
                    </button>
                </td>
            </tr>
        `).join("")
        : '<tr><td colspan="6">No GES academic activities have been entered.</td></tr>';
}

on("activityFilterScope", "change", renderAcademicActivities);

on("academicActivityForm", "submit", event => {
    event.preventDefault();
    if (!requireAdmin()) return;

    const id = $("academicActivityId").value;
    const scope = $("activityScope").value;
    const title = $("activityTitle").value.trim();
    const startDate = $("activityStart").value;
    const endDate = $("activityEnd").value;
    const description = $("activityDescription").value.trim();

    if (!scope || !title || !startDate || !endDate) {
        alert("Complete the scope, activity title, and dates.");
        return;
    }

    if (startDate > endDate) {
        alert("The activity start date cannot be after the end date.");
        return;
    }

    if (scope !== "Academic Year") {
        const term = data.academicCalendar[
            scope === "Term 1"
                ? "term1"
                : scope === "Term 2"
                    ? "term2"
                    : "term3"
        ];

        if (
            term &&
            (startDate < term.start || endDate > term.end)
        ) {
            alert(
                `${scope} activities must fall within the configured ${scope} opening and closing dates.`
            );
            return;
        }
    }

    const activity = {
        id: id || "ACT-" + Date.now(),
        academicYear: data.academicYear,
        scope,
        title,
        startDate,
        endDate,
        description
    };

    if (id) {
        data.academicActivities = data.academicActivities.map(item =>
            item.id === id ? activity : item
        );
    } else {
        data.academicActivities.push(activity);
    }

    if (saveData()) {
        $("academicActivityForm").reset();
        $("academicActivityId").value = "";
        renderAcademicActivities();
        alert(id ? "Academic activity updated." : "Academic activity added.");
    }
});

on("cancelAcademicActivityBtn", "click", () => {
    $("academicActivityForm").reset();
    $("academicActivityId").value = "";
});

on("academicActivitiesTable", "click", event => {
    const editButton = event.target.closest("[data-edit-academic-activity]");
    const deleteButton = event.target.closest("[data-delete-academic-activity]");

    if (!editButton && !deleteButton) return;
    if (!requireAdmin()) return;

    const id = editButton
        ? editButton.dataset.editAcademicActivity
        : deleteButton.dataset.deleteAcademicActivity;
    const activity = data.academicActivities.find(item => item.id === id);
    if (!activity) return;

    if (editButton) {
        $("academicActivityId").value = activity.id;
        $("activityScope").value = activity.scope;
        $("activityTitle").value = activity.title;
        $("activityStart").value = activity.startDate;
        $("activityEnd").value = activity.endDate;
        $("activityDescription").value = activity.description || "";
        $("academicActivityForm").scrollIntoView({ behavior: "smooth" });
        return;
    }

    if (confirm(`Delete "${activity.title}"?`)) {
        data.academicActivities =
            data.academicActivities.filter(item => item.id !== id);

        if (saveData()) {
            renderAcademicActivities();
            alert("Academic activity deleted.");
        }
    }
});

/* =========================================
   15. CSV EXPORT
========================================= */

on("exportReport", "click", () => {
    const rows = getReportRows();

    if (!rows.length) {
        alert("There are no attendance records to export.");
        return;
    }

    const csvRows = [
        [
            "Date",
            "Class",
            "Student ID",
            "Student Name",
            "Status"
        ],

        ...rows.map(row => [
            row.date,
            row.className,
            row.student.id,
            row.student.name,
            row.status
        ])
    ];

    const csv = csvRows.map(row =>
        row.map(value =>
            '"' + String(value).replace(/"/g, '""') + '"'
        ).join(",")
    ).join("\r\n");

    const blob = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = window.URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = "school-attendance-report.csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.URL.revokeObjectURL(url);
});

/* =========================================
   16. SCHOOL SETTINGS
========================================= */

on("settingsForm", "submit", event => {
    event.preventDefault();

    if (!requireAdmin()) return;

    const schoolName = $("schoolName").value.trim();
    const academicCalendar = {
        term1: {
            name: "Term 1",
            start: $("term1Start").value,
            end: $("term1End").value
        },
        term2: {
            name: "Term 2",
            start: $("term2Start").value,
            end: $("term2End").value
        },
        term3: {
            name: "Term 3",
            start: $("term3Start").value,
            end: $("term3End").value
        }
    };

    if (!schoolName) {
        alert("Enter the school name.");
        return;
    }

    const terms = Object.values(academicCalendar);
    if (terms.some(term => !term.start || !term.end)) {
        alert("Enter opening and closing dates for all three terms.");
        return;
    }

    if (terms.some(term => term.start > term.end)) {
        alert("A term opening date cannot be after its closing date.");
        return;
    }

    if (
        terms[0].end >= terms[1].start ||
        terms[1].end >= terms[2].start
    ) {
        alert("The three terms must be in chronological order without overlapping.");
        return;
    }

    data.schoolName = schoolName;

    // Automatically update the academic year.
    // Academic year starts in September.
    data.academicYear = getAcademicYear();
    data.academicCalendar = academicCalendar;

    $("academicYear").value = data.academicYear;

    if (saveData()) {
        $("footerSchoolName").textContent =
            data.schoolName;

        $("settingsMessage").textContent =
            "School settings saved successfully.";
    }
});

/* =========================================
   17. RENDER ALL APPLICATION SECTIONS
========================================= */

function renderAll() {
    if (applyAutomaticAcademicPromotion()) {
        saveData();
    }
    synchronizeStudentAssignments();
    updateUnreadAnnouncementUI();

    $("schoolName").value = data.schoolName;
    $("academicYear").value = data.academicYear;
    $("term1Start").value = data.academicCalendar.term1.start;
    $("term1End").value = data.academicCalendar.term1.end;
    $("term2Start").value = data.academicCalendar.term2.start;
    $("term2End").value = data.academicCalendar.term2.end;
    $("term3Start").value = data.academicCalendar.term3.start;
    $("term3End").value = data.academicCalendar.term3.end;

    $("footerSchoolName").textContent =
        "CHRIS X TECH SOLUTION";

    $("footerYear").textContent =
        "@ 2025";

    applyAssignedClassRestrictions();

    fillStudentTeacherSelect(
        ($("studentClass") ? $("studentClass").value : ""),
        ($("studentTeacher") ? $("studentTeacher").value : "")
    );

    renderDashboard();
    renderStudents();
    renderAttendance();
    renderTeachers();
    renderStudentApprovals();
    renderPromotionPreview();
    renderArchivedStudents();
    renderClasses();
    renderReports();
    renderAcademicActivities();
    fillAnnouncementAudience();
    renderAnnouncements();
    renderTeacherAcademicSchedule();
    renderTeacherAnnouncements();
}

/* =========================================
   18. START APPLICATION
========================================= */

setupClassMenus();

if ($("attendanceDate")) {
    $("attendanceDate").value = todayString();
}

if ($("reportDate")) {
    $("reportDate").value = "";
}

renderAll();
void restoreSession();

console.log(
    "CHRIS X School Attendance System loaded successfully."
);