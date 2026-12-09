# Interview email templates

Administrators (`super_admin`, `admin`) design the emails sent when an interview is
scheduled, rescheduled or about to start. There is one email for the candidate and
one for the interviewer. HR can view templates but cannot change them.

## Where

- **Admin portal → Email Templates → Hiring email templates.** Use "Add candidate
  interview email" or "Add interviewer email" to start from a ready-made design. Pick
  **Plain text** or **Designed HTML**, insert variables at the cursor, watch the live
  preview and use **Send test to me**. Then click **Save templates**.
- **Schedule / reschedule dialog.** "Candidate email" offers the built-in Standard or
  Brief email or any company template. "Interviewer email" offers the standard email
  or a company template. Both show a preview filled with the real candidate, job,
  interviewer and IST times.

## Categories and formats

| Category | Sent to | Formats |
|---|---|---|
| `interview_candidate` | Candidate: invitation and reschedule | text, html |
| `interview_company` | Interviewer: assignment and reschedule | text, html |
| `candidate_reminder` / `company_reminder` | Reminder before the interview | text, html |
| `rejection`, `report_share` | Unchanged | text only |

Plain-text bodies are escaped and wrapped in a clean card layout. They can be at most
16,000 characters. HTML bodies can be at most 100 KB.

## Variables

`{{candidate_name}} {{interviewer_name}} {{job_title}} {{round_type}} {{interview_date}}
{{start_time}} {{end_time}} {{meeting_link}} {{location}} {{company_name}}
{{recruiter_name}} {{email_heading}}`

`{{email_heading}}` is "Interview invitation", "Interview rescheduled" or "Interview
reminder", so one template serves every case. Times use the organization's timezone
(IST by default).

A section such as `{{#meeting_link}}…{{/meeting_link}}` is kept only when that value is
non-empty. Use it for the join button and the location line. In HTML, put a section
inside a cell (`<td>`), not between table rows.

## Safety

- HTML is sanitized with `nh3` (an allowlist) when it is saved, and again after
  variables are filled in.
  - Removed: scripts, styles blocks, iframes, forms, event handlers, comments,
    `javascript:` and other non-http(s)/mailto links, and the CSS properties
    `position` and `background`/`url()`.
  - Kept: tables, inline styles from an allowlist, and https images.
- Variable values are HTML-escaped, so candidate or job data cannot inject markup.
- Previews are rendered by the server and shown in an `<iframe sandbox="">`.
- A test email goes only to the signed-in administrator's own address. It goes
  through the encrypted outbox (`kind=workflow_template_test`), at most 10 per hour.
  The message is dropped if the sender is no longer an administrator.
- The chosen template is **snapshotted on the interview** (`candidateInviteTemplate`,
  `companyInviteTemplate`). Later edits do not change emails for interviews that are
  already booked. If no template is chosen, the previous built-in email is sent.

## API

| Method | Path | Who |
|---|---|---|
| `PUT` | `/api/hiring-workflow/settings` | super_admin, admin |
| `POST` | `/api/hiring-workflow/templates/test-send` | super_admin, admin |
| `GET` | `/api/hiring-workflow/templates/presets` | recruitment readers |
| `POST` | `/api/hiring-workflow/templates/preview` | recruitment readers |

Schedule and reschedule (`/api/recruitment/interviews`) accept
`candidateInviteTemplateId` and `companyInviteTemplateId`. `send-invitation` accepts
`candidateInviteTemplateId`.

## Deployment

New Python dependency: `nh3>=0.3.8,<0.4` in `backend/requirements.txt`. There are no
new environment variables, collections, indexes or migrations. Existing templates
without `format` are treated as `text`.
