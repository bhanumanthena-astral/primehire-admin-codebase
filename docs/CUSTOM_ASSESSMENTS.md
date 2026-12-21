# Custom Assessment Creator

Super Admin only, under **Custom Assessment Creator** in the sidebar.

1. **Link assessment**: choose a published, active assessment that has not ended.
2. Enter a candidate's name and email, then **Generate assessment**. The link and password appear.
3. Tick candidates or use **Select all** (every waiting candidate, up to 1,000), then **Send email**.

| Status | Meaning |
| --- | --- |
| Link: Ready | PrimeHire returned a link. Without a password it cannot be emailed. |
| Link: Failed | PrimeHire refused the request. Use Try again. |
| Link: Unconfirmed | PrimeHire did not answer clearly. Try again reuses the same candidate ID. |
| Email: Failed | Delivery stopped. Select the candidate and send again. |
| Email: Test mode, not delivered | `EMAIL_DRY_RUN` is on; nothing left the server. |

## Behaviour

- One attempt per email address and assessment. PrimeHire receives a generated candidate ID, never the name or email.
- The window opens now, or at the assessment start if later. It closes at the assessment end, or after 7 days.
- Emails, links and passwords are encrypted with the outbox key. Showing them again is audited as
  `custom_assessment.credentials_revealed`. Changing that key makes saved access unreadable.
- Sending creates one encrypted `email_outbox` message per candidate. Sent messages are never repeated.
- Candidates here have no job application, so they are not in the hiring pipeline or the Reports page.
  Their status and reports are shown on this page instead (below).
- They are not yet covered by `RETENTION_DAYS` or an erase action.

## Status and reports

- Each candidate shows Not started, In progress or Submitted, with the start or submission time in IST, and
  whether the report is ready. A Status filter narrows the list to one of these, or to Report ready.
- **Sync status and reports** queues one `custom_report_sync` background job per candidate (50 per press,
  least recently checked first, deduplicated per candidate and interview, retried with backoff). Opening an
  assessment also queues a sync for candidates not checked in 10 minutes whose report is not yet complete.
  The jobs run on the `assessment` worker; the page refreshes quietly while they run.
- A job reads `GET /interview/{id}/status`, then `GET /interview/{id}/report` once the candidate has submitted
  or a report is available. PrimeHire's zone-free times are read as IST (see INTERVIEW_WINDOW_INVESTIGATION.md).
- Reports are kept in `custom_assessment_reports`, one per candidate and interview. A changed report raises
  its version; an unchanged one is not saved again. Captures are audited as `custom_assessment.report_captured`.
- **View report** opens the standard report viewer, including PDF export. Opening it is audited as
  `custom_assessment.report_viewed`. Question videos are requested only when a question is opened, checked
  against the allowed media hosts, and audited as `custom_assessment.video_viewed`. Raw PrimeHire data and video
  URLs are never part of the report response.
- Reports are display only. They never change a stage, send an email or decide anything.

## Change one candidate's dates

- **Change dates** on a candidate row moves that person's window at PrimeHire (`PUT /interview/{id}/reschedule`).
  The link and password stay the same. A reason is required and audited as `custom_assessment.dates_changed`.
- The new window must end in the future and stay inside the assessment's own dates. If the assessment has
  ended, extend it first with Edit dates on the Assessments page. That alone does not move existing links.
- PrimeHire's status is read first. Submitted candidates are refused. A started attempt needs confirmation,
  because PrimeHire erases it, and may show "creating the interview" for a few minutes afterwards.
- A change is sent once and never retried automatically. If PrimeHire does not confirm it, the list keeps the
  old dates and says so; saving again is safe.
- The invitation email keeps the old deadline. **Email new deadline** sends one notice per change through the
  encrypted outbox (`custom_assessment_dates`), without the link or password. It is never automatic.
- Candidate rows gain `datesRevision`, `datesChangedAt`, `datesPendingAt`, `datesError` and `datesEmailedRevision`. No migration.

## API

All routes are under `/api/custom-assessments`, scoped to the signed-in company and refused in view-as sessions:
`GET /`, `POST /`, `GET /available`, `GET|POST /{assessmentId}/candidates`, `GET /{assessmentId}/sendable`,
`POST /{assessmentId}/send-emails` (at most 100), `POST /candidates/{key}/retry`, `POST /candidates/{key}/reveal`,
`PUT /candidates/{key}/dates` (`expectedRevision`, `startDate`, `endDate`, `reason`, `confirmRestart`),
`POST /candidates/{key}/dates/email`, `POST /{assessmentId}/sync` (`{"onlyStale": false}`), `GET /candidates/{key}/report`,
`GET /candidates/{key}/report/media-url/{questionReference}`. The candidate list accepts
`status=not_started|in_progress|submitted|report_ready`.

Collections `custom_assessment_links` and `custom_assessment_candidates` are created by the additive
`migrations/custom_assessments_v2.py`; `custom_assessment_reports` and the status indexes by
`migrations/custom_assessment_reports_v2.py` (version `014_custom_assessment_reports_v2`). Both are additive and run at
startup on the V2 database. No new environment variables.

## Sender name

Platform email uses `EMAIL_FROM_NAME`, now "Elite HR" by default, for both the sender and the signature.
A value already set on the server wins, so check it when deploying. `EMAIL_FROM_ADDRESS` is unchanged; a different
domain must first be verified in ZeptoMail. Companies with their own mail settings keep their own name.
