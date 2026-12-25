/*
 * Lekki renderer WebGL2 edytora wizualizacji (CRM, `VisualizationCanvas`): prostopadłościany i walce elementów sceny
 * (instancje — jedno wywołanie rysowania na rodzaj bryły), siatki kompozycji dekoracji (wazony, pióra, świeczniki —
 * instancje tej samej siatki na wielu stołach), sala (ściany, ściany przesuwne, podłoga części sal, linie rzutu,
 * siatka 1 m) i wybór elementu promieniem z kamery. Bez zewnętrznych bibliotek 3D (projekt nie ma three.js); Mac rysuje
 * to samo w SceneKit (`VisualizationCanvasView.swift`). Tryb świateł (u413, `visualizationLights.ts`): sala przygaszona,
 * światła urządzeń (stożki z miękką krawędzią) na podłodze, ścianach i bryłach, snopy w dymie, świecące soczewki z poświatą.
 *
 * Układ GL: x = X rzutu, y = wysokość (Z rzutu), z = −Y rzutu. Macierze kolumnowo (jak w WebGL).
 */

import { sceneItemSolids, standPlate, standSupport, triangulatePolygon, type SceneSolid, type SolidMesh } from '@/lib/CRM/visualizations/visualizationSolids';
import {
  roomBounds, roomFloorTriangles, roomWallSegments, stairsCoverOf, type SceneCatalogEntry, type SceneItem, type SceneRoom,
} from '@/lib/CRM/visualizations/visualizationScene';
import {
  composeVenueRegion, regionTriangles, ringsBounds, venueBases, type SceneRoomShape,
} from '@/lib/CRM/visualizations/visualizationRoomShapes';
import { goboFile, goboPattern, lightRgb, type SceneLight, type SceneLighting } from '@/lib/CRM/visualizations/visualizationLights';
import { GOBO_PX, drawGoboImage, drawGoboShapes, goboOpen } from './goboImage';

export type Vec3 = [number, number, number];
export type Mat4 = Float32Array;

export const toGl = (x: number, y: number, z: number): Vec3 => [x, z, -y];
export const fromGl = (v: Vec3): Vec3 => [v[0], -v[2], v[1]];

// MARK: Macierze

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const out = new Float32Array(16);
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

export function ortho(left: number, right: number, bottom: number, top: number, near: number, far: number): Mat4 {
  const out = new Float32Array(16);
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out[0] = -2 * lr;
  out[5] = -2 * bt;
  out[10] = 2 * nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1;
  return out;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};

export function lookAt(eye: Vec3, center: Vec3, up: Vec3): Mat4 {
  const z = normalize(sub(eye, center));
  const x = normalize(cross(up, z));
  const y = normalize(cross(z, x));
  const out = new Float32Array(16);
  out.set([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  return out;
}

export function invert(a: Mat4): Mat4 | null {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = Array.from(a);
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1 / det;
  const out = new Float32Array(16);
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

/** Punkt × macierz z dzieleniem przez w. */
export function project(m: Mat4, p: Vec3): [number, number, number, number] {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [x / w, y / w, z / w, w];
}

// MARK: Bryły

/** Macierz bryły: przesunięcie · obrót wokół pionu (kierunek) · pochylenie przodu · skala (przód, wysokość, bok). */
export function solidMatrix(s: SceneSolid): Mat4 {
  const [cx, cy, cz] = toGl(s.center[0], s.center[1], s.center[2]);
  const t = (s.yaw * Math.PI) / 180;
  const f = (-s.pitch * Math.PI) / 180;
  const ct = Math.cos(t);
  const st = Math.sin(t);
  const cf = Math.cos(f);
  const sf = Math.sin(f);
  const [fx, lat, up] = s.size;
  const out = new Float32Array(16);
  out.set([
    cf * ct * fx, sf * fx, -cf * st * fx, 0,
    -sf * ct * up, cf * up, sf * st * up, 0,
    st * lat, 0, ct * lat, 0,
    cx, cy, cz, 1,
  ]);
  return out;
}

/** Przecięcie promienia z bryłą (jednostkowy sześcian w układzie bryły; walec jak sześcian). Odległość albo `null`. */
export function raySolid(origin: Vec3, dir: Vec3, s: SceneSolid): number | null {
  const [cx, cy, cz] = toGl(s.center[0], s.center[1], s.center[2]);
  // Płaskie części (np. przód lampy retro z diodami, u414) mają grubość 0 — dzielenie przez 0 dawało NaN, a NaN „trafiał” każdy
  // promień i przesłaniał resztę sceny (u431: kliknięcie w parkiet zaznaczało lampę). Do trafień — najmniej 2 mm.
  const size = [Math.max(s.size[0], 0.002), Math.max(s.size[1], 0.002), Math.max(s.size[2], 0.002)];
  const t = (-s.yaw * Math.PI) / 180;
  const f = (s.pitch * Math.PI) / 180;
  const local = (v: Vec3, point: boolean): Vec3 => {
    const x0 = point ? v[0] - cx : v[0];
    const y0 = point ? v[1] - cy : v[1];
    const z0 = point ? v[2] - cz : v[2];
    // Obrót wokół pionu o −kierunek, potem pochylenie z powrotem.
    const x1 = x0 * Math.cos(t) + z0 * Math.sin(t);
    const z1 = -x0 * Math.sin(t) + z0 * Math.cos(t);
    const x2 = x1 * Math.cos(f) - y0 * Math.sin(f);
    const y2 = x1 * Math.sin(f) + y0 * Math.cos(f);
    return [x2 / size[0], y2 / size[2], z1 / size[1]];
  };
  const o = local(origin, true);
  const d = local(dir, false);
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < -0.5 || o[i] > 0.5) return null;
      continue;
    }
    const t1 = (-0.5 - o[i]) / d[i];
    const t2 = (0.5 - o[i]) / d[i];
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  }
  if (!(tmax >= Math.max(0, tmin))) return null;
  const hit = tmin >= 0 ? tmin : tmax;
  return Number.isFinite(hit) ? hit : null;
}

/** Element pod kursorem: najbliższy z trafionych (promień w układzie GL). */
export function pickItem(
  origin: Vec3, dir: Vec3, items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, ceiling?: number,
): { id: string; distance: number; point: Vec3 } | null {
  let best: { id: string; distance: number; point: Vec3 } | null = null;
  for (const item of items) {
    const cover = item.kind === 'stairs' ? stairsCoverOf(item, items, entryOf(item)) : null;
    for (const solid of sceneItemSolids(item, entryOf(item), ceiling, standSupport(item, items), cover, standPlate(item, items))) {
      const t = raySolid(origin, dir, solid);
      if (t !== null && (!best || t < best.distance)) {
        best = { id: item.id, distance: t, point: [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t] };
      }
    }
  }
  return best;
}

// MARK: Sala

export interface VenueInput {
  /** Linie rzutu (płaskie listy x1, y1, x2, y2). */
  lines: { zakres: [number, number, number, number]; linie: { sciany: number[]; podzialy: number[]; drzwi: number[]; inne: number[] } } | null;
  parts: { name: string; outline: [number, number][] }[];
  chosen: string[];
  room: SceneRoom | null | undefined;
  /** Obszary sali z trybu „Sala” (sala bez rzutu i rzut obiektu). */
  shapes: SceneRoomShape[];
  ceiling: number;
}

export interface VenueMeshes {
  walls: Float32Array;
  partitions: Float32Array;
  floor: Float32Array;
  floorOther: Float32Array;
  /** Linie rzutu na podłodze; `partition` — linia ściany przesuwnej (ukrywana razem z podziałem sali, u490). */
  lines: { color: [number, number, number, number]; data: Float32Array; partition?: boolean }[];
  bounds: [number, number, number, number] | null;
  /** Odcinki ścian (x1, y1, x2, y2) — koniec snopa światła na ścianie (u413). */
  segments: number[];
}

const MAX_GRID_LINES = 400;

function hex(color: string, alpha = 1): [number, number, number, number] {
  const v = color.replace('#', '');
  return [parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255, alpha];
}

/** Ściany z odcinków rzutu: pionowe prostokąty od podłogi do sufitu (pozycja + normalna, 6 wierzchołków na odcinek). */
function extrude(flat: number[], height: number): Float32Array {
  const count = Math.floor(flat.length / 4);
  const out = new Float32Array(count * 36);
  let o = 0;
  for (let i = 0; i < count; i++) {
    const [x1, y1, x2, y2] = [flat[i * 4], flat[i * 4 + 1], flat[i * 4 + 2], flat[i * 4 + 3]];
    const n = normalize(toGl(-(y2 - y1), x2 - x1, 0));
    const a = toGl(x1, y1, 0);
    const b = toGl(x2, y2, 0);
    const c = toGl(x2, y2, height);
    const d = toGl(x1, y1, height);
    for (const p of [a, b, c, a, c, d]) {
      out.set([p[0], p[1], p[2], n[0], n[1], n[2]], o);
      o += 6;
    }
  }
  return out;
}

function floorOf(polys: [number, number][][]): Float32Array {
  const data: number[] = [];
  for (const poly of polys) {
    const idx = triangulatePolygon(poly);
    for (const i of idx) {
      const p = toGl(poly[i][0], poly[i][1], 0);
      data.push(p[0], p[1], p[2], 0, 1, 0);
    }
  }
  return new Float32Array(data);
}

/** Podłoga z gotowych trójkątów (sala z dodanymi i odjętymi kształtami). */
function floorOfTriangles(points: [number, number][]): Float32Array {
  const data: number[] = [];
  for (const [x, y] of points) {
    const p = toGl(x, y, 0);
    data.push(p[0], p[1], p[2], 0, 1, 0);
  }
  return new Float32Array(data);
}

function lineData(flat: number[], z: number): Float32Array {
  const count = Math.floor(flat.length / 4);
  const out = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const a = toGl(flat[i * 4], flat[i * 4 + 1], z);
    const b = toGl(flat[i * 4 + 2], flat[i * 4 + 3], z);
    out.set([a[0], a[1], a[2], b[0], b[1], b[2]], i * 6);
  }
  return out;
}

/** Odcinki w przestrzeni (płaska lista x1, y1, z1, x2, y2, z2 w układzie rzutu) → wierzchołki GL. */
export function segmentData(flat: number[]): Float32Array {
  const count = Math.floor(flat.length / 6);
  const out = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const a = toGl(flat[i * 6], flat[i * 6 + 1], flat[i * 6 + 2]);
    const b = toGl(flat[i * 6 + 3], flat[i * 6 + 4], flat[i * 6 + 5]);
    out.set([a[0], a[1], a[2], b[0], b[1], b[2]], i * 6);
  }
  return out;
}

/** Sala w 3D: z rzutu obiektu (linie i części sal) albo z wymiarów sali (`room`); siatka 1 m na podłodze. */
export function venueMeshes(v: VenueInput): VenueMeshes {
  let walls: number[] = [];
  let partitions: number[] = [];
  const doors = v.lines?.linie.drzwi ?? [];
  const other = v.lines?.linie.inne ?? [];
  let bounds: [number, number, number, number] | null = null;
  const chosenPolys: [number, number][][] = [];
  const otherPolys: [number, number][][] = [];
  let roomFloor: [number, number][] | null = null;
  if (v.lines || v.parts.length) {
    walls = v.lines?.linie.sciany ?? [];
    partitions = v.lines?.linie.podzialy ?? [];
    for (const part of v.parts) {
      if (part.outline.length < 3) continue;
      (v.chosen.length === 0 || v.chosen.includes(part.name) ? chosenPolys : otherPolys).push(part.outline);
    }
    if (v.lines) bounds = v.lines.zakres;
    else {
      const pts = v.parts.flatMap((p) => p.outline);
      if (pts.length) {
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
    }
    if (!chosenPolys.length && !otherPolys.length && bounds) {
      const [x0, y0, x1, y1] = bounds;
      chosenPolys.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    }
    // Obszary na rzucie: podłoga wybranych części z obszarami, ściany z rzutu i z krawędzi obszarów.
    if (v.shapes.length) {
      const region = composeVenueRegion(venueBases(v.parts, v.chosen, v.lines?.zakres ?? bounds), v.shapes);
      roomFloor = regionTriangles(region.rings);
      walls = [...walls, ...region.shapeWalls];
      const reach = ringsBounds(region.rings);
      if (reach && bounds) {
        bounds = [Math.min(bounds[0], reach[0]), Math.min(bounds[1], reach[1]), Math.max(bounds[2], reach[2]), Math.max(bounds[3], reach[3])];
      }
    }
  } else if (v.room) {
    bounds = roomBounds(v.room, v.shapes);
    walls = roomWallSegments(v.room, v.shapes);
    roomFloor = roomFloorTriangles(v.room, v.shapes);
  }
  const lines: VenueMeshes['lines'] = [];
  if (bounds) {
    const [x0, y0, x1, y1] = bounds;
    const extent = Math.max(x1 - x0, y1 - y0);
    const step = extent / 1 > MAX_GRID_LINES / 2 ? Math.ceil(extent / (MAX_GRID_LINES / 2)) : 1;
    const grid: number[] = [];
    for (let x = Math.ceil(x0 / step) * step; x <= x1 + 1e-9; x += step) grid.push(x, y0, x, y1);
    for (let y = Math.ceil(y0 / step) * step; y <= y1 + 1e-9; y += step) grid.push(x0, y, x1, y);
    lines.push({ color: hex('#cfcbbf', 0.8), data: lineData(grid, 0.003) });
  }
  lines.push({ color: hex('#b8b5aa'), data: lineData(other, 0.006) });
  lines.push({ color: hex('#2a9d8f'), data: lineData(doors, 0.008) });
  lines.push({ color: hex('#e07a1f'), data: lineData(partitions, 0.01), partition: true });
  lines.push({ color: hex('#1f2330'), data: lineData(walls, 0.012) });
  return {
    walls: extrude(walls, v.ceiling),
    partitions: extrude(partitions, v.ceiling),
    floor: roomFloor ? floorOfTriangles(roomFloor) : floorOf(chosenPolys),
    floorOther: floorOf(otherPolys),
    lines,
    bounds,
    segments: walls,
  };
}

// MARK: Renderer

const LIT_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aM0;
layout(location=3) in vec4 aM1;
layout(location=4) in vec4 aM2;
layout(location=5) in vec4 aM3;
layout(location=6) in vec4 aColor;
uniform mat4 uViewProj;
out vec3 vNormal;
out vec3 vWorld;
out vec4 vColor;
void main() {
  mat4 m = mat4(aM0, aM1, aM2, aM3);
  vec4 world = m * vec4(aPos, 1.0);
  gl_Position = uViewProj * world;
  vNormal = mat3(m) * aNormal;
  vWorld = world.xyz;
  vColor = aColor;
}`;

/** Najwyżej tyle świateł urządzeń w trybie świateł (dalsze — bez światła na powierzchniach, snop i poświata zostają). */
export const MAX_LIGHTS = 256;
/** Snop rysowany dalej niż do podłogi albo ściany (część za nimi zasłania głębia) i wygaszany na tym odcinku. */
const BEAM_EXTEND = 1.15;
const BEAM_FADE = (1 / BEAM_EXTEND).toFixed(4);

/** Warstwy tekstury gobo (u423): najwyżej tyle różnych tarcz w scenie naraz (kolejne urządzenia świecą bez gobo). */
const GOBO_LAYERS = 16;
/** Teksele na światło w teksturze świateł. */
const LIGHT_TEXELS = 5;

/**
 * Światła urządzeń (u413): dane świateł w teksturze (5 tekseli na światło — położenie i cos krawędzi zewnętrznej, kierunek
 * i cos krawędzi wewnętrznej, barwa × jasność i natężenie; od u423 gobo: oś `u` tarczy i warstwa, oś `v` i tangens połowy kąta),
 * stożek z miękką krawędzią, spadek z kwadratem odległości. Gobo: punkt rzutowany na tarczę (x = q·u / (q·w · tg), y = q·v / …),
 * jasność tarczy w tym miejscu (warstwa < −1 — negatyw, −1 — bez gobo). Wspólne dla brył, ścian i podłogi; w trybie świateł kolor
 * po ekspozycji (`exposed`) — jasne plamy bez twardego obcięcia.
 */
const SPOTS_GLSL = `
uniform int uLightMode;
uniform float uAmbient;
uniform highp sampler2D uLights;
uniform highp sampler2DArray uGobos;
uniform int uLightCount;
vec3 spotLight(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec4 a = texelFetch(uLights, ivec2(0, i), 0);
    vec4 b = texelFetch(uLights, ivec2(1, i), 0);
    vec3 L = a.xyz - p;
    float d2 = max(dot(L, L), 1e-4);
    vec3 l = L * inversesqrt(d2);
    float cone = smoothstep(a.w, b.w, dot(-l, b.xyz));
    if (cone <= 0.0) continue;
    vec4 g = texelFetch(uLights, ivec2(3, i), 0);
    if (g.w > -0.5 || g.w < -1.5) {
      vec4 h = texelFetch(uLights, ivec2(4, i), 0);
      float t = dot(-l, b.xyz);
      vec2 xy = vec2(dot(-l, g.xyz), dot(-l, h.xyz)) / max(t * h.w, 1e-4);
      float inside = dot(xy, xy) < 1.0 ? 1.0 : 0.0;
      float open = texture(uGobos, vec3(0.5 + 0.5 * xy.x, 0.5 - 0.5 * xy.y, g.w > -0.5 ? g.w : -g.w - 2.0)).r;
      cone *= inside * (g.w > -0.5 ? open : 1.0 - open);
      if (cone <= 0.0) continue;
    }
    vec4 c = texelFetch(uLights, ivec2(2, i), 0);
    sum += c.rgb * (c.w * cone * max(dot(n, l), 0.0) / (d2 + 0.25));
  }
  return sum;
}
vec3 exposed(vec3 c) { return vec3(1.0) - exp(-1.6 * c); }
`;

// Oświetlenie (u400): światło główne i wypełniające, niebo z góry (półkula), połysk zależny od kierunku patrzenia —
// ciemne bryły (kratownice, głośniki, urządzenia) pokazują kształt jak na wizualizacji, nie jako płaska czerń.
// Tryb świateł (u413): światło sali przygaszone (`uAmbient`) i światła urządzeń; szkło świecące (alfa 2) — sam kolor; ściany
// (`uWall`) — od środka sali, ściana między kamerą a salą wycięta (widać wnętrze).
const LIT_FS = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorld;
in vec4 vColor;
uniform vec3 uLight;
uniform vec3 uEye;
uniform int uWall;
uniform vec3 uCenter;
out vec4 outColor;
${SPOTS_GLSL}
void main() {
  if (vColor.a > 1.5) {
    outColor = vec4(vColor.rgb, 1.0);
    return;
  }
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uEye - vWorld);
  if (uWall == 1) {
    if (dot(n, uCenter - vWorld) < 0.0) n = -n;
    if (dot(n, v) < 0.0) discard;
  } else if (dot(n, v) < 0.0) {
    n = -n;
  }
  float d = max(dot(n, uLight), 0.0);
  float fill = max(dot(n, normalize(vec3(-0.55, 0.35, -0.6))), 0.0);
  float sky = 0.5 + 0.5 * n.y;
  float shade = 0.4 + 0.16 * sky + 0.44 * d + 0.12 * fill;
  vec3 halfway = uLight + v;
  float spec = dot(halfway, halfway) > 1e-6 ? pow(max(dot(n, normalize(halfway)), 0.0), 40.0) * 0.2 : 0.0;
  if (uLightMode == 1) {
    vec3 spots = spotLight(vWorld, n);
    outColor = vec4(exposed(vColor.rgb * (uAmbient * shade + spots) + vec3(spec * uAmbient)), vColor.a);
    return;
  }
  outColor = vec4(min(vColor.rgb * shade + vec3(spec), vec3(1.0)), vColor.a);
}`;

const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
void main() { gl_Position = uViewProj * vec4(aPos, 1.0); }`;

const LINE_FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

/** Grafika na ekranie (u398): prostokąt z teksturą, przycięty do proporcji (`uCrop` — przesunięcie i skala UV). */
const TEX_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUv;
uniform mat4 uViewProj;
out vec2 vUv;
void main() { gl_Position = uViewProj * vec4(aPos, 1.0); vUv = aUv; }`;

const TEX_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec4 uCrop;
uniform vec4 uTint;
out vec4 outColor;
void main() { outColor = vec4(mix(texture(uTex, uCrop.xy + vUv * uCrop.zw).rgb, uTint.rgb, uTint.a), 1.0); }`;

/** Mapa predykcji ciśnienia (u451): prostokąt z teksturą RGBA (przezroczyste poza powierzchnią), krycie `uAlpha`. */
const HEAT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uAlpha;
out vec4 outColor;
void main() { vec4 c = texture(uTex, vUv); if (c.a < 0.02) discard; outColor = vec4(c.rgb, c.a * uAlpha); }`;

/**
 * Podłoga sali ze wzorem (u399, `floorPattern.ts`) albo z próbki zdjęcia (u407): tekstura powtarzana co `uPeriod` metrów w układzie
 * rzutu (x, y; ujemne y — obraz prosto patrząc z góry), światło jak bryły.
 */
const FLOOR_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
void main() { gl_Position = uViewProj * vec4(aPos, 1.0); vPos = aPos; vNormal = aNormal; }`;

const FLOOR_FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNormal;
uniform sampler2D uTex;
uniform vec2 uPeriod;
uniform vec3 uLight;
out vec4 outColor;
${SPOTS_GLSL}
void main() {
  float d = abs(dot(normalize(vNormal), uLight));
  vec3 albedo = texture(uTex, vec2(vPos.x, -vPos.z) / uPeriod).rgb;
  if (uLightMode == 1) {
    outColor = vec4(exposed(albedo * (uAmbient * (0.58 + 0.42 * d) + spotLight(vPos, vec3(0.0, 1.0, 0.0)))), 1.0);
    return;
  }
  outColor = vec4(albedo * (0.58 + 0.42 * d), 1.0);
}`;

/**
 * Snop w dymie (u413): stożek ścięty od soczewki (promień `r0`) do końca snopa (`r1`, długość `len`), rysowany addytywnie bez
 * zapisu głębi — jaśniejszy w osi (krawędź pod małym kątem do kamery gaśnie) i przy urządzeniu, wygasa przy końcu.
 * Wierzchołek: (cos θ, t, sin θ); instancja: początek i r0, kierunek i r1, barwa i natężenie, długość.
 */
const BEAM_VS = `#version 300 es
layout(location=0) in vec3 aRing;
layout(location=2) in vec4 aOrigin;
layout(location=3) in vec4 aDir;
layout(location=4) in vec4 aColor;
layout(location=5) in vec4 aExtra;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec3 vNormal;
out vec4 vColor;
out float vT;
void main() {
  vec3 w = normalize(aDir.xyz);
  vec3 helper = abs(w.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 u = normalize(cross(w, helper));
  vec3 v = cross(w, u);
  vec3 radial = u * aRing.x + v * aRing.z;
  float r = mix(aOrigin.w, aDir.w, aRing.y);
  vec3 world = aOrigin.xyz + w * (aRing.y * aExtra.x) + radial * r;
  gl_Position = uViewProj * vec4(world, 1.0);
  vNormal = radial * aExtra.x - w * (aDir.w - aOrigin.w);
  vWorld = world;
  vColor = aColor;
  vT = aRing.y;
}`;

const BEAM_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec4 vColor;
in float vT;
uniform vec3 uEye;
uniform float uHaze;
out vec4 outColor;
void main() {
  float edge = abs(dot(normalize(vNormal), normalize(uEye - vWorld)));
  float along = (1.0 - 0.75 * smoothstep(0.0, ${BEAM_FADE}, vT)) * (1.0 - smoothstep(${BEAM_FADE}, 1.0, vT));
  float a = uHaze * vColor.a * edge * edge * along;
  outColor = vec4(vColor.rgb * a, 1.0);
}`;

/**
 * Poświata soczewki (u413): kwadrat zwrócony do kamery przed soczewką, jasny środek i miękki brzeg (addytywnie), większa
 * i jaśniejsza patrząc w snop; najmniej kilka pikseli (`uPixel` — świat na piksel w głębi 1).
 */
const HALO_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=2) in vec4 aCenter;
layout(location=3) in vec4 aColor;
layout(location=4) in vec4 aDir;
uniform mat4 uViewProj;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uEye;
uniform float uPixel;
out vec2 vCorner;
out vec4 vColor;
out float vFace;
void main() {
  vec3 toEye = uEye - aCenter.xyz;
  vec3 e = toEye / max(length(toEye), 1e-4);
  float face = max(dot(normalize(aDir.xyz), e), 0.0);
  float w = (uViewProj * vec4(aCenter.xyz, 1.0)).w;
  float size = max(aCenter.w * (0.7 + 1.3 * face * face), 4.0 * uPixel * w);
  vec3 c = aCenter.xyz + e * min(size, 0.2);
  gl_Position = uViewProj * vec4(c + (uRight * aCorner.x + uUp * aCorner.y) * size, 1.0);
  vCorner = aCorner;
  vColor = aColor;
  vFace = face;
}`;

const HALO_FS = `#version 300 es
precision highp float;
in vec2 vCorner;
in vec4 vColor;
in float vFace;
out vec4 outColor;
void main() {
  float r2 = dot(vCorner, vCorner);
  if (r2 > 1.0) discard;
  float glow = exp(-r2 * 5.0) * (1.0 - r2);
  float core = exp(-r2 * 36.0);
  float k = vColor.a * (0.3 + 0.7 * vFace);
  outColor = vec4((vColor.rgb * glow + vec3(core * vFace * 0.7)) * k, 1.0);
}`;

/**
 * Grafika na froncie elementu (ekran LED, telewizor, ścianka) w układzie sceny: `corners` — lewy dół, prawy dół,
 * prawy góra, lewy góra (patrząc na front); `width`/`height` — wymiary frontu do przycięcia obrazu.
 */
export interface ScenePicture {
  url: string; corners: [Vec3, Vec3, Vec3, Vec3]; width: number; height: number;
  /** Obraz powtarzany (nawierzchnia parkietu, u407): ile razy wzdłuż szerokości i wysokości; brak — jeden obraz przycięty do frontu. */
  repeat?: [number, number];
  /** Zaznaczony element, którego wierzch zakrywa obraz (parkiet z nawierzchnią) — obraz w złotym odcieniu jak zaznaczone bryły. */
  selected?: boolean;
  /** Wideo na ekranie (u422, adres MP4) — gra w pętli bez dźwięku; do wczytania pierwszych klatek widać obraz `url` (klatkę). */
  video?: string | null;
  /** Mnożnik koloru (jasność ekranu, `screenGain`): 1 — pełna. */
  gain?: number;
  /**
   * Wspólny obraz na kilka ekranów (u461): część obrazu na tym froncie (od lewej, od dołu, do prawej, do góry — 0–1) z obrazu
   * przyciętego do proporcji całości `canvas` (szerokość, wysokość).
   */
  span?: { part: [number, number, number, number]; canvas: [number, number] } | null;
}

/** Wideo na ekranach: element `<video>`, tekstura (bez mipmap — zmienia się co klatkę) i nowa klatka do wysłania. */
interface VideoTexture {
  element: HTMLVideoElement;
  texture: WebGLTexture | null;
  width: number;
  height: number;
  /** Nowa klatka od ostatniego rysowania; `uploaded` — tekstura ma już klatkę. */
  dirty: boolean;
  uploaded: boolean;
  /** Zatrzymanie pętli klatek (przy usunięciu wideo ze sceny). */
  stop: () => void;
}

/** Wycinek obrazu wypełniający front (jak „cover”): przesunięcie i skala UV. */
export function coverCrop(imageWidth: number, imageHeight: number, width: number, height: number): [number, number, number, number] {
  if (!(imageWidth > 0 && imageHeight > 0 && width > 0 && height > 0)) return [0, 0, 1, 1];
  const image = imageWidth / imageHeight;
  const screen = width / height;
  if (image > screen) {
    const s = screen / image;
    return [(1 - s) / 2, 0, s, 1];
  }
  const t = image / screen;
  return [0, (1 - t) / 2, 1, t];
}

/**
 * Wspólny obraz na kilka ekranów (u461): obraz przycięty do proporcji całości (`coverCrop`), z niego część ekranu (tekstura
 * odwrócona przy wczytaniu — v od dołu obrazu, jak `part`).
 */
export function spanCrop(
  imageWidth: number, imageHeight: number, span: { part: [number, number, number, number]; canvas: [number, number] },
): [number, number, number, number] {
  const [u, v, du, dv] = coverCrop(imageWidth, imageHeight, span.canvas[0], span.canvas[1]);
  const [a0, b0, a1, b1] = span.part;
  return [u + a0 * du, v + b0 * dv, (a1 - a0) * du, (b1 - b0) * dv];
}

/** Sześcian jednostkowy (−0,5…0,5): pozycja + normalna, 36 wierzchołków. */
function unitBox(): Float32Array {
  const faces: [Vec3, Vec3, Vec3][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]],
  ];
  const out: number[] = [];
  for (const [n, u, w] of faces) {
    const corner = (a: number, b: number): Vec3 => [
      n[0] * 0.5 + u[0] * a + w[0] * b, n[1] * 0.5 + u[1] * a + w[1] * b, n[2] * 0.5 + u[2] * a + w[2] * b,
    ];
    const q = [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)];
    for (const k of [0, 1, 2, 0, 2, 3]) out.push(...q[k], ...n);
  }
  return new Float32Array(out);
}

/** Walec jednostkowy (średnica 1, wysokość 1, oś pionowa): pozycja + normalna. */
function unitCylinder(segments = 28): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const p0: Vec3 = [Math.cos(a0) * 0.5, 0, Math.sin(a0) * 0.5];
    const p1: Vec3 = [Math.cos(a1) * 0.5, 0, Math.sin(a1) * 0.5];
    const n0: Vec3 = [Math.cos(a0), 0, Math.sin(a0)];
    const n1: Vec3 = [Math.cos(a1), 0, Math.sin(a1)];
    const v = (p: Vec3, y: number): Vec3 => [p[0], y, p[2]];
    out.push(...v(p0, -0.5), ...n0, ...v(p1, -0.5), ...n1, ...v(p1, 0.5), ...n1);
    out.push(...v(p0, -0.5), ...n0, ...v(p1, 0.5), ...n1, ...v(p0, 0.5), ...n0);
    out.push(0, 0.5, 0, 0, 1, 0, ...v(p0, 0.5), 0, 1, 0, ...v(p1, 0.5), 0, 1, 0);
    out.push(0, -0.5, 0, 0, -1, 0, ...v(p1, -0.5), 0, -1, 0, ...v(p0, -0.5), 0, -1, 0);
  }
  return new Float32Array(out);
}

interface Batch { vao: WebGLVertexArrayObject; instances: WebGLBuffer; count: number; vertices: number }
/** Siatka kompozycji (jedna część jednego materiału) z instancjami; `clear` — rysowana w przebiegu przezroczystym. */
interface MeshBatch extends Batch { mesh: WebGLBuffer; clear: boolean }

/** Trójkąty siatki (część kompozycji, bryła Meyer Sound) w układzie bryły GL (przód, góra, prawo — jak `solidMatrix`): pozycja + normalna. */
function meshData(part: SolidMesh): Float32Array {
  const n = part.positions.length / 3;
  const out = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const p = i * 3;
    out.set([
      part.positions[p], part.positions[p + 2], -part.positions[p + 1], part.normals[p], part.normals[p + 2], -part.normals[p + 1],
    ], i * 6);
  }
  return out;
}
type BatchKey = 'box' | 'cylinder' | 'boxClear' | 'cylinderClear';
interface Static { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; vertices: number }

/**
 * Strefa podłogi (u411, obszar „Podłoga” w trybie „Sala”): obrys wypukły (prostokąt albo owal) w układzie rzutu, obraz wzoru
 * albo próbki ze zdjęcia z okresem [m] (`upright` — próbka prosto patrząc z góry, jak podłoga sali), do wczytania obrazu — kolor.
 */
export interface FloorZone { ring: [number, number][]; image: TexImageSource | null; period: [number, number]; upright: boolean; color: string }
/** Strefy podłogi 3 mm nad podłogą sali (bez migotania z nią). */
const FLOOR_ZONE_Z = 0.003;

/**
 * Mapa predykcji (u451, `splPrediction`): obraz RGBA `width` × `height` (wiersz 0 przy `corners[0]`–`corners[1]`), prostokąt
 * w układzie GL (lewy dół, prawy dół, prawy góra, lewy góra), krycie warstwy.
 */
export interface SceneHeat { pixels: Uint8ClampedArray; width: number; height: number; corners: [Vec3, Vec3, Vec3, Vec3]; opacity: number }

/** Bryła do rysowania; `glow` — świecące szkło urządzenia w trybie świateł (sam kolor, bez cieniowania). */
export interface RenderSolid { solid: SceneSolid; selected: boolean; glow?: boolean }

/** Pierścienie snopa: (cos θ, t, sin θ) dla t = 0 (soczewka) i t = 1 (koniec), trójkąty boku stożka. */
function beamRing(segments = 36): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const p = (a: number, t: number) => [Math.cos(a), t, Math.sin(a)];
    out.push(...p(a0, 0), ...p(a1, 0), ...p(a1, 1), ...p(a0, 0), ...p(a1, 1), ...p(a0, 1));
  }
  return new Float32Array(out);
}

interface LightBatch { vao: WebGLVertexArrayObject; instances: WebGLBuffer; count: number; vertices: number }

const SELECT = hex('#d3bb73');

export class SceneRenderer {
  private gl: WebGL2RenderingContext;
  private lit: WebGLProgram;
  private flat: WebGLProgram;
  private batches: Record<BatchKey, Batch>;
  /** Siatki kompozycji według klucza (`SceneSolid.mesh.key` + przezroczystość) — usuwane, gdy znikną ze sceny. */
  private meshes = new Map<string, MeshBatch>();
  private statics: { walls: Static; partitions: Static; floor: Static; floorOther: Static };
  private zones: { mesh: Static; texture: WebGLTexture | null; period: [number, number]; color: [number, number, number, number] }[] = [];
  private lines: { color: [number, number, number, number]; data: Static; partition: boolean }[] = [];
  /** Linie pomocnicze edytora (oś, przejścia, pokrycie głośników) — rysowane na końcu, półprzezroczyste. */
  private overlay: { color: [number, number, number, number]; data: Static }[] = [];
  private uLitViewProj: WebGLUniformLocation | null;
  private uLight: WebGLUniformLocation | null;
  private uEye: WebGLUniformLocation | null;
  private uLineViewProj: WebGLUniformLocation | null;
  private uLineColor: WebGLUniformLocation | null;
  /** Grafiki na ekranach: program z teksturą, tekstury według adresu (wczytywane raz), prostokąty do rysowania. */
  private tex: WebGLProgram;
  private uTexViewProj: WebGLUniformLocation | null;
  private uTexCrop: WebGLUniformLocation | null;
  private uTexTint: WebGLUniformLocation | null;
  private heatProgram: WebGLProgram;
  private uHeatViewProj: WebGLUniformLocation | null;
  private uHeatAlpha: WebGLUniformLocation | null;
  private heat: { data: Static; texture: WebGLTexture | null; opacity: number } | null = null;
  private textures = new Map<string, { texture: WebGLTexture | null; width: number; height: number }>();
  private pictures: {
    url: string; width: number; height: number; repeat: [number, number] | null; selected: boolean; video: string | null; gain: number; data: Static;
    span: ScenePicture['span'];
  }[] = [];
  private videos = new Map<string, VideoTexture>();
  /** Wczytana tekstura — widok do narysowania od nowa. */
  onTexture: (() => void) | null = null;
  /** Podłoga sali ze wzorem (u399): program, tekstura i okres [m]; `null` — podłoga jasna. */
  private floorProgram: WebGLProgram;
  private uFloorViewProj: WebGLUniformLocation | null;
  private uFloorPeriod: WebGLUniformLocation | null;
  private uFloorLight: WebGLUniformLocation | null;
  private floorTexture: { texture: WebGLTexture; period: [number, number] } | null = null;
  showWalls = true;
  /** Podział sali (u490): przezroczyste ściany przesuwne między częściami sali i ich linie na podłodze. */
  showPartitions = true;
  /** Tryb świateł (u413): światło sali i dym 0–1; `null` — zwykły widok. */
  private lighting: { ambient: number; haze: number } | null = null;
  /** Dane świateł (tekstura RGBA32F, 3 × liczba świateł) na jednostce 1, liczba świateł na powierzchniach. */
  private lightTexture: WebGLTexture;
  private lightCount = 0;
  /** Gobo (u423): tekstura tarcz, tarcze według klucza (warstwa, część przepuszczająca światło, gotowa) i ostatnie światła. */
  private goboTexture: WebGLTexture;
  private gobos = new Map<string, { layer: number; open: number; ready: boolean }>();
  private lastLights: { lights: SceneLight[]; lighting: Pick<SceneLighting, 'ambient' | 'haze'>; goboUrl: (path: string) => string | null } | null = null;
  private beamProgram: WebGLProgram;
  private haloProgram: WebGLProgram;
  private beams: LightBatch;
  private halos: LightBatch;
  /** Środek sali (GL) — ściany w trybie świateł oświetlone od środka. */
  private center: Vec3 = [0, 1.5, 0];
  private u: Record<string, WebGLUniformLocation | null> = {};

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('Przeglądarka nie obsługuje WebGL2 — edytor 3D nie zadziała.');
    this.gl = gl;
    this.lit = this.program(LIT_VS, LIT_FS);
    this.flat = this.program(LINE_VS, LINE_FS);
    this.uLitViewProj = gl.getUniformLocation(this.lit, 'uViewProj');
    this.uLight = gl.getUniformLocation(this.lit, 'uLight');
    this.uEye = gl.getUniformLocation(this.lit, 'uEye');
    this.uLineViewProj = gl.getUniformLocation(this.flat, 'uViewProj');
    this.uLineColor = gl.getUniformLocation(this.flat, 'uColor');
    this.tex = this.program(TEX_VS, TEX_FS);
    this.uTexViewProj = gl.getUniformLocation(this.tex, 'uViewProj');
    this.uTexCrop = gl.getUniformLocation(this.tex, 'uCrop');
    this.uTexTint = gl.getUniformLocation(this.tex, 'uTint');
    this.heatProgram = this.program(TEX_VS, HEAT_FS);
    this.uHeatViewProj = gl.getUniformLocation(this.heatProgram, 'uViewProj');
    this.uHeatAlpha = gl.getUniformLocation(this.heatProgram, 'uAlpha');
    this.floorProgram = this.program(FLOOR_VS, FLOOR_FS);
    this.uFloorViewProj = gl.getUniformLocation(this.floorProgram, 'uViewProj');
    this.uFloorPeriod = gl.getUniformLocation(this.floorProgram, 'uPeriod');
    this.uFloorLight = gl.getUniformLocation(this.floorProgram, 'uLight');
    const box = unitBox();
    const cylinder = unitCylinder();
    this.batches = {
      box: this.batch(box), cylinder: this.batch(cylinder), boxClear: this.batch(box), cylinderClear: this.batch(cylinder),
    };
    this.statics = { walls: this.staticMesh(), partitions: this.staticMesh(), floor: this.staticMesh(), floorOther: this.staticMesh() };
    // Tryb świateł (u413): wspólne uniformy świateł w programie brył i podłogi, snopy i poświaty.
    for (const [prefix, program] of [['lit', this.lit], ['floor', this.floorProgram]] as const) {
      for (const name of ['uLightMode', 'uAmbient', 'uLights', 'uLightCount']) this.u[`${prefix}.${name}`] = gl.getUniformLocation(program, name);
      gl.useProgram(program);
      gl.uniform1i(this.u[`${prefix}.uLights`], 1);
    }
    gl.useProgram(this.floorProgram);
    gl.uniform1i(gl.getUniformLocation(this.floorProgram, 'uTex'), 0);
    this.u['lit.uWall'] = gl.getUniformLocation(this.lit, 'uWall');
    this.u['lit.uCenter'] = gl.getUniformLocation(this.lit, 'uCenter');
    this.beamProgram = this.program(BEAM_VS, BEAM_FS);
    for (const name of ['uViewProj', 'uEye', 'uHaze']) this.u[`beam.${name}`] = gl.getUniformLocation(this.beamProgram, name);
    this.haloProgram = this.program(HALO_VS, HALO_FS);
    for (const name of ['uViewProj', 'uRight', 'uUp', 'uEye', 'uPixel']) this.u[`halo.${name}`] = gl.getUniformLocation(this.haloProgram, name);
    gl.useProgram(null);
    this.lightTexture = gl.createTexture()!;
    this.writeLights(new Float32Array(LIGHT_TEXELS * 4), 1);
    // Gobo (u423): warstwy tarcz (biała — przepuszcza światło) na jednostce 2.
    this.goboTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.goboTexture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, GOBO_PX, GOBO_PX, GOBO_LAYERS);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    for (const program of [this.lit, this.floorProgram]) {
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'uGobos'), 2);
    }
    gl.useProgram(null);
    this.beams = this.lightBatch(beamRing(), 3, [4, 4, 4, 4]);
    this.halos = this.lightBatch(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), 2, [4, 4, 4]);
  }

  /** Siatka świateł (snop albo poświata): wierzchołki na lokacji 0, instancje (vec4) od lokacji 2. */
  private lightBatch(mesh: Float32Array, size: number, instance: number[]): LightBatch {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vertices = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, size, gl.FLOAT, false, size * 4, 0);
    const instances = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    const stride = instance.reduce((sum, n) => sum + n, 0) * 4;
    let offset = 0;
    instance.forEach((n, i) => {
      gl.enableVertexAttribArray(2 + i);
      gl.vertexAttribPointer(2 + i, n, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(2 + i, 1);
      offset += n * 4;
    });
    gl.bindVertexArray(null);
    return { vao, instances, count: 0, vertices: mesh.length / size };
  }

  private writeLights(data: Float32Array, rows: number) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.lightTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, LIGHT_TEXELS, rows, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * Tryb świateł (u413): światła urządzeń (`sceneLights`) i ustawienia sceny (światło sali, dym 0–100); `null` — zwykły widok.
   * Urządzenia o jasności 0 nie świecą. Światło na powierzchniach — najwyżej `MAX_LIGHTS` pierwszych urządzeń.
   */
  setLights(
    lights: SceneLight[] | null, lighting: Pick<SceneLighting, 'ambient' | 'haze'>, goboUrl: (path: string) => string | null = () => null,
  ) {
    const gl = this.gl;
    this.lastLights = lights ? { lights, lighting, goboUrl } : null;
    // Tarcze gobo, których żadne światło już nie używa — warstwy wolne dla nowych.
    const used = new Set((lights ?? []).map((l) => l.gobo?.key).filter(Boolean));
    for (const key of Array.from(this.gobos.keys())) if (!used.has(key)) this.gobos.delete(key);
    if (!lights) {
      this.lighting = null;
      this.lightCount = 0;
      this.beams.count = 0;
      this.halos.count = 0;
      return;
    }
    this.lighting = { ambient: Math.min(1, Math.max(0, lighting.ambient / 100)), haze: Math.min(1, Math.max(0, lighting.haze / 100)) };
    const lit = lights.filter((l) => l.level > 0 || l.cellLooks?.some((cell) => cell.level > 0));
    const surface = lit.slice(0, MAX_LIGHTS);
    const data = new Float32Array(Math.max(1, surface.length) * LIGHT_TEXELS * 4);
    const beams: number[] = [];
    const halos: number[] = [];
    lit.forEach((l, i) => {
      const o = toGl(l.origin[0], l.origin[1], l.origin[2]);
      const d = normalize(toGl(l.dir[0], l.dir[1], l.dir[2]));
      const half = Math.min(1.45, (l.beam / 2) * (Math.PI / 180));
      const [r, g, b] = lightRgb(l.color);
      // Gobo (u423): warstwa tarczy (negatyw — ujemna), osie tarczy w układzie GL, tangens połowy kąta (brzeg tarczy).
      const gobo = l.gobo ? this.goboLayer(l.gobo.key, goboUrl) : null;
      const transmit = gobo && l.gobo ? (l.gobo.invert ? 1 - gobo.open : gobo.open) : 1;
      if (i < MAX_LIGHTS) {
        // Krawędź miękka: pełne światło do 0,55 połowy kąta, zero za 1,15 połowy kąta; natężenie rośnie, gdy kąt węższy.
        const outer = Math.min(1.5, half * 1.15);
        const power = (l.level * 0.35) / Math.max(1 - Math.cos(half), 0.004);
        const gu = l.gobo ? toGl(l.gobo.u[0], l.gobo.u[1], l.gobo.u[2]) : [0, 0, 0];
        const gv = l.gobo ? toGl(l.gobo.v[0], l.gobo.v[1], l.gobo.v[2]) : [0, 0, 0];
        const layer = gobo && l.gobo ? (l.gobo.invert ? -gobo.layer - 2 : gobo.layer) : -1;
        data.set([
          o[0], o[1], o[2], Math.cos(outer), d[0], d[1], d[2], Math.cos(half * 0.55), r, g, b, power,
          gu[0], gu[1], gu[2], layer, gv[0], gv[1], gv[2], Math.tan(half),
        ], i * LIGHT_TEXELS * 4);
      }
      const length = l.length * BEAM_EXTEND;
      // Snop w dymie z gobo — ciemniejszy o część tarczy, która zatrzymuje światło.
      const strength = l.level * Math.min(2, Math.max(0.35, 15 / l.beam)) * 0.45 * transmit;
      beams.push(o[0], o[1], o[2], l.aperture, d[0], d[1], d[2], l.aperture + length * Math.tan(half), r, g, b, strength, length, 0, 0, 0);
      // Poświaty zwrócone w kierunku świecenia (u453: odblask w kuli lustrzanej — do głowy, `cellDir`).
      const hd = l.cellDir ? normalize(toGl(l.cellDir[0], l.cellDir[1], l.cellDir[2])) : d;
      l.cells.forEach((cell, j) => {
        const c = toGl(cell[0], cell[1], cell[2]);
        // na żywo (Mavinci LIVE): każda komórka swoją barwą i jasnością
        const own = l.cellLooks?.[j];
        const [cr, cg, cb] = own ? lightRgb(own.color) : [r, g, b];
        halos.push(c[0], c[1], c[2], Math.max(0.02, l.cellRadius * 3.2), cr, cg, cb, (own ? own.level : l.level) * 0.9, hd[0], hd[1], hd[2], 0);
      });
    });
    this.writeLights(data, Math.max(1, surface.length));
    this.lightCount = surface.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.beams.instances);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(beams), gl.DYNAMIC_DRAW);
    this.beams.count = beams.length / 16;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.halos.instances);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(halos), gl.DYNAMIC_DRAW);
    this.halos.count = halos.length / 12;
  }

  /**
   * Warstwa tarczy gobo (u423): wzór rysowany od razu, własny obraz — po wczytaniu (do tego czasu tarcza przepuszcza całe światło),
   * potem światła liczone od nowa i widok rysowany od nowa (`onTexture`). Więcej różnych tarcz niż warstw — bez gobo.
   */
  private goboLayer(key: string, goboUrl: (path: string) => string | null): { layer: number; open: number } | null {
    const known = this.gobos.get(key);
    if (known) return known;
    const taken = new Set(Array.from(this.gobos.values(), (g) => g.layer));
    const layer = Array.from({ length: GOBO_LAYERS }, (_, k) => k).find((k) => !taken.has(k));
    if (layer === undefined) return null;
    const pattern = goboPattern(key);
    const file = goboFile(key);
    const url = file ? goboUrl(file) : null;
    if (!pattern && !url) return null;
    const entry = { layer, open: 1, ready: false };
    this.gobos.set(key, entry);
    const canvas = document.createElement('canvas');
    canvas.width = GOBO_PX;
    canvas.height = GOBO_PX;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return entry;
    const upload = () => {
      const image = ctx.getImageData(0, 0, GOBO_PX, GOBO_PX);
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.goboTexture);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, entry.layer, GOBO_PX, GOBO_PX, 1, gl.RGBA, gl.UNSIGNED_BYTE, image.data);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      entry.open = goboOpen(image.data, GOBO_PX);
    };
    // Do wczytania obrazu — tarcza przepuszcza całe światło.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, GOBO_PX, GOBO_PX);
    upload();
    entry.open = 1;
    if (pattern) {
      drawGoboShapes(ctx, pattern.shapes, GOBO_PX);
      upload();
      entry.ready = true;
      return entry;
    }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (this.gobos.get(key) !== entry) return;
      try {
        drawGoboImage(ctx, image, GOBO_PX);
        upload();
      } catch {
        // Obraz bez zgody na odczyt (CORS) — tarcza zostaje otwarta.
        return;
      }
      entry.ready = true;
      const last = this.lastLights;
      if (last) this.setLights(last.lights, last.lighting, last.goboUrl);
      this.onTexture?.();
    };
    image.src = url!;
    return entry;
  }

  /** Uniformy świateł w programie brył albo podłogi (`prefix` — `lit` / `floor`). */
  private lightUniforms(prefix: 'lit' | 'floor') {
    const gl = this.gl;
    gl.uniform1i(this.u[`${prefix}.uLightMode`], this.lighting ? 1 : 0);
    gl.uniform1f(this.u[`${prefix}.uAmbient`], this.lighting?.ambient ?? 1);
    gl.uniform1i(this.u[`${prefix}.uLightCount`], this.lighting ? this.lightCount : 0);
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Błąd shadera');
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Błąd programu');
    return program;
  }

  private batch(mesh: Float32Array): Batch {
    return this.batchWith(mesh).batch;
  }

  private batchWith(mesh: Float32Array): { batch: Batch; buffer: WebGLBuffer } {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vertices = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const instances = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(2 + i);
      gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 80, i * 16);
      gl.vertexAttribDivisor(2 + i, 1);
    }
    gl.bindVertexArray(null);
    return { batch: { vao, instances, count: 0, vertices: mesh.length / 6 }, buffer: vertices };
  }

  private staticMesh(stride = 24): Static {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    if (stride === 24) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    }
    gl.bindVertexArray(null);
    return { vao, buffer, vertices: 0 };
  }

  private upload(target: Static, data: Float32Array, stride: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    target.vertices = data.length / (stride / 4);
  }

  setVenue(meshes: VenueMeshes) {
    if (meshes.bounds) {
      const [x0, y0, x1, y1] = meshes.bounds;
      this.center = toGl((x0 + x1) / 2, (y0 + y1) / 2, 1.5);
    }
    this.upload(this.statics.walls, meshes.walls, 24);
    this.upload(this.statics.partitions, meshes.partitions, 24);
    this.upload(this.statics.floor, meshes.floor, 24);
    this.upload(this.statics.floorOther, meshes.floorOther, 24);
    const gl = this.gl;
    for (const line of this.lines) {
      gl.deleteBuffer(line.data.buffer);
      gl.deleteVertexArray(line.data.vao);
    }
    this.lines = meshes.lines.filter((l) => l.data.length).map((l) => {
      const mesh = this.staticMesh(12);
      this.upload(mesh, l.data, 12);
      return { color: l.color, data: mesh, partition: !!l.partition };
    });
  }

  setOverlay(groups: { color: string; alpha?: number; data: Float32Array }[]) {
    const gl = this.gl;
    for (const line of this.overlay) {
      gl.deleteBuffer(line.data.buffer);
      gl.deleteVertexArray(line.data.vao);
    }
    this.overlay = groups.filter((g) => g.data.length).map((g) => {
      const mesh = this.staticMesh(12);
      this.upload(mesh, g.data, 12);
      return { color: hex(g.color, g.alpha ?? 1), data: mesh };
    });
  }

  /**
   * Wzór podłogi sali (obraz powtarzany co `period` m — jedna liczba albo [x, y]; `upright` — zdjęcie prosto patrząc z góry, u407);
   * `null` — podłoga jasna, bez wzoru.
   */
  setFloor(pattern: { image: TexImageSource; period: number | [number, number]; upright?: boolean } | null) {
    const gl = this.gl;
    if (this.floorTexture) gl.deleteTexture(this.floorTexture.texture);
    this.floorTexture = null;
    if (!pattern) return;
    const texture = gl.createTexture();
    if (!texture) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pattern.image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    // Ostrość wzoru pod małym kątem (widok 3D na salę), gdy karta graficzna to obsługuje.
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    gl.bindTexture(gl.TEXTURE_2D, null);
    const [px, py] = typeof pattern.period === 'number' ? [pattern.period, pattern.period] : pattern.period;
    this.floorTexture = { texture, period: [px, pattern.upright ? -py : py] };
  }

  /** Strefy podłogi (u411): siatki z obrysów (wachlarz trójkątów — obrysy wypukłe) i tekstury wzorów albo próbek. */
  setFloorZones(zones: FloorZone[]) {
    const gl = this.gl;
    for (const zone of this.zones) {
      gl.deleteBuffer(zone.mesh.buffer);
      gl.deleteVertexArray(zone.mesh.vao);
      if (zone.texture) gl.deleteTexture(zone.texture);
    }
    this.zones = zones.filter((z) => z.ring.length >= 3).map((zone) => {
      const data: number[] = [];
      const [ox, oy] = zone.ring[0];
      for (let k = 1; k + 1 < zone.ring.length; k++) {
        for (const [x, y] of [[ox, oy], zone.ring[k], zone.ring[k + 1]]) data.push(...toGl(x, y, FLOOR_ZONE_Z), 0, 1, 0);
      }
      const mesh = this.staticMesh();
      this.upload(mesh, new Float32Array(data), 24);
      let texture: WebGLTexture | null = null;
      if (zone.image) {
        texture = gl.createTexture();
        if (texture) {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, zone.image);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
          const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
          if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
          gl.bindTexture(gl.TEXTURE_2D, null);
        }
      }
      const period: [number, number] = [zone.period[0], zone.upright ? -zone.period[1] : zone.period[1]];
      return { mesh, texture, period, color: hex(zone.color) };
    });
  }

  /** Mapa predykcji ciśnienia (u451); `null` — bez mapy. */
  setHeat(heat: SceneHeat | null) {
    const gl = this.gl;
    if (this.heat) {
      if (this.heat.texture) gl.deleteTexture(this.heat.texture);
      gl.deleteBuffer(this.heat.data.buffer);
      gl.deleteVertexArray(this.heat.data.vao);
      this.heat = null;
    }
    if (!heat || heat.width < 1 || heat.height < 1) return;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const [a, b, c, d] = heat.corners;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      ...a, 0, 0, ...b, 1, 0, ...c, 1, 1,
      ...a, 0, 0, ...c, 1, 1, ...d, 0, 1,
    ]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    const texture = gl.createTexture();
    if (texture) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, heat.width, heat.height, 0, gl.RGBA, gl.UNSIGNED_BYTE,
        new Uint8Array(heat.pixels.buffer, heat.pixels.byteOffset, heat.pixels.length));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    this.heat = { data: { vao, buffer, vertices: 6 }, texture, opacity: heat.opacity };
  }

  /** Mapa predykcji — półprzezroczysta, bez zapisu głębi (w przebiegu przezroczystym). */
  private drawHeat(viewProj: Mat4) {
    if (!this.heat?.texture) return;
    const gl = this.gl;
    gl.useProgram(this.heatProgram);
    gl.uniformMatrix4fv(this.uHeatViewProj, false, viewProj);
    gl.uniform1f(this.uHeatAlpha, this.heat.opacity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heat.texture);
    gl.bindVertexArray(this.heat.data.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.heat.data.vertices);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.useProgram(this.lit);
  }

  /** Grafiki na frontach elementów; tekstury wczytywane w tle (po wczytaniu — `onTexture`). */
  setPictures(pictures: ScenePicture[]) {
    const gl = this.gl;
    for (const picture of this.pictures) {
      gl.deleteBuffer(picture.data.buffer);
      gl.deleteVertexArray(picture.data.vao);
    }
    this.pictures = pictures.map((p) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const [a, b, c, d] = p.corners;
      // Dwa trójkąty: lewy dół, prawy dół, prawy góra / lewy dół, prawy góra, lewy góra (v od dołu obrazu).
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        ...a, 0, 0, ...b, 1, 0, ...c, 1, 1,
        ...a, 0, 0, ...c, 1, 1, ...d, 0, 1,
      ]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
      gl.bindVertexArray(null);
      this.loadTexture(p.url);
      if (p.video) this.loadVideo(p.video);
      const gain = Number.isFinite(p.gain) ? Math.min(1, Math.max(0, p.gain!)) : 1;
      return {
        url: p.url, width: p.width, height: p.height, repeat: p.repeat ?? null, selected: p.selected === true, video: p.video ?? null, gain,
        span: p.span ?? null,
        data: { vao, buffer, vertices: 6 },
      };
    });
    // Tekstury grafik i wideo, których już nie ma w scenie — zwolnione (wideo zatrzymane).
    const used = new Set(pictures.map((p) => p.url));
    for (const [url, entry] of this.textures) {
      if (used.has(url)) continue;
      if (entry.texture) gl.deleteTexture(entry.texture);
      this.textures.delete(url);
    }
    const playing = new Set(pictures.map((p) => p.video).filter(Boolean));
    for (const [url, entry] of this.videos) {
      if (playing.has(url)) continue;
      this.dropVideo(entry);
      this.videos.delete(url);
    }
  }

  /**
   * Wideo na ekranie (u422): `<video>` bez dźwięku w pętli; po wczytaniu pierwszej klatki tekstura, potem każda nowa klatka
   * (`requestVideoFrameCallback`, bez niego — co klatkę ekranu) oznaczona do wysłania i widok rysowany od nowa (`onTexture`).
   */
  private loadVideo(url: string) {
    if (this.videos.has(url)) return;
    const element = document.createElement('video');
    element.crossOrigin = 'anonymous';
    element.muted = true;
    element.loop = true;
    element.playsInline = true;
    element.preload = 'auto';
    let alive = true;
    let frame: number | null = null;
    const entry: VideoTexture = {
      element, texture: null, width: 0, height: 0, dirty: false, uploaded: false,
      stop: () => {
        alive = false;
        if (frame !== null) cancelAnimationFrame(frame);
      },
    };
    this.videos.set(url, entry);
    type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (callback: () => void) => number };
    const video = element as FrameVideo;
    const next = () => {
      if (!alive) return;
      entry.dirty = true;
      this.onTexture?.();
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(next);
      else frame = requestAnimationFrame(next);
    };
    element.onloadeddata = () => {
      if (!alive || this.videos.get(url) !== entry || entry.texture) return;
      const gl = this.gl;
      const texture = gl.createTexture();
      if (!texture) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      entry.texture = texture;
      entry.width = element.videoWidth;
      entry.height = element.videoHeight;
      next();
    };
    element.src = url;
    void element.play().catch(() => undefined);
  }

  private dropVideo(entry: VideoTexture) {
    entry.stop();
    entry.element.pause();
    entry.element.removeAttribute('src');
    entry.element.load();
    if (entry.texture) this.gl.deleteTexture(entry.texture);
  }

  /** Tekstura wideo z nową klatką; `null` — wideo jeszcze bez klatki albo niedostępne w WebGL (CORS). */
  private videoFrame(url: string | null): VideoTexture | null {
    const entry = url ? this.videos.get(url) : undefined;
    if (!entry?.texture || entry.element.readyState < 2) return entry?.texture && entry.uploaded ? entry : null;
    if (entry.dirty) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, entry.element);
        entry.width = entry.element.videoWidth;
        entry.height = entry.element.videoHeight;
      } catch {
        // Wideo bez zgody na użycie w WebGL — zostaje klatka z grafiki.
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        this.dropVideo(entry);
        entry.texture = null;
        return null;
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      entry.dirty = false;
      entry.uploaded = true;
    }
    return entry.uploaded ? entry : null;
  }

  private loadTexture(url: string) {
    if (this.textures.has(url)) return;
    const entry = { texture: null as WebGLTexture | null, width: 0, height: 0 };
    this.textures.set(url, entry);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (this.textures.get(url) !== entry) return;
      const gl = this.gl;
      const texture = gl.createTexture();
      if (!texture) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      } catch {
        // Obraz bez zgody na użycie w WebGL (CORS) — front bez grafiki.
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.deleteTexture(texture);
        return;
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      entry.texture = texture;
      entry.width = image.naturalWidth;
      entry.height = image.naturalHeight;
      this.onTexture?.();
    };
    image.src = url;
  }

  setSolids(solids: RenderSolid[]) {
    const groups: Record<BatchKey, number[]> = { box: [], cylinder: [], boxClear: [], cylinderClear: [] };
    const meshGroups = new Map<string, { part: SolidMesh; clear: boolean; data: number[] }>();
    for (const { solid, selected, glow } of solids) {
      let color = hex(solid.color, solid.opacity);
      if (selected) color = [color[0] * 0.45 + SELECT[0] * 0.55, color[1] * 0.45 + SELECT[1] * 0.55, color[2] * 0.45 + SELECT[2] * 0.55, color[3]];
      // Świecące szkło (tryb świateł): alfa 2 — w shaderze sam kolor, rysowane z bryłami nieprzezroczystymi.
      if (glow) color = [color[0], color[1], color[2], 2];
      if (solid.mesh) {
        // Siatka w swoim układzie: przesunięcie, obrót i pochylenie (skrzynie Meyer Sound); skala tylko z `mesh.scale` (u559 —
        // wzrost bawiących się gości).
        const clear = color[3] < 1;
        const key = `${solid.mesh.key}${clear ? ':clear' : ''}`;
        const group = meshGroups.get(key) ?? { part: solid.mesh.part, clear, data: [] };
        const k = solid.mesh.scale ?? 1;
        group.data.push(...solidMatrix({ ...solid, center: solid.mesh.origin, size: [k, k, k] }), ...color);
        meshGroups.set(key, group);
        continue;
      }
      const key = `${solid.shape === 'cylinder' ? 'cylinder' : 'box'}${color[3] < 1 ? 'Clear' : ''}` as BatchKey;
      groups[key].push(...solidMatrix(solid), ...color);
    }
    const gl = this.gl;
    for (const key of Object.keys(groups) as BatchKey[]) {
      const batch = this.batches[key];
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.instances);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(groups[key]), gl.DYNAMIC_DRAW);
      batch.count = groups[key].length / 20;
    }
    for (const [key, batch] of this.meshes) {
      if (meshGroups.has(key)) continue;
      gl.deleteBuffer(batch.mesh);
      gl.deleteBuffer(batch.instances);
      gl.deleteVertexArray(batch.vao);
      this.meshes.delete(key);
    }
    for (const [key, group] of meshGroups) {
      let batch = this.meshes.get(key);
      if (!batch) {
        const made = this.batchWith(meshData(group.part));
        batch = { ...made.batch, mesh: made.buffer, clear: group.clear };
        this.meshes.set(key, batch);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.instances);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(group.data), gl.DYNAMIC_DRAW);
      batch.count = group.data.length / 20;
    }
  }

  /** Grafiki na frontach — nieprzezroczyste, tuż przed frontem (przesunięcie głębi, by nie migotały). */
  private drawPictures(viewProj: Mat4) {
    const ready = this.pictures.filter((p) => this.textures.get(p.url)?.texture || this.videos.get(p.video ?? '')?.texture);
    if (!ready.length) return;
    const gl = this.gl;
    gl.useProgram(this.tex);
    gl.uniformMatrix4fv(this.uTexViewProj, false, viewProj);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -2);
    for (const picture of ready) {
      // Wideo (u422) — bieżąca klatka; do wczytania — grafika (klatka z wideo).
      const video = this.videoFrame(picture.video);
      const texture = video ?? this.textures.get(picture.url);
      if (!texture?.texture) continue;
      const crop = picture.repeat ? [0, 0, picture.repeat[0], picture.repeat[1]]
        : picture.span ? spanCrop(texture.width, texture.height, picture.span) : coverCrop(texture.width, texture.height, picture.width, picture.height);
      gl.uniform4f(this.uTexCrop, crop[0], crop[1], crop[2], crop[3]);
      // Tryb świateł: nawierzchnia (obraz powtarzany) przygaszona jak sala; ekrany świecą jak zawsze — z jasnością ekranu (u422).
      if (picture.selected) gl.uniform4f(this.uTexTint, SELECT[0], SELECT[1], SELECT[2], 0.55);
      else if (this.lighting && picture.repeat) gl.uniform4f(this.uTexTint, 0.02, 0.02, 0.03, 0.85 - 0.6 * this.lighting.ambient);
      else gl.uniform4f(this.uTexTint, 0, 0, 0, 1 - picture.gain);
      gl.bindTexture(gl.TEXTURE_2D, texture.texture);
      // Nawierzchnia parkietu — obraz powtarzany; grafiki na frontach — bez zawijania (brzegi bez przebarwień).
      const wrap = picture.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.bindVertexArray(picture.data.vao);
      gl.drawArrays(gl.TRIANGLES, 0, picture.data.vertices);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private drawMeshes(clear: boolean) {
    const gl = this.gl;
    for (const batch of this.meshes.values()) {
      if (batch.clear !== clear || !batch.count) continue;
      gl.bindVertexArray(batch.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, batch.vertices, batch.count);
    }
  }

  private drawStatic(mesh: Static, color: [number, number, number, number]) {
    if (!mesh.vertices) return;
    const gl = this.gl;
    gl.bindVertexArray(mesh.vao);
    // Bez bufora instancji: macierz jednostkowa i kolor jako stałe atrybuty.
    gl.vertexAttrib4f(2, 1, 0, 0, 0);
    gl.vertexAttrib4f(3, 0, 1, 0, 0);
    gl.vertexAttrib4f(4, 0, 0, 1, 0);
    gl.vertexAttrib4f(5, 0, 0, 0, 1);
    gl.vertexAttrib4f(6, color[0], color[1], color[2], color[3]);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertices);
  }

  /** Rysuje scenę; `eye` — położenie kamery w układzie GL (połysk brył). */
  render(viewProj: Mat4, width: number, height: number, eye: Vec3 = [0, 1000, 0]) {
    const gl = this.gl;
    gl.viewport(0, 0, width, height);
    const lightMode = this.lighting !== null;
    if (lightMode) gl.clearColor(0.03, 0.03, 0.04, 1);
    else gl.clearColor(0.957, 0.953, 0.933, 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lightTexture);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.goboTexture);
    gl.activeTexture(gl.TEXTURE0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);

    const light = normalize([0.35, 0.85, 0.4]);
    if (this.floorTexture && this.statics.floor.vertices) {
      // Podłoga ze wzorem (deski, płytki…) — współrzędne tekstury z położenia na rzucie.
      gl.useProgram(this.floorProgram);
      gl.uniformMatrix4fv(this.uFloorViewProj, false, viewProj);
      gl.uniform2f(this.uFloorPeriod, this.floorTexture.period[0], this.floorTexture.period[1]);
      gl.uniform3f(this.uFloorLight, light[0], light[1], light[2]);
      this.lightUniforms('floor');
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.floorTexture.texture);
      gl.bindVertexArray(this.statics.floor.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.statics.floor.vertices);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.useProgram(this.lit);
    gl.uniformMatrix4fv(this.uLitViewProj, false, viewProj);
    gl.uniform3f(this.uLight, light[0], light[1], light[2]);
    gl.uniform3f(this.uEye, eye[0], eye[1], eye[2]);
    this.lightUniforms('lit');
    gl.uniform1i(this.u['lit.uWall'], 0);
    gl.uniform3f(this.u['lit.uCenter'], this.center[0], this.center[1], this.center[2]);
    if (!this.floorTexture) this.drawStatic(this.statics.floor, [1, 1, 1, 1]);
    this.drawStatic(this.statics.floorOther, hex('#dedcd3'));
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if (lightMode && this.showWalls) {
      // Tryb świateł: ściany nieprzezroczyste, oświetlone od środka sali; ściana między kamerą a salą wycięta.
      gl.uniform1i(this.u['lit.uWall'], 1);
      this.drawStatic(this.statics.walls, [0.6, 0.6, 0.62, 1]);
      gl.uniform1i(this.u['lit.uWall'], 0);
    }
    // Strefy podłogi (u411): bez obrazu — kolor, z obrazem — jak podłoga sali (wzór z położenia na rzucie). Po kolei z listy i bez
    // zapisu głębi — nachodzące strefy nie migoczą, na wierzchu jest późniejsza; bryły i linie dalej zasłaniają się z podłogą.
    if (this.zones.length) {
      gl.depthMask(false);
      let textured = false;
      for (const zone of this.zones) {
        if (zone.texture) {
          if (!textured) {
            gl.useProgram(this.floorProgram);
            gl.uniformMatrix4fv(this.uFloorViewProj, false, viewProj);
            gl.uniform3f(this.uFloorLight, light[0], light[1], light[2]);
            this.lightUniforms('floor');
            gl.activeTexture(gl.TEXTURE0);
            textured = true;
          }
          gl.uniform2f(this.uFloorPeriod, zone.period[0], zone.period[1]);
          gl.bindTexture(gl.TEXTURE_2D, zone.texture);
          gl.bindVertexArray(zone.mesh.vao);
          gl.drawArrays(gl.TRIANGLES, 0, zone.mesh.vertices);
        } else {
          if (textured) {
            gl.bindTexture(gl.TEXTURE_2D, null);
            gl.useProgram(this.lit);
            textured = false;
          }
          this.drawStatic(zone.mesh, zone.color);
        }
      }
      if (textured) {
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.useProgram(this.lit);
      }
      gl.depthMask(true);
    }
    for (const key of ['box', 'cylinder'] as const) {
      const b = this.batches[key];
      if (!b.count) continue;
      gl.bindVertexArray(b.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, b.vertices, b.count);
    }
    this.drawMeshes(false);
    this.drawPictures(viewProj);

    gl.useProgram(this.flat);
    gl.uniformMatrix4fv(this.uLineViewProj, false, viewProj);
    // Tryb świateł: linie rzutu i siatka przygaszone jak sala.
    const dim = lightMode ? 0.3 : 1;
    for (const line of this.lines) {
      if (line.partition && !this.showPartitions) continue;
      gl.uniform4f(this.uLineColor, line.color[0] * dim, line.color[1] * dim, line.color[2] * dim, line.color[3]);
      gl.bindVertexArray(line.data.vao);
      gl.drawArrays(gl.LINES, 0, line.data.vertices);
    }

    // Przezroczyste: parkiet, ściany sali, ściany przesuwne — bez zapisu głębi.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.lit);
    for (const key of ['boxClear', 'cylinderClear'] as const) {
      const b = this.batches[key];
      if (!b.count) continue;
      gl.bindVertexArray(b.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, b.vertices, b.count);
    }
    this.drawMeshes(true);
    this.drawHeat(viewProj);
    if (this.showWalls) {
      if (!lightMode) this.drawStatic(this.statics.walls, [0.62, 0.64, 0.7, 0.28]);
      if (this.showPartitions) this.drawStatic(this.statics.partitions, [0.88, 0.48, 0.12, lightMode ? 0.1 : 0.18]);
    }
    if (this.lighting) this.drawLights(viewProj, height, eye);
    if (this.overlay.length) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.flat);
      gl.uniformMatrix4fv(this.uLineViewProj, false, viewProj);
      for (const line of this.overlay) {
        gl.uniform4f(this.uLineColor, line.color[0], line.color[1], line.color[2], line.color[3]);
        gl.bindVertexArray(line.data.vao);
        gl.drawArrays(gl.LINES, 0, line.data.vertices);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  /** Snopy w dymie i poświaty soczewek — addytywnie, bez zapisu głębi (zasłaniane przez bryły, podłogę i ściany). */
  private drawLights(viewProj: Mat4, height: number, eye: Vec3) {
    const gl = this.gl;
    gl.blendFunc(gl.ONE, gl.ONE);
    if (this.beams.count && this.lighting && this.lighting.haze > 0) {
      gl.useProgram(this.beamProgram);
      gl.uniformMatrix4fv(this.u['beam.uViewProj'], false, viewProj);
      gl.uniform3f(this.u['beam.uEye'], eye[0], eye[1], eye[2]);
      gl.uniform1f(this.u['beam.uHaze'], this.lighting.haze);
      gl.bindVertexArray(this.beams.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.beams.vertices, this.beams.count);
    }
    if (this.halos.count) {
      // Prawo i góra kamery z wierszy macierzy widoku i rzutu (rzut bez skosu); piksel w głębi 1 z drugiego wiersza.
      const right = normalize([viewProj[0], viewProj[4], viewProj[8]]);
      const upRow: Vec3 = [viewProj[1], viewProj[5], viewProj[9]];
      const up = normalize(upRow);
      const scale = Math.hypot(upRow[0], upRow[1], upRow[2]);
      gl.useProgram(this.haloProgram);
      gl.uniformMatrix4fv(this.u['halo.uViewProj'], false, viewProj);
      gl.uniform3f(this.u['halo.uRight'], right[0], right[1], right[2]);
      gl.uniform3f(this.u['halo.uUp'], up[0], up[1], up[2]);
      gl.uniform3f(this.u['halo.uEye'], eye[0], eye[1], eye[2]);
      gl.uniform1f(this.u['halo.uPixel'], scale > 0 && height > 0 ? 2 / (scale * height) : 0);
      gl.bindVertexArray(this.halos.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.halos.vertices, this.halos.count);
    }
  }

  dispose() {
    for (const entry of this.videos.values()) this.dropVideo(entry);
    this.videos.clear();
    const ext = this.gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
  }
}
