"use strict";

const $ = id => document.getElementById(id);

function csrfToken() {
    return $("platformLoginForm")
        ? document.querySelector('meta[name="csrf-token"]').content
        : "";
}

async function apiRequest(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = {
        ...(options.headers || {}),
    };

    if (method !== "GET" && method !== "HEAD") {
        headers["X-CSRFToken"] = csrfToken();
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

function showAdminPanel() {
    $("platformLoginScreen").classList.add("hidden");
    $("platformAdminPanel").classList.remove("hidden");
}

async function loadSchools() {
    const payload = await apiRequest("/api/platform/schools");

    $("schoolsTable").innerHTML = payload.schools.length
        ? payload.schools.map(school => `
            <tr>
                <td>${escapeText(school.name)}</td>
                <td>${escapeText(school.slug)}</td>
                <td>${school.active ? "Active" : "Inactive"}</td>
                <td>${escapeText(new Date(school.created_at).toLocaleString())}</td>
            </tr>
        `).join("")
        : '<tr><td colspan="4">No schools have been created.</td></tr>';
}

function escapeText(value) {
    return String(value === null || value === undefined ? "" : value)
        .replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
        })[character]);
}

$("platformLoginForm").addEventListener("submit", async event => {
    event.preventDefault();

    try {
        await apiRequest("/api/platform/login", {
            method: "POST",
            body: {
                username: $("platformUsername").value.trim(),
                password: $("platformPassword").value,
            },
        });

        showAdminPanel();
        await loadSchools();
    } catch (error) {
        alert(error.message);
    }
});

$("createSchoolForm").addEventListener("submit", async event => {
    event.preventDefault();

    try {
        await apiRequest("/api/platform/schools", {
            method: "POST",
            body: {
                name: $("schoolName").value.trim(),
                slug: $("schoolSlug").value.trim().toLowerCase(),
                admin_email: $("adminEmail").value.trim(),
                admin_password: $("adminPassword").value,
            },
        });

        $("createSchoolForm").reset();
        $("createSchoolMessage").textContent =
            "School account created successfully.";
        await loadSchools();
    } catch (error) {
        $("createSchoolMessage").textContent = error.message;
    }
});

$("platformLogout").addEventListener("click", async () => {
    try {
        await apiRequest("/api/platform/logout", { method: "POST" });
    } finally {
        $("platformAdminPanel").classList.add("hidden");
        $("platformLoginScreen").classList.remove("hidden");
        $("platformPassword").value = "";
    }
});

async function restorePlatformSession() {
    try {
        await apiRequest("/api/platform/me");
        showAdminPanel();
        await loadSchools();
    } catch (error) {
        console.info("No active Platform Super Admin session.");
    }
}

void restorePlatformSession();
