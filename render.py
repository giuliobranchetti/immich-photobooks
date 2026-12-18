"""Coordinates are fractions of the complete spread, measured from its top left."""

from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.units import mm
from reportlab.pdfgen.canvas import Canvas

from models import FORMATS

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"


def position(iw, ih, x, y, w, h, fx, fy):
    scale = max(w / iw, h / ih)
    return x + (w - iw * scale) * fx, y + (h - ih * scale) * fy, iw * scale, ih * scale


def cover_image(book, archive, width):
    a, b = FORMATS[book.format]
    height = round(width * b / a)
    page = Image.new("RGB", (width, height), "#1e4c40")
    if book.cover:
        with Image.open(archive / str(book.cover) / "print.jpg") as photo:
            x, y, w, h = position(
                *photo.size, 0, 0, width, height, book.coverCrop.fx, book.coverCrop.fy
            )
            source = (
                -x * photo.width / w,
                -y * photo.height / h,
                (width - x) * photo.width / w,
                (height - y) * photo.height / h,
            )
            source = tuple(
                max(0, min(v, photo.size[i % 2])) for i, v in enumerate(source)
            )
            page = photo.resize(page.size, Image.Resampling.LANCZOS, box=source)
    draw = ImageDraw.Draw(page)
    size = int(width * 0.102)
    while True:
        font = ImageFont.truetype(FONT, size)
        lines = [""]
        for word in book.title.split():
            candidate = (lines[-1] + " " + word).strip()
            if lines[-1] and font.getlength(candidate) > width * 0.83:
                lines.append(word)
            else:
                lines[-1] = candidate
        if (
            max(map(font.getlength, lines)) <= width * 0.84
            and len(lines) * size * 1.35 < height * 0.38
        ):
            break
        size = max(1, int(size * 0.9))
    y = height - width * 0.1 - len(lines) * size * 1.25
    if book.cover:
        # Keep the cover photograph visible while ensuring title contrast.
        shade = Image.new("RGBA", (1, height))
        start = max(0, int(y - height * 0.18))
        shade.putdata(
            [
                (0, 0, 0, round(170 * max(0, (i - start) / (height - start)) ** 0.45))
                for i in range(height)
            ]
        )
        page.paste(
            shade.resize(page.size), mask=shade.getchannel("A").resize(page.size)
        )
    for line in lines:
        draw.text((width * 0.08, y), line, font=font, fill="white")
        y += size * 1.25
    return page


def pdf(book, archive: Path):
    output = BytesIO()
    pw, ph = (v * mm for v in FORMATS[book.format])
    c = Canvas(output, pagesize=(pw, ph), pageCompression=1)
    c.setTitle(book.title)
    cover = BytesIO()
    cover_image(book, archive, round(pw * 300 / 72)).save(cover, "JPEG", quality=94)
    from reportlab.lib.utils import ImageReader

    c.drawImage(ImageReader(cover), 0, 0, pw, ph)
    c.showPage()
    for spread in book.spreads:
        sw = pw * spread.pages
        for leaf in range(spread.pages):
            for f in spread.frames:
                x, y, w, h = f.x * sw - leaf * pw, f.y * ph, f.w * sw, f.h * ph
                left, right = x + w * f.clip[0], x + w * f.clip[1]
                if right <= 0 or left >= pw:
                    continue
                path = archive / str(f.photo) / "print.jpg"
                with Image.open(path) as im:
                    dx, dy, dw, dh = position(*im.size, x, y, w, h, f.fx, f.fy)
                c.saveState()
                clip = c.beginPath()
                clip.rect(left, ph - y - h, right - left, h)
                c.clipPath(clip, stroke=0)
                c.drawImage(str(path), dx, ph - dy - dh, dw, dh)
                c.restoreState()
            c.showPage()
    c.save()
    return output.getvalue()
