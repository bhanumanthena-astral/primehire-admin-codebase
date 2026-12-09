"""Interview email templates: sanitized HTML or plain text, rendered for one recipient.

Template HTML is untrusted admin input. It is sanitized with an allowlist when it is
saved and again after variables are substituted at send time. Variable values are
HTML-escaped before insertion, so candidate or job data can never inject markup.
"""

import re
from html import escape
from zoneinfo import ZoneInfo

import nh3

HTML_CATEGORIES = frozenset(
    {"interview_candidate", "interview_company", "candidate_reminder", "company_reminder"}
)
INTERVIEW_CATEGORIES = frozenset({"interview_candidate", "interview_company"})
TEXT_BODY_LIMIT = 16_000
HTML_BODY_LIMIT = 100_000

VARIABLES = (
    "candidate_name", "interviewer_name", "job_title", "round_type", "interview_date",
    "start_time", "end_time", "meeting_link", "location", "company_name", "company",
    "recruiter_name", "email_heading",
)

_TAGS = {
    "a", "b", "strong", "i", "em", "u", "s", "small", "sub", "sup", "br", "hr", "p",
    "div", "span", "h1", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "pre", "code",
    "table", "thead", "tbody", "tfoot", "tr", "td", "th", "img",
}
_ATTRIBUTES = {
    "*": {"style", "align", "dir", "title"},
    "a": {"href", "target"},
    "img": {"src", "alt", "width", "height"},
    "table": {"width", "cellpadding", "cellspacing", "border", "role", "bgcolor"},
    "td": {"width", "height", "valign", "bgcolor", "colspan", "rowspan"},
    "th": {"width", "height", "valign", "bgcolor", "colspan", "rowspan"},
    "tr": {"valign", "bgcolor"},
}
# No background/background-image (url() trackers), no position (overlays).
_STYLE_PROPERTIES = {
    "color", "background-color", "font-family", "font-size", "font-weight", "font-style",
    "line-height", "letter-spacing", "text-align", "text-decoration", "text-transform",
    "vertical-align", "white-space", "word-break", "overflow-wrap", "display",
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
    "border", "border-top", "border-right", "border-bottom", "border-left",
    "border-color", "border-style", "border-width", "border-radius",
    "border-collapse", "border-spacing", "width", "max-width", "min-width",
    "height", "max-height", "min-height",
}
_SECTION = re.compile(r"\{\{#(\w+)\}\}(.*?)\{\{/\1\}\}", re.S)
_TOKEN = re.compile(r"\{\{\s*(\w+)\s*\}\}")


def sanitize_html(value: str) -> str:
    return nh3.clean(
        value,
        tags=_TAGS,
        attributes=_ATTRIBUTES,
        url_schemes={"http", "https", "mailto"},
        filter_style_properties=_STYLE_PROPERTIES,
        strip_comments=True,
        link_rel="noopener noreferrer",
    ).strip()


def has_content(value: str) -> bool:
    """True when sanitized HTML still has visible text or an image."""
    return bool(re.sub(r"<[^>]*>|&nbsp;|\s", "", value)) or "<img" in value


def _sections(value: str, variables: dict) -> str:
    """`{{#key}}…{{/key}}` keeps its content only when the variable is non-empty."""
    for _ in range(5):  # Bounded; sections do not nest deeper than this.
        updated = _SECTION.sub(
            lambda m: m.group(2) if str(variables.get(m.group(1)) or "").strip() else "",
            value,
        )
        if updated == value:
            break
        value = updated
    return value


def _substitute(value: str, variables: dict, transform) -> str:
    return _TOKEN.sub(lambda m: transform(str(variables.get(m.group(1)) or "")), value)


def render_subject(subject: str, variables: dict) -> str:
    text = _substitute(_sections(subject, variables), variables, lambda v: v)
    return re.sub(r"\s+", " ", text).strip()[:300] or "Interview update"


def _shell(content: str) -> str:
    return (
        '<!DOCTYPE html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"></head>'
        '<body style="margin:0;padding:0;background-color:#f3f4f8">'
        + content
        + "</body></html>"
    )


def _text_card(content: str) -> str:
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'style="background-color:#f3f4f8;padding:32px 12px;font-family:Arial,Helvetica,sans-serif">'
        '<tr><td align="center"><table role="presentation" width="600" cellpadding="0" cellspacing="0" '
        'border="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e5e7ef;'
        'border-radius:12px"><tr><td style="padding:32px 36px;color:#1f2937;font-size:15px;line-height:24px">'
        + content
        + "</td></tr></table></td></tr></table>"
    )


def render_body(template: dict, variables: dict) -> str:
    body = _sections(template.get("body", ""), variables)
    if template.get("format") == "html":
        filled = _substitute(sanitize_html(body), variables, lambda v: escape(v, quote=True))
        return _shell(sanitize_html(filled))
    filled = _substitute(body, variables, lambda v: v)
    return _shell(_text_card(escape(filled).replace("\r\n", "\n").replace("\n", "<br>")))


def render(template: dict, variables: dict) -> tuple[str, str]:
    return render_subject(template.get("subject", ""), variables), render_body(template, variables)


def heading(row: dict, purpose: str) -> str:
    if purpose in {"reminder", "candidate_reminder"}:
        return "Interview reminder"
    return "Interview rescheduled" if row.get("scheduleRevision", 1) > 1 else "Interview invitation"


def schedule_values(row: dict) -> dict:
    zone = ZoneInfo(row.get("timezone") or "Asia/Kolkata")
    from ..models.recruitment import aware

    start = aware(row["startsAt"]).astimezone(zone)
    end = aware(row["endsAt"]).astimezone(zone)
    return {
        "round_type": str(row.get("round", "")).title(),
        "job_title": row.get("jobTitle") or "Job",
        "interview_date": start.strftime("%A, %d %B %Y"),
        "start_time": start.strftime("%I:%M %p %Z").lstrip("0"),
        "end_time": end.strftime("%I:%M %p %Z").lstrip("0"),
        "meeting_link": row.get("meetingLink") or "",
        "location": row.get("location") or "",
    }


async def interview_variables(db, row: dict, purpose: str) -> dict:
    org = row["orgId"]
    candidate = await db["applicants"].find_one(
        {"orgId": org, "applicantId": row.get("applicantId")}, {"name": 1}
    ) or {}
    interviewer = await db["users"].find_one(
        {"orgId": org, "userId": row.get("interviewerId")}, {"name": 1}
    ) or {}
    company = await db["organizations"].find_one({"orgId": org}, {"name": 1}) or {}
    from .company_settings import company_sender_name

    company_name = company.get("name") or "Our company"
    return {
        **schedule_values(row),
        "candidate_name": candidate.get("name") or "Candidate",
        "interviewer_name": interviewer.get("name") or "Interviewer",
        "company_name": company_name,
        "company": company_name,
        "recruiter_name": await company_sender_name(db, org) or "Recruitment team",
        "email_heading": heading(row, purpose),
    }


SAMPLE_VARIABLES = {
    "candidate_name": "Priya Sharma",
    "interviewer_name": "Rahul Verma",
    "job_title": "Senior Software Engineer",
    "round_type": "Technical",
    "interview_date": "Monday, 14 December 2026",
    "start_time": "10:30 AM IST",
    "end_time": "11:30 AM IST",
    "meeting_link": "https://meet.google.com/abc-defg-hij",
    "location": "Online · Google Meet",
    "company_name": "Your company",
    "company": "Your company",
    "recruiter_name": "Talent Acquisition Team",
    "email_heading": "Interview invitation",
}


def preview_variables(overrides: dict | None = None) -> dict:
    values = dict(SAMPLE_VARIABLES)
    for key, value in (overrides or {}).items():
        if key in VARIABLES and isinstance(value, str) and value.strip():
            values[key] = value.strip()[:300]
    return values


# ---------------------------------------------------------------- built-in designs
def _detail(label: str, value: str) -> str:
    return (
        '<p style="margin:0 0 14px"><span style="color:#6b7280;font-size:11px;letter-spacing:1px;'
        f'text-transform:uppercase">{label}</span><br>'
        f'<strong style="color:#111827;font-size:15px">{value}</strong></p>'
    )


def _premium(accent: str, band: str, greeting: str, intro: str, extra_details: str,
             button: str, closing: str) -> str:
    details = (
        _detail("Interview round", "{{round_type}} interview")
        + _detail("Date", "{{interview_date}}")
        + _detail("Time", "{{start_time}} – {{end_time}}")
        + extra_details
        + "{{#location}}" + _detail("Location", "{{location}}") + "{{/location}}"
    )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'style="background-color:#f3f4f8;padding:32px 12px;font-family:Arial,Helvetica,sans-serif">'
        '<tr><td align="center">'
        '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" '
        'style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e5e7ef;border-radius:14px">'
        f'<tr><td style="background-color:{band};border-radius:14px 14px 0 0;padding:28px 36px">'
        '<p style="margin:0;color:#c7cdea;font-size:12px;letter-spacing:2px;text-transform:uppercase">{{company_name}}</p>'
        '<h1 style="margin:8px 0 0;color:#ffffff;font-size:24px;line-height:32px;font-weight:bold">{{email_heading}}</h1>'
        '</td></tr>'
        '<tr><td style="padding:32px 36px 8px;color:#1f2937;font-size:15px;line-height:24px">'
        f'<p style="margin:0 0 16px">{greeting}</p><p style="margin:0 0 24px">{intro}</p>'
        '</td></tr>'
        '<tr><td style="padding:0 36px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        f'style="background-color:#f7f8fc;border:1px solid #e5e7ef;border-left:4px solid {accent};border-radius:10px">'
        f'<tr><td style="padding:22px 24px 8px">{details}</td></tr></table>'
        '</td></tr>'
        '<tr><td align="center" style="padding:28px 36px 4px">'
        '{{#meeting_link}}<a href="{{meeting_link}}" target="_blank" '
        f'style="display:inline-block;background-color:{accent};color:#ffffff;text-decoration:none;'
        f'font-weight:bold;font-size:15px;padding:14px 34px;border-radius:8px">{button}</a>'
        '<p style="margin:12px 0 0;color:#6b7280;font-size:12px;line-height:18px;word-break:break-all">'
        'Or copy this link: {{meeting_link}}</p>{{/meeting_link}}'
        '</td></tr>'
        '<tr><td style="padding:24px 36px 32px;color:#374151;font-size:14px;line-height:22px">'
        f'<p style="margin:0 0 16px">{closing}</p>'
        '<p style="margin:0">Warm regards,<br><strong>{{recruiter_name}}</strong><br>{{company_name}}</p>'
        '</td></tr>'
        '<tr><td style="background-color:#f7f8fc;border-top:1px solid #e5e7ef;border-radius:0 0 14px 14px;'
        'padding:16px 36px;color:#9ca3af;font-size:11px;line-height:16px;text-align:center">'
        'This email was sent by {{company_name}} about your scheduled interview.</td></tr>'
        '</table></td></tr></table>'
    )


def _minimal(greeting: str, intro: str, extra: str, closing: str) -> str:
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'style="background-color:#ffffff;padding:32px 12px;font-family:Georgia,\'Times New Roman\',serif">'
        '<tr><td align="center">'
        '<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" '
        'style="width:100%;max-width:560px">'
        '<tr><td style="border-bottom:2px solid #111827;padding:0 0 16px">'
        '<p style="margin:0;color:#111827;font-size:13px;letter-spacing:3px;text-transform:uppercase">{{company_name}}</p>'
        '</td></tr>'
        '<tr><td style="padding:28px 0 0;color:#111827;font-size:16px;line-height:26px">'
        '<h1 style="margin:0 0 20px;font-size:26px;line-height:34px;font-weight:normal">{{email_heading}}</h1>'
        f'<p style="margin:0 0 16px">{greeting}</p><p style="margin:0 0 20px">{intro}</p>'
        '<p style="margin:0 0 6px"><strong>{{round_type}} interview</strong> · {{job_title}}</p>'
        '<p style="margin:0 0 6px">{{interview_date}}</p>'
        '<p style="margin:0 0 6px">{{start_time}} – {{end_time}}</p>'
        f'{extra}'
        '{{#location}}<p style="margin:0 0 6px">{{location}}</p>{{/location}}'
        '{{#meeting_link}}<p style="margin:20px 0 0"><a href="{{meeting_link}}" target="_blank" '
        'style="color:#111827;font-weight:bold;text-decoration:underline">Join the meeting</a></p>{{/meeting_link}}'
        f'<p style="margin:24px 0 0">{closing}</p>'
        '<p style="margin:24px 0 0">{{recruiter_name}}<br>{{company_name}}</p>'
        '</td></tr></table></td></tr></table>'
    )


PRESETS = [
    {
        "id": "premium-candidate",
        "name": "Premium invitation · candidate",
        "category": "interview_candidate",
        "format": "html",
        "subject": "{{email_heading}}: {{round_type}} interview for {{job_title}} at {{company_name}}",
        "body": _premium(
            "#4f46e5", "#1e2a4a", "Dear {{candidate_name}},",
            "Thank you for your interest in the <strong>{{job_title}}</strong> role. We are pleased "
            "to invite you to the next stage of our hiring process. Your interview details are below.",
            "", "Join the interview",
            "Please join a few minutes early and keep a copy of your resume handy. If you need to "
            "reschedule, simply reply to this email and our team will help.",
        ),
    },
    {
        "id": "minimal-candidate",
        "name": "Minimal elegant · candidate",
        "category": "interview_candidate",
        "format": "html",
        "subject": "{{email_heading}} · {{job_title}} · {{company_name}}",
        "body": _minimal(
            "Dear {{candidate_name}},",
            "We would be delighted to speak with you about the {{job_title}} role. Here are your interview details.",
            "",
            "We look forward to meeting you. If the time does not suit you, please reply and we will find another slot.",
        ),
    },
    {
        "id": "premium-company",
        "name": "Premium assignment · interviewer",
        "category": "interview_company",
        "format": "html",
        "subject": "{{email_heading}}: {{candidate_name}} · {{round_type}} · {{job_title}}",
        "body": _premium(
            "#0f766e", "#0f2f2c", "Hello {{interviewer_name}},",
            "You are scheduled to interview <strong>{{candidate_name}}</strong> for the "
            "<strong>{{job_title}}</strong> role. The details are below.",
            _detail("Candidate", "{{candidate_name}}"), "Open the meeting",
            "Please review the candidate profile and any assessment results in PrimeHire before the "
            "interview, and submit your feedback there once it is complete.",
        ),
    },
    {
        "id": "minimal-company",
        "name": "Minimal brief · interviewer",
        "category": "interview_company",
        "format": "html",
        "subject": "{{email_heading}} · {{candidate_name}} · {{start_time}}",
        "body": _minimal(
            "Hello {{interviewer_name}},",
            "You have an interview scheduled with {{candidate_name}}.",
            '<p style="margin:0 0 6px">Candidate: {{candidate_name}}</p>',
            "Please submit your feedback in PrimeHire after the interview.",
        ),
    },
]
