/*
 * Gotowe modele z plików CAD producentów (u400, u417, `docs/wizualizator.md` → „Gotowe modele głośników”, „RCF SUB 8004-AS
 * i Sony FW-85BZ40L”): głośniki Meyer Sound ULTRA-X40 (skrzynia z pliku DWG Meyer Sound, bez uchwytu montażowego;
 * 318 × 567 × 356 mm), RCF ART 932-A (plik „LINE ART 3D” RCF — obudowa 12″ serii ART 9, ta sama w ART 912-A i ART 932-A;
 * 370 × 642 × 363 mm), RCF SUB 8004-AS (plik „LINE ART 3D” RCF; 557,5 × 700 × 700 mm, z nóżkami 15 mm na spodzie i boku
 * 572,5 × 715 × 700 mm) i telewizor Sony FW-85BZ40L jako „Inny sprzęt” (plik FBX Sony, bez nóżek; 1898,6 × 1088,6 × 71,7 mm).
 * GLB w `public/models/meyer/`, `public/models/rcf/` i `public/models/sony/` (te same pliki w zasobach aplikacji na Maca
 * i w `cad-service/mavinci_cad/data/`). Układ jak modele Meyer Sound: środek prostopadłościanu obejmującego w (0, 0, 0),
 * x — w przód, y — w lewo, z — w górę [m]. Edytor wczytuje model po pierwszym takim elemencie w scenie; do tego czasu —
 * prostopadłościan z karty. Model stoi dołem na spodzie miejsca z karty (podwieszony — wierzchem pod punktem zawieszenia).
 * Od u441 także głośniki QSC K10.2, K12.2 i KS212C — bez pliku: bryły budowane w kodzie z rysunków producenta
 * (`visualizationQsc.ts`, `built`), od razu gotowe; w poziomie (0, 0) to oś gniazda sztycy (statyw i sztyca trafiają w gniazdo).
 * Te same reguły dopasowania: Mac `VisualizationStructures.swift` (`SceneLibrary`), wizualizator `mavinci_cad/structures.py`.
 */

import { notifyCadMeshes, type MeyerMesh } from './visualizationMeyer';
import { parseModelGlb } from './visualizationMeyerCad';
import { QSC_SIZES, qscMeshes, qscModel, type QscModel } from './visualizationQsc';
import type { SceneCatalogEntry } from './visualizationScene';

export type LibraryModel = 'ULTRA-X40' | 'ART-932-A' | 'SUB-8004-AS' | 'FW-85BZ40L' | QscModel;

/** Prostokąt szyby w układzie modelu [m]: płaszczyzna x, od prawej (y0) do lewej (y1) strony modelu, od dołu (z0) do góry (z1). */
export interface LibraryScreen { x: number; y0: number; y1: number; z0: number; z1: number }

export const LIBRARY_MODELS: Record<LibraryModel, {
  label: string; file: string; kind: 'speaker' | 'prop'; size: { w: number; d: number; h: number }; screen?: LibraryScreen; built?: true;
}> = {
  'ULTRA-X40': { label: 'Meyer Sound ULTRA-X40', file: 'meyer/ULTRA-X40.glb', kind: 'speaker', size: { w: 0.318, d: 0.358, h: 0.567 } },
  'ART-932-A': { label: 'RCF ART 932-A', file: 'rcf/ART-932-A.glb', kind: 'speaker', size: { w: 0.37, d: 0.363, h: 0.642 } },
  'SUB-8004-AS': { label: 'RCF SUB 8004-AS', file: 'rcf/SUB-8004-AS.glb', kind: 'speaker', size: { w: 0.5725, d: 0.7, h: 0.715 } },
  // Szyba w ramce z pliku Sony: 1882,6 × 1063 mm, 2,1 mm za czołem ramki — tam grafika (`params.image`).
  'FW-85BZ40L': {
    label: 'Sony FW-85BZ40L', file: 'sony/FW-85BZ40L.glb', kind: 'prop', size: { w: 1.8986, d: 0.0717, h: 1.0886 },
    screen: { x: 0.03373, y0: -0.9413, y1: 0.94129, z0: -0.52668, z1: 0.53632 },
  },
  // u441: bryły z rysunków QSC (`visualizationQsc.ts`), bez pliku.
  'QSC-K10.2': { label: 'QSC K10.2', file: '', kind: 'speaker', size: QSC_SIZES['QSC-K10.2'], built: true },
  'QSC-K12.2': { label: 'QSC K12.2', file: '', kind: 'speaker', size: QSC_SIZES['QSC-K12.2'], built: true },
  'QSC-KS212C': { label: 'QSC KS212C', file: '', kind: 'speaker', size: QSC_SIZES['QSC-KS212C'], built: true },
  // u443: KS212C na boku — ta sama bryła położona na lewym boku; nie z karty, z ułożenia elementu (`speakerLaid`).
  'QSC-KS212C-side': { label: 'QSC KS212C (na boku)', file: '', kind: 'speaker', size: QSC_SIZES['QSC-KS212C-side'], built: true },
};

/**
 * Gotowy model dla karty sprzętu: ULTRA-X40 — model Meyer Sound w MAPP 3D „ULTRA-X40…” albo marka Meyer i model ULTRA-X40
 * (nie zastępczy „ULTRA-X40 (110 x 50)” innych głośników — to pole `proxy`); ART 932-A — marka RCF i model ART 932/912;
 * SUB 8004-AS — marka RCF i model SUB 8004; FW-85BZ40L — marka Sony i model 85BZ40L (albo 85BZ30L — ta sama obudowa);
 * QSC K10.2 / K12.2 / KS212C — marka QSC i model (`qscModel`).
 * `kind` — rodzaj elementu sceny, dla którego model jest (głośnik albo inny sprzęt); dla innego rodzaju — `null`.
 */
export function libraryModel(
  entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'mapp'> | null | undefined, kind: 'speaker' | 'prop' = 'speaker',
): LibraryModel | null {
  if (!entry) return null;
  const found = matchLibrary(entry);
  return found && LIBRARY_MODELS[found].kind === kind ? found : null;
}

function matchLibrary(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'mapp'>): LibraryModel | null {
  const meyer = String(entry.mapp?.model ?? '').trim().toUpperCase().replace(/\s+/g, '-');
  if (meyer.startsWith('ULTRA-X40')) return 'ULTRA-X40';
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`.toUpperCase();
  if (/MEYER/.test(text) && /ULTRA[\s-]*X\s*-?40/.test(text)) return 'ULTRA-X40';
  if (/\bRCF\b/.test(text) && /ART[\s-]*9[13]2/.test(text)) return 'ART-932-A';
  if (/\bRCF\b/.test(text) && /SUB[\s-]*8004/.test(text)) return 'SUB-8004-AS';
  if (/\bSONY\b/.test(text) && /85[\s-]*BZ[34]0[\s-]*L/.test(text)) return 'FW-85BZ40L';
  return qscModel(text);
}

const meshes = new Map<LibraryModel, MeyerMesh[]>();
const loading = new Map<LibraryModel, Promise<void>>();

/** Siatki modelu (część pierwsza — korpus); pusta lista, dopóki model z pliku się nie wczyta (bryły QSC — od razu). */
export const libraryMeshes = (model: LibraryModel): MeyerMesh[] =>
  LIBRARY_MODELS[model].built ? qscMeshes(model as QscModel) : meshes.get(model) ?? [];

/** Wczytuje model (raz na stronę); błąd sieci albo pliku zostawia prostopadłościan z karty, bez komunikatu w edytorze. */
export function loadLibraryModel(model: LibraryModel): Promise<void> {
  if (LIBRARY_MODELS[model].built) return Promise.resolve();
  const found = loading.get(model);
  if (found) return found;
  const { file } = LIBRARY_MODELS[model];
  const job = fetch(`/models/${file}`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then((data) => {
      const parsed = parseModelGlb(data, `library:${model}`, file);
      if (!parsed.length) return;
      meshes.set(model, parsed);
      notifyCadMeshes();
    })
    .catch((error: unknown) => {
      console.warn(`Model ${file} niedostępny — prostopadłościan z karty sprzętu.`, error);
    });
  loading.set(model, job);
  return job;
}
