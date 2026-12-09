"""Interview email templates: sanitizing, admin-only management, snapshots and rendering.

Synthetic records and dry-run delivery only; no live provider calls.
"""

import json
from datetime import timedelta

import pytest

from tests.test_recruitment import client, headers, schedule  # noqa: F401  (fixture)
from app.models.recruitment import now
from app.services import interview_templates as templates
from app.services import recruitment_worker as worker

BASE = "/api/hiring-workflow"
PRESETS = {p["id"]: p for p in templates.PRESETS}
CANDIDATE = {**PRESETS["premium-candidate"], "id": "cand-invite", "name": "Candidate invite"}
COMPANY = {**PRESETS["premium-company"], "id": "staff-invite", "name": "Interviewer invite"}


async def save(client, items, revision=0, role="admin"):
    return await client.put(
        BASE + "/settings",
        headers=headers(role),
        json={"expectedRevision": revision, "templates": items, "defaultRejectionId": None},
    )


async def bodies(db, kind):
    rows = await db["recruit_email_outbox"].find({"kind": kind}).to_list(10)
    return [(row, json.loads(worker.decrypt_recruitment_body(row["payloadEncrypted"]))) for row in rows]


# ------------------------------------------------------------------ sanitizer
def test_sanitizer_removes_active_content_and_keeps_tokens():
    dirty = (
        '<p onclick="steal()" style="color:red;position:fixed;background:url(https://t.example/x)">'
        "Hi {{candidate_name}}</p><script>alert(1)</script>"
        '<a href="javascript:alert(1)">bad</a><a href="{{meeting_link}}">Join</a>'
        '<iframe src="https://evil.example"></iframe><img src="https://cdn.example/logo.png" onerror="x()">'
        '<form action="https://evil.example"><input name="password"></form><!-- hidden -->'
    )
    clean = templates.sanitize_html(dirty)
    for banned in ["onclick", "script", "alert", "javascript:", "position", "url(", "iframe",
                   "form", "input", "onerror", "hidden"]:
        assert banned not in clean, banned
    assert 'style="color:red"' in clean
    assert "{{candidate_name}}" in clean and 'href="{{meeting_link}}"' in clean
    assert '<img src="https://cdn.example/logo.png">' in clean


def test_variable_values_are_escaped_and_sections_are_conditional():
    template = {
        "format": "html",
        "subject": "Interview for {{candidate_name}}\n{{job_title}}",
        "body": '<p>{{candidate_name}}</p>{{#meeting_link}}<a href="{{meeting_link}}">Join</a>{{/meeting_link}}'
                "{{#location}}<p>At {{location}}</p>{{/location}}",
    }
    values = {**templates.SAMPLE_VARIABLES, "candidate_name": '<img src=x onerror=alert(1)>"',
              "meeting_link": "javascript:alert(1)", "location": ""}
    subject, html = templates.render(template, values)
    assert "\n" not in subject and subject.startswith("Interview for <img")
    assert "<img src=x" not in html and "&lt;img src=x onerror=alert(1)&gt;" in html
    assert "javascript:" not in html  # Unsafe link scheme dropped after substitution.
    assert "At " not in html  # Empty location section omitted.
    text_subject, text_html = templates.render(
        {"format": "text", "subject": "Hello", "body": "Line <b>1</b>\n{{candidate_name}}"}, values
    )
    assert "&lt;b&gt;1&lt;/b&gt;<br>" in text_html and "onerror=alert(1)&gt;" in text_html


def test_presets_survive_sanitizing_unchanged_in_meaning():
    for preset in templates.PRESETS:
        cleaned = templates.sanitize_html(preset["body"])
        for token in ["{{candidate_name}}", "{{interview_date}}", "{{start_time}}", "{{company_name}}"]:
            assert token in cleaned, (preset["id"], token)
        assert "{{#meeting_link}}" in cleaned and "{{/meeting_link}}" in cleaned
        _, html = templates.render(preset, templates.preview_variables())
        assert "{{" not in html and "https://meet.google.com/abc-defg-hij" in html


# ------------------------------------------------------------------ management
async def test_only_admins_manage_templates_and_html_is_stored_sanitized(client, db):
    item = {**CANDIDATE, "body": CANDIDATE["body"] + "<script>alert(1)</script>"}
    for role in ["hr", "recruiter", "technical_interviewer", "viewer"]:
        assert (await save(client, [item], role=role)).status_code == 403, role
    response = await save(client, [item, COMPANY])
    assert response.status_code == 200, response.text
    stored = await db.hiring_preferences.find_one({"_id": "default"})
    saved = next(t for t in stored["templates"] if t["id"] == "cand-invite")
    assert saved["format"] == "html" and "<script" not in saved["body"]
    audit = await db.audit_log.find_one({"action": "hiring.templates_updated"})
    assert audit and audit["actorUserId"] == "admin"
    assert (await save(client, [], revision=response.json()["revision"], role="super_admin")).status_code == 200


@pytest.mark.parametrize("bad", [
    {"category": "rejection", "format": "html", "body": "<p>Sorry</p>"},
    {"category": "interview_candidate", "format": "html", "body": "<script>only()</script>"},
    {"category": "interview_candidate", "format": "text", "body": "x" * 16_001},
    {"category": "interview_candidate", "format": "html", "body": "x" * 100_001},
    {"category": "interview_candidate", "format": "markdown", "body": "Hello"},
])
async def test_invalid_templates_are_rejected(client, bad):
    response = await save(client, [{"id": "bad", "name": "Bad", "subject": "Subject", **bad}])
    assert response.status_code == 422, response.text


async def test_preview_presets_and_value_allowlist(client):
    presets = await client.get(BASE + "/templates/presets", headers=headers("recruiter"))
    assert presets.status_code == 200 and len(presets.json()["items"]) == 4
    assert "interviewer_name" in presets.json()["variables"]
    response = await client.post(
        BASE + "/templates/preview", headers=headers("recruiter"),
        json={"template": {k: PRESETS["premium-candidate"][k] for k in ["category", "format", "subject", "body"]},
              "values": {"candidate_name": "Asha <Admin>"}},
    )
    assert response.status_code == 200, response.text
    assert "Asha &lt;Admin&gt;" in response.json()["html"] and "Asha <Admin>" not in response.json()["html"]
    assert response.json()["subject"] == (
        "Interview invitation: Technical interview for Senior Software Engineer at Your company"
    )
    unknown = await client.post(
        BASE + "/templates/preview", headers=headers("admin"),
        json={"template": {"category": "interview_company", "subject": "S", "body": "B"},
              "values": {"password": "x"}},
    )
    assert unknown.status_code == 422
    denied = await client.post(
        BASE + "/templates/preview", headers=headers("viewer"),
        json={"template": {"category": "interview_company", "subject": "S", "body": "B"}},
    )
    assert denied.status_code == 403


async def test_test_send_goes_only_to_the_requesting_admin(client, db):
    content = {k: CANDIDATE[k] for k in ["category", "format", "subject", "body"]}
    assert (await client.post(BASE + "/templates/test-send", headers=headers("hr"),
                              json={"template": content, "requestId": "request-hr-1"})).status_code == 403
    response = await client.post(BASE + "/templates/test-send", headers=headers("admin"),
                                 json={"template": content, "requestId": "request-0001"})
    assert response.status_code == 200, response.text
    again = await client.post(BASE + "/templates/test-send", headers=headers("admin"),
                              json={"template": content, "requestId": "request-0001"})
    assert again.json()["messageId"] == response.json()["messageId"]  # Idempotent per request.
    [(row, body)] = await bodies(db, "workflow_template_test")
    assert body["to"] == "admin@example.test" and row["subject"].startswith("[Test] ")
    assert "Priya Sharma" in body["html"]
    await worker.tick(db)
    sent = await db["recruit_email_outbox"].find_one({"messageId": row["messageId"]})
    assert sent["status"] == "sent" and sent["sentVia"] == "dry_run"
    for i in range(9):
        await client.post(BASE + "/templates/test-send", headers=headers("admin"),
                          json={"template": content, "requestId": f"request-more-{i}"})
    limited = await client.post(BASE + "/templates/test-send", headers=headers("admin"),
                                json={"template": content, "requestId": "request-over-limit"})
    assert limited.status_code == 429


async def test_test_send_is_dropped_if_sender_loses_admin_role(client, db):
    content = {k: COMPANY[k] for k in ["category", "format", "subject", "body"]}
    response = await client.post(BASE + "/templates/test-send", headers=headers("admin"),
                                 json={"template": content, "requestId": "request-role-change"})
    assert response.status_code == 200
    await db.users.update_one({"userId": "admin"}, {"$set": {"role": "hr"}})
    await worker.tick(db)
    row = await db["recruit_email_outbox"].find_one({"messageId": response.json()["messageId"]})
    assert row["status"] == "cancelled"


# ------------------------------------------------------------------ scheduling
async def test_scheduled_interview_emails_use_snapshotted_templates(client, db):
    assert (await save(client, [CANDIDATE, COMPANY])).status_code == 200
    await db.organizations.insert_one({"orgId": "default", "name": "Acme Talent"})
    response = await client.post(
        "/api/recruitment/interviews", headers=headers("admin"),
        json=schedule(candidateInviteTemplateId="cand-invite", companyInviteTemplateId="staff-invite",
                      location="Floor 3 <Board room>"),
    )
    assert response.status_code == 201, response.text
    assert response.json()["candidateInviteTemplateId"] == "cand-invite"
    # Later edits to the company template do not change an already booked interview.
    changed = {**CANDIDATE, "subject": "Changed later"}
    assert (await save(client, [changed, COMPANY], revision=1)).status_code == 200
    await worker.tick(db)
    [(cand_row, candidate)] = await bodies(db, "recruit_candidate")
    [(staff_row, company)] = await bodies(db, "recruit_assignment")
    assert candidate["to"] == "person0@example.test" and company["to"] == "technical_interviewer@example.test"
    assert cand_row["subject"] == "Interview invitation: Technical interview for Backend Engineer at Acme Talent"
    assert "Synthetic Candidate 0" in candidate["html"] and "Dear Synthetic Candidate 0" in candidate["html"]
    assert 'href="https://meet.google.com/example-link"' in candidate["html"]
    assert "Floor 3 &lt;Board room&gt;" in candidate["html"]
    assert "Hello Test technical_interviewer" in company["html"]
    assert "Synthetic Candidate 0" in company["html"] and staff_row["subject"].startswith("Interview invitation: ")
    assert "{{" not in candidate["html"] + company["html"]
    assert candidate["html"].startswith("<!DOCTYPE html>")


async def test_reschedule_reuses_snapshot_with_rescheduled_heading(client, db):
    assert (await save(client, [CANDIDATE, COMPANY])).status_code == 200
    row = (await client.post(
        "/api/recruitment/interviews", headers=headers("admin"),
        json=schedule(candidateInviteTemplateId="cand-invite", companyInviteTemplateId="staff-invite"),
    )).json()
    start = now() + timedelta(days=3)
    moved = await client.put(
        f'/api/recruitment/interviews/{row["interviewId"]}', headers=headers("admin"),
        json=schedule(startsAt=start.isoformat(), endsAt=(start + timedelta(hours=1)).isoformat(),
                      expectedRevision=row["revision"], reason="Candidate asked for a new time"),
    )
    assert moved.status_code == 200, moved.text
    stored = await db.recruit_interviews.find_one({"interviewId": row["interviewId"]})
    assert stored["candidateInviteTemplate"]["id"] == "cand-invite"
    await worker.tick(db)
    [(cand_row, candidate)] = await bodies(db, "recruit_candidate")
    assert cand_row["subject"].startswith("Interview rescheduled: ") and "Interview rescheduled" in candidate["html"]


async def test_templates_must_match_category_and_org(client, db):
    assert (await save(client, [CANDIDATE, COMPANY])).status_code == 200
    await db.hiring_preferences.insert_one({"_id": "other", "templates": [{**CANDIDATE, "id": "foreign"}],
                                            "revision": 1})
    for extra in [{"candidateInviteTemplateId": "staff-invite"}, {"companyInviteTemplateId": "cand-invite"},
                  {"candidateInviteTemplateId": "foreign"}, {"candidateInviteTemplateId": "missing"}]:
        response = await client.post("/api/recruitment/interviews", headers=headers("admin"), json=schedule(**extra))
        assert response.status_code == 422, extra


async def test_deferred_invitation_can_choose_a_template(client, db):
    assert (await save(client, [CANDIDATE, COMPANY])).status_code == 200
    row = (await client.post("/api/recruitment/interviews", headers=headers("admin"),
                             json=schedule(deferCandidateInvitation=True))).json()
    bad = await client.post(f'/api/recruitment/interviews/{row["interviewId"]}/send-invitation',
                            headers=headers("admin"),
                            json={"expectedRevision": row["revision"], "reason": "Checked",
                                  "candidateInviteTemplateId": "staff-invite"})
    assert bad.status_code == 422
    sent = await client.post(f'/api/recruitment/interviews/{row["interviewId"]}/send-invitation',
                             headers=headers("admin"),
                             json={"expectedRevision": row["revision"], "reason": "Checked",
                                   "candidateInviteTemplateId": "cand-invite"})
    assert sent.status_code == 200, sent.text
    await worker.tick(db)
    [(_, candidate)] = await bodies(db, "recruit_candidate")
    assert "Thank you for your interest in the <strong>Backend Engineer</strong> role" in candidate["html"]


async def test_without_templates_the_builtin_email_is_unchanged(client, db):
    await client.post("/api/recruitment/interviews", headers=headers("admin"), json=schedule())
    await worker.tick(db)
    [(cand_row, candidate)] = await bodies(db, "recruit_candidate")
    assert cand_row["subject"] == "Interview invitation — Technical — Backend Engineer"
    assert "<h1>Interview invitation</h1>" in candidate["html"]


async def test_html_reminder_templates_render(client, db):
    reminder = {**PRESETS["minimal-candidate"], "id": "cand-rem", "name": "Reminder",
                "category": "candidate_reminder"}
    assert (await save(client, [reminder])).status_code == 200
    start = now() + timedelta(minutes=30)
    response = await client.post(
        "/api/recruitment/interviews", headers=headers("admin"),
        json=schedule(startsAt=start.isoformat(), endsAt=(start + timedelta(hours=1)).isoformat(),
                      reminderMinutes=60 * 24, candidateReminderTemplateId="cand-rem"),
    )
    assert response.status_code == 422  # Reminder time already past is still validated.
    response = await client.post(
        "/api/recruitment/interviews", headers=headers("admin"),
        json=schedule(startsAt=start.isoformat(), endsAt=(start + timedelta(hours=1)).isoformat(),
                      reminderMinutes=15, candidateReminderTemplateId="cand-rem"),
    )
    assert response.status_code == 201, response.text
    await db.recruit_interviews.update_one({}, {"$set": {"reminderAt": now() - timedelta(minutes=1)}})
    await worker.tick(db)
    [(row, body)] = await bodies(db, "recruit_candidate_reminder")
    assert row["subject"].startswith("Interview reminder · Backend Engineer")
    assert "Interview reminder" in body["html"] and "{{" not in body["html"]
