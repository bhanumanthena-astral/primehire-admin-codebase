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
- Candidates here have no job application, so they are not in the hiring pipeline or Reports.
- They are not yet covered by `RETENTION_DAYS` or an erase action.

## API

All routes are under `/api/custom-assessments`, scoped to the signed-in company and refused in view-as sessions:
`GET /`, `POST /`, `GET /available`, `GET|POST /{assessmentId}/candidates`, `GET /{assessmentId}/sendable`,
`POST /{assessmentId}/send-emails` (at most 100), `POST /candidates/{key}/retry`, `POST /candidates/{key}/reveal`.

Collections `custom_assessment_links` and `custom_assessment_candidates` are created by the additive
`migrations/custom_assessments_v2.py`, which runs at startup on the V2 database. No new environment variables.

## Sender name

Platform email uses `EMAIL_FROM_NAME`, now "Elite HR" by default, for both the sender and the signature.
A value already set on the server wins, so check it when deploying. `EMAIL_FROM_ADDRESS` is unchanged; a different
domain must first be verified in ZeptoMail. Companies with their own mail settings keep their own name.
