import Image from 'next/image';

/*
 * Znak wodny na wizualizacji dla klienta (u410), jak w bankach zdjęć: ukośne rzędy adresu strony marki na całej powierzchni
 * i półprzezroczyste logo na środku — nad sceną 3D na żywo (obrazy z wizualizatora mają znak w pliku). Warstwa nie przechwytuje
 * myszy ani dotyku (obracanie i przybliżanie działają pod nią); zrzut ekranu zawsze ją obejmuje.
 */

/** Kafelek SVG z dwoma przesuniętymi napisami (rzędy „cegiełką”), biały napis z ciemnym obrysem — widać na jasnym i ciemnym tle. */
function tile(text: string) {
  const safe = text.replace(/[<>&"']/g, '');
  const style = 'font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;font-weight:700;font-size:20px';
  const line = (x: number, y: number) =>
    `<text x="${x}" y="${y}" transform="rotate(-28 ${x} ${y})" style="${style}" fill="#ffffff" fill-opacity="0.5" stroke="#141418" stroke-opacity="0.35" stroke-width="0.7">${safe}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="340" height="200">${line(10, 150)}${line(180, 250)}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

export default function VisualizationWatermark({ text, logoUrl }: { text: string; logoUrl: string | null }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden">
      {logoUrl && (
        <div className="absolute left-1/2 top-1/2 h-1/3 w-2/5 -translate-x-1/2 -translate-y-1/2 opacity-40">
          <Image src={logoUrl} alt="" fill unoptimized draggable={false} className="object-contain" />
        </div>
      )}
      <div className="absolute inset-0" style={{ backgroundImage: tile(text), backgroundRepeat: 'repeat', backgroundPosition: 'center' }} />
    </div>
  );
}
