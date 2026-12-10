"""Assigned interviewers always see their interviews; emails always show the real time."""

import json
from datetime import datetime, timedelta, timezone

import pytest

from app.models.recruitment import now
from app.services import recruitment_worker as worker
from tests.test_recruitment import client, create, headers, schedule  # noqa: F401

API = "/api/recruitment"
TECH = "technical_interviewer"
KINDS = ["recruit_assignment", "recruit_candidate"]


async def emails(db, kind):
    rows = [r async for r in db["recruit_email_outbox"].find({"kind": kind}).sort("createdAt", 1)]
    return [(r, json.loads(worker.decrypt_recruitment_body(r["payloadEncrypted"]))["html"]) for r in rows]


def at(hour, minute=0):
    """13:10 UTC is 6:40 PM IST."""
    start = (now() + timedelta(days=4)).replace(hour=hour, minute=minute, second=0, microsecond=0)
    return {"startsAt": start.isoformat(), "endsAt": (start + timedelta(minutes=20)).isoformat()}


# ------------------------------------------------------------------ visibility
@pytest.mark.parametrize("job_developer", [None, "someone_else"])
async def test_interviewer_sees_interview_on_a_job_assigned_to_another_developer(client, db, job_developer):
    shown = await create(client)
    await db.jobs.insert_one({"orgId": "default", "jobId": "job2", "title": "Backend Developer Intern",
                              "lifecycleStatus": "OPEN", "assignedDeveloperUserId": job_developer,
                              "createdAt": now()})
    await db.applications.update_many({"applicationId": {"$in": ["app1", "app2"]}}, {"$set": {"jobId": "job2"}})
    start = now() + timedelta(days=2)
    hidden = await create(client, application="app1", startsAt=start.isoformat(),
                          endsAt=(start + timedelta(hours=1)).isoformat())
    tech = headers(TECH)
    listed = (await client.get(API + "/interviews?bucket=upcoming", headers=tech)).json()
    admin = (await client.get(API + "/interviews?bucket=upcoming", headers=headers("admin"))).json()
    assert listed["total"] == admin["total"] == 2
    assert {i["interviewId"] for i in listed["items"]} == {shown["interviewId"], hidden["interviewId"]}
    summary = (await client.get(API + "/tracker", headers=tech)).json()["reviewerSummary"]
    assert summary["upcoming"] == summary["assigned"] == 2
    assert (await client.get(f'{API}/interviews/{hidden["interviewId"]}', headers=tech)).status_code == 200
    jobs = (await client.get(API + "/jobs", headers=tech)).json()
    assert {j["jobId"] for j in jobs["items"]} == {"job", "job2"} and jobs["total"] == 2
    # Only the assigned interview opens up: not the rest of that job, and no shortlisting.
    apps = (await client.get(API + "/applications", headers=tech)).json()["items"]
    assert {a["applicationId"] for a in apps} == {"app0", "app1"}
    assert (await client.get(API + "/tracker?applicationId=app2", headers=tech)).status_code == 404
    assert (await client.post(API + "/applications/app1/shortlist", headers=tech)).status_code == 403
    assert (await client.post(API + "/applications/app2/shortlist", headers=tech)).status_code == 404


async def test_interview_survives_job_reassignment_and_can_be_reviewed(client, db):
    row = await create(client)
    await db.jobs.update_one({"jobId": "job"}, {"$set": {"assignedDeveloperUserId": "someone_else"}})
    await db.recruit_interviews.update_one({"interviewId": row["interviewId"]},
                                           {"$set": {"startsAt": now() - timedelta(hours=1)}})
    response = await client.post(f'{API}/interviews/{row["interviewId"]}/review', headers=headers(TECH), json={
        "expectedRevision": row["revision"], "decision": "advance", "strengths": "Clear examples",
        "concerns": "None noted", "comments": "Ready for the next round", "scorecard": {"communication": 4}})
    assert response.status_code == 200, response.text


async def test_other_developers_and_cancelled_interviews_stay_hidden(client, db):
    row = await create(client)
    await db.jobs.update_one({"jobId": "job"}, {"$set": {"assignedDeveloperUserId": None}})
    await db.users.insert_one({"orgId": "default", "userId": "dev2", "role": TECH, "name": "Dev", "isActive": True})
    url = f'{API}/interviews/{row["interviewId"]}'
    other = headers(TECH, uid="dev2")
    assert (await client.get(url, headers=other)).status_code == 404
    assert (await client.get(API + "/interviews", headers=other)).json()["total"] == 0
    cancelled = await client.post(url + "/cancel", headers=headers("admin"),
                                  json={"expectedRevision": row["revision"], "reason": "No longer needed"})
    assert cancelled.status_code == 200
    assert (await client.get(API + "/interviews", headers=headers(TECH))).json()["total"] == 0
    assert (await client.get(API + "/applications", headers=headers(TECH))).json()["total"] == 0


# ------------------------------------------------------------------ times
@pytest.mark.parametrize("stored", ["UTC", "Not/AZone", None, "Asia/Kolkata"])
async def test_emails_show_the_ist_time_the_admin_chose(client, db, stored):
    await db.organizations.insert_one({"orgId": "default", "name": "Acme", "settings": {"timezone": stored}})
    await create(client, **at(13, 10))
    await worker.tick(db)
    for kind in KINDS:
        [(_, html)] = await emails(db, kind)
        assert "06:40 PM IST – 07:00 PM IST" in html and "01:10 PM" not in html


async def test_interviews_booked_before_the_fix_send_correct_times(client, db):
    row = await create(client, **at(13, 10))
    await db.recruit_interviews.update_one({"interviewId": row["interviewId"]}, {"$set": {"timezone": "UTC"}})
    await worker.tick(db)
    [(_, html)] = await emails(db, "recruit_assignment")
    assert "06:40 PM IST" in html
    from app.services.interview_templates import schedule_values
    stored = await db.recruit_interviews.find_one({"interviewId": row["interviewId"]})
    assert schedule_values(stored)["start_time"] == "6:40 PM IST"


async def test_ist_date_rolls_over_after_midnight(client, db):
    await db.organizations.insert_one({"orgId": "default", "settings": {"timezone": "UTC"}})
    times = at(20)
    await create(client, **times)
    await worker.tick(db)
    [(_, html)] = await emails(db, "recruit_candidate")
    expected = datetime.fromisoformat(times["startsAt"]).astimezone(timezone.utc) + timedelta(days=1)
    assert f"{expected:%d %B %Y}, 01:30 AM IST" in html


async def test_a_deliberate_other_zone_is_labelled_truthfully():
    from app.services.interview_templates import schedule_values
    row = {"startsAt": datetime(2026, 12, 14, 13, 10, tzinfo=timezone.utc),
           "endsAt": datetime(2026, 12, 14, 13, 30, tzinfo=timezone.utc), "round": "technical"}
    html = worker.invitation_html({**row, "timezone": "America/New_York"}, "A", "assignment")
    assert "08:10 AM EST" in html and "IST" not in html
    # Zones without a letter abbreviation show their UTC offset.
    assert schedule_values({**row, "timezone": "Asia/Dubai"})["start_time"] == "5:10 PM UTC+04:00"


# ------------------------------------------------------------------ resend
async def resend(client, row, role="admin", **extra):
    return await client.post(f'{API}/interviews/{row["interviewId"]}/resend-details', headers=headers(role),
                             json={"expectedRevision": row["revision"], "reason": "Earlier email showed a wrong time", **extra})


async def test_resend_details_emails_both_people_once(client, db):
    row = await create(client)
    await worker.tick(db)
    response = await resend(client, row)
    assert response.status_code == 200, response.text
    assert (await resend(client, row)).status_code == 409  # A double click cannot send twice.
    await worker.tick(db)
    await worker.tick(db)
    for kind in KINDS:
        sent = await emails(db, kind)
        assert len(sent) == 2 and all(m["status"] == "sent" for m, _ in sent)
        assert sent[1][0]["subject"].startswith("Updated interview details") and "Updated interview details" in sent[1][1]
    stored = await db.recruit_interviews.find_one({"interviewId": row["interviewId"]})
    assert stored["scheduleRevision"] == 1 and stored["status"] == "scheduled"
    assert await db.audit_log.count_documents({"action": "recruitment.details_resent"}) == 1


async def test_resend_does_not_send_a_deferred_candidate_invitation(client, db):
    row = await create(client, deferCandidateInvitation=True)
    await worker.tick(db)
    assert (await resend(client, row)).status_code == 200
    await worker.tick(db)
    assert len(await emails(db, "recruit_assignment")) == 2 and not await emails(db, "recruit_candidate")


async def test_resend_replaces_an_unsent_email(client, db):
    row = await create(client)
    await worker.enqueue_email(db, await db.recruit_interviews.find_one({"interviewId": row["interviewId"]}), "assignment")
    assert (await resend(client, row)).status_code == 200
    await worker.tick(db)
    assert [m["status"] for m, _ in await emails(db, "recruit_assignment")] == ["cancelled", "sent"]


async def test_resend_is_limited_to_schedulers_and_live_interviews(client, db):
    row = await create(client)
    for role in [TECH, "hr", "viewer"]:
        assert (await resend(client, row, role)).status_code == 403
    assert (await resend(client, row, unexpected=1)).status_code == 422
    await db.recruit_interviews.update_one({"interviewId": row["interviewId"]},
        {"$set": {"startsAt": now() - timedelta(hours=2), "endsAt": now() - timedelta(hours=1)}})
    assert (await resend(client, row)).status_code == 409
    await db.recruit_interviews.update_one({"interviewId": row["interviewId"]}, {"$set": {"status": "cancelled"}})
    assert (await resend(client, row)).status_code == 409


async def test_delivery_problem_is_visible_to_managers_only(client, db):
    row = await create(client)
    await db.recruit_interviews.update_one({"interviewId": row["interviewId"]}, {"$set": {"deliveryError": "Check email"}})
    url = f'{API}/interviews/{row["interviewId"]}'
    assert (await client.get(url, headers=headers("admin"))).json()["deliveryError"] == "Check email"
    assert "deliveryError" not in (await client.get(url, headers=headers(TECH))).json()


# ------------------------------------------------------------------ reminders
REMINDERS = ["recruit_reminder", "recruit_candidate_reminder"]


async def due(db, row, minutes=14):
    """Move the stored interview so its 15-minute reminder is due now."""
    start = now() + timedelta(minutes=minutes)
    await db.recruit_interviews.update_one({"interviewId": row["interviewId"]}, {"$set": {
        "startsAt": start, "endsAt": start + timedelta(minutes=20), "reminderAt": start - timedelta(minutes=15)}})
    return start


async def test_reminders_are_on_by_default_fifteen_minutes_before(client, db):
    row = await create(client)
    saved = await db.recruit_interviews.find_one({"interviewId": row["interviewId"]})
    assert saved["sendReminder"] is True and saved["reminderMinutes"] == 15 and saved["reminderQueued"] is False
    assert saved["startsAt"] - saved["reminderAt"] == timedelta(minutes=15)


async def test_reminder_reaches_both_people_once_in_ist(client, db):
    row = await create(client)
    await worker.tick(db)
    assert not await db.recruit_email_outbox.count_documents({"kind": {"$in": REMINDERS}})
    start = await due(db, row)
    ist = (start + timedelta(hours=5, minutes=30)).strftime("%d %B %Y, %I:%M %p IST")
    for _ in range(3):
        await worker.tick(db)
    for kind in REMINDERS:
        sent = await emails(db, kind)
        assert len(sent) == 1 and sent[0][0]["status"] == "sent"
        assert ist in sent[0][1] and "Your interview starts soon." in sent[0][1]


async def test_no_reminder_when_turned_off_or_already_started(client, db):
    off = await create(client, sendReminder=False)
    await due(db, off)
    await worker.tick(db)
    await db.recruit_interviews.update_one({"interviewId": off["interviewId"]}, {"$set": {"reminderQueued": False}})
    await due(db, off, minutes=-1)
    await worker.tick(db)
    assert not await db.recruit_email_outbox.count_documents({"kind": {"$in": REMINDERS}})


async def test_one_bad_address_does_not_stop_the_other_reminder(client, db):
    row = await create(client)
    await worker.tick(db)
    saved = await db.recruit_interviews.find_one({"interviewId": row["interviewId"]})
    await db.users.update_one({"userId": saved["interviewerId"]}, {"$set": {"email": ""}})
    await due(db, row)
    await worker.tick(db)
    assert len(await emails(db, "recruit_candidate_reminder")) == 1
    saved = await db.recruit_interviews.find_one({"interviewId": row["interviewId"]})
    assert saved["deliveryError"] and saved["reminderQueued"] is False


async def test_calendar_or_matching_failure_does_not_stop_reminders(client, db, monkeypatch):
    from app.services import google_calendar, talent

    async def broken(_):
        raise RuntimeError("down")
    monkeypatch.setattr(google_calendar, "tick", broken)
    monkeypatch.setattr(talent, "tick", broken)
    row = await create(client)
    await due(db, row)
    await worker.tick(db)
    for kind in REMINDERS:
        assert len(await emails(db, kind)) == 1


async def test_failed_reminder_retries_before_the_interview(client, db, monkeypatch):
    async def down(*args, **kwargs):
        raise worker.EmailSendError("unavailable")
    monkeypatch.setattr(worker, "dry_run", lambda: False)
    monkeypatch.setattr(worker, "recipient_allowed", lambda _: True)
    monkeypatch.setattr(worker, "send_via_zepto", down)
    row = await create(client)
    await due(db, row)
    await worker.tick(db)
    message = await db.recruit_email_outbox.find_one({"kind": "recruit_candidate_reminder"})
    assert message["status"] == "pending"
    assert message["nextRetryAt"].replace(tzinfo=timezone.utc) <= now() + timedelta(seconds=60)


async def test_company_time_is_ist_even_with_the_seeded_utc_setting(db):
    from app.models.organization import default_settings
    from app.services.job_timezone import local_to_utc, org_timezone

    assert default_settings()["timezone"] == "Asia/Kolkata"
    for stored in ["UTC", None, "Not/AZone"]:
        await db.organizations.update_one({"orgId": "tz"}, {"$set": {"settings.timezone": stored}}, upsert=True)
        assert await org_timezone(db, "tz") == "Asia/Kolkata"
    assert local_to_utc(datetime(2026, 12, 14, 18, 40), "UTC") == datetime(2026, 12, 14, 13, 10, tzinfo=timezone.utc)
