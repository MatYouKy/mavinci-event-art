'use client';

/*
 * Wideo na ekran w wizualizacji (u494): duży plik (np. 500 MB, 4K, MOV) jest przed wysłaniem kompresowany do MP4 (H.264)
 * z dłuższym bokiem do 1920 px, do 30 klatek/s, bez dźwięku (ekran gra bez dźwięku), przepływność według rozdzielczości:
 * 0,07 bita na piksel klatki, 0,8–12 Mb/s — około 30 MB na minutę filmu Full HD; dłuższy film dostaje mniejszą przepływność,
 * tak aby plik zmieścił się w 180 MB (magazyn przyjmuje do 200 MB). Te same zasady ma aplikacja na Macu
 * (`SceneVideoFile.compress`). MP4 z dłuższym bokiem do 1920 px i do 60 MB idzie bez zmian. Od u496 na ekran LED z rozdzielczością
 * kabinetu na karcie — dłuższy bok jak rozdzielczość ekranu (do 3840 px), a „Makieta ekranu” składa film na płótnie ekranu
 * (`layout` — czarne tło, film w miejscu z ułożenia).
 *
 * Przeglądarka kompresuje w trakcie odtwarzania filmu (kompresja trwa tyle, ile film): klatki z `<video>` na płótno 1920 px
 * i nagrywanie płótna `MediaRecorder` do MP4 (Chrome, Edge, Safari). Karta w tle — kompresja wstrzymana do powrotu.
 */

export const VIDEO_COMPRESS = {
  /** Dłuższy bok po kompresji [px] (jak grafika ekranu — `GRAPHIC_MAX_PX`). */
  longEdge: 1920,
  /** Najwięcej klatek na sekundę. */
  fps: 30,
  /** Bity na piksel klatki — wyraźny obraz na ekranie w scenie przy małym pliku. */
  bitsPerPixel: 0.07,
  minBitrate: 800_000,
  /** Do 12 Mb/s — film 4K na ekranie LED (u496); Full HD i tak ma około 4,4 Mb/s. */
  maxBitrate: 12_000_000,
  /** MP4 do 1920 px i do tylu bajtów — wysyłany bez kompresji. */
  passBytes: 60 * 1024 * 1024,
  /** Plik po kompresji najwyżej (zapas do limitu magazynu — 200 MB). */
  outputBytes: 180 * 1024 * 1024,
} as const;

export class VideoCompressError extends Error {}

/** Przepływność [b/s] dla wymiarów i długości filmu; `null` — film za długi, żeby zmieścić się w 180 MB w dobrej jakości. */
export function videoBitrate(width: number, height: number, fps: number, seconds: number): number | null {
  const wanted = Math.min(VIDEO_COMPRESS.maxBitrate, Math.max(VIDEO_COMPRESS.minBitrate, width * height * fps * VIDEO_COMPRESS.bitsPerPixel));
  const fit = ((VIDEO_COMPRESS.outputBytes * 8) / Math.max(seconds, 1)) * 0.92;
  const rate = Math.min(wanted, fit);
  return rate >= 400_000 ? Math.round(rate) : null;
}

/** Wymiary po kompresji: dłuższy bok do `longEdge` px (domyślnie 1920), liczby parzyste (wymóg H.264). */
export function videoSize(width: number, height: number, longEdge: number = VIDEO_COMPRESS.longEdge): { width: number; height: number } {
  const scale = Math.min(1, longEdge / Math.max(width, height));
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** Plik wideo (typ albo rozszerzenie). */
export const isVideoFile = (file: File) => file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name);

/** MP4 (typ albo rozszerzenie) — jedyny format zapisywany w magazynie. */
export const isMp4File = (file: File) => file.type === 'video/mp4' || /\.(mp4|m4v)$/i.test(file.name);

/** Plik do wysłania bez kompresji: MP4, dłuższy bok do `longEdge` px (domyślnie 1920), do 60 MB. */
export const videoFits = (file: File, width: number, height: number, longEdge: number = VIDEO_COMPRESS.longEdge) =>
  isMp4File(file) && file.size <= VIDEO_COMPRESS.passBytes && Math.max(width, height) <= longEdge;

const RECORDER_TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.4d0028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4'];

/** Nagrywanie MP4 (H.264) w tej przeglądarce; `null` — brak (np. Firefox). */
export function recorderType(candidates: readonly string[] = RECORDER_TYPES): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export interface VideoCompressProgress {
  /** 0–99 w trakcie kompresji. */
  percent: number;
  /** Przetworzone i całe sekundy filmu. */
  done: number;
  total: number;
  /** Karta w tle — kompresja wstrzymana. */
  paused: boolean;
}

/** Klatki filmu (`requestVideoFrameCallback` — Chrome, Safari); bez nich — odświeżanie ekranu. */
type FrameApi = {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/**
 * Długość filmu [s]. Plik nagrany w przeglądarce (WebM) nie ma jej w nagłówku — przewinięcie na koniec ją odczytuje, potem
 * powrót na początek. `0` — nieznana.
 */
async function videoDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  await new Promise<void>((resolve) => {
    const check = () => { if (Number.isFinite(video.duration)) finish(); };
    const finish = () => {
      clearTimeout(timer);
      video.removeEventListener('durationchange', check);
      video.removeEventListener('seeked', check);
      resolve();
    };
    const timer = setTimeout(finish, 10_000);
    video.addEventListener('durationchange', check);
    video.addEventListener('seeked', check);
    video.currentTime = Number.MAX_SAFE_INTEGER;
  });
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 5_000);
    video.addEventListener('seeked', () => { clearTimeout(timer); resolve(); }, { once: true });
    video.currentTime = 0;
  });
  return duration;
}

/** Bez postępu tak długo (karta na wierzchu) — kompresja przerwana z komunikatem. */
const STALL_MS = 30_000;

/** Film złożony na płótnie ekranu (u496, „Makieta ekranu”): wymiary nagrania i miejsce filmu na płótnie (czarne tło). */
export interface VideoLayout {
  width: number;
  height: number;
  rect: (videoWidth: number, videoHeight: number) => { x: number; y: number; w: number; h: number };
}

/**
 * Kompresja filmu do MP4 (H.264) 1920 px w przeglądarce (opis na początku pliku). `mimeType` — z `recorderType()`, `longEdge` —
 * dłuższy bok (u496, rozdzielczość ekranu LED), `layout` — film złożony na płótnie ekranu. Zwraca plik MP4 do wysłania.
 */
export async function compressScreenVideo(
  file: File,
  options: { mimeType: string; onProgress?: (progress: VideoCompressProgress) => void; longEdge?: number; layout?: VideoLayout },
): Promise<File> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  const frames = video as unknown as FrameApi;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  let frameHandle: number | null = null;
  let stallTimer: ReturnType<typeof setInterval> | null = null;
  let stream: MediaStream | null = null;
  let onVisibility: (() => void) | null = null;
  const cleanup = () => {
    if (frameHandle !== null) {
      if (frames.cancelVideoFrameCallback) frames.cancelVideoFrameCallback(frameHandle);
      else cancelAnimationFrame(frameHandle);
      frameHandle = null;
    }
    if (stallTimer) clearInterval(stallTimer);
    stallTimer = null;
    if (onVisibility) document.removeEventListener('visibilitychange', onVisibility);
    onVisibility = null;
    stream?.getTracks().forEach((track) => track.stop());
    // Bez zdarzeń po zakończeniu — zwolnienie pliku zgłasza `timeupdate` z czasem 0.
    video.ontimeupdate = null;
    video.onended = null;
    video.onerror = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new VideoCompressError(
        'Przeglądarka nie odtwarza tego pliku — wgraj go w aplikacji Mavinci na Maca (MOV, ProRes, HEVC) albo zapisz jako MP4 (H.264).',
      ));
      video.src = url;
    });
    const total = await videoDuration(video);
    if (!video.videoWidth || !video.videoHeight || !(total > 0)) throw new VideoCompressError('Nie udało się odczytać wymiarów albo długości filmu.');
    const layout = options.layout ?? null;
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
    const size = layout ? { width: even(layout.width), height: even(layout.height) } : videoSize(video.videoWidth, video.videoHeight, options.longEdge);
    const bitrate = videoBitrate(size.width, size.height, VIDEO_COMPRESS.fps, total);
    if (!bitrate) throw new VideoCompressError('Film jest za długi na ekran w wizualizacji (najwyżej około 50 minut) — skróć go.');

    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new VideoCompressError('Przeglądarka nie przygotowała kompresji filmu.');
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#000000';
    context.fillRect(0, 0, size.width, size.height);
    const place = layout ? layout.rect(video.videoWidth, video.videoHeight) : null;
    const draw = place
      ? () => {
        context.fillStyle = '#000000';
        context.fillRect(0, 0, size.width, size.height);
        context.drawImage(video, place.x, place.y, place.w, place.h);
      }
      : () => context.drawImage(video, 0, 0, size.width, size.height);

    stream = canvas.captureStream(VIDEO_COMPRESS.fps);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: options.mimeType, videoBitsPerSecond: bitrate });
    } catch {
      throw new VideoCompressError('Ta przeglądarka nie kompresuje wideo do MP4 — użyj Chrome albo Safari albo aplikacji Mavinci na Maca.');
    }
    const chunks: Blob[] = [];
    const outcome: { failure: Error | null } = { failure: null };
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => { outcome.failure = new VideoCompressError('Przeglądarka przerwała kompresję filmu — spróbuj ponownie.'); };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });

    let paused = false;
    const report = () => options.onProgress?.({
      percent: Math.min(99, Math.floor((video.currentTime / total) * 100)), done: video.currentTime, total, paused,
    });
    // Klatki filmu na płótno — przy każdej nowej klatce (albo każdym odświeżeniu ekranu, gdy przeglądarka nie zgłasza klatek).
    const loop = () => {
      draw();
      frameHandle = frames.requestVideoFrameCallback ? frames.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    };

    const ended = new Promise<void>((resolve, reject) => {
      video.onended = () => resolve();
      video.onerror = () => reject(new VideoCompressError('Odtwarzanie filmu przerwane — kompresja się nie udała.'));
      video.ontimeupdate = report;
      // Karta w tle: przeglądarka nie rysuje klatek — kompresja wstrzymana do powrotu do karty.
      onVisibility = () => {
        if (document.hidden && !paused && !video.ended) {
          paused = true;
          video.pause();
          if (recorder.state === 'recording') recorder.pause();
          report();
        } else if (!document.hidden && paused) {
          paused = false;
          if (recorder.state === 'paused') recorder.resume();
          video.play().catch(() => reject(new VideoCompressError('Nie udało się wznowić kompresji filmu.')));
          report();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      let lastTime = -1;
      let lastChange = Date.now();
      stallTimer = setInterval(() => {
        if (paused || video.currentTime !== lastTime) { lastTime = video.currentTime; lastChange = Date.now(); return; }
        if (Date.now() - lastChange > STALL_MS) reject(new VideoCompressError('Kompresja filmu stoi w miejscu — spróbuj ponownie albo wgraj film w aplikacji na Maca.'));
      }, 1000);
    });

    draw();
    recorder.start(1000);
    loop();
    if (document.hidden) {
      paused = true;
      recorder.pause();
      report();
    } else {
      try {
        await video.play();
      } catch {
        throw new VideoCompressError('Przeglądarka nie odtworzyła filmu do kompresji.');
      }
      report();
    }
    try {
      await ended;
    } catch (error) {
      if (recorder.state !== 'inactive') recorder.stop();
      throw error;
    }
    draw();
    // Ostatnia klatka trafia do nagrania przed zatrzymaniem.
    await new Promise((resolve) => setTimeout(resolve, 150));
    recorder.stop();
    await stopped;
    if (outcome.failure) throw outcome.failure;
    const blob = new Blob(chunks, { type: 'video/mp4' });
    if (!blob.size) throw new VideoCompressError('Kompresja nie dała pliku — spróbuj ponownie.');
    options.onProgress?.({ percent: 100, done: total, total, paused: false });
    const name = `${file.name.replace(/\.[^.]+$/, '') || 'wideo'}.mp4`;
    return new File([blob], name, { type: 'video/mp4' });
  } finally {
    cleanup();
  }
}
