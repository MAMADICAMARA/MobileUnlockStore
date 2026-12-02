from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, KeepTogether

base = Path(r"d:\Control Panel.{21EC2020-3AEA-1069-A2DD-08002B30309D}\Projet personnel\MobileUnlockStore")
txt_path = base / "RAPPORT_INTEGRATION_UNLOCKRAPIDE.txt"
pdf_path = base / "RAPPORT_INTEGRATION_UNLOCKRAPIDE.pdf"

text = txt_path.read_text(encoding="utf-8")
text = text.replace("Solution : maintenir providerBalanceRau? No. Le nom exact de champ à utiliser est providerBalance. Vérifier le solde toutes les commandes critiques et avant chaque lot.", "Solution : maintenir un champ providerBalance pour enregistrer le solde fournisseur. Vérifier ce solde avant chaque commande critique et avant chaque lot.")

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="TitleFR", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=18, leading=22, alignment=TA_CENTER, textColor=colors.HexColor("#1E3A5F"), spaceAfter=8*mm))
styles.add(ParagraphStyle(name="H1FR", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=colors.HexColor("#1E3A5F"), spaceBefore=5*mm, spaceAfter=2*mm))
styles.add(ParagraphStyle(name="H2FR", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11, leading=14, textColor=colors.HexColor("#2563A7"), spaceBefore=3*mm, spaceAfter=1.5*mm))
styles.add(ParagraphStyle(name="BodyFR", parent=styles["BodyText"], fontName="Helvetica", fontSize=9.2, leading=13, textColor=colors.HexColor("#1F2937"), spaceAfter=1.5*mm))
styles.add(ParagraphStyle(name="SmallFR", parent=styles["BodyText"], fontName="Helvetica", fontSize=7.5, leading=9, textColor=colors.HexColor("#64748B")))


def escape_xml(s):
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))

story = []
lines = text.splitlines()

story.append(Paragraph("RAPPORT TECHNIQUE DÉTAILLÉ", styles["TitleFR"]))
story.append(Paragraph("Intégration de UnlockRapide avec MobileUnlockStore", styles["Heading2"]))
story.append(Spacer(1, 5*mm))

for line in lines:
    line = line.strip()
    if not line:
        story.append(Spacer(1, 1.5*mm))
        continue
    if line.startswith("═"):
        continue
    if line.startswith("RAPPORT TECHNIQUE DÉTAILLÉ"):
        continue
    if line.startswith("PROJET :") or line.startswith("DATE :") or line.startswith("STATUT :"):
        story.append(Paragraph("<b>" + escape_xml(line) + "</b>", styles["SmallFR"]))
    elif line.startswith(tuple(str(i)+"." for i in range(1, 16))) and len(line) < 100:
        story.append(Paragraph(escape_xml(line), styles["H1FR"]))
    elif line.startswith("FIN DU RAPPORT"):
        story.append(Spacer(1, 6*mm))
        story.append(Paragraph("FIN DU RAPPORT", styles["H1FR"]))
    elif line.endswith(":") and len(line) < 90:
        story.append(Paragraph("<b>" + escape_xml(line) + "</b>", styles["BodyFR"]))
    else:
        story.append(Paragraph(escape_xml(line), styles["BodyFR"]))


def header_footer(canvas, doc):
    canvas.saveState()
    width, height = A4
    canvas.setFillColor(colors.HexColor("#1E3A5F"))
    canvas.rect(0, height-14*mm, width, 14*mm, fill=1, stroke=0)
    canvas.setFont("Helvetica-Bold", 8)
    canvas.setFillColor(colors.white)
    canvas.drawString(18*mm, height-9*mm, "MobileUnlockStore — Rapport UnlockRapide")
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(18*mm, 10*mm, "Document technique — analyse en lecture seule")
    canvas.drawRightString(width-18*mm, 10*mm, f"Page {doc.page}")
    canvas.restoreState()


doc = SimpleDocTemplate(str(pdf_path), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=20*mm, bottomMargin=16*mm, title="Rapport integration UnlockRapide - MobileUnlockStore", author="GitHub Copilot")
doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
print(pdf_path)
