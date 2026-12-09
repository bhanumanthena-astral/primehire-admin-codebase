# UI copy guide (plain language)

Every label, message and heading should make sense to someone who has never used a hiring tool.

## Rules
- Say what happened and what to do next: "We could not save the template. Please try again."
- Never show internal IDs, status codes or system words (batch, worker, outbox, payload, sync, snapshot, dry-run, ATS, JD).
- Use "match score" (not ATS score), "upload" (not batch), "job reference" (not Job ID / Job Key), "Refresh" (not Sync), "test mode" (not dry-run).
- Success messages are short: "Template saved."
- Errors blame the situation, never the user.

## Where wording lives
- Raw server status values: `frontend/src/lib/friendlyLabels.ts` (`friendlyStatus`).
- Role/stage/term overrides: `frontend/src/lib/hrTerminology.ts`.
- Server error messages: `backend/app/api/*` HTTPException `detail`, already written in plain language.
- Display text only changes; stored values and API fields never do.
