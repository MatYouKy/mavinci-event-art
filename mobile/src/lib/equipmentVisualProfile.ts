/*
 * Katalog wizualizatora (`docs/wizualizator.md`, tabela `equipment_visual_profiles`): jak sprzęt z magazynu pokazuje się
 * w wizualizatorze sceny i w plikach dla Capture (MVR) i MAPP 3D. Typy, etykiety, odczyt wiersza z bazy, sprawdzenie formularza,
 * opis do historii zmian karty i wpis katalogu dla cad-service — wspólne dla CRM, serwera i aplikacji mobilnej
 * (kopia: `mobile/src/lib/equipmentVisualProfile.ts`, pilnuje jej `scripts/ci/check-shared-copies.mjs`). Bez importów — plik musi
 * działać w przeglądarce, na serwerze i w React Native.
 */

export type VisualKind = 'speaker' | 'fixture' | 'stage' | 'stairs' | 'led_wall' | 'truss' | 'lift' | 'dj_booth' | 'prop';
/** Wymiar z karty sprzętu (`dimensions_cm`). */
export type VisualAxis = 'width' | 'length' | 'height';
export type VisualFixtureType = 'moving_head' | 'par' | 'retro' | 'bar' | 'gobo';
/** Lampa retro: komórki w plastrze (rzędy przesunięte, np. Portman P1) albo w jednym rzędzie (np. Portman P2). */
export type VisualFixtureLayout = 'hex' | 'line';
export type VisualFixtureMount = 'hanging' | 'standing';
export type VisualSpeakerStack = 'ground' | 'stand' | 'flown';

export type VisualOption<T extends string> = { value: T; label: string; hint?: string };

/** Który wymiar z karty to szerokość, głębokość i wysokość w wizualizatorze. */
export interface EquipmentVisualAxes {
  width: VisualAxis;
  depth: VisualAxis;
  height: VisualAxis;
}

export interface EquipmentVisualProfile {
  kind: VisualKind;
  axes: EquipmentVisualAxes;
  /** Urządzenie oświetleniowe: bryła i domyślne mocowanie. */
  fixtureType: VisualFixtureType | null;
  fixtureMount: VisualFixtureMount | null;
  /**
   * Urządzenie oświetleniowe (u414): komórki / sekcje / diody widoczne z przodu (lampa retro, belka LED, PAR; pusty — z bryły),
   * układ komórek lampy retro (pusty — z wymiarów) i kąt świecenia z karty producenta [°] (pusty — nieznany, w wizualizacji kąt
   * domyślny bryły).
   */
  fixtureCells: number | null;
  fixtureLayout: VisualFixtureLayout | null;
  beamDeg: number | null;
  /** Typ z biblioteki Capture (producent i nazwa), tryb DMX i liczba kanałów — puste, gdy nie wskazano. */
  captureManufacturer: string;
  captureName: string;
  captureMode: string;
  captureChannels: number | null;
  /**
   * Głośnik: model Meyer Sound w MAPP 3D albo model zastępczy (jedno z dwóch), element nad podstawą (Groundstacked)
   * i rama do gron — skrzynie tego modelu w scenie stają się jednym gronem (Flown Loudspeaker System z ramą).
   */
  mappModel: string;
  mappProxy: string;
  mappGroundstack: string;
  mappArrayFrame: string;
  speakerStack: VisualSpeakerStack | null;
  /** Głośnik: kąt pokrycia z karty producenta [°] — poziomy i pionowy (pusty: nieznany albo zależny od grona, np. subwoofer). */
  coverageH: number | null;
  coverageV: number | null;
  /**
   * Kabinet ekranu LED (u496): rozdzielczość kabinetu [px] w poziomie i w pionie — skala materiału w „Makiecie ekranu”
   * wizualizatora (rozdzielczość ekranu = kabinety × piksele kabinetu); puste — nieznana.
   */
  ledPixelsW: number | null;
  ledPixelsH: number | null;
  notes: string;
}

/** Wpis z bazy: profil i ostatnia zmiana. */
export interface EquipmentVisualRecord extends EquipmentVisualProfile {
  updatedAt: string | null;
  updatedBy: string;
}

export const VISUAL_KINDS: VisualOption<VisualKind>[] = [
  { value: 'speaker', label: 'Głośnik', hint: 'Skrzynia w wizualizatorze i model w MAPP 3D (predykcja nagłośnienia).' },
  { value: 'fixture', label: 'Urządzenie oświetleniowe', hint: 'Bryła w wizualizatorze i typ z biblioteki Capture (plik MVR).' },
  { value: 'stage', label: 'Podest sceniczny', hint: 'Moduł sceny składanej z podestów.' },
  { value: 'stairs', label: 'Schody', hint: 'Schody na scenę.' },
  { value: 'led_wall', label: 'Kabinet ekranu LED', hint: 'Moduł ekranu składanego z kabinetów.' },
  { value: 'truss', label: 'Segment kratownicy', hint: 'Odcinek kratownicy.' },
  { value: 'lift', label: 'Wieża / winda', hint: 'Wieża lub winda pod kratownicę.' },
  { value: 'dj_booth', label: 'Stanowisko DJ', hint: 'Stół lub podest DJ.' },
  { value: 'prop', label: 'Inny element', hint: 'Prostopadłościan z wymiarów sprzętu (np. wytwornica mgły).' },
];

/** Nazwy wymiarów jak na karcie sprzętu (Parametry techniczne). */
export const VISUAL_CARD_DIMENSIONS: VisualOption<VisualAxis>[] = [
  { value: 'length', label: 'Długość' },
  { value: 'width', label: 'Szerokość' },
  { value: 'height', label: 'Wysokość' },
];

/** Wymiary w wizualizatorze: szerokość — w poprzek frontu, głębokość — od frontu do tyłu, wysokość — pionowo. */
export const VISUAL_AXIS_ROLES: { key: keyof EquipmentVisualAxes; label: string; hint: string }[] = [
  { key: 'width', label: 'Szerokość', hint: 'w poprzek frontu' },
  { key: 'depth', label: 'Głębokość', hint: 'od frontu do tyłu' },
  { key: 'height', label: 'Wysokość', hint: 'w pionie' },
];

export const VISUAL_DEFAULT_AXES: EquipmentVisualAxes = { width: 'width', depth: 'length', height: 'height' };

export const VISUAL_FIXTURE_TYPES: VisualOption<VisualFixtureType>[] = [
  { value: 'moving_head', label: 'Głowa ruchoma' },
  { value: 'par', label: 'Reflektor PAR' },
  { value: 'retro', label: 'Lampa retro', hint: 'okrągłe komórki z odbłyśnikami i żarówkami, np. Portman' },
  { value: 'bar', label: 'Belka LED', hint: 'listwa z sekcjami diod w rzędzie, np. do podświetlenia ściany' },
  { value: 'gobo', label: 'Projektor gobo', hint: 'stały projektor z tarczą (wzór, logo) na pałąku, np. ADJ Ikon' },
];

export const VISUAL_FIXTURE_LAYOUTS: VisualOption<VisualFixtureLayout>[] = [
  { value: 'hex', label: 'W plastrze', hint: 'rzędy przesunięte, np. Portman P1 (2 + 3 + 2)' },
  { value: 'line', label: 'W jednym rzędzie', hint: 'np. Portman P2 — wzdłuż dłuższego boku' },
];
/** Bryły z liczbą komórek / sekcji / diod (u414). */
export const VISUAL_CELL_TYPES: VisualFixtureType[] = ['par', 'retro', 'bar'];

export const VISUAL_FIXTURE_MOUNTS: VisualOption<VisualFixtureMount>[] = [
  { value: 'hanging', label: 'Podwieszone', hint: 'na kratownicy, głową w dół' },
  { value: 'standing', label: 'Stojące', hint: 'na podłodze lub scenie' },
];

export const VISUAL_SPEAKER_STACKS: VisualOption<VisualSpeakerStack>[] = [
  { value: 'ground', label: 'Na podłodze', hint: 'skrzynie jedna na drugiej' },
  { value: 'stand', label: 'Na statywie' },
  { value: 'flown', label: 'Podwieszony', hint: 'skrzynie jedna pod drugą — w MAPP 3D jeszcze nie sprawdzone' },
];

/** Model zastępczy w MAPP 3D dla głośników innych marek (sprawdzony w MAPP 3D 1.26.1). */
export const VISUAL_MAPP_DEFAULT_PROXY = 'ULTRA-X40 (110 x 50)';

/** Nazwy sprawdzone w MAPP 3D 1.26.1 — podpowiedzi w formularzu (można wpisać inną nazwę z biblioteki MAPP 3D). */
export const VISUAL_MAPP_SUGGESTIONS = {
  models: ['LINA', '900-LFC'],
  proxies: [VISUAL_MAPP_DEFAULT_PROXY],
  groundstacks: ['900-LFC front facing'],
  arrayFrames: ['MG-MINA forward'],
};

export const VISUAL_LIMITS = {
  captureManufacturer: 120, captureName: 200, captureMode: 200, mapp: 120, notes: 2000, channels: 512, coverageH: 360, coverageV: 180,
  cells: 64, beamMin: 2, beamMax: 120, ledPixelsMin: 8, ledPixelsMax: 2048,
};

const KIND_VALUES = VISUAL_KINDS.map((option) => option.value);
const AXIS_VALUES: VisualAxis[] = ['width', 'length', 'height'];

const isKind = (value: unknown): value is VisualKind => typeof value === 'string' && (KIND_VALUES as string[]).includes(value);
const isAxis = (value: unknown): value is VisualAxis => typeof value === 'string' && (AXIS_VALUES as string[]).includes(value);
const isFixtureType = (value: unknown): value is VisualFixtureType =>
  value === 'moving_head' || value === 'par' || value === 'retro' || value === 'bar' || value === 'gobo';
const isFixtureLayout = (value: unknown): value is VisualFixtureLayout => value === 'hex' || value === 'line';
const isFixtureMount = (value: unknown): value is VisualFixtureMount => value === 'hanging' || value === 'standing';
const isSpeakerStack = (value: unknown): value is VisualSpeakerStack => value === 'ground' || value === 'stand' || value === 'flown';
const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const labelOf = <T extends string>(options: VisualOption<T>[], value: T | null | undefined) =>
  options.find((option) => option.value === value)?.label ?? '';

export const visualKindLabel = (kind: VisualKind | null | undefined) => labelOf(VISUAL_KINDS, kind);
export const visualDimensionLabel = (axis: VisualAxis) => labelOf(VISUAL_CARD_DIMENSIONS, axis);
export const visualFixtureTypeLabel = (value: VisualFixtureType | null | undefined) => labelOf(VISUAL_FIXTURE_TYPES, value);
export const visualFixtureMountLabel = (value: VisualFixtureMount | null | undefined) => labelOf(VISUAL_FIXTURE_MOUNTS, value);
export const visualFixtureLayoutLabel = (value: VisualFixtureLayout | null | undefined) => labelOf(VISUAL_FIXTURE_LAYOUTS, value);
export const visualSpeakerStackLabel = (value: VisualSpeakerStack | null | undefined) => labelOf(VISUAL_SPEAKER_STACKS, value);

/** Czy wymiary idą z karty bez zamiany (szerokość = Szerokość, głębokość = Długość, wysokość = Wysokość). */
export const visualAxesAreDefault = (axes: EquipmentVisualAxes) =>
  axes.width === VISUAL_DEFAULT_AXES.width && axes.depth === VISUAL_DEFAULT_AXES.depth && axes.height === VISUAL_DEFAULT_AXES.height;

/** Profil z domyślnymi polami dla rodzaju — przy wyborze rodzaju w formularzu (pola innych rodzajów są czyszczone). */
export function visualProfileForKind(kind: VisualKind, base?: EquipmentVisualProfile | null): EquipmentVisualProfile {
  const from = base ?? null;
  const fixture = kind === 'fixture';
  const speaker = kind === 'speaker';
  const mappModel = speaker ? from?.mappModel ?? '' : '';
  const mappProxy = speaker ? from?.mappProxy ?? '' : '';
  return {
    kind,
    axes: from ? { ...from.axes } : { ...VISUAL_DEFAULT_AXES },
    fixtureType: fixture ? from?.fixtureType ?? 'moving_head' : null,
    fixtureMount: fixture ? from?.fixtureMount ?? 'hanging' : null,
    fixtureCells: fixture ? from?.fixtureCells ?? null : null,
    fixtureLayout: fixture ? from?.fixtureLayout ?? null : null,
    beamDeg: fixture ? from?.beamDeg ?? null : null,
    captureManufacturer: fixture ? from?.captureManufacturer ?? '' : '',
    captureName: fixture ? from?.captureName ?? '' : '',
    captureMode: fixture ? from?.captureMode ?? '' : '',
    captureChannels: fixture ? from?.captureChannels ?? null : null,
    mappModel,
    mappProxy: speaker && !mappModel && !mappProxy ? VISUAL_MAPP_DEFAULT_PROXY : mappProxy,
    mappGroundstack: speaker ? from?.mappGroundstack ?? '' : '',
    mappArrayFrame: speaker ? from?.mappArrayFrame ?? '' : '',
    speakerStack: speaker ? from?.speakerStack ?? 'ground' : null,
    coverageH: speaker ? from?.coverageH ?? null : null,
    coverageV: speaker ? from?.coverageV ?? null : null,
    ledPixelsW: kind === 'led_wall' ? from?.ledPixelsW ?? null : null,
    ledPixelsH: kind === 'led_wall' ? from?.ledPixelsH ?? null : null,
    notes: from?.notes ?? '',
  };
}

/** Wiersz `equipment_visual_profiles` (z `employees:updated_by(name,surname)`) → wpis katalogu; `null`, gdy brak wpisu. */
export function visualProfileFromRow(row: Record<string, unknown> | null | undefined): EquipmentVisualRecord | null {
  if (!row || !isKind(row.kind)) return null;
  const axis = (value: unknown, fallback: VisualAxis) => (isAxis(value) ? value : fallback);
  const angle = (value: unknown) => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  const channels = Number(row.capture_channels);
  const author = (row.employees && typeof row.employees === 'object' ? row.employees : {}) as { name?: unknown; surname?: unknown };
  return {
    kind: row.kind,
    axes: {
      width: axis(row.axis_width, VISUAL_DEFAULT_AXES.width),
      depth: axis(row.axis_depth, VISUAL_DEFAULT_AXES.depth),
      height: axis(row.axis_height, VISUAL_DEFAULT_AXES.height),
    },
    fixtureType: isFixtureType(row.fixture_type) ? row.fixture_type : null,
    fixtureMount: isFixtureMount(row.fixture_mount) ? row.fixture_mount : null,
    fixtureCells: row.fixture_cells != null && Number.isInteger(Number(row.fixture_cells)) ? Number(row.fixture_cells) : null,
    fixtureLayout: isFixtureLayout(row.fixture_layout) ? row.fixture_layout : null,
    beamDeg: angle(row.beam_deg),
    captureManufacturer: clean(row.capture_manufacturer),
    captureName: clean(row.capture_name),
    captureMode: clean(row.capture_mode),
    captureChannels: row.capture_channels != null && Number.isInteger(channels) ? channels : null,
    mappModel: clean(row.mapp_model),
    mappProxy: clean(row.mapp_proxy),
    mappGroundstack: clean(row.mapp_groundstack),
    mappArrayFrame: clean(row.mapp_array_frame),
    speakerStack: isSpeakerStack(row.speaker_stack) ? row.speaker_stack : null,
    coverageH: angle(row.coverage_h_deg),
    coverageV: angle(row.coverage_v_deg),
    ledPixelsW: row.led_pixels_w != null && Number.isInteger(Number(row.led_pixels_w)) ? Number(row.led_pixels_w) : null,
    ledPixelsH: row.led_pixels_h != null && Number.isInteger(Number(row.led_pixels_h)) ? Number(row.led_pixels_h) : null,
    notes: typeof row.notes === 'string' ? row.notes : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    updatedBy: [clean(author.name), clean(author.surname)].filter(Boolean).join(' '),
  };
}

export type VisualProfileCheck = { profile: EquipmentVisualProfile; error: null } | { profile: null; error: string };

/**
 * Sprawdzenie formularza (CRM, Mac, serwer) — te same zasady co ograniczenia tabeli. Pola innych rodzajów są czyszczone, teksty
 * przycięte. Zwraca profil gotowy do zapisu albo opis błędu.
 */
export function checkVisualProfile(input: unknown): VisualProfileCheck {
  const data = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const fail = (error: string): VisualProfileCheck => ({ profile: null, error });
  if (!isKind(data.kind)) return fail('Wybierz, czym sprzęt jest w wizualizatorze.');
  const axesInput = (data.axes && typeof data.axes === 'object' ? data.axes : {}) as Record<string, unknown>;
  const axes = { width: axesInput.width, depth: axesInput.depth, height: axesInput.height };
  if (!isAxis(axes.width) || !isAxis(axes.depth) || !isAxis(axes.height)) return fail('Wskaż wymiary z karty dla szerokości, głębokości i wysokości.');
  if (new Set([axes.width, axes.depth, axes.height]).size !== 3) return fail('Każdy wymiar z karty może być użyty tylko raz.');
  const notes = typeof data.notes === 'string' ? data.notes.trim() : '';
  if (notes.length > VISUAL_LIMITS.notes) return fail(`Notatka może mieć najwyżej ${VISUAL_LIMITS.notes} znaków.`);
  const profile = visualProfileForKind(data.kind);
  profile.axes = { width: axes.width, depth: axes.depth, height: axes.height };
  profile.notes = notes;
  profile.mappProxy = '';
  profile.speakerStack = null;

  if (data.kind === 'fixture') {
    if (!isFixtureType(data.fixtureType)) return fail('Wybierz bryłę urządzenia (głowa ruchoma, PAR, lampa retro, belka LED albo projektor gobo).');
    if (!isFixtureMount(data.fixtureMount)) return fail('Wybierz domyślne mocowanie urządzenia.');
    const manufacturer = clean(data.captureManufacturer);
    const name = clean(data.captureName);
    const mode = clean(data.captureMode);
    const rawChannels = data.captureChannels;
    const channels = rawChannels == null || rawChannels === '' ? null : Number(String(rawChannels).trim());
    if (Boolean(manufacturer) !== Boolean(name)) return fail('Podaj producenta i nazwę urządzenia z biblioteki Capture (oba pola).');
    if (!name && (mode || channels != null)) return fail('Tryb DMX i liczba kanałów wymagają typu z biblioteki Capture.');
    if (manufacturer.length > VISUAL_LIMITS.captureManufacturer) return fail(`Producent w Capture: najwyżej ${VISUAL_LIMITS.captureManufacturer} znaków.`);
    if (name.length > VISUAL_LIMITS.captureName) return fail(`Nazwa w Capture: najwyżej ${VISUAL_LIMITS.captureName} znaków.`);
    if (mode.length > VISUAL_LIMITS.captureMode) return fail(`Tryb DMX: najwyżej ${VISUAL_LIMITS.captureMode} znaków.`);
    if (channels != null && (!Number.isInteger(channels) || channels < 1 || channels > VISUAL_LIMITS.channels)) {
      return fail(`Liczba kanałów DMX: liczba całkowita od 1 do ${VISUAL_LIMITS.channels}.`);
    }
    // Komórki (lampa retro, belka LED, PAR), układ (lampa retro) i kąt świecenia z karty producenta (u414).
    const number = (raw: unknown) => (raw == null || raw === '' ? null : Number(String(raw).replace(',', '.').trim()));
    const cells = VISUAL_CELL_TYPES.includes(data.fixtureType) ? number(data.fixtureCells) : null;
    if (cells != null && (!Number.isInteger(cells) || cells < 1 || cells > VISUAL_LIMITS.cells)) {
      return fail(`Liczba komórek / sekcji / diod: liczba całkowita od 1 do ${VISUAL_LIMITS.cells}.`);
    }
    const layout = data.fixtureType === 'retro' && data.fixtureLayout != null && data.fixtureLayout !== '' ? data.fixtureLayout : null;
    if (layout != null && !isFixtureLayout(layout)) return fail('Wybierz układ komórek lampy retro.');
    const beam = number(data.beamDeg);
    if (beam != null && (!Number.isFinite(beam) || beam < VISUAL_LIMITS.beamMin || beam > VISUAL_LIMITS.beamMax)) {
      return fail(`Kąt świecenia: od ${VISUAL_LIMITS.beamMin} do ${VISUAL_LIMITS.beamMax}°.`);
    }
    profile.fixtureType = data.fixtureType;
    profile.fixtureMount = data.fixtureMount;
    profile.fixtureCells = cells;
    profile.fixtureLayout = layout;
    profile.beamDeg = beam == null ? null : Math.round(beam * 10) / 10;
    profile.captureManufacturer = manufacturer;
    profile.captureName = name;
    profile.captureMode = mode;
    profile.captureChannels = channels;
  }

  if (data.kind === 'led_wall') {
    // Rozdzielczość kabinetu ekranu LED (u496): oba wymiary albo żaden.
    const pixels = (raw: unknown) => (raw == null || raw === '' ? null : Number(String(raw).trim()));
    const w = pixels(data.ledPixelsW);
    const h = pixels(data.ledPixelsH);
    if ((w == null) !== (h == null)) return fail('Podaj rozdzielczość kabinetu w poziomie i w pionie (oba pola) albo zostaw oba puste.');
    for (const value of [w, h]) {
      if (value != null && (!Number.isInteger(value) || value < VISUAL_LIMITS.ledPixelsMin || value > VISUAL_LIMITS.ledPixelsMax)) {
        return fail(`Rozdzielczość kabinetu: liczba całkowita od ${VISUAL_LIMITS.ledPixelsMin} do ${VISUAL_LIMITS.ledPixelsMax} px.`);
      }
    }
    profile.ledPixelsW = w;
    profile.ledPixelsH = h;
  }

  if (data.kind === 'speaker') {
    if (!isSpeakerStack(data.speakerStack)) return fail('Wybierz domyślne ustawienie głośnika.');
    const model = clean(data.mappModel);
    const proxy = clean(data.mappProxy);
    const groundstack = clean(data.mappGroundstack);
    const arrayFrame = clean(data.mappArrayFrame);
    if (Boolean(model) === Boolean(proxy)) return fail('Podaj model Meyer Sound albo model zastępczy w MAPP 3D (jedno z dwóch).');
    if (groundstack && !model) return fail('Element nad podstawą (Groundstacked) dotyczy tylko modeli Meyer Sound.');
    if (arrayFrame && !model) return fail('Rama do gron dotyczy tylko modeli Meyer Sound.');
    if ([model, proxy, groundstack, arrayFrame].some((value) => value.length > VISUAL_LIMITS.mapp)) {
      return fail(`Nazwy w MAPP 3D: najwyżej ${VISUAL_LIMITS.mapp} znaków.`);
    }
    profile.mappModel = model;
    profile.mappProxy = proxy;
    profile.mappGroundstack = groundstack;
    profile.mappArrayFrame = arrayFrame;
    profile.speakerStack = data.speakerStack;
    for (const [key, max, text] of [['coverageH', VISUAL_LIMITS.coverageH, 'poziomy'], ['coverageV', VISUAL_LIMITS.coverageV, 'pionowy']] as const) {
      const raw = data[key];
      const value = raw == null || raw === '' ? null : Number(String(raw).replace(',', '.').trim());
      if (value != null && (!Number.isFinite(value) || value < 1 || value > max)) return fail(`Kąt pokrycia ${text}: od 1 do ${max}°.`);
      profile[key] = value == null ? null : Math.round(value * 10) / 10;
    }
  }
  return { profile, error: null };
}

/** Kolumny `equipment_visual_profiles` (bez `equipment_id`; data i autor zmiany — z bazy). */
export function visualProfileColumns(profile: EquipmentVisualProfile) {
  const orNull = (value: string) => value || null;
  return {
    kind: profile.kind,
    axis_width: profile.axes.width,
    axis_depth: profile.axes.depth,
    axis_height: profile.axes.height,
    fixture_type: profile.fixtureType,
    fixture_mount: profile.fixtureMount,
    fixture_cells: profile.fixtureCells,
    fixture_layout: profile.fixtureLayout,
    beam_deg: profile.beamDeg,
    capture_manufacturer: orNull(profile.captureManufacturer),
    capture_name: orNull(profile.captureName),
    capture_mode: orNull(profile.captureMode),
    capture_channels: profile.captureChannels,
    mapp_model: orNull(profile.mappModel),
    mapp_proxy: orNull(profile.mappProxy),
    mapp_groundstack: orNull(profile.mappGroundstack),
    mapp_array_frame: orNull(profile.mappArrayFrame),
    speaker_stack: profile.speakerStack,
    coverage_h_deg: profile.coverageH,
    coverage_v_deg: profile.coverageV,
    led_pixels_w: profile.ledPixelsW,
    led_pixels_h: profile.ledPixelsH,
    notes: orNull(profile.notes),
  };
}

/** Pokrycie głośnika jednym wierszem: „90° × 90°”, „100° poziomo”; pusty — brak kątów. */
export function visualCoverageText(profile: Pick<EquipmentVisualProfile, 'coverageH' | 'coverageV'>): string {
  const deg = (value: number) => `${String(value).replace('.', ',')}°`;
  if (profile.coverageH != null && profile.coverageV != null) return `${deg(profile.coverageH)} × ${deg(profile.coverageV)}`;
  if (profile.coverageH != null) return `${deg(profile.coverageH)} poziomo`;
  if (profile.coverageV != null) return `${deg(profile.coverageV)} pionowo`;
  return '';
}

/** Rozdzielczość kabinetu ekranu LED jednym wierszem: „192 × 192 px”; pusty — nieznana (u496). */
export function visualLedText(profile: Pick<EquipmentVisualProfile, 'ledPixelsW' | 'ledPixelsH'>): string {
  return profile.ledPixelsW != null && profile.ledPixelsH != null ? `${profile.ledPixelsW} × ${profile.ledPixelsH} px` : '';
}

/** Komórki i kąt świecenia urządzenia jednym wierszem: „7 komórek w plastrze, kąt 94°”; pusty — bez danych (u414). */
export function visualLightText(profile: Pick<EquipmentVisualProfile, 'fixtureType' | 'fixtureCells' | 'fixtureLayout' | 'beamDeg'>): string {
  const parts: string[] = [];
  if (profile.fixtureCells != null) {
    const n = profile.fixtureCells;
    const word = profile.fixtureType === 'retro' ? ['komórka', 'komórki', 'komórek'] : profile.fixtureType === 'bar' ? ['sekcja', 'sekcje', 'sekcji'] : ['dioda', 'diody', 'diod'];
    const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
    const layout = profile.fixtureType === 'retro' && profile.fixtureLayout ? ` ${profile.fixtureLayout === 'hex' ? 'w plastrze' : 'w jednym rzędzie'}` : '';
    parts.push(`${n} ${n === 1 ? word[0] : few ? word[1] : word[2]}${layout}`);
  } else if (profile.fixtureType === 'retro' && profile.fixtureLayout) {
    parts.push(profile.fixtureLayout === 'hex' ? 'komórki w plastrze' : 'komórki w jednym rzędzie');
  }
  if (profile.beamDeg != null) parts.push(`kąt ${String(profile.beamDeg).replace('.', ',')}°`);
  return parts.join(', ');
}

/** Typ z biblioteki Capture jednym wierszem: „Light4Me Focus 60 LED Spot, tryb Standard, 13 kan. DMX”. */
export function visualCaptureText(profile: EquipmentVisualProfile): string {
  if (!profile.captureName) return '';
  return [
    `${profile.captureManufacturer} ${profile.captureName}`.trim(),
    profile.captureMode ? `tryb ${profile.captureMode}` : '',
    profile.captureChannels != null ? `${profile.captureChannels} kan. DMX` : '',
  ].filter(Boolean).join(', ');
}

/** Model w MAPP 3D jednym wierszem: „900-LFC (Groundstacked: 900-LFC front facing)” albo „model zastępczy ULTRA-X40 (110 x 50)”. */
export function visualMappText(profile: EquipmentVisualProfile): string {
  if (profile.mappModel) return profile.mappGroundstack ? `${profile.mappModel} (Groundstacked: ${profile.mappGroundstack})` : profile.mappModel;
  return profile.mappProxy ? `model zastępczy ${profile.mappProxy}` : '';
}

/** Wymiary z karty dla wizualizatora jednym wierszem: „szerokość = Szerokość, głębokość = Wysokość, wysokość = Długość”. */
export function visualAxesText(axes: EquipmentVisualAxes): string {
  return VISUAL_AXIS_ROLES.map((role) => `${role.label.toLowerCase()} = ${visualDimensionLabel(axes[role.key])}`).join(', ');
}

/** Opis wpisu jednym wierszem — w historii zmian karty (CRM, Mac, telefon). `null` — brak wpisu. */
export function visualProfileSummary(profile: EquipmentVisualProfile | null): string | null {
  if (!profile) return null;
  const parts = [visualKindLabel(profile.kind)];
  if (!visualAxesAreDefault(profile.axes)) parts.push(`wymiary z karty: ${visualAxesText(profile.axes)}`);
  if (profile.kind === 'fixture') {
    parts.push([visualFixtureTypeLabel(profile.fixtureType), visualFixtureMountLabel(profile.fixtureMount).toLowerCase()].filter(Boolean).join(', '));
    const light = visualLightText(profile);
    if (light) parts.push(light);
    const capture = visualCaptureText(profile);
    parts.push(capture ? `Capture: ${capture}` : 'Capture: typ niewskazany');
  }
  if (profile.kind === 'speaker') {
    parts.push(`MAPP 3D: ${visualMappText(profile)}`);
    if (profile.mappArrayFrame) parts.push(`grona: rama ${profile.mappArrayFrame}`);
    const coverage = visualCoverageText(profile);
    if (coverage) parts.push(`pokrycie ${coverage}`);
    parts.push(visualSpeakerStackLabel(profile.speakerStack).toLowerCase());
  }
  if (profile.kind === 'led_wall') {
    const pixels = visualLedText(profile);
    if (pixels) parts.push(`kabinet ${pixels}`);
  }
  if (profile.notes) parts.push(`notatka: ${profile.notes}`);
  return parts.filter(Boolean).join(' · ');
}

// MARK: Katalog dla cad-service (`mavinci_cad`, scena JSON → MVR, MAPP 3D, GLB)

export const VISUAL_CATALOG_FORMAT = 'mavinci-visual-catalog';

/** Sprzęt z magazynu potrzebny do wpisu katalogu (`equipment_items`). */
export interface VisualCatalogSource {
  id: string;
  name?: string | null;
  brand?: string | null;
  model?: string | null;
  dimensions_cm?: { length?: number | string | null; width?: number | string | null; height?: number | string | null } | null;
  weight_kg?: number | string | null;
  total_quantity?: number | null;
}

/** Wpis katalogu w kształcie `CatalogEntry` z cad-service (`scene.py`) — klucz to id sprzętu. */
export interface VisualCatalogEntry {
  key: string;
  name: string;
  brand: string | null;
  model: string | null;
  equipment_id: string;
  size_m: { w: number; d: number; h: number } | null;
  weight_kg: number | null;
  quantity_owned: number | null;
  capture: Record<string, string | number>;
  mapp: Record<string, string>;
  /** Urządzenie oświetleniowe (u414): `cells`, `layout`, `beam` — bryła i kąt świecenia w wizualizacji (puste — z bryły). */
  light: Record<string, string | number>;
  note: string | null;
}

export interface VisualCatalogItem {
  equipmentId: string;
  kind: VisualKind;
  /** Domyślne parametry elementu sceny (`Item.params` w cad-service): mocowanie i bryła urządzenia, ustawienie głośnika. */
  defaults: Record<string, string>;
  catalog: VisualCatalogEntry;
  /** Braki, przez które sprzętu nie da się postawić w wizualizatorze (np. brak wymiaru na karcie). */
  problems: string[];
  /** Głośnik: kąty pokrycia [°] — dla edytora wizualizacji (nie dla cad-service). */
  coverage: { h: number | null; v: number | null } | null;
  /** Kabinet ekranu LED (u496): rozdzielczość kabinetu [px] — dla edytora wizualizacji (nie dla cad-service); `null` — nieznana. */
  ledPx: { w: number; h: number } | null;
}

/** Wpis katalogu wizualizatora dla sprzętu z wpisem w `equipment_visual_profiles` — jak `catalog_from_crm` w cad-service. */
export function visualCatalogItem(item: VisualCatalogSource, profile: EquipmentVisualProfile): VisualCatalogItem {
  const dims = (item.dimensions_cm || {}) as Record<string, unknown>;
  const problems: string[] = [];
  const size: Record<string, number> = {};
  for (const [key, role] of [['w', 'width'], ['d', 'depth'], ['h', 'height']] as const) {
    const axis = profile.axes[role];
    const value = Number(dims[axis]);
    if (dims[axis] == null || dims[axis] === '' || !Number.isFinite(value) || value <= 0) {
      problems.push(`Brak wymiaru „${visualDimensionLabel(axis)}” na karcie sprzętu.`);
    } else {
      size[key] = Math.round(value * 100) / 10000;
    }
  }
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const weight = item.weight_kg == null || item.weight_kg === '' ? null : Number(item.weight_kg);
  const capture: Record<string, string | number> = {};
  if (profile.kind === 'fixture' && profile.captureName) {
    capture.gdtf_manufacturer = profile.captureManufacturer;
    capture.gdtf_name = profile.captureName;
    if (profile.captureMode) capture.dmx_mode = profile.captureMode;
    if (profile.captureChannels != null) capture.dmx_channels = profile.captureChannels;
  }
  const mapp: Record<string, string> = {};
  if (profile.kind === 'speaker') {
    if (profile.mappModel) {
      mapp.model = profile.mappModel;
      if (profile.mappGroundstack) mapp.groundstack = profile.mappGroundstack;
      if (profile.mappArrayFrame) mapp.array_frame = profile.mappArrayFrame;
    } else if (profile.mappProxy) {
      mapp.proxy = profile.mappProxy;
    }
  }
  const light: Record<string, string | number> = {};
  if (profile.kind === 'fixture') {
    if (profile.fixtureCells != null) light.cells = profile.fixtureCells;
    if (profile.fixtureLayout) light.layout = profile.fixtureLayout;
    if (profile.beamDeg != null) light.beam = profile.beamDeg;
  }
  const defaults: Record<string, string> = {};
  if (profile.kind === 'fixture') {
    if (profile.fixtureType) defaults.type = profile.fixtureType;
    if (profile.fixtureMount) defaults.mount = profile.fixtureMount;
  }
  if (profile.kind === 'speaker' && profile.speakerStack) defaults.stack = profile.speakerStack;
  return {
    equipmentId: item.id,
    kind: profile.kind,
    defaults,
    catalog: {
      key: item.id,
      name: text(item.name),
      brand: text(item.brand) || null,
      model: text(item.model) || null,
      equipment_id: item.id,
      size_m: problems.length ? null : { w: size.w, d: size.d, h: size.h },
      weight_kg: weight != null && Number.isFinite(weight) ? weight : null,
      quantity_owned: typeof item.total_quantity === 'number' ? item.total_quantity : null,
      capture,
      mapp,
      light,
      note: profile.notes || null,
    },
    problems,
    coverage: profile.kind === 'speaker' && (profile.coverageH != null || profile.coverageV != null)
      ? { h: profile.coverageH, v: profile.coverageV } : null,
    ledPx: profile.kind === 'led_wall' && profile.ledPixelsW != null && profile.ledPixelsH != null
      ? { w: profile.ledPixelsW, h: profile.ledPixelsH } : null,
  };
}

export interface VisualCatalog {
  format: typeof VISUAL_CATALOG_FORMAT;
  version: 1;
  generatedAt: string;
  items: VisualCatalogItem[];
}

/** Cały katalog (plik dla cad-service) — pozycje po nazwie. */
export function visualCatalog(items: VisualCatalogItem[], generatedAt: string): VisualCatalog {
  const sorted = [...items].sort((a, b) => a.catalog.name.localeCompare(b.catalog.name, 'pl') || a.equipmentId.localeCompare(b.equipmentId));
  return { format: VISUAL_CATALOG_FORMAT, version: 1, generatedAt, items: sorted };
}

// MARK: Model 3D sprzętu (u376, `docs/wizualizator.md` → „Model 3D sprzętu”)

/** Prywatny magazyn plików modeli: `<id sprzętu>/<znacznik>-model.glb|.usdz` i `<znacznik>-podglad.png`. */
export const VISUAL_MODEL_BUCKET = 'equipment-models';
/** Pliki, które zamienia wizualizator na serwerze (cad-service, `models.py`); zdjęcie przodu — bryła z wymiarów karty. */
export const VISUAL_MODEL_EXTENSIONS = ['.glb', '.gltf', '.obj', '.stl', '.ply', '.3mf', '.off', '.3dxml', '.zip', '.jpg', '.jpeg', '.png', '.webp'];
export const VISUAL_MODEL_MAX_MB = 250;
export const VISUAL_MODEL_HINT =
  'GLB / glTF, OBJ (z teksturami — spakowany w ZIP), STL, PLY, 3MF. Z SketchUp, Revit, Archicad, 3ds Max czy Rhino wyeksportuj model do glTF albo OBJ. '
  + 'Bez modelu od producenta: zdjęcie przodu (JPG, PNG) — bryła z wymiarów karty ze zdjęciem na przedniej ścianie.';
export const VISUAL_MODEL_UNITS: VisualOption<string>[] = [
  { value: 'm', label: 'metry' },
  { value: 'cm', label: 'centymetry' },
  { value: 'mm', label: 'milimetry' },
  { value: 'in', label: 'cale' },
  { value: 'ft', label: 'stopy' },
];

export interface VisualModelSize { w: number; d: number; h: number }

/** Raport zamiany modelu (z wizualizatora): jednostka i oś pionowa pliku, wymiary modelu i karty, różnica, ostrzeżenia. */
export interface VisualModelReport {
  format: string;
  triangles: number;
  textures: number;
  unit: string;
  upAxis: string;
  rotationDeg: number;
  size: VisualModelSize | null;
  cardSize: VisualModelSize | null;
  differencePct: number | null;
  warnings: string[];
}

/** Model 3D na karcie sprzętu: pliki w `equipment-models`, nazwa pliku od producenta i raport. */
export interface VisualModel {
  glbPath: string;
  usdzPath: string;
  previewPath: string;
  sourceName: string;
  updatedAt: string | null;
  report: VisualModelReport;
}

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const sizeOf = (value: unknown): VisualModelSize | null => {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const w = finite(raw.w);
  const d = finite(raw.d);
  const h = finite(raw.h);
  return w != null && d != null && h != null ? { w, d, h } : null;
};

/** Raport z odpowiedzi wizualizatora (klucze cad-service: `jednostka`, `wymiary_m`…) albo zapisany w bazie (`model_report`). */
export function visualModelReport(raw: unknown): VisualModelReport {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = (...keys: string[]) => keys.map((key) => r[key]).find((value) => value !== undefined);
  const warnings = pick('warnings', 'ostrzezenia');
  return {
    format: clean(pick('format')),
    triangles: finite(pick('triangles', 'trojkaty')) ?? 0,
    textures: finite(pick('textures', 'tekstury')) ?? 0,
    unit: clean(pick('unit', 'jednostka')),
    upAxis: clean(pick('upAxis', 'os_pionowa_w_pliku')),
    rotationDeg: finite(pick('rotationDeg', 'obrot_deg')) ?? 0,
    size: sizeOf(pick('size', 'wymiary_m')),
    cardSize: sizeOf(pick('cardSize', 'wymiary_karty_m')),
    differencePct: finite(pick('differencePct', 'roznica_proc')),
    warnings: Array.isArray(warnings) ? warnings.filter((w): w is string => typeof w === 'string' && !!w.trim()) : [],
  };
}

export function visualModelFromRow(row: Record<string, unknown> | null | undefined): VisualModel | null {
  if (!row) return null;
  const glbPath = clean(row.model_glb_path);
  const usdzPath = clean(row.model_usdz_path);
  const previewPath = clean(row.model_preview_path);
  if (!glbPath || !usdzPath || !previewPath) return null;
  return {
    glbPath, usdzPath, previewPath,
    sourceName: clean(row.model_source_name),
    updatedAt: typeof row.model_updated_at === 'string' ? row.model_updated_at : null,
    report: visualModelReport(row.model_report),
  };
}

export const VISUAL_MODEL_FIT_OK_PCT = 5;
const sizeDifferencePct = (size: VisualModelSize, card: VisualModelSize) =>
  Math.round(Math.max(Math.abs(size.w / card.w - 1), Math.abs(size.d / card.d - 1), Math.abs(size.h / card.h - 1)) * 1000) / 10;

/** Raport po obrocie modelu wokół pionu: jednostka i oś pliku jak wcześniej, nowe wymiary i różnica z kartą. */
export function visualModelRotatedReport(before: VisualModelReport, size: VisualModelSize | null, degrees: number): VisualModelReport {
  const differencePct = size && before.cardSize ? sizeDifferencePct(size, before.cardSize) : before.differencePct;
  const warnings = before.warnings.filter((w) => !w.includes('różnią się od karty'));
  if (size && before.cardSize && differencePct != null && differencePct > VISUAL_MODEL_FIT_OK_PCT) {
    warnings.push(`Wymiary modelu (${visualModelSizeText(size)}) różnią się od karty (${visualModelSizeText(before.cardSize)}) `
      + `o ${Math.round(differencePct)}% — sprawdź jednostki modelu albo wymiary na karcie.`);
  }
  return { ...before, size: size ?? before.size, differencePct, warnings, rotationDeg: (before.rotationDeg + degrees) % 360 };
}

/** Kolumny `equipment_visual_profiles` dla modelu (`null` — bez modelu). */
export function visualModelColumns(model: Omit<VisualModel, 'updatedAt'> | null, now: string) {
  return {
    model_glb_path: model?.glbPath ?? null,
    model_usdz_path: model?.usdzPath ?? null,
    model_preview_path: model?.previewPath ?? null,
    model_source_name: model?.sourceName ?? null,
    model_report: model ? model.report : null,
    model_updated_at: model ? now : null,
  };
}

export function visualModelPaths(equipmentId: string, stamp: string) {
  return {
    glbPath: `${equipmentId}/${stamp}-model.glb`,
    usdzPath: `${equipmentId}/${stamp}-model.usdz`,
    previewPath: `${equipmentId}/${stamp}-podglad.png`,
  };
}

export function visualModelExtensionOk(name: string): boolean {
  const lower = name.toLowerCase();
  return VISUAL_MODEL_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

const metres = (value: number) => value.toFixed(2).replace('.', ',');
/** „0,52 × 0,39 × 0,21 m” — szerokość × głębokość × wysokość. */
export const visualModelSizeText = (size: VisualModelSize) => `${metres(size.w)} × ${metres(size.d)} × ${metres(size.h)} m`;

export function visualModelUnitLabel(unit: string): string {
  return VISUAL_MODEL_UNITS.find((option) => option.value === unit)?.label || unit;
}

/** Wiersze opisu modelu na karcie (CRM, Mac, telefon). */
export function visualModelFacts(model: VisualModel): { label: string; value: string }[] {
  const r = model.report;
  const facts = [{ label: 'Plik', value: model.sourceName || '—' }];
  if (r.size) facts.push({ label: 'Wymiary modelu', value: visualModelSizeText(r.size) });
  if (r.cardSize) {
    const diff = r.differencePct != null ? ` (różnica ${String(r.differencePct).replace('.', ',')}%)` : '';
    facts.push({ label: 'Wymiary z karty', value: visualModelSizeText(r.cardSize) + diff });
  }
  const unit = [r.unit && visualModelUnitLabel(r.unit), r.upAxis && `oś ${r.upAxis} w górę`, r.rotationDeg ? `obrót ${r.rotationDeg}°` : '']
    .filter(Boolean).join(', ');
  if (r.format === 'zdjecie') facts.push({ label: 'Bryła', value: 'wymiary z karty, zdjęcie na przedniej ścianie' });
  else if (unit) facts.push({ label: 'Plik od producenta', value: unit });
  facts.push({ label: 'Siatka', value: `${String(r.triangles).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} trójkątów${r.textures ? `, tekstury: ${r.textures}` : ''}` });
  return facts;
}

/** Opis do historii karty („Model 3D”). */
export function visualModelSummary(model: Pick<VisualModel, 'sourceName' | 'report'> | null): string | null {
  if (!model) return null;
  return [model.sourceName || 'model 3D', model.report.size ? visualModelSizeText(model.report.size) : '']
    .filter(Boolean).join(' · ');
}
