"""Organization-local upload dates are converted once to UTC."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo


async def org_timezone(db, org_id):
    org = await db["organizations"].find_one({"orgId": org_id})
    return interview_zone(((org or {}).get("settings") or {}).get("timezone")).key


INTERVIEW_ZONE = "Asia/Kolkata"


def interview_zone(name):
    """Zone used to read and show every date people see.

    The product runs in IST. "UTC" was the seeded organization default, never a
    choice someone made, so it (and anything missing or invalid) means IST.
    """
    if not name or str(name).upper() in {"UTC", "ETC/UTC", "GMT", "ETC/GMT"}:
        return ZoneInfo(INTERVIEW_ZONE)
    try:
        return ZoneInfo(name)
    except (KeyError, ValueError, OSError):
        return ZoneInfo(INTERVIEW_ZONE)


async def interview_timezone(db, org_id):
    return await org_timezone(db, org_id)


def interview_clock(row):
    """Local start, local end and the label that truthfully names their zone."""
    from ..models.recruitment import aware

    zone = interview_zone(row.get("timezone"))
    start, end = (aware(row[key]).astimezone(zone) for key in ("startsAt", "endsAt"))

    def label(value):
        name = value.tzname() or ""
        offset = value.strftime("%z")
        return name if name.isalpha() else f"UTC{offset[:3]}:{offset[3:]}"

    return start, end, label(start), label(end)


def local_to_utc(value: datetime, zone: str) -> datetime:
    return (value.replace(tzinfo=interview_zone(zone)) if value.tzinfo is None else value).astimezone(timezone.utc)
