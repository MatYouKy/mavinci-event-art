"""Znak wodny na obrazach dla klienta (u410): widoki i rzut z linku dla klienta (``/wizualizacja/<token>``).

Jak w bankach zdjęć: po całym obrazie ukośne rzędy adresu strony (np. „www.mavinci.pl”), na środku duże logo marki
(półprzezroczyste) — zrzut ekranu ani wydruk nie dają czystego projektu. Biały napis z ciemnym obrysem widać i na jasnej,
i na ciemnej scenie. Pliki dla zespołu (widoki w edytorze, Capture, MAPP 3D) zostają bez znaku.
"""

from __future__ import annotations

import math
import os
from functools import lru_cache
from pathlib import Path

DEFAULT_TEXT = "www.mavinci.pl"
TEXT_ALPHA = 92        # 0–255: napis (biały)
OUTLINE_ALPHA = 70     # obrys napisu (ciemny)
LOGO_ALPHA = 0.42      # logo na środku
LOGO_WIDTH = 0.42      # szerokość logo względem szerokości obrazu (najwyżej 45% wysokości obrazu)
ANGLE = 28.0           # nachylenie rzędów [°]
JPEG_QUALITY = 86
LOGO_MAX_PIXELS = 4096 * 4096


@lru_cache(maxsize=8)
def _font(size: int):
    from PIL import ImageFont

    try:
        import matplotlib

        path = os.path.join(matplotlib.get_data_path(), "fonts", "ttf", "DejaVuSans-Bold.ttf")
        if os.path.isfile(path):
            return ImageFont.truetype(path, size)
    except Exception:  # bez matplotlib albo bez pliku czcionki — czcionka wbudowana Pillow
        pass
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Pillow < 10.1 — bez rozmiaru
        return ImageFont.load_default()


def clean_text(text: object) -> str:
    """Adres na znaku: bez „https://” i ukośnika na końcu, najwyżej 60 znaków; pusty — adres domyślny."""
    value = str(text or "").strip()
    for prefix in ("https://", "http://"):
        if value.lower().startswith(prefix):
            value = value[len(prefix):]
    value = value.rstrip("/").strip()
    return value[:60] or DEFAULT_TEXT


def _text_layer(size: tuple[int, int], text: str):
    """Warstwa RGBA z ukośnymi rzędami napisu na całym obrazie."""
    from PIL import Image, ImageDraw

    w, h = size
    font_size = max(14, int(round(min(w, h) / 17)))
    font = _font(font_size)
    stroke = max(1, font_size // 18)
    probe = ImageDraw.Draw(Image.new("L", (1, 1)))
    left, top, right, bottom = probe.textbbox((0, 0), text, font=font, stroke_width=stroke)
    tw, th = right - left, bottom - top
    # Płótno większe od przekątnej obrazu — po obrocie rzędy sięgają narożników.
    diagonal = int(math.hypot(w, h)) + 2 * (tw + th)
    canvas = Image.new("RGBA", (diagonal, diagonal), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    step_x, step_y = int(tw * 1.55), int(th * 3.4)
    for row, y in enumerate(range(-th, diagonal + th, step_y)):
        shift = (row % 2) * step_x // 2
        for x in range(-tw - shift, diagonal + tw, step_x):
            draw.text((x - left, y - top), text, font=font, fill=(255, 255, 255, TEXT_ALPHA),
                      stroke_width=stroke, stroke_fill=(20, 20, 24, OUTLINE_ALPHA))
    rotated = canvas.rotate(ANGLE, resample=Image.Resampling.BICUBIC)
    cx, cy = rotated.width // 2, rotated.height // 2
    return rotated.crop((cx - w // 2, cy - h // 2, cx - w // 2 + w, cy - h // 2 + h))


def _logo(source, size: tuple[int, int]):
    """Logo marki na środek (RGBA, przezroczystość ``LOGO_ALPHA``) z pliku albo obrazu Pillow; ``None`` — brak albo plik nie
    jest obrazem."""
    if source is None or source == "":
        return None
    from PIL import Image, ImageOps

    try:
        if isinstance(source, Image.Image):
            if source.width * source.height > LOGO_MAX_PIXELS:
                return None
            logo = ImageOps.exif_transpose(source).convert("RGBA")
        else:
            with Image.open(source) as raw:
                if raw.width * raw.height > LOGO_MAX_PIXELS:
                    return None
                logo = ImageOps.exif_transpose(raw).convert("RGBA")
    except (OSError, ValueError):
        return None
    w, h = size
    scale = w * LOGO_WIDTH / max(1, logo.width)
    if logo.height * scale > h * 0.45:
        scale = h * 0.45 / max(1, logo.height)
    logo = logo.resize((max(1, int(logo.width * scale)), max(1, int(logo.height * scale))), Image.Resampling.LANCZOS)
    alpha = logo.getchannel("A").point(lambda v: int(v * LOGO_ALPHA))
    logo.putalpha(alpha)
    return logo


def watermark(source: str | Path, target: str | Path, text: str = DEFAULT_TEXT, logo=None) -> Path:
    """Obraz ``source`` ze znakiem wodnym (rzędy adresu ``text`` i logo na środku — plik albo obraz Pillow) → JPEG ``target``."""
    from PIL import Image

    with Image.open(source) as raw:
        base = raw.convert("RGBA")
    background = Image.new("RGBA", base.size, (255, 255, 255, 255))
    image = Image.alpha_composite(background, base)  # przezroczyste tło PNG (rzut) — białe
    mark = _logo(logo, image.size)
    if mark is not None:
        image.alpha_composite(mark, ((image.width - mark.width) // 2, (image.height - mark.height) // 2))
    image = Image.alpha_composite(image, _text_layer(image.size, clean_text(text)))
    out = Path(target)
    image.convert("RGB").save(out, "JPEG", quality=JPEG_QUALITY, optimize=True)
    return out
