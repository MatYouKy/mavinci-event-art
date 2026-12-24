// Lista sprzętu z wizualizacji (u538) — `src/lib/CRM/visualizations/visualizationEquipment.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculationQuantity, equipmentFromBuild, mergeVisualizationEquipment, scopeFromBuild, scopeLabel, visualizationEquipmentList,
} from '../src/lib/CRM/visualizations/visualizationEquipment.ts';

const A = '2290e482-0bf4-4e89-ac22-c3b6c402ccb0';
const B = '278b281c-9ddf-4dc3-80df-1e78c7eadc57';
const scope = { name: 'Level 27', location: 'Hotel Omega', parts: ['Nautica I', 'Nautica II'] };

test('zapis przy przeliczeniu: tylko sprzęt z magazynu, sztuki > 0, po nazwie', () => {
  const list = visualizationEquipmentList([
    { equipmentId: B, name: 'System Liniowy - LINA', count: 6, owned: 12 },
    { equipmentId: A, name: 'TRAWERS 2m', count: 8, owned: 17 },
    { equipmentId: 'brak', name: 'Spoza magazynu', count: 2, owned: null },
    { equipmentId: A.replace('0', '1'), name: 'Zero', count: 0, owned: 1 },
  ], scope, 7, '2026-12-23T22:00:00Z');
  assert.deepEqual(list.items.map((line) => line.name), ['System Liniowy - LINA', 'TRAWERS 2m']);
  assert.equal(list.revision, 7);
  assert.equal(scopeLabel(list.scope), 'Hotel Omega · Nautica I, Nautica II');
});

test('odczyt: nowy zapis i starsza tabela „Magazyn” z wizualizatora', () => {
  const saved = visualizationEquipmentList([{ equipmentId: A, name: 'TRAWERS', count: 3, owned: 17 }], scope, 1, 'x');
  assert.deepEqual(equipmentFromBuild({ equipment: saved }), saved.items);
  const legacy = equipmentFromBuild({ summary: { magazyn: [
    { id_sprzetu: A, nazwa_w_crm: 'TRAWERS 2m', uzyte: 8, w_magazynie: 17 },
    { id_sprzetu: A, nazwa_w_crm: 'TRAWERS 2m', uzyte: 2, w_magazynie: 17 },
    { id_sprzetu: null, sprzet: 'Bez karty', uzyte: 4 },
  ] } });
  assert.deepEqual(legacy, [{ equipmentId: A, name: 'TRAWERS 2m', count: 10, owned: 17 }]);
  assert.deepEqual(equipmentFromBuild(null), []);
  assert.deepEqual(scopeFromBuild({ equipment: saved }, { name: 'inna', location: null, parts: [] }), scope);
  assert.equal(scopeFromBuild({}, { name: 'z wiersza', location: null, parts: [] }).name, 'z wiersza');
});

test('kilka wizualizacji — sztuki się sumują, źródła w notatce', () => {
  const merged = mergeVisualizationEquipment([
    { name: 'Sala A', items: [{ equipmentId: A, name: 'TRAWERS', count: 4, owned: 17 }] },
    { name: 'Sala B', items: [{ equipmentId: A, name: 'TRAWERS', count: 6, owned: 17 }, { equipmentId: B, name: 'LINA', count: 2, owned: 12 }] },
  ]);
  assert.deepEqual(merged.map((line) => [line.name, line.count, line.from]), [['LINA', 2, ['Sala B']], ['TRAWERS', 10, ['Sala A', 'Sala B']]]);
});

test('kalkulacja: ponowne dodanie nie dubluje', () => {
  assert.equal(calculationQuantity(null, 5), 5);
  assert.equal(calculationQuantity(5, 5), 5);
  assert.equal(calculationQuantity(8, 5), 8);
  assert.equal(calculationQuantity(2, 5), 5);
});
