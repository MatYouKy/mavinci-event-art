"""Znak wodny na obrazach dla klienta (u410): widoki i rzut z linku dla klienta (``/wizualizacja/<token>``).

Jak w bankach zdjęć typu Shutterstock (wygląd od u427, od u432 gęstszy, od u433 bez linii; ten sam wzór co nad sceną w linku —
``VisualizationWatermark.tsx``): na całym obrazie mały adres strony marki wielkimi literami (np. „WWW.MAVINCI.PL”) czcionką
nagłówków z księgi znaku (``znak/font.ttf|otf`` w paczce; bez niej — DejaVu Sans), w rzędach przesuniętych co drugi o pół
kroku, i logo na środku — od u435 oba z 8% krycia — zrzut ekranu ani wydruk nie dają czystego projektu, a scena zostaje
czytelna.
Napis biały z bardzo słabym ciemnym obrysem — widać go i na jasnych ścianach, i na ciemnej podłodze. Pliki dla zespołu (widoki
w edytorze, Capture, MAPP 3D) zostają bez znaku.
"""

from __future__ import annotations

import io
import os
from functools import lru_cache
from pathlib import Path

DEFAULT_TEXT = "www.mavinci.pl"
# Kafelek wzoru jak w CRM [px przy wysokości widoku 700 px]: napisy na środkach boków kafelka (rzędy co pół wysokości, co drugi
# przesunięty o pół szerokości).
TILE_W, TILE_H = 280, 160
VIEW_PX = 700.0
TEXT_PX, TEXT_SPACING = 11.0, 1.6
TEXT_ALPHA = round(0.08 * 255)      # napis (biały)
OUTLINE_ALPHA = round(0.02 * 255)   # obrys napisu (ciemny, cieńszy niż litery)
LOGO_ALPHA = 0.08      # logo na środku
LOGO_WIDTH = 0.36      # szerokość logo względem szerokości obrazu (najwyżej 30% wysokości obrazu)
LOGO_HEIGHT = 0.30
SUPERSAMPLE = 3        # kafelek rysowany większy i zmniejszany — gładkie linie i napis
JPEG_QUALITY = 86
LOGO_MAX_PIXELS = 4096 * 4096


FONT_MAX_BYTES = 5_000_000


def read_font(path) -> bytes | None:
    """Czcionka marki z paczki (TTF / OTF) do pamięci — tylko gdy Pillow ją czyta; ``None`` — brak, za duża albo nie czcionka."""
    try:
        data = Path(path).read_bytes()
    except OSError:
        return None
    if not data or len(data) > FONT_MAX_BYTES:
        return None
    try:
        from PIL import ImageFont

        ImageFont.truetype(io.BytesIO(data), 12)
    except Exception:  # uszkodzony albo nieobsługiwany plik — znak czcionką domyślną
        return None
    return data


@lru_cache(maxsize=8)
def _font(size: int, brand: bytes | None = None):
    from PIL import ImageFont

    if brand:
        try:
            return ImageFont.truetype(io.BytesIO(brand), size)
        except Exception:  # plik sprawdzany w ``read_font`` — tu tylko na wszelki wypadek
            pass
    try:
        import matplotlib

        path = os.path.join(matplotlib.get_data_path(), "fonts", "ttf", "DejaVuSans.ttf")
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


def _tile(scale: float, text: str, brand: bytes | None = None):
    """Kafelek wzoru (RGBA, jak ``VisualizationWatermark.tsx``): napis na środkach boków — lewego i prawego oraz górnego i dolnego
    (połówki łączą się z sąsiednimi kafelkami)."""
    from PIL import Image, ImageDraw

    tw, th = max(8, round(TILE_W * scale)), max(5, round(TILE_H * scale))
    k = SUPERSAMPLE
    big = Image.new("RGBA", (tw * k, th * k), (0, 0, 0, 0))
    font = _font(max(6, round(TEXT_PX * scale * k)), brand)
    spacing = TEXT_SPACING * scale * k
    stroke = max(1, round(0.8 * scale * k))
    widths = [font.getlength(ch) for ch in text]
    total = sum(widths) + spacing * max(0, len(text) - 1)
    # Napis na osobnej warstwie: najpierw obrys wszystkich liter, potem litery — obrys litery nie zachodzi na sąsiednią.
    label = Image.new("RGBA", big.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(label)
    centers = ((0.0, th * k / 2), (tw * k, th * k / 2), (tw * k / 2, 0.0), (tw * k / 2, th * k))
    for outline in (True, False):
        for cx, cy in centers:
            x = cx - total / 2
            for ch, w in zip(text, widths):
                style = {"fill": (0, 0, 0, OUTLINE_ALPHA), "stroke_width": stroke, "stroke_fill": (0, 0, 0, OUTLINE_ALPHA)} if outline \
                    else {"fill": (255, 255, 255, TEXT_ALPHA)}
                try:
                    draw.text((x, cy), ch, font=font, anchor="lm", **style)
                except (TypeError, ValueError):  # czcionka bez kotwic (wbudowana) — od górnej krawędzi
                    draw.text((x, cy - getattr(font, "size", 10) / 2), ch, font=font, **style)
                x += w + spacing
    big = Image.alpha_composite(big, label)
    return big.resize((tw, th), Image.Resampling.LANCZOS)


def _text_layer(size: tuple[int, int], text: str, brand: bytes | None = None):
    """Warstwa RGBA z napisami na całym obrazie (kafelki od środka obrazu, skala — wysokość obrazu / 700 px, jak widok w linku)."""
    from PIL import Image

    w, h = size
    tile = _tile(max(0.5, min(w, h) / VIEW_PX), text, brand)
    tw, th = tile.size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    x0 = (w // 2 - tw // 2) % tw - tw
    y0 = (h // 2 - th // 2) % th - th
    for y in range(y0, h, th):
        for x in range(x0, w, tw):
            layer.paste(tile, (x, y))
    return layer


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
    if logo.height * scale > h * LOGO_HEIGHT:
        scale = h * LOGO_HEIGHT / max(1, logo.height)
    logo = logo.resize((max(1, int(logo.width * scale)), max(1, int(logo.height * scale))), Image.Resampling.LANCZOS)
    alpha = logo.getchannel("A").point(lambda v: int(v * LOGO_ALPHA))
    logo.putalpha(alpha)
    return logo


def watermark(source: str | Path, target: str | Path, text: str = DEFAULT_TEXT, logo=None, font: bytes | None = None) -> Path:
    """Obraz ``source`` ze znakiem wodnym (siatka z adresem ``text`` czcionką ``font`` — TTF / OTF z ``read_font``, bez niej
    domyślną — i logo na środku — plik albo obraz Pillow) → JPEG ``target``."""
    from PIL import Image

    with Image.open(source) as raw:
        base = raw.convert("RGBA")
    background = Image.new("RGBA", base.size, (255, 255, 255, 255))
    image = Image.alpha_composite(background, base)  # przezroczyste tło PNG (rzut) — białe
    image = Image.alpha_composite(image, _text_layer(image.size, clean_text(text).upper(), font))
    mark = _logo(logo, image.size)
    if mark is not None:
        image.alpha_composite(mark, ((image.width - mark.width) // 2, (image.height - mark.height) // 2))
    out = Path(target)
    image.convert("RGB").save(out, "JPEG", quality=JPEG_QUALITY, optimize=True)
    return out
