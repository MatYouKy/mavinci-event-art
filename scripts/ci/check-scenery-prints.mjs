#!/usr/bin/env node
/**
 * Nadruk scenografii w wizualizatorze (u523): trójkąty z `src/lib/CRM/visualizations/sceneryPrints.json` (CRM) muszą być takie
 * same w wizualizatorze (`cad-service/mavinci_cad/data/scenery_prints.json` — kopia pliku) i na Macu
 * (`desktop/mac/Sources/Mavinci/Visualizations/VisualizationSceneryPrints.swift` — plik generowany z JSON).
 * `node scripts/ci/check-scenery-prints.mjs` sprawdza, `--write` zapisuje kopię i plik Swift z JSON z CRM.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = 'src/lib/CRM/visualizations/sceneryPrints.json';
const COPY = 'cad-service/mavinci_cad/data/scenery_prints.json';
const SWIFT = 'desktop/mac/Sources/Mavinci/Visualizations/VisualizationSceneryPrints.swift';

/** Plik Swift z nadrukiem: warstwy (kolor, trójkąty `[Int16]` w mm) według kształtu i strony. */
function swiftFile(prints) {
  const names = [];
  const arrays = [];
  const table = [];
  for (const [piece, sides] of Object.entries(prints)) {
    table.push(`        "${piece}": [`);
    for (const [side, layers] of Object.entries(sides)) {
      const refs = layers.map((layer, i) => {
        const name = `${piece.replace(/^gatsby-/, 'gatsby_').replace(/-/g, '_')}_${side}_${i}`;
        names.push(name);
        const lines = [];
        let line = '';
        for (const n of layer.tris) {
          const next = line ? `${line}, ${n}` : String(n);
          if (next.length > 120) {
            lines.push(`${line},`);
            line = String(n);
          } else {
            line = next;
          }
        }
        if (line) lines.push(line);
        arrays.push(`    private static let ${name}: [Int16] = [\n${lines.map((l) => `        ${l}`).join('\n')}\n    ]`);
        return `Layer(color: "${layer.color}", tris: ${name})`;
      });
      table.push(`            "${side}": [${refs.join(', ')}],`);
    }
    table.push('        ],');
  }
  return [
    '// Nadruk scenografii (u523) — plik generowany z `src/lib/CRM/visualizations/sceneryPrints.json` (CRM) poleceniem',
    '// `node scripts/ci/check-scenery-prints.mjs --write`; nie zmieniać ręcznie. Trójkąty u, v w mm (u od lewej krawędzi patrząc',
    '// na front, v od dołu), przeciwnie do ruchu wskazówek zegara — jak `sceneryPrint` w CRM i `print_layers` w wizualizatorze.',
    '',
    'enum SceneSceneryPrints {',
    '    struct Layer {',
    '        let color: String',
    '        let tris: [Int16]',
    '    }',
    '',
    '    /// Kształt → strona → warstwy nadruku.',
    '    static let all: [String: [String: [Layer]]] = [',
    ...table,
    '    ]',
    '',
    ...arrays.flatMap((a) => [a, '']).slice(0, -1),
    '}',
    '',
  ].join('\n');
}

const source = readFileSync(join(root, SOURCE), 'utf8');
const prints = JSON.parse(source);
const swift = swiftFile(prints);
if (process.argv.includes('--write')) {
  writeFileSync(join(root, COPY), source);
  writeFileSync(join(root, SWIFT), swift);
  console.log(`Nadruk scenografii: zapisane ${COPY} i ${SWIFT}.`);
  process.exit(0);
}
let failed = false;
if (readFileSync(join(root, COPY), 'utf8') !== source) {
  failed = true;
  console.error(`::error file=${COPY}::Kopia różni się od ${SOURCE}. Uruchom: node scripts/ci/check-scenery-prints.mjs --write`);
}
if (readFileSync(join(root, SWIFT), 'utf8') !== swift) {
  failed = true;
  console.error(`::error file=${SWIFT}::Plik nie odpowiada ${SOURCE}. Uruchom: node scripts/ci/check-scenery-prints.mjs --write`);
}
console.log(failed ? 'Nadruk scenografii: rozbieżność CRM, wizualizatora i Maca.' : 'Nadruk scenografii: CRM, wizualizator i Mac zgodne.');
process.exit(failed ? 1 : 0);
