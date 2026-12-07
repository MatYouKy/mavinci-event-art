/*
 * Gotowe modele głośników z plików CAD producentów (u400, `docs/wizualizator.md` → „Gotowe modele głośników”): Meyer Sound
 * ULTRA-X40 (skrzynia z pliku DWG Meyer Sound, bez uchwytu montażowego; 318 × 567 × 356 mm) i RCF ART 932-A (plik „LINE ART 3D”
 * RCF — obudowa 12″ serii ART 9, ta sama w ART 912-A i ART 932-A; 370 × 642 × 363 mm). GLB w `public/models/meyer/` i `public/models/rcf/` (te same pliki w zasobach aplikacji na Maca
 * i w `cad-service/mavinci_cad/data/`). Układ skrzyni jak modele Meyer Sound: środek w (0, 0, 0), x — w przód, y — w lewo,
 * z — w górę [m]. Edytor wczytuje model po pierwszym takim głośniku w scenie; do tego czasu — prostopadłościan z karty.
 * Te same reguły dopasowania: Mac `VisualizationStructures.swift` (`SceneLibrary`), wizualizator `mavinci_cad/structures.py`.
 */

import { notifyCadMeshes, type MeyerMesh } from './visualizationMeyer';
import { parseModelGlb } from './visualizationMeyerCad';
import type { SceneCatalogEntry } from './visualizationScene';

export type LibraryModel = 'ULTRA-X40' | 'ART-932-A';

export const LIBRARY_MODELS: Record<LibraryModel, { label: string; file: string; size: { w: number; d: number; h: number } }> = {
  'ULTRA-X40': { label: 'Meyer Sound ULTRA-X40', file: 'meyer/ULTRA-X40.glb', size: { w: 0.318, d: 0.358, h: 0.567 } },
  'ART-932-A': { label: 'RCF ART 932-A', file: 'rcf/ART-932-A.glb', size: { w: 0.37, d: 0.363, h: 0.642 } },
};

/**
 * Gotowy model dla karty sprzętu: ULTRA-X40 — model Meyer Sound w MAPP 3D „ULTRA-X40…” albo marka Meyer i model ULTRA-X40
 * (nie zastępczy „ULTRA-X40 (110 x 50)” innych głośników — to pole `proxy`); ART 932-A — marka RCF i model ART 932/912.
 */
export function libraryModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'mapp'> | null | undefined): LibraryModel | null {
  if (!entry) return null;
  const meyer = String(entry.mapp?.model ?? '').trim().toUpperCase().replace(/\s+/g, '-');
  if (meyer.startsWith('ULTRA-X40')) return 'ULTRA-X40';
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`.toUpperCase();
  if (/MEYER/.test(text) && /ULTRA[\s-]*X\s*-?40/.test(text)) return 'ULTRA-X40';
  if (/\bRCF\b/.test(text) && /ART[\s-]*9[13]2/.test(text)) return 'ART-932-A';
  return null;
}

const meshes = new Map<LibraryModel, MeyerMesh[]>();
const loading = new Map<LibraryModel, Promise<void>>();

/** Siatki modelu (część pierwsza — korpus); pusta lista, dopóki model się nie wczyta. */
export const libraryMeshes = (model: LibraryModel): MeyerMesh[] => meshes.get(model) ?? [];

/** Wczytuje model (raz na stronę); błąd sieci albo pliku zostawia prostopadłościan z karty, bez komunikatu w edytorze. */
export function loadLibraryModel(model: LibraryModel): Promise<void> {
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
