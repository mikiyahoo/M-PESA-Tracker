# Builds a one-week PDF and a "photo" (PNG) of a printed update, for testing the Claude reader.
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from PIL import Image, ImageDraw, ImageFont

LINES = [
    ("Weekly Status Update – M-PESA Merchant Payment", True),
    ("Job title: Product Owner | Department: M-PESA Merchant Payment", False),
    ("Weekly Updates: Week 7/Dec 21 (Dec 14 – Dec 20, 2026)", True),
    ("1. Last week update", True),
    ("1.1 Merchant Term Loan", True),
    ("  - UAT completed with 98% execution and 91% pass rate.", False),
    ("  - Target go-live date: Jan 5, 2027", False),
    ("1.2 Bulk Payments Portal", True),
    ("  - Missed target: release pushed from Dec 15 to Dec 29 due to vendor delay.", False),
    ("1.3 Merchant Onboarding App", True),
    ("  - Went live on Dec 17 for all regions.", False),
    ("2. This Week's Priorities", True),
    ("  1 | Merchant Term Loan | Prepare go-live checklist; CAB approval by Dec 24", False),
    ("  2 | Bulk Payments Portal | Close vendor defects", False),
    ("Fears, Uncertainties, Doubts: Vendor may not staff the holiday period.", False),
    ("Support & Escalations: Need finance sign-off on loan pricing.", False),
    ("Personal: Annual leave Dec 26 – Dec 31.", False),
]

c = canvas.Canvas("tests/fixtures/sample-week7.pdf", pagesize=A4)
y = 800
for text, bold in LINES:
    c.setFont("Helvetica-Bold" if bold else "Helvetica", 11)
    c.drawString(50, y, text.replace("–", "-"))
    y -= 22
c.save()

img = Image.new("RGB", (1400, 900), (246, 244, 238))
d = ImageDraw.Draw(img)
try:
    f, fb = ImageFont.truetype("arial.ttf", 26), ImageFont.truetype("arialbd.ttf", 26)
except OSError:
    f = fb = ImageFont.load_default()
y = 40
for text, bold in LINES:
    d.text((50, y), text, fill=(30, 30, 30), font=fb if bold else f)
    y += 48
img = img.rotate(1.5, expand=True, fillcolor=(200, 200, 200))
img.save("tests/fixtures/sample-week7-photo.jpg", quality=85)
print("ok")
