"""Deterministic resume text extraction + structuring (import-safe).

This module has NO FastAPI/motor imports so it can run inside the isolated
parser child process (`_parse_worker.py`). Both parent and child import from
here; only `resume_parse.py` spawns the subprocess.
"""

from __future__ import annotations

import io
import re
from urllib.parse import unquote

from .resume_intake_fields import HEADERS

from .skill_taxonomy import (
    ALIASES,
    LANGUAGES,
    PARSER_VERSION,
    SKILLS,
    TAXONOMY_VERSION,
    extract_skill_evidence,
    find_skills,
    skill_hit,
)

__all__ = ["SKILLS", "LANGUAGES", "ALIASES", "TAXONOMY_VERSION", "PARSER_VERSION",
    "skill_hit", "find_skills", "extract_text", "deterministic_parse"]

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_PHONE_GROUP = r"[ \t\u00a0\u2000-\u200a\u202f().\u2010\u2011-]{0,8}"
_PHONE_RE = re.compile(
    rf"(?<![\w+])(?:\+?91{_PHONE_GROUP})?\(?[6-9](?:{_PHONE_GROUP}[0-9]){{9}}(?!\w)"
)
_PHONE_CONTACT_RE = re.compile(
    rf"(?im)(?:\b(?:phone(?: number)?|mobile(?: number)?|contact number|tel(?:ephone)?)\s*:\s*"
    rf"(?P<labeled>\+?\(?[0-9](?:{_PHONE_GROUP}[0-9]){{6,14}})|"
    rf"(?<!\w)(?P<international>\+{_PHONE_GROUP}[1-9](?:{_PHONE_GROUP}[0-9]){{6,14}}))(?!\w)"
)
_NAME_LABEL = re.compile(r"^(?:candidate name|full name|name)\s*:\s*", re.I)
_NAME_NOISE = re.compile(
    r"\b(?:engineer|developer|manager|consultant|architect|analyst|designer|scientist|"
    r"specialist|student|intern|resume|portfolio|linkedin|github|email|phone|mobile|"
    r"contact|profile|university|college|institute)\b", re.I,
)
_EXP_RE = re.compile(r"(\d+(?:\.\d+)?)\s*\+?\s*years?(?:\s+of)?\s+experience", re.IGNORECASE)
_EXP_ALT_RE = re.compile(r"experience\s*(?:of|:)?\s*(\d+(?:\.\d+)?)\s*\+?\s*years?", re.IGNORECASE)
_CTC_RE = re.compile(
    r"(current|expected|present)\s*ctc\s*(?:is|:)?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(lpa|l|lakh|k)?",
    re.IGNORECASE,
)
_CTC_SHORT_RE = re.compile(r"\b([\d]+(?:\.\d+)?)\s*lpa\b", re.IGNORECASE)
_NOTICE_RE = re.compile(r"notice\s*period\s*(?:is|:)?\s*(\d+)\s*(day|month)", re.IGNORECASE)
_IMMEDIATE_RE = re.compile(r"immediate\s+join", re.IGNORECASE)
_DEGREE_RES = [
    re.compile(r"\bB\.?\s*Tech\b", re.IGNORECASE),
    re.compile(r"\bM\.?\s*Tech\b", re.IGNORECASE),
    re.compile(r"\bBCA\b", re.IGNORECASE),
    re.compile(r"\bMCA\b", re.IGNORECASE),
    re.compile(r"\bMBA\b", re.IGNORECASE),
    re.compile(r"\bB\.?\s*Sc\b", re.IGNORECASE),
    re.compile(r"\bM\.?\s*Sc\b", re.IGNORECASE),
    re.compile(r"\bPh\.?\s*D\b", re.IGNORECASE),
    re.compile(r"\bBachelor(?:'s)?\s+of\s+\w+", re.IGNORECASE),
    re.compile(r"\bMaster(?:'s)?\s+of\s+\w+", re.IGNORECASE),
]


def _lpa(value: float, unit: str | None) -> float:
    if not unit:
        return value
    u = unit.lower()
    if u in ("lpa", "l", "lakh"):
        return value
    if u == "k":
        return round(value / 100, 2)
    return value


def extract_text(data: bytes, kind: str) -> str:
    """Extract raw text from validated upload bytes (deterministic)."""
    if kind == "pdf":
        return _extract_pdf(data)
    if kind == "docx":
        return _extract_docx(data)
    if kind == "doc":
        return _extract_doc_strings(data)
    raise ValueError(f"Unsupported kind '{kind}'.")


def _with_contact_links(text: str, targets) -> str:
    contacts = {}
    for target in targets:
        if not isinstance(target, str):
            continue
        scheme, _, value = target.partition(":")
        scheme = scheme.casefold()
        if scheme not in {"mailto", "tel"}:
            continue
        value = unquote(value.split("?", 1)[0]).strip()
        if scheme == "mailto" and len(value) <= 254 and _EMAIL_RE.fullmatch(value):
            contacts[f"Email: {value}"] = None
        elif scheme.casefold() == "tel":
            number = value.split(";", 1)[0]
            if re.fullmatch(r"\+?[0-9(). \t-]+", number) and 7 <= len(re.sub(r"\D", "", number)) <= 15:
                contacts[f"Phone: {number}"] = None
    return "\n".join([text, *contacts]) if contacts else text


def pdf_page_contact_text(page, text: str) -> str:
    try:
        links = page.get_links()
    except Exception:
        return text
    return _with_contact_links(text, (link.get("uri") for link in links))


def _extract_pdf(data: bytes) -> str:
    """Extract page-separated text; PyMuPDF first, pypdf as a fallback.

    Page breaks are retained as form-feed characters so evidence can report a
    page number. Both readers are best-effort: text-based PDFs are the supported
    input; scanned pages require the V2 OCR path.
    """
    try:
        import pymupdf as fitz

        try:
            document = fitz.open(stream=data, filetype="pdf")
        except Exception:
            document = None
        if document is not None:
            with document:
                if document.needs_pass:
                    raise ValueError("PDF is password protected or encrypted.")
                if document.page_count > 20:
                    raise ValueError("Resume exceeds the 20-page limit.")
                parts = []
                for page in document:
                    try:
                        parts.append(pdf_page_contact_text(page, page.get_text(sort=True) or ""))
                    except Exception:
                        parts.append("")
                text = "\n\f\n".join(parts).strip()
                if text:
                    return text
    except ValueError:
        raise
    except Exception:
        pass

    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    if len(reader.pages) > 20:
        raise ValueError("Resume exceeds the 20-page limit.")
    parts = []
    for page in reader.pages:
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        targets = []
        for annotation in page.get("/Annots") or ():
            try:
                action = annotation.get_object().get("/A")
                if action and action.get("/S") == "/URI":
                    targets.append(action.get("/URI"))
            except Exception:
                continue
        parts.append(_with_contact_links(text, targets))
    return "\n\f\n".join(parts).strip()


def _docx_textbox_text(doc) -> list[str]:
    """Text box content is invisible to `paragraphs`; recover it explicitly."""
    try:
        from docx.oxml.ns import qn
    except Exception:
        return []
    found = []
    for element in doc.element.body.iter(qn("w:txbxContent")):
        lines = [node.text for node in element.iter(qn("w:t")) if node.text and node.text.strip()]
        if lines:
            found.append(" ".join(lines).strip())
    return found


def _extract_docx(data: bytes) -> str:
    import docx

    doc = docx.Document(io.BytesIO(data))
    if len(doc.paragraphs) > 2000:
        raise ValueError("Resume is too long.")
    parts = []
    for block in doc.iter_inner_content():
        if hasattr(block, "rows"):
            for row in block.rows:
                cells = [cell.text.strip() for cell in row.cells]
                parts.append(": ".join(cells) if len(cells) == 2 else " | ".join(cells))
        else:
            parts.append(block.text)
    parts.extend(_docx_textbox_text(doc))
    headers = []
    for section in doc.sections:
        for part, destination in ((section.header, headers), (section.footer, parts)):
            try:
                text = "\n".join(paragraph.text for paragraph in part.paragraphs if paragraph.text.strip())
            except Exception:
                text = ""
            if text:
                destination.append(text)
    # Keep stable order while removing blank/duplicate header/footer repeats.
    output, seen = [], set()
    for part in headers + parts:
        cleaned = (part or "").strip()
        if cleaned and cleaned.casefold() not in seen:
            seen.add(cleaned.casefold())
            output.append(cleaned)
    from docx.opc.constants import RELATIONSHIP_TYPE

    targets = (
        rel.target_ref
        for part in doc.part.package.parts
        for rel in part.rels.values()
        if rel.is_external and rel.reltype == RELATIONSHIP_TYPE.HYPERLINK
    )
    return _with_contact_links("\n".join(output), targets).strip()


def _extract_doc_strings(data: bytes) -> str:
    """Best-effort printable-strings extraction for legacy .doc (lossy)."""
    # Documented limitation: legacy .doc has no pure-Python reader here;
    # strings extraction recovers emails/phones/skills but not layout.
    text = re.sub(r"[^\x20-\x7e\n\r\t]", " ", data.decode("latin-1", errors="ignore"))
    chunks = [c.strip() for c in re.split(r"\s{2,}|\n+", text) if c.strip()]
    return "\n".join(chunks[:500])


def deterministic_parse(raw_text: str) -> dict:
    """Structure raw resume text into ParsedResume-compatible dict."""
    text = raw_text or ""
    email_m = _EMAIL_RE.search(text)
    phone_m = _PHONE_CONTACT_RE.search(text) or _PHONE_RE.search(text)
    email = email_m.group(0) if email_m else ""
    number = phone_m.group(phone_m.lastgroup or 0) if phone_m else ""
    phone = ("+" if number.startswith("+") else "") + re.sub(r"[^0-9]", "", number)

    skill_evidence = extract_skill_evidence(text)
    skills = [item["skill"] for item in skill_evidence]
    language_set = set(LANGUAGES)
    languages = [skill for skill in skills if skill in language_set]
    technologies = [skill for skill in skills if skill not in language_set]

    exp: float | None = None
    for rx in (_EXP_RE, _EXP_ALT_RE):
        m = rx.search(text)
        if m:
            try:
                exp = float(m.group(1))
            except ValueError:
                exp = None
            break

    education = sorted({m.group(0).strip() for rx in _DEGREE_RES for m in rx.finditer(text)})

    ctc_cur: float | None = None
    ctc_exp: float | None = None
    for m in _CTC_RE.finditer(text):
        try:
            val = _lpa(float(m.group(2).replace(",", "")), m.group(3))
        except ValueError:
            continue
        if m.group(1).lower() in ("current", "present") and ctc_cur is None:
            ctc_cur = val
        elif m.group(1).lower() == "expected" and ctc_exp is None:
            ctc_exp = val
    if ctc_cur is None and ctc_exp is None:
        shorts = [float(m.group(1)) for m in _CTC_SHORT_RE.finditer(text)]
        if shorts:
            ctc_cur = shorts[0]

    notice: int | None = None
    if _IMMEDIATE_RE.search(text):
        notice = 0
    else:
        m = _NOTICE_RE.search(text)
        if m:
            n = int(m.group(1))
            notice = n * 30 if m.group(2).lower().startswith("month") else n

    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    name = _extract_name(lines)
    summary = " ".join(lines[1:4])[:500] if len(lines) > 1 else text[:500]

    return {
        "name": name,
        "email": email,
        "phone": phone,
        "skills": skills,
        "skillEvidence": skill_evidence,
        "languages": languages,
        "technologies": technologies,
        "experienceYears": exp,
        "education": education,
        "ctcCurrentLpa": ctc_cur,
        "ctcExpectedLpa": ctc_exp,
        "noticePeriodDays": notice,
        "summary": summary,
        "parserVersion": PARSER_VERSION,
        "taxonomyVersion": TAXONOMY_VERSION,
    }


def _extract_name(lines: list[str]) -> str:
    for index, line in enumerate(lines):
        label = _NAME_LABEL.match(line)
        if label:
            value = line[label.end():] or (lines[index + 1] if index + 1 < len(lines) else "")
            candidate = _name_segment(value)
            if _valid_name(candidate, minimum_words=1):
                return candidate
    for line in lines[:12]:
        heading = line.strip(" :|-").casefold()
        if heading in HEADERS:
            if heading in {"resume", "curriculum vitae", "contact", "contact details", "personal information", "personal details"}:
                continue
            break
        candidate = _name_segment(line)
        if not _NAME_NOISE.search(candidate) and _valid_name(candidate, minimum_words=2):
            return candidate
    return ""


def _name_segment(line: str) -> str:
    return re.split(r"\s*[|•·]\s*|\s+[–—-]\s+|\s{2,}|\s+(?:email|phone|mobile)\s*:", line, maxsplit=1, flags=re.I)[0].strip()


def _valid_name(value: str, *, minimum_words: int) -> bool:
    return (
        2 <= len(value) <= 100
        and minimum_words <= len(value.split()) <= 6
        and value.casefold() not in HEADERS
        and any(c.isalpha() for c in value)
        and all(c.isalpha() or c in " .'’-" for c in value)
    )
