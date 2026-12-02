"""PrimeHire's ISO 8601 window contract (UTC, millisecond precision)."""
from datetime import datetime, timezone


def interview_window(start: str | datetime, end: str | datetime) -> dict[str, str]:
    def parse(value):
        result = datetime.fromisoformat(value.replace('Z', '+00:00')) if isinstance(value, str) else value
        if not isinstance(result, datetime):
            raise ValueError('Interview dates must be datetimes')
        # MongoDB returns stored UTC datetimes without tzinfo by default.
        return result.replace(tzinfo=timezone.utc) if result.tzinfo is None else result.astimezone(timezone.utc)

    start, end = parse(start), parse(end)
    if end <= start:
        raise ValueError('Interview end must be later than start')
    return {'start_time': start.isoformat(timespec='milliseconds'),
            'end_time': end.isoformat(timespec='milliseconds')}
