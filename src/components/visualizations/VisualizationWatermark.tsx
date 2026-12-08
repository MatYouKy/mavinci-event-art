import Image from 'next/image';

/*
 * Znak wodny na wizualizacji dla klienta (u410, wygląd od u427 — jak w bankach zdjęć typu Shutterstock): delikatna siatka
 * cienkich ukośnych linii na całej powierzchni, w co drugim polu siatki mały adres strony marki i półprzezroczyste logo
 * na środku — nad sceną 3D na żywo (obrazy z wizualizatora mają ten sam wzór w pliku, `watermark.py`). Linie i napis białe
 * z bardzo słabym ciemnym obrysem — widać je i na jasnych ścianach, i na ciemnej podłodze, a scena zostaje czytelna. Warstwa nie
 * przechwytuje myszy ani dotyku (obracanie i przybliżanie działają pod nią); zrzut ekranu zawsze ją obejmuje.
 */

/** Kafelek siatki [px]: przekątne kafelka tworzą romby (nachylenie ok. 30°), napis na środku rombu przy lewej i prawej krawędzi. */
const TILE_W = 360;
const TILE_H = 208;

/** Kafelek SVG: dwie przekątne (ciemny cień pod białą linią) i napis rozcięty na krawędzi kafelka (połówki łączą się z sąsiednim). */
function tile(text: string) {
  const safe = text.replace(/[<>&"']/g, '');
  const diagonals = `M0 0L${TILE_W} ${TILE_H}M0 ${TILE_H}L${TILE_W} 0`;
  const style = 'font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;font-weight:500;font-size:12px;letter-spacing:1.4px';
  const label = (x: number) =>
    `<text x="${x}" y="${TILE_H / 2}" text-anchor="middle" dominant-baseline="central" style="${style}" fill="#ffffff" fill-opacity="0.62" `
    + `stroke="#000000" stroke-opacity="0.14" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke">${safe}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE_W}" height="${TILE_H}">`
    + `<path d="${diagonals}" fill="none" stroke="#000000" stroke-opacity="0.07" stroke-width="2.2"/>`
    + `<path d="${diagonals}" fill="none" stroke="#ffffff" stroke-opacity="0.34" stroke-width="0.8"/>`
    + `${label(0)}${label(TILE_W)}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

export default function VisualizationWatermark({ text, logoUrl }: { text: string; logoUrl: string | null }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden">
      <div className="absolute inset-0"
        style={{ backgroundImage: tile(text), backgroundRepeat: 'repeat', backgroundPosition: 'center', backgroundSize: `${TILE_W}px ${TILE_H}px` }} />
      {logoUrl && (
        <div className="absolute left-1/2 top-1/2 h-[30%] w-[36%] -translate-x-1/2 -translate-y-1/2 opacity-[0.35] drop-shadow-[0_1px_2px_rgba(0,0,0,0.18)]">
          <Image src={logoUrl} alt="" fill unoptimized draggable={false} className="object-contain" />
        </div>
      )}
    </div>
  );
}
