/*
 * Biblioteka lamp (u499, docs/biblioteka-lamp.md): opis lampy przy karcie sprzętu w formacie Mavinci LIVE (`FixtureDefinition`
 * w repozytorium quizgame, `src/lightDesk/fixtures/fixtureTypes.ts`) — kanały z atrybutami i zakresami (gobosy, koło kolorów,
 * strobo), tryby DMX, piksele i dane fizyczne (kąt wiązki, pan / tilt, wymiary, moc). Tabela `equipment_fixture_profiles`.
 * Instrukcja i karta producenta zostają na karcie (`user_manual_url`, „Pliki”), makieta 3D — we wpisie „Wizualizacja”.
 * Mavinci LIVE czyta wpis z katalogu wizualizacji (`visualizations?op=get` → `catalog[id].fixture`) i z listy biblioteki
 * (`warehouse?op=fixtureLibrary`).
 */

export const FIXTURE_LIBRARY_TABLE = 'equipment_fixture_profiles';
/** Największy opis lampy (jak ograniczenie w bazie: 256 kB). */
export const FIXTURE_LIBRARY_MAX_BYTES = 256 * 1024;

export interface FixtureLibraryRange { from: number; to: number; label: string; kind?: string; color?: string }
export interface FixtureLibraryChannel {
  key: string;
  name: string;
  attribute: string;
  fineOf?: string;
  pixel?: string;
  defaultValue: number;
  highlightValue?: number;
  flashOff?: boolean;
  ranges?: FixtureLibraryRange[];
}
export interface FixtureLibraryMode { name: string; shortName?: string; channels: Array<string | null> }
export interface FixtureLibraryPhysical {
  /** Wymiary [mm]: szerokość, wysokość, głębokość. */
  dimensions?: [number, number, number];
  weightKg?: number;
  powerW?: number;
  panMaxDeg?: number;
  tiltMaxDeg?: number;
  /** Kąt wiązki [°] przy zoomie 0 i 100%. */
  beamDeg?: [number, number];
}
export interface FixtureLibraryDefinition {
  manufacturer: string;
  model: string;
  shortName?: string;
  categories?: string[];
  physical?: FixtureLibraryPhysical;
  channels: Record<string, FixtureLibraryChannel>;
  pixels?: { key: string; x: number; y: number }[];
  modes: FixtureLibraryMode[];
  source?: string;
  /** Urządzenie biblioteki Mavinci LIVE, z którego powstał opis (np. „mavinci/claypaky-k10”). */
  basedOn?: string;
  attribution?: string;
  updatedAt?: string;
}
export interface FixtureLibraryEntry {
  equipmentId: string;
  definition: FixtureLibraryDefinition;
  updatedAt: string | null;
}

/** Nazwy atrybutów (jak `ATTRIBUTE_LABEL` w Mavinci LIVE). */
export const FIXTURE_ATTRIBUTE_LABEL: Record<string, string> = {
  intensity: 'Jasność (dimmer)',
  red: 'Czerwony', green: 'Zielony', blue: 'Niebieski', white: 'Biały', warmWhite: 'Ciepły biały', coldWhite: 'Zimny biały',
  amber: 'Bursztyn (amber)', uv: 'UV', lime: 'Limonka', cyan: 'Cyjan (CMY)', magenta: 'Magenta (CMY)', yellow: 'Żółty (CMY)',
  cto: 'Temperatura barwy (CTO)', colorWheel: 'Koło kolorów', colorMacro: 'Makra kolorów',
  pan: 'Pan', tilt: 'Tilt', panTiltSpeed: 'Prędkość pan/tilt',
  strobe: 'Strobo', shutter: 'Migawka (shutter)', gobo: 'Gobo (koło 1)', gobo2: 'Gobo (koło 2)', goboRotation: 'Obrót gobo',
  prism: 'Pryzmat', prismRotation: 'Obrót pryzmatu', focus: 'Ostrość', zoom: 'Zoom', iris: 'Przysłona (iris)', frost: 'Frost',
  effect: 'Efekt / makro', effectSpeed: 'Prędkość efektu', fog: 'Dym', fan: 'Wentylator', control: 'Sterowanie / reset', generic: 'Inny',
};
export const fixtureAttributeLabel = (attribute: string) => FIXTURE_ATTRIBUTE_LABEL[attribute] ?? attribute;

/** Rodzina atrybutu (kolor tła w tabeli kanałów): jasność, kolor, ruch, wiązka, sterowanie. */
export function fixtureAttributeFamily(attribute: string): 'intensity' | 'color' | 'position' | 'beam' | 'control' {
  if (attribute === 'intensity') return 'intensity';
  if (['pan', 'tilt', 'panTiltSpeed'].includes(attribute)) return 'position';
  if (['control', 'generic'].includes(attribute)) return 'control';
  if (['strobe', 'shutter', 'gobo', 'gobo2', 'goboRotation', 'prism', 'prismRotation', 'focus', 'zoom', 'iris', 'frost', 'effect',
    'effectSpeed', 'fog', 'fan'].includes(attribute)) return 'beam';
  return 'color';
}

type Check = { definition: FixtureLibraryDefinition; error: null } | { definition: null; error: string };
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
const dmx = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 255 ? v : null);
const positive = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined);

/** Sprawdzenie opisu lampy (z pliku Mavinci LIVE albo z mostu): pola wymagane, kanały trybów, zakresy 0–255, rozmiar. */
export function checkFixtureDefinition(input: unknown): Check {
  const fail = (error: string): Check => ({ definition: null, error });
  if (!isObject(input)) return fail('Opis lampy musi być obiektem JSON (plik urządzenia z Mavinci LIVE).');
  const size = new TextEncoder().encode(JSON.stringify(input)).length;
  if (size > FIXTURE_LIBRARY_MAX_BYTES) return fail('Opis lampy jest za duży (najwyżej 256 kB).');
  const manufacturer = text(input.manufacturer, 120);
  const model = text(input.model, 200);
  if (!manufacturer || !model) return fail('Brak producenta albo modelu lampy.');
  if (!isObject(input.channels)) return fail('Brak kanałów lampy.');
  const keys = Object.keys(input.channels);
  if (!keys.length || keys.length > 512) return fail('Lampa musi mieć od 1 do 512 kanałów.');
  const channels: Record<string, FixtureLibraryChannel> = {};
  for (const key of keys) {
    const raw = input.channels[key];
    if (!isObject(raw)) return fail(`Kanał „${key}” jest nieprawidłowy.`);
    const attribute = text(raw.attribute, 40);
    if (!attribute) return fail(`Kanał „${key}” nie ma funkcji (atrybutu).`);
    const ranges: FixtureLibraryRange[] = [];
    if (raw.ranges !== undefined) {
      if (!Array.isArray(raw.ranges) || raw.ranges.length > 256) return fail(`Zakresy kanału „${key}” są nieprawidłowe.`);
      for (const r of raw.ranges) {
        if (!isObject(r)) return fail(`Zakres kanału „${key}” jest nieprawidłowy.`);
        const from = dmx(r.from);
        const to = dmx(r.to);
        if (from === null || to === null || from > to) return fail(`Zakres kanału „${key}” musi mieścić się w 0–255.`);
        ranges.push({
          from, to, label: typeof r.label === 'string' ? r.label.slice(0, 120) : '',
          ...(typeof r.kind === 'string' ? { kind: r.kind } : {}),
          ...(typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? { color: r.color } : {}),
        });
      }
    }
    channels[key] = {
      ...(raw as unknown as FixtureLibraryChannel),
      key,
      name: text(raw.name, 120) ?? key,
      attribute,
      defaultValue: dmx(raw.defaultValue) ?? 0,
      ...(ranges.length ? { ranges } : {}),
    };
  }
  if (!Array.isArray(input.modes) || !input.modes.length || input.modes.length > 32) return fail('Lampa musi mieć od 1 do 32 trybów DMX.');
  const modes: FixtureLibraryMode[] = [];
  for (const raw of input.modes) {
    if (!isObject(raw)) return fail('Tryb DMX jest nieprawidłowy.');
    const name = text(raw.name, 120);
    if (!name || !Array.isArray(raw.channels) || !raw.channels.length || raw.channels.length > 512) return fail('Tryb DMX musi mieć nazwę i od 1 do 512 kanałów.');
    for (const c of raw.channels) {
      if (c !== null && (typeof c !== 'string' || !channels[c])) return fail(`Tryb „${name}” wskazuje nieznany kanał.`);
    }
    modes.push({ ...(raw as unknown as FixtureLibraryMode), name, channels: raw.channels as Array<string | null> });
  }
  const p = isObject(input.physical) ? input.physical : {};
  const pair = (v: unknown, max: number): [number, number] | undefined =>
    (Array.isArray(v) && v.length === 2 && positive(v[0], max) !== undefined && positive(v[1], max) !== undefined ? [v[0], v[1]] as [number, number] : undefined);
  const dims = Array.isArray(p.dimensions) && p.dimensions.length === 3 && p.dimensions.every((d) => positive(d, 10000) !== undefined)
    ? p.dimensions as [number, number, number] : undefined;
  const physical: FixtureLibraryPhysical = {
    ...(dims ? { dimensions: dims } : {}),
    ...(positive(p.weightKg, 1000) !== undefined ? { weightKg: p.weightKg as number } : {}),
    ...(positive(p.powerW, 100000) !== undefined ? { powerW: p.powerW as number } : {}),
    ...(positive(p.panMaxDeg, 720) !== undefined ? { panMaxDeg: p.panMaxDeg as number } : {}),
    ...(positive(p.tiltMaxDeg, 720) !== undefined ? { tiltMaxDeg: p.tiltMaxDeg as number } : {}),
    ...(pair(p.beamDeg, 180) ? { beamDeg: pair(p.beamDeg, 180) } : {}),
  };
  const { id: _id, ...rest } = input as Record<string, unknown>;
  return {
    definition: {
      ...(rest as unknown as FixtureLibraryDefinition),
      manufacturer, model, channels, modes,
      ...(Object.keys(physical).length ? { physical } : { physical: undefined }),
      source: 'crm',
    },
    error: null,
  };
}

/** Wiersz tabeli → wpis biblioteki (`null` — opis nie przechodzi sprawdzenia). */
export function fixtureLibraryFromRow(row: Record<string, unknown> | null | undefined): FixtureLibraryEntry | null {
  if (!row || typeof row.equipment_id !== 'string') return null;
  const check = checkFixtureDefinition(row.definition);
  if (!check.definition) return null;
  return { equipmentId: row.equipment_id, definition: check.definition, updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null };
}

/** Kanały trybu po kolei od adresu startowego (numer DMX, kanał albo rezerwa). */
export function fixtureModeRows(definition: FixtureLibraryDefinition, mode: FixtureLibraryMode) {
  return mode.channels.map((key, i) => ({ dmx: i + 1, key, channel: key ? definition.channels[key] ?? null : null }));
}

export interface FixtureWheel { key: string; title: string; slots: FixtureLibraryRange[]; rotation: boolean }

/**
 * Koła i efekty z zakresów kanałów: gobo (koło 1 i 2), koło kolorów (z kolorami slotów), pryzmat — sloty to zakresy `slot`
 * (albo wszystkie zakresy bez rodzaju, gdy opis nie podaje rodzajów); `rotation` — koło ma zakresy obrotu.
 */
export function fixtureWheels(definition: FixtureLibraryDefinition): FixtureWheel[] {
  const wheels: FixtureWheel[] = [];
  for (const channel of Object.values(definition.channels)) {
    if (channel.fineOf || !['gobo', 'gobo2', 'colorWheel', 'prism'].includes(channel.attribute)) continue;
    const ranges = channel.ranges ?? [];
    const slots = ranges.some((r) => r.kind) ? ranges.filter((r) => r.kind === 'slot') : ranges;
    if (!slots.length) continue;
    wheels.push({ key: channel.key, title: `${fixtureAttributeLabel(channel.attribute)} — ${channel.name}`, slots, rotation: ranges.some((r) => r.kind === 'rotate') });
  }
  const order = ['colorWheel', 'gobo', 'gobo2', 'prism'];
  return wheels.sort((a, b) => order.indexOf(definition.channels[a.key].attribute) - order.indexOf(definition.channels[b.key].attribute));
}

/** Krótki opis trybów: „26 kan., 32 kan.”. */
export const fixtureModesText = (definition: FixtureLibraryDefinition) =>
  definition.modes.map((m) => (m.name.includes(String(m.channels.length)) ? m.name : `${m.name} (${m.channels.length} kan.)`)).join(', ');
