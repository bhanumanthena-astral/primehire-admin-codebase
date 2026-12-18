"""Times sent to PrimeHire: IST clock digits, labelled +00:00, millisecond precision.

PrimeHire stores times without a zone and compares them with the current IST
clock. It converts an offset to UTC and drops it, so a correct UTC value lands
5h30m early: a 23:59 IST deadline (18:29 UTC) closed at 18:29 IST with "Your
interview time slot has been completed", and `+05:30` values are converted the
same way. Verified on 18 December 2026: only IST digits labelled `+00:00` were
honoured. This deliberately mislabels the offset to match the provider; revisit
it if PrimeHire fixes its time handling.
"""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

PROVIDER_ZONE = ZoneInfo('Asia/Kolkata')


def provider_time(value: str | datetime) -> str:
    """One instant as PrimeHire reads it: its IST clock digits with a +00:00 label."""
    result = datetime.fromisoformat(value.replace('Z', '+00:00')) if isinstance(value, str) else value
    if not isinstance(result, datetime):
        raise ValueError('Interview dates must be datetimes')
    # MongoDB returns stored UTC datetimes without tzinfo by default.
    if result.tzinfo is None:
        result = result.replace(tzinfo=timezone.utc)
    local = result.astimezone(PROVIDER_ZONE).replace(tzinfo=timezone.utc)
    return local.isoformat(timespec='milliseconds')


def interview_window(start: str | datetime, end: str | datetime) -> dict[str, str]:
    start_time, end_time = provider_time(start), provider_time(end)
    if datetime.fromisoformat(end_time) <= datetime.fromisoformat(start_time):
        raise ValueError('Interview end must be later than start')
    return {'start_time': start_time, 'end_time': end_time}
