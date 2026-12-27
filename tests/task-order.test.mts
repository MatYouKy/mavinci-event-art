import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareTaskOrder, reorderedIds } from '../src/lib/CRM/tasks/taskOrder.ts';

const t = (id: string, priority: string, boardOrder: number | null = null, dueDate: string | null = null) => ({ id, priority, boardOrder, dueDate });

test('bez ręcznej kolejności — jak dotąd: priorytet, termin', () => {
  const list = [t('a', 'low'), t('b', 'urgent'), t('c', 'medium', null, '2027-01-02'), t('d', 'medium', null, '2027-01-01'), t('e', 'medium')];
  assert.deepEqual(list.sort(compareTaskOrder).map((x) => x.id), ['b', 'd', 'c', 'e', 'a']);
});

test('ręczna kolejność wygrywa z priorytetem, nowe (bez kolejności) na górze', () => {
  const list = [t('a', 'urgent', 30), t('b', 'low', 10), t('c', 'medium', 20), t('n', 'high')];
  assert.deepEqual(list.sort(compareTaskOrder).map((x) => x.id), ['n', 'b', 'c', 'a']);
});

test('przeniesienie karty w kolumnie', () => {
  assert.deepEqual(reorderedIds(['a', 'b', 'c', 'd'], 'd', 1), ['a', 'd', 'b', 'c']);
  assert.deepEqual(reorderedIds(['a', 'b', 'c'], 'a', 9), ['b', 'c', 'a']);
  assert.deepEqual(reorderedIds(['a', 'b', 'c'], 'b', 0), ['b', 'a', 'c']);
});
