"""Coordinates are fractions of the complete spread, measured from its top left."""

from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.units import mm
from reportlab.pdfgen.canvas import Canvas

from models import FORMATS

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
FONTS = {
    "serif": "DejaVuSerif.ttf",
    "sans": "DejaVuSans.ttf",
    "mono": "DejaVuSansMono.ttf",
}


def position(iw, ih, x, y, w, h, fx, fy):
    scale = max(w / iw, h / ih)
    return x + (w - iw * scale) * fx, y + (h - ih * scale) * fy, iw * scale, ih * scale


def title_image(book, width):
    a, b = FORMATS[book.format]
    height = round(width * b / a)
    style = book.titleStyle
    size = max(1, round(width * style.size))
    while True:
        font = ImageFont.truetype(str(FONT_DIR / FONTS[style.font]), size)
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
    line_height = round(size * 1.25)
    title = Image.new("RGBA", (width, len(lines) * line_height))
    draw = ImageDraw.Draw(title)
    for i, line in enumerate(lines):
        length = font.getlength(line)
        x = {
            "left": width * 0.08,
            "center": (width - length) / 2,
            "right": width * 0.92 - length,
        }[style.align]
        draw.text(
            (x, i * line_height),
            line,
            font=font,
            fill="white",
            stroke_width=round(width * 0.0008),
            stroke_fill="#24362e",
        )
    return title


def cover_image(book, archive, width):
    a, b = FORMATS[book.format]
    height = round(width * b / a)
    page = Image.new("RGB", (width, height), "#1e4c40")
    if book.cover:
        f = book.coverCrop
        with Image.open(archive / str(book.cover) / "print.jpg") as photo:
            x, y, w, h = f.x * width, f.y * height, f.w * width, f.h * height
            dx, dy, dw, dh = position(*photo.size, x, y, w, h, f.fx, f.fy)
            l, t, r, bt = (
                max(0, round(x)),
                max(0, round(y)),
                min(width, round(x + w)),
                min(height, round(y + h)),
            )
            if r > l and bt > t:
                box = (
                    (l - dx) * photo.width / dw,
                    (t - dy) * photo.height / dh,
                    (r - dx) * photo.width / dw,
                    (bt - dy) * photo.height / dh,
                )
                source = tuple(
                    max(0, min(v, photo.size[i % 2])) for i, v in enumerate(box)
                )
                page.paste(
                    photo.resize((r - l, bt - t), Image.Resampling.LANCZOS, box=source),
                    (l, t),
                )
        shade = Image.new("L", (1, height))
        shade.putdata(
            [round(150 * max(0, (i / height - 0.6) / 0.4)) for i in range(height)]
        )
        page.paste((0, 0, 0), (0, 0, width, height), shade.resize(page.size))
    title = title_image(book, width)
    page.paste(title, (0, height - round(0.1 * width) - title.height), title)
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
    c.showPage()  # Page 1 faces the cover and is intentionally blank.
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
