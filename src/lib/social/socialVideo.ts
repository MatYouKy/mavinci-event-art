/*
 * Wideo w relacjach (u506): odczyt nagłówka pliku MP4 / MOV (ISO BMFF, QuickTime) bez pobierania całego filmu — długość
 * (`mvhd`), wymiary obrazu ścieżki wideo (`tkhd`, z obrotem z macierzy — film pionowy z iPhone'a zapisany poziomo z obrotem
 * o 90°) i rodzaj pliku (`ftyp`). Czytnik dostaje fragmenty pliku (zakres bajtów) — serwer CRM czyta je z podpisanego adresu
 * w magazynie, test — z bufora.
 */

export type VideoReader = (offset: number, length: number) => Promise<Uint8Array>;

export type SocialVideoInfo = {
  durationMs: number;
  width: number;
  height: number;
  /** `mp4` (ISO, np. `isom`, `mp42`) albo `mov` (QuickTime, `qt  `). */
  container: 'mp4' | 'mov';
};

/** Największy odczytywany atom `moov` (spis próbek filmu do 60 s ma zwykle kilkadziesiąt KB). */
const MAX_MOOV = 16 * 1024 * 1024;

type Box = { type: string; start: number; size: number; header: number };

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const fourcc = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

/** Nagłówek atomu z bufora (rozmiar 64-bitowy — `size == 1`, do końca pliku — `size == 0`). */
function boxAt(bytes: Uint8Array, at: number, limit: number): Box | null {
  if (at + 8 > bytes.length) return null;
  const data = view(bytes);
  let size = data.getUint32(at);
  const type = fourcc(bytes, at + 4);
  let header = 8;
  if (size === 1) {
    if (at + 16 > bytes.length) return null;
    size = Number(data.getBigUint64(at + 8));
    header = 16;
  } else if (size === 0) {
    size = limit - at;
  }
  if (size < header || at + size > limit) return null;
  return { type, start: at, size, header };
}

/** Nagłówek atomu najwyższego poziomu z pierwszych bajtów (atom zwykle dłuższy niż odczytany fragment). */
function headerOf(head: Uint8Array, remaining: number): Box | null {
  if (head.length < 8) return null;
  const data = view(head);
  let size = data.getUint32(0);
  let header = 8;
  if (size === 1) {
    if (head.length < 16) return null;
    size = Number(data.getBigUint64(8));
    header = 16;
  } else if (size === 0) {
    size = remaining;
  }
  return size >= header ? { type: fourcc(head, 4), start: 0, size, header } : null;
}

/** Atomy w zakresie bufora (np. dzieci `moov`). */
function children(bytes: Uint8Array, start: number, end: number): Box[] {
  const list: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    const box = boxAt(bytes, at, end);
    if (!box) break;
    list.push(box);
    at += box.size;
  }
  return list;
}

const fixed16 = (value: number) => value / 65536;

/** Długość z `mvhd` (wersja 0 — pola 32-bitowe, wersja 1 — 64-bitowe). */
function movieDuration(bytes: Uint8Array, box: Box): number | null {
  const data = view(bytes);
  const body = box.start + box.header;
  if (body + 4 > box.start + box.size) return null;
  const version = bytes[body];
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (body + 32 > box.start + box.size) return null;
    timescale = data.getUint32(body + 20);
    duration = Number(data.getBigUint64(body + 24));
  } else {
    if (body + 20 > box.start + box.size) return null;
    timescale = data.getUint32(body + 12);
    duration = data.getUint32(body + 16);
  }
  if (!timescale || !duration || duration === 0xffffffff) return null;
  return Math.round((duration / timescale) * 1000);
}

/** Wymiary wyświetlania ścieżki z `tkhd` (obrót o 90° / 270° w macierzy zamienia szerokość z wysokością). */
function trackSize(bytes: Uint8Array, box: Box): { width: number; height: number } | null {
  const data = view(bytes);
  const body = box.start + box.header;
  const version = bytes[body];
  const matrix = body + (version === 1 ? 52 : 40);
  if (matrix + 44 > box.start + box.size) return null;
  const a = data.getInt32(matrix) / 65536;
  const b = data.getInt32(matrix + 4) / 65536;
  const width = Math.round(fixed16(data.getUint32(matrix + 36)));
  const height = Math.round(fixed16(data.getUint32(matrix + 40)));
  if (!width || !height) return null;
  const rotated = Math.abs(a) < 0.5 && Math.abs(b) > 0.5;
  return rotated ? { width: height, height: width } : { width, height };
}

/** Rodzaj ścieżki z `mdia` → `hdlr` (`vide` — obraz, `soun` — dźwięk). */
function handlerType(bytes: Uint8Array, trak: Box): string | null {
  const mdia = children(bytes, trak.start + trak.header, trak.start + trak.size).find((box) => box.type === 'mdia');
  if (!mdia) return null;
  const hdlr = children(bytes, mdia.start + mdia.header, mdia.start + mdia.size).find((box) => box.type === 'hdlr');
  if (!hdlr || hdlr.start + hdlr.header + 12 > hdlr.start + hdlr.size) return null;
  return fourcc(bytes, hdlr.start + hdlr.header + 8);
}

/** Informacje o filmie z atomu `moov` (pełny bufor atomu). */
export function parseMoov(moov: Uint8Array): { durationMs: number; width: number; height: number } | null {
  const root = boxAt(moov, 0, moov.length);
  if (!root || root.type !== 'moov') return null;
  const items = children(moov, root.header, root.size);
  const mvhd = items.find((box) => box.type === 'mvhd');
  const durationMs = mvhd ? movieDuration(moov, mvhd) : null;
  if (!durationMs) return null;
  for (const trak of items.filter((box) => box.type === 'trak')) {
    if (handlerType(moov, trak) !== 'vide') continue;
    const tkhd = children(moov, trak.start + trak.header, trak.start + trak.size).find((box) => box.type === 'tkhd');
    const size = tkhd ? trackSize(moov, tkhd) : null;
    if (size) return { durationMs, ...size };
  }
  return null;
}

/**
 * Nagłówek filmu: atomy najwyższego poziomu czytane po kolei (16 bajtów nagłówka na atom), atom `moov` — w całości.
 * `null` — to nie jest film MP4 / MOV albo plik jest uszkodzony (bez długości lub ścieżki wideo).
 */
export async function readVideoInfo(read: VideoReader, size: number): Promise<SocialVideoInfo | null> {
  let at = 0;
  let container: 'mp4' | 'mov' | null = null;
  for (let index = 0; index < 64 && at + 8 <= size; index += 1) {
    const head = await read(at, Math.min(16, size - at));
    const box = headerOf(head, size - at);
    if (!box || at + box.size > size) return null;
    if (index === 0 && box.type === 'ftyp' && head.length >= 12) container = fourcc(head, 8) === 'qt  ' ? 'mov' : 'mp4';
    if (index === 0 && box.type !== 'ftyp' && !['moov', 'mdat', 'wide', 'free', 'skip'].includes(box.type)) return null;
    if (box.type === 'moov') {
      if (box.size > MAX_MOOV) return null;
      const info = parseMoov(await read(at, box.size));
      return info ? { ...info, container: container || 'mov' } : null;
    }
    at += box.size;
  }
  return null;
}

/** Czytnik z bufora (testy, plik pobrany w całości). */
export const bufferReader = (bytes: Uint8Array): VideoReader => async (offset, length) => bytes.subarray(offset, offset + length);

/**
 * Czytnik z adresu pliku (podpisany link do magazynu): zakresy bajtów (`Range`). Serwer bez obsługi zakresów odsyła cały
 * plik — wtedy kolejne fragmenty z tej jednej odpowiedzi.
 */
export function rangeReader(url: string, timeoutMs = 60_000): VideoReader {
  let whole: Uint8Array | null = null;
  return async (offset, length) => {
    if (whole) return whole.subarray(offset, offset + length);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Magazyn odpowiedział ${response.status}.`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (response.status === 206) return bytes.subarray(0, length);
      whole = bytes;
      return whole.subarray(offset, offset + length);
    } finally {
      clearTimeout(timer);
    }
  };
}
