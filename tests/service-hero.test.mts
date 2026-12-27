import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceHeroMeta, withServiceHero, heroFrame } from '../src/lib/services/serviceHero.ts';

test('kadr zdjęcia głównego — domyślny środek i przycinanie wartości', () => {
  assert.deepEqual(serviceHeroMeta(null), { mobileSrc: null, desktop: { posX: 50, posY: 50, scale: 1 }, mobile: { posX: 50, posY: 50, scale: 1 } });
  assert.deepEqual(heroFrame({ posX: 140, posY: -3, scale: 9 }), { posX: 100, posY: 0, scale: 2.5 });
});

test('zapis kadru zachowuje miniaturkę w image_metadata.desktop', () => {
  const meta = { desktop: { src: 'thumb.webp', position: { posX: 10, posY: 20, scale: 1 } } };
  const saved = withServiceHero(meta, { mobileSrc: 'm.webp', desktop: { posX: 30, posY: 40, scale: 1.2 }, mobile: { posX: 70, posY: 50, scale: 1 } });
  assert.deepEqual(saved.desktop, meta.desktop);
  const back = serviceHeroMeta(saved);
  assert.equal(back.mobileSrc, 'm.webp');
  assert.deepEqual(back.desktop, { posX: 30, posY: 40, scale: 1.2 });
  assert.deepEqual(back.mobile, { posX: 70, posY: 50, scale: 1 });
});
