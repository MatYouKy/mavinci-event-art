/*
 * Modele Meyer Sound z plików CAD producenta w edytorze CRM (`docs/wizualizator.md` → „Meyer Sound — modele z plików CAD”):
 * GLB z `public/models/meyer/` wczytane w przeglądarce i podstawione za bryły z rysunków wymiarowych
 * (`setMeyerCadMeshes` w `visualizationMeyer.ts`). Do czasu wczytania (albo gdy pliku brak) edytor rysuje bryły z rysunków.
 * Te same pliki GLB są w aplikacji na Maca (zasoby pakietu) i w wizualizatorze (`cad-service/mavinci_cad/data/meyer/`).
 */

import { MEYER_CAD_FILES, setMeyerCadMeshes, type MeyerMesh, type MeyerMeshKind } from './visualizationMeyer';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

interface GltfAccessor { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }
interface GltfBufferView { byteOffset?: number; byteLength: number }
interface GltfPrimitive { attributes: { POSITION: number; NORMAL: number }; material: number; mode?: number }
interface GltfDocument {
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  materials: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
  meshes: { primitives: GltfPrimitive[] }[];
}

const hex2 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

/**
 * GLB modelu Meyer (trójkąty bez indeksów, POSITION i NORMAL — float32, jeden materiał na kolor) → siatki w układzie skrzyni
 * albo ramy. glTF: x — w lewo, y — w górę, z — w przód; układ skrzyni: x — w przód, y — w lewo, z — w górę.
 */
export function parseMeyerGlb(data: ArrayBuffer, kind: MeyerMeshKind): MeyerMesh[] {
  return parseModelGlb(data, `meyer-cad:${kind}`, MEYER_CAD_FILES[kind]);
}

/**
 * GLB modelu z pliku CAD producenta (Meyer Sound, gotowe modele głośników z `visualizationLibrary.ts`) → siatki w układzie
 * skrzyni; klucze siatek `${prefix}:${numer}`, `file` — nazwa pliku w komunikatach o błędach.
 */
export function parseModelGlb(data: ArrayBuffer, prefix: string, file: string): MeyerMesh[] {
  const dv = new DataView(data);
  if (data.byteLength < 20 || dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2) {
    throw new Error(`Model ${file} nie jest plikiem GLB 2.0.`);
  }
  const jsonLength = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== CHUNK_JSON) throw new Error(`Model ${file}: brak opisu JSON.`);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonLength))) as GltfDocument;
  const binHeader = 20 + jsonLength;
  if (dv.getUint32(binHeader + 4, true) !== CHUNK_BIN) throw new Error(`Model ${file}: brak danych binarnych.`);
  const binStart = binHeader + 8;
  const binEnd = binStart + dv.getUint32(binHeader, true);
  const vec3 = (index: number): Float32Array => {
    const a = doc.accessors[index];
    const view = doc.bufferViews[a?.bufferView];
    if (!a || !view || a.componentType !== 5126 || a.type !== 'VEC3') throw new Error(`Model ${file}: nieobsługiwane dane.`);
    const start = binStart + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (start + a.count * 12 > binEnd) throw new Error(`Model ${file}: uszkodzone dane.`);
    return new Float32Array(data.slice(start, start + a.count * 12));
  };
  return (doc.meshes[0]?.primitives ?? []).filter((p) => (p.mode ?? 4) === 4).map((prim, i) => {
    const pos = vec3(prim.attributes.POSITION);
    const nrm = vec3(prim.attributes.NORMAL);
    const positions = new Float32Array(pos.length);
    const normals = new Float32Array(nrm.length);
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < pos.length; k += 3) {
      positions[k] = pos[k + 2];
      positions[k + 1] = pos[k];
      positions[k + 2] = pos[k + 1];
      normals[k] = nrm[k + 2];
      normals[k + 1] = nrm[k];
      normals[k + 2] = nrm[k + 1];
      for (let d = 0; d < 3; d++) {
        min[d] = Math.min(min[d], positions[k + d]);
        max[d] = Math.max(max[d], positions[k + d]);
      }
    }
    const rgb = doc.materials[prim.material]?.pbrMetallicRoughness?.baseColorFactor ?? [0.16, 0.17, 0.19, 1];
    return { key: `${prefix}:${i}`, color: `#${hex2(rgb[0])}${hex2(rgb[1])}${hex2(rgb[2])}`, positions, normals, min, max };
  });
}

const loading = new Map<MeyerMeshKind, Promise<void>>();

/** Wczytuje model (raz na stronę); błąd sieci albo pliku zostawia bryły z rysunków, bez komunikatu w edytorze. */
export function loadMeyerCad(kind: MeyerMeshKind): Promise<void> {
  const found = loading.get(kind);
  if (found) return found;
  const job = fetch(`/models/meyer/${MEYER_CAD_FILES[kind]}`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then((data) => setMeyerCadMeshes(kind, parseMeyerGlb(data, kind)))
    .catch((error: unknown) => {
      console.warn(`Model Meyer Sound ${MEYER_CAD_FILES[kind]} niedostępny — bryła z rysunków.`, error);
    });
  loading.set(kind, job);
  return job;
}
