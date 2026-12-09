/**
 * Plain-language labels for status values that come back from the server in
 * developer form (for example `REVOKED` or `report_pending`). Display only:
 * the stored values never change.
 */
const LABELS: Record<string, string> = {
  revoked: 'Assessment Cancelled',
  assigned: 'Assessment Assigned',
  link_created: 'Link Ready',
  email_queued: 'Invitation Waiting to Send',
  email_sent: 'Invitation Sent',
  in_progress: 'In Progress',
  report_pending: 'Report Being Prepared',
  completed: 'Completed',
  expired: 'Expired',
  failed: 'Did Not Work',
  active: 'Active',
  inactive: 'Inactive',
  draft: 'Draft',
  published: 'Published',
  open: 'Open',
  on_hold: 'On Hold',
  closed: 'Closed',
  archived: 'Archived',
  pending: 'Waiting',
  queued: 'Waiting',
  processing: 'In Progress',
  parsed: 'Resume Read',
  uploaded: 'Uploaded',
  review_required: 'Needs Your Review',
  duplicate_suspected: 'Possible Duplicate',
  duplicate: 'Duplicate',
  confirming: 'Creating Profile',
  confirmation_paused: 'Profile Creation Paused',
  unsupported_format: 'File Type Not Supported',
  scan_required: 'Scanned Copy (Needs Text Reading)',
  ocr_required: 'Scanned Copy (Needs Text Reading)',
  virus_detected: 'Blocked (Virus Found)',
  password_protected: 'Password Protected',
  conversion_required: 'Needs Conversion',
  rejected: 'Rejected',
  deleted: 'Deleted',
  dry_run: 'Test Mode (Not Sent)',
  sent: 'Sent',
  dead: 'Stopped',
};

export function friendlyStatus(value?: string | null, fallback = 'Not available'): string {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (LABELS[key]) return LABELS[key];
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
