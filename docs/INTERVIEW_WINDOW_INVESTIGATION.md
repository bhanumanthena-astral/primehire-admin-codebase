# Interview window investigation — 2 December 2026

## API contract check

Reviewed the supplied PrimeHire API Documentation, v1, reference dated June 27, 2026, sections 4 and 7.1–7.3.
`POST /interview` accepts `job_id`, `round_type`, and `candidates` containing
`candidate_id`, `start_time`, and `end_time`. Start is the earliest start;
end is the latest completion deadline. Timestamps have an explicit UTC offset
and millisecond precision. Question `max_duration` is a separate limit in seconds.

For 18:00–18:30 IST, the wire values are `12:30:00.000+00:00` and
`13:00:00.000+00:00`. At 18:03 IST, 27 minutes remain; the deadline does not
move to 18:33. The docs do not describe a minimum remaining duration required
to enter, and the status endpoint does not document a way to retrieve the stored window.

## Production record check

Read-only inspection found Amol Bhardwaj's current assignment and assessment
both set to **2 December 2026, 18:00–18:45 IST**, corresponding to 12:30–13:15 UTC.
The assignment was created at 12:16:18 UTC and generated at approximately
12:16:48 UTC. The current record therefore does not reproduce the reported
18:00–18:30 window. Its ten questions have 120-second limits each (20 minutes total).
The provider status returned HTTP 200, `SUCCESS`, with started/submitted/report
flags all false and no start/submission timestamps. No production records were changed.

The stored records and current sender code agree on UTC instants, but this is
not a capture of the historical outbound request or proof of what the provider
persisted. The cause of the provider's reported expiry remains unconfirmed.

## Request path and change

Candidate assignment inputs use explicit IST conversion in
`frontend/src/lib/candidateManagementApi.ts`. Backend assignment schemas reject
timezone-free request dates. `candidate_management.create_provider_link` sends
the stored candidate window to `POST /interview`; the application worker uses
`primehire_api.create_interview`. Both now share `interview_window`, normalizing
to UTC and the documented millisecond precision and rejecting reversed windows.
Previously the paths could emit seconds or microseconds and different offsets.
This is contract hardening, not a proven fix for the provider expiry.

Local candidate access checks both assignment and assessment windows. It allows
entry at the opening instant and denies entry at the deadline. No extra grace
period or deadline extension has been introduced.

## Verification

- 73 backend tests passed: window serialization, both HTTP adapters, candidate
  access at 17:59/18:00/18:03/18:29/18:30/18:31, and existing candidate/application flows.
- 17 frontend tests passed, including exact IST-to-UTC and remaining-time assertions.
- Frontend TypeScript check and `git diff --check` passed.
- Windows sandbox blocked asyncio socket-pair setup; backend tests passed outside
  the sandbox with the existing virtual environment.

## Remaining production verification

Obtain the provider's persisted start/end values and rejection event for Amol's
interview, including server time and timezone. Check whether the affected attempt
used the current link/window or an earlier one. The status response alone cannot
establish this. Do not blindly recreate or reschedule the live interview to diagnose it.

Separately, the existing assessment publication/update path sends `start_date`
and `end_date` to `POST /assessment`, although those fields and update semantics
are absent from the supplied reference. That existing behavior was preserved;
changing it without verifying the provider would risk breaking date updates.
## Backend deployment

Deployed with user authorization on 2 December 2026 as
`20261202-interview-window-01`, based on the running `20261201T065035Z` release.
Verified the baseline manifest and an exact three-file runtime change; frontend
files were excluded. Linux imports and the exact IST window smoke check passed.
The existing deployment procedure completed its preflight, encrypted database
backup, release switch, and readiness check. PostgreSQL, storage, and scanner
reported ready; the previous release remains available for rollback.
This deploys timestamp contract hardening, not a confirmed resolution of the
provider's original expiry rejection.

## Root cause confirmed — 18 December 2026

Custom assessment `JOB-6957fcd157254d26a852c9954487e418`: candidates whose links
ran until 23:59 IST got "Your interview time slot has been completed" from 18:29 IST.

PrimeHire stores interview times without a zone and compares them with the
current IST clock (its `started_at` for an earlier candidate read `18:26:53`
when that was 12:56 UTC). Values with an offset are converted to UTC and the
offset dropped, so every correct UTC deadline landed 5h30m early. Sending
`+05:30` did not help (converted to the same UTC digits). Rescheduling one
interview with IST clock digits labelled `+00:00` (`2026-12-18T23:59:00.000+00:00`)
let the candidate log in. This also explains the 2 December report above.

Change: `interview_window.provider_time` now sends IST clock digits labelled
`+00:00` for `POST /interview` and assessment publication `start_date`/`end_date`.
The label is deliberately wrong to match the provider; revisit if PrimeHire fixes
its time handling. Our own records keep true UTC instants.

Production repair, with user approval, through `PUT /interview/{id}/reschedule`
(one call each, no retries; interviews already started or submitted were skipped):
all 19 affected candidates now end 2026-12-18 23:59 IST. Links created before this
fix is deployed, and assessments published before it, still carry early times at
PrimeHire until rescheduled or republished.
