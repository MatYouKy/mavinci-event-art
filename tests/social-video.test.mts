// Wideo w relacjach (u506): odczyt nagłówka MP4 / MOV (długość, wymiary z obrotem, rodzaj pliku) i limity relacji.
// Pliki testowe budowane w teście (atomy jak w plikach z ffmpeg i z iPhone'a): moov na początku i na końcu, mdat 64-bitowy,
// QuickTime bez ftyp, obrót 90°, mvhd / tkhd w wersji 1, plik bez ścieżki wideo, plik obcięty.
// Uruchomienie: node --experimental-strip-types --test tests/social-video.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bufferReader, readVideoInfo, type VideoReader } from '../src/lib/social/socialVideo.ts';
import { isSocialVideoType, socialStoryVideoProblem, socialVideoDuration } from '../src/lib/social/socialShared.ts';

const u32 = (value: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, value >>> 0); return b; };
const i32 = (value: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, value); return b; };
const u64 = (value: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(value)); return b; };
const ascii = (value: string) => new Uint8Array([...value].map((char) => char.charCodeAt(0)));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const box = (type: string, ...payload: Uint8Array[]) => { const body = concat(...payload); return concat(u32(body.length + 8), ascii(type), body); };
const zeros = (count: number) => new Uint8Array(count);

function mvhd(version: 0 | 1, timescale: number, duration: number) {
  return version === 1
    ? box('mvhd', u32(0x01000000), u64(0), u64(0), u32(timescale), u64(duration), zeros(80))
    : box('mvhd', u32(0), u32(0), u32(0), u32(timescale), u32(duration), zeros(80));
}
function tkhd(version: 0 | 1, width: number, height: number, rotate = false) {
  const matrix = rotate ? [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000] : [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
  const head = version === 1 ? concat(u32(0x01000007), u64(0), u64(0), u32(1), u32(0), u64(0)) : concat(u32(7), u32(0), u32(0), u32(1), u32(0), u32(0));
  return box('tkhd', head, zeros(16), ...matrix.map(i32), u32(width * 65536), u32(height * 65536));
}
const hdlr = (handler: string) => box('hdlr', u32(0), u32(0), ascii(handler), zeros(12), ascii('Handler'), zeros(1));
const trak = (handler: string, header: Uint8Array) => box('trak', header, box('mdia', box('mdhd', zeros(24)), hdlr(handler), box('minf', zeros(8))));
const ftyp = (brand: string) => box('ftyp', ascii(brand), u32(512), ascii('isom'), ascii(brand));
const mdat = (size: number) => box('mdat', zeros(size));
const mdat64 = (size: number) => concat(u32(1), ascii('mdat'), u64(size + 16), zeros(size));
const moov = (options: { version?: 0 | 1; rotate?: boolean; video?: boolean; timescale?: number; duration?: number } = {}) => box('moov',
  mvhd(options.version || 0, options.timescale || 1000, options.duration ?? 7500),
  trak('soun', tkhd(0, 0, 0)),
  ...(options.video === false ? [] : [trak('vide', tkhd(options.version || 0, 1920, 1080, options.rotate))]));

/** Czytnik liczący odczyty — nagłówek bez pobierania danych filmu. */
function counting(bytes: Uint8Array) {
  const reads: Array<[number, number]> = [];
  const read: VideoReader = async (offset, length) => {
    reads.push([offset, length]);
    return bytes.subarray(offset, offset + length);
  };
  return { read, reads };
}
const info = (bytes: Uint8Array) => readVideoInfo(bufferReader(bytes), bytes.length);

test('MP4 — moov na początku i na końcu (bez czytania danych filmu)', async () => {
  const front = concat(ftyp('isom'), moov(), box('free'), mdat(200_000));
  const back = concat(ftyp('mp42'), box('free'), mdat(200_000), moov());
  for (const [name, bytes] of [['front', front], ['back', back]] as const) {
    const { read, reads } = counting(bytes);
    assert.deepEqual(await readVideoInfo(read, bytes.length), { durationMs: 7500, width: 1920, height: 1080, container: 'mp4' }, name);
    const total = reads.reduce((sum, [, length]) => sum + length, 0);
    assert.ok(total < 2_000, `${name}: przeczytano ${total} B`);
  }
});

test('MOV z ftyp „qt”, QuickTime bez ftyp, mdat 64-bitowy, wersja 1 nagłówków', async () => {
  assert.deepEqual(await info(concat(ftyp('qt  '), mdat(5000), moov({ timescale: 600, duration: 27_000 }))),
    { durationMs: 45_000, width: 1920, height: 1080, container: 'mov' });
  assert.deepEqual(await info(concat(box('wide'), mdat(5000), moov())), { durationMs: 7500, width: 1920, height: 1080, container: 'mov' });
  assert.deepEqual(await info(concat(ftyp('isom'), mdat64(5000), moov())), { durationMs: 7500, width: 1920, height: 1080, container: 'mp4' });
  assert.deepEqual(await info(concat(ftyp('isom'), moov({ version: 1, timescale: 90_000, duration: 90_000 * 12 }), mdat(100))),
    { durationMs: 12_000, width: 1920, height: 1080, container: 'mp4' });
});

test('film obrócony o 90° (pionowy z telefonu) — wymiary wyświetlania', async () => {
  const result = await info(concat(ftyp('qt  '), moov({ rotate: true }), mdat(100)));
  assert.equal(result?.width, 1080);
  assert.equal(result?.height, 1920);
});

test('nie wideo, sam dźwięk, bez długości, plik obcięty', async () => {
  assert.equal(await info(concat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), zeros(100))), null, 'JPEG');
  assert.equal(await info(concat(ftyp('M4A '), moov({ video: false }), mdat(100))), null, 'sam dźwięk');
  assert.equal(await info(concat(ftyp('isom'), moov({ duration: 0 }), mdat(100))), null, 'bez długości');
  const full = concat(ftyp('isom'), mdat(5000), moov());
  assert.equal(await info(full.subarray(0, 3000)), null, 'obcięty');
  assert.equal(await info(new Uint8Array(0)), null);
});

test('limity relacji i etykiety', () => {
  assert.equal(socialStoryVideoProblem(7500), null);
  assert.equal(socialStoryVideoProblem(3000), null);
  assert.equal(socialStoryVideoProblem(60_000), null);
  assert.match(socialStoryVideoProblem(2999) || '', /co najmniej 3 s/);
  assert.match(socialStoryVideoProblem(60_400) || '', /60,4 s/);
  assert.match(socialStoryVideoProblem(null) || '', /co najmniej/);
  assert.equal(socialVideoDuration(45_400), '0:45');
  assert.equal(socialVideoDuration(65_000), '1:05');
  assert.equal(isSocialVideoType('video/QuickTime'), true);
  assert.equal(isSocialVideoType('image/jpeg'), false);
});
