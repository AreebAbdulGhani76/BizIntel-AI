"""Renders a stored, Supervisor-approved report as a PDF. Uses only the saved report content."""
from datetime import datetime
from io import BytesIO
import unicodedata
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

BRAND = colors.HexColor("#4f46e5")
INK = colors.HexColor("#0f1433")
INK_2 = colors.HexColor("#3f4565")
INK_3 = colors.HexColor("#6b7194")
LINE = colors.HexColor("#e6e8f2")
SOFT = colors.HexColor("#f4f3ff")
OK = colors.HexColor("#15803d")

AGENT_LABELS = {
    "data_analyst": "Data Analyst",
    "financial_analyst": "Financial Analyst",
    "business_strategist": "Business Strategist",
}

_S = {
    "brand": ParagraphStyle("brand", fontName="Helvetica-Bold", fontSize=9, textColor=BRAND, leading=12),
    "title": ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=19, textColor=INK, leading=24, spaceAfter=4),
    "meta": ParagraphStyle("meta", fontName="Helvetica", fontSize=8.5, textColor=INK_3, leading=12),
    "badge": ParagraphStyle("badge", fontName="Helvetica-Bold", fontSize=9, textColor=OK, leading=12),
    "h2": ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12.5, textColor=INK, leading=16, spaceBefore=12, spaceAfter=6),
    "body": ParagraphStyle("body", fontName="Helvetica", fontSize=9.5, textColor=INK_2, leading=14, alignment=TA_LEFT),
    "small": ParagraphStyle("small", fontName="Helvetica", fontSize=8.5, textColor=INK_3, leading=12),
    "kpi_label": ParagraphStyle("kpi_label", fontName="Helvetica", fontSize=8.5, textColor=INK_3, leading=11),
    "kpi_value": ParagraphStyle("kpi_value", fontName="Helvetica-Bold", fontSize=15, textColor=INK, leading=19),
    "rec_title": ParagraphStyle("rec_title", fontName="Helvetica-Bold", fontSize=10, textColor=INK, leading=14),
}


# The built-in PDF fonts only cover Windows-1252; map common Unicode punctuation the model emits.
_CHAR_MAP = str.maketrans({
    "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2212": "-", "\u00a0": " ", "\u202f": " ",
    "\u2009": " ", "\u200a": " ", "\u2007": " ", "\u200b": "", "\u2060": "", "\u2248": "~",
    "\u2264": "<=", "\u2265": ">=", "\u2192": "->", "\u00d7": "x",
})


def _pdf_text(text) -> str:
    out = []
    for ch in str(text).translate(_CHAR_MAP):
        try:
            ch.encode("cp1252")
            out.append(ch)
        except UnicodeEncodeError:
            plain = unicodedata.normalize("NFKD", ch).encode("cp1252", "ignore").decode("cp1252")
            out.append(plain or "?")
    return "".join(out)


def _p(text, style="body") -> Paragraph:
    return Paragraph(escape(_pdf_text(text)), _S[style])


def _bullets(items: list[str]) -> ListFlowable:
    return ListFlowable(
        [ListItem(_p(t), leftIndent=12, value="circle") for t in items],
        bulletType="bullet", bulletColor=BRAND, bulletFontSize=6, leftIndent=12, spaceBefore=2,
    )


def _kpi_table(kpis: list[dict], width: float) -> Table:
    cols = 2
    cells = []
    for k in kpis:
        parts = [_p(k.get("label", ""), "kpi_label"), _p(k.get("value", ""), "kpi_value")]
        if k.get("context"):
            parts.append(_p(k["context"], "small"))
        cells.append(parts)
    while len(cells) % cols:
        cells.append("")
    rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
    t = Table(rows, colWidths=[width / cols] * cols)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), SOFT),
        ("BOX", (0, 0), (-1, -1), 0.6, LINE),
        ("INNERGRID", (0, 0), (-1, -1), 0.6, colors.white),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
    ]))
    return t


def _findings(title: str, items: list[dict]) -> list:
    if not items:
        return []
    out = [_p(title, "h2")]
    for f in items:
        out.append(KeepTogether([_p(f.get("title", ""), "rec_title"), _p(f.get("detail", "")), Spacer(1, 5)]))
    return out


def build_report_pdf(analysis_id: int, report: dict, created_at: datetime) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
        title=report.get("title", f"BizIntel AI report #{analysis_id}"), author="BizIntel AI",
    )
    width = doc.width
    ds = report.get("dataset_overview") or {}
    agents = ", ".join(AGENT_LABELS.get(a, a) for a in report.get("agents_used", [])) or "None"
    story: list = [
        _p("BizIntel AI · Business Intelligence Report", "brand"),
        Spacer(1, 6),
        _p(("Supervisor approved" if report.get("approved") else "Approved with notes")
           + (f"  ·  {report.get('dataset_type', '').title()}" if report.get("dataset_type") else ""), "badge"),
        Spacer(1, 4),
        _p(report.get("title", f"Report #{analysis_id}"), "title"),
        _p(f"Objective: “{report.get('objective', '')}”"),
        Spacer(1, 6),
        _p(f"Analysis #{analysis_id}  ·  {created_at:%b %d, %Y %H:%M} UTC  ·  Dataset: {ds.get('filename', 'n/a')}"
           + (f" ({ds['rows']:,} rows)" if isinstance(ds.get("rows"), int) else "") + f"  ·  Agents: {agents}", "meta"),
        Spacer(1, 8),
        Table([[""]], colWidths=[width], rowHeights=[1], style=[("LINEABOVE", (0, 0), (-1, 0), 0.8, LINE)]),
    ]

    if report.get("executive_summary"):
        story += [_p("Executive summary", "h2"), _p(report["executive_summary"])]
    if report.get("kpis"):
        story += [_p("Report overview", "h2"), _kpi_table(report["kpis"], width)]
    if report.get("key_trends"):
        story += [_p("Key insights", "h2"), _bullets(report["key_trends"])]
    if report.get("financial_insights"):
        story += [_p("Financial insights", "h2"), _bullets(report["financial_insights"])]

    strategy = report.get("strategy") or {}
    recs = sorted(strategy.get("recommendations") or [],
                  key=lambda r: {"high": 0, "medium": 1, "low": 2}.get(r.get("priority"), 3))
    if recs:
        story.append(_p("Recommendations", "h2"))
        for i, r in enumerate(recs, 1):
            block = [_p(f"{i}. {r.get('title', '')}  [{str(r.get('priority', '')).upper()} PRIORITY]", "rec_title"),
                     _p(r.get("action", ""))]
            if r.get("rationale"):
                block.append(_p(f"Why: {r['rationale']}", "small"))
            if r.get("expected_impact"):
                block.append(_p(f"Expected impact: {r['expected_impact']}", "small"))
            story.append(KeepTogether(block + [Spacer(1, 7)]))
    story += _findings("Opportunities", strategy.get("opportunities") or [])
    story += _findings("Risks", strategy.get("risks") or [])

    if report.get("data_quality_notes"):
        story += [_p("Data quality", "h2"), _bullets(report["data_quality_notes"])]
    if report.get("final_review_notes"):
        story += [_p("Supervisor review notes", "h2"), _p(report["final_review_notes"])]

    def _footer(canvas, d):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(INK_3)
        canvas.drawString(d.leftMargin, 9 * mm, f"BizIntel AI · Analysis #{analysis_id} · Figures come from computed metrics only")
        canvas.drawRightString(d.leftMargin + d.width, 9 * mm, f"Page {d.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=_footer, onLaterPages=_footer)
    return buf.getvalue()
