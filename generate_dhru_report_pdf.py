from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

base = Path(r"d:\Control Panel.{21EC2020-3AEA-1069-A2DD-08002B30309D}\Projet personnel\MobileUnlockStore")
txt_path = base / "RAPPORT_COMPATIBILITE_DHRU_FUSION_PRO.txt"
pdf_path = base / "RAPPORT_COMPATIBILITE_DHRU_FUSION_PRO.pdf"
text = txt_path.read_text(encoding="utf-8")

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="TitleFR", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=17, leading=21, alignment=TA_CENTER, textColor=colors.HexColor("#1E3A5F"), spaceAfter=7*mm))
styles.add(ParagraphStyle(name="H1FR", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=colors.HexColor("#1E3A5F"), spaceBefore=5*mm, spaceAfter=2*mm))
styles.add(ParagraphStyle(name="H2FR", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=10.5, leading=13.5, textColor=colors.HexColor("#2563A7"), spaceBefore=3*mm, spaceAfter=1.5*mm))
styles.add(ParagraphStyle(name="BodyFR", parent=styles["BodyText"], fontName="Helvetica", fontSize=8.8, leading=12.2, textColor=colors.HexColor("#1F2937"), spaceAfter=1.2*mm))
styles.add(ParagraphStyle(name="SmallFR", parent=styles["BodyText"], fontName="Helvetica", fontSize=7.5, leading=9, textColor=colors.HexColor("#64748B")))


def escape_xml(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

story = [
    Paragraph("RAPPORT TECHNIQUE DÉTAILLÉ", styles["TitleFR"]),
    Paragraph("Compatibilité Dhru / Fusion Pro avec MobileUnlockStore", styles["H2FR"]),
    Spacer(1, 5*mm),
]

for raw in text.splitlines():
    line = raw.strip()
    if not line:
        story.append(Spacer(1, 1.2*mm))
    elif line.startswith("═"):
        continue
    elif line.startswith("RAPPORT TECHNIQUE"):
        continue
    elif line.startswith(("PROJET :", "DATE :", "STATUT :", "SOURCE ANALYSÉE :")):
        story.append(Paragraph("<b>" + escape_xml(line) + "</b>", styles["SmallFR"]))
    elif len(line) > 3 and line[0].isdigit() and line[1:3] in [".1", ".2", ".3", ".4", ".5", ".6", ".7", ".8", ".9", "0.", "1.", "2."]:
        story.append(Paragraph(escape_xml(line), styles["H1FR"]))
    elif line.startswith(tuple(str(i)+"." for i in range(1, 13))) and len(line) < 100:
        story.append(Paragraph(escape_xml(line), styles["H1FR"]))
    elif line.endswith(":") and len(line) < 100:
        story.append(Paragraph("<b>" + escape_xml(line) + "</b>", styles["BodyFR"]))
    elif line == "FIN DU RAPPORT":
        story.append(Spacer(1, 5*mm))
        story.append(Paragraph(line, styles["H1FR"]))
    else:
        story.append(Paragraph(escape_xml(line), styles["BodyFR"]))


def header_footer(canvas, doc):
    canvas.saveState()
    width, height = A4
    canvas.setFillColor(colors.HexColor("#1E3A5F"))
    canvas.rect(0, height-14*mm, width, 14*mm, fill=1, stroke=0)
    canvas.setFont("Helvetica-Bold", 8)
    canvas.setFillColor(colors.white)
    canvas.drawString(18*mm, height-9*mm, "MobileUnlockStore — Compatibilité Dhru/Fusion Pro")
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(18*mm, 10*mm, "Document technique — analyse en lecture seule")
    canvas.drawRightString(width-18*mm, 10*mm, f"Page {doc.page}")
    canvas.restoreState()


doc = SimpleDocTemplate(str(pdf_path), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=20*mm, bottomMargin=16*mm, title="Compatibilité Dhru Fusion Pro - MobileUnlockStore", author="GitHub Copilot")
doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
print(pdf_path)
