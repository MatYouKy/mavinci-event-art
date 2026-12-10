/*
 * Obrazy w treści wiadomości (u491) — jak w Thunderbirdzie: obraz jest częścią treści, a nie osobnym załącznikiem. W edytorze
 * obraz jest w HTML jako `data:image/…;base64`; funkcje poczty (`send-email`, `send-offer-email`, `send-invoice-email`) zamieniają
 * go przy wysyłce na część MIME z Content-ID (`cid:`), a kopia w „Wysłanych” w CRM zostaje z obrazem w treści.
 * Przed wstawieniem obraz jest zmniejszany (dłuższy bok do 1600 px) i zapisywany jako JPEG albo PNG (przezroczystość),
 * a w treści ma szerokość do 560 px (kolumna treści szablonu wiadomości). Ta sama obróbka jest w edytorze na Macu
 * (`MailRichEditor.swift`).
 */

export const MAIL_INLINE_IMAGES = {
  /** Dłuższy bok obrazu po zmniejszeniu [px]. */
  longEdge: 1600,
  /** Szerokość obrazu w treści po wstawieniu [px] — mniejszy obraz zostaje w swojej szerokości. */
  displayWidth: 560,
  /** Rozmiary do wyboru po kliknięciu obrazu w treści [px] („Duży” — do szerokości kolumny treści). */
  sizes: { small: 200, medium: 360, large: 560 },
  /** Obrazy w treści jednej wiadomości łącznie [B]. */
  totalBytes: 10 * 1024 * 1024,
  /** Jeden obraz po zmniejszeniu [B]. */
  imageBytes: 5 * 1024 * 1024,
} as const;

const IMAGE_TYPE = /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml|heic|heif|avif|tiff)$/i;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif|tiff?)$/i;

/** Plik obrazu, który można wstawić w treść (po typie albo rozszerzeniu). */
export const isMailImageFile = (file: File) => IMAGE_TYPE.test(file.type) || (!file.type && IMAGE_NAME.test(file.name));

/** Rozmiar danych obrazu `data:…;base64,…` [B]. */
export const dataUrlBytes = (src: string) => {
  const comma = src.indexOf(',');
  return comma < 0 ? 0 : Math.floor(((src.length - comma - 1) * 3) / 4);
};

/** Łączny rozmiar obrazów `data:image` w HTML [B] (te same obrazy liczone raz — tak jak w wiadomości). */
export function inlineImagesBytes(html: string): number {
  const sources = new Set<string>();
  for (const match of html.matchAll(/\bsrc\s*=\s*["'](data:image\/[^"']+)["']/gi)) sources.add(match[1]);
  let total = 0;
  sources.forEach((source) => { total += dataUrlBytes(source); });
  return total;
}

export const formatImageBytes = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

export type MailInlineImage = { src: string; width: number; bytes: number };

const readDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(reader.error || new Error('read'));
  reader.readAsDataURL(file);
});

const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('decode'));
  image.src = url;
});

/** Czy obraz ma przezroczyste piksele (próbka 64 × 64). */
function hasAlpha(image: HTMLImageElement): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return true;
  context.clearRect(0, 0, 64, 64);
  context.drawImage(image, 0, 0, 64, 64);
  const pixels = context.getImageData(0, 0, 64, 64).data;
  for (let index = 3; index < pixels.length; index += 4) if (pixels[index] < 250) return true;
  return false;
}

/**
 * Obraz do treści wiadomości: dłuższy bok do 1600 px; JPEG zostaje JPEG-iem, PNG i GIF — PNG (GIF w swoim rozmiarze zostaje
 * bez zmian, z animacją), inne formaty (WebP, HEIC, BMP, SVG…) — PNG przy przezroczystości, inaczej JPEG. Błąd — komunikat.
 */
export async function prepareMailImage(file: File): Promise<MailInlineImage> {
  const name = file.name || 'obraz';
  const original = await readDataUrl(file).catch(() => '');
  if (!original.startsWith('data:')) throw new Error(`Nie udało się odczytać pliku „${name}”.`);
  const image = await loadImage(original).catch(() => null);
  if (!image || !image.naturalWidth || !image.naturalHeight) {
    throw new Error(`Nie udało się odczytać obrazu „${name}” — zapisz go jako JPG albo PNG i wstaw ponownie.`);
  }
  const type = (file.type || original.slice(5, original.indexOf(';'))).toLowerCase();
  const scale = Math.min(1, MAIL_INLINE_IMAGES.longEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const direct = /^image\/(png|jpe?g|gif)$/.test(type) && scale === 1 && file.size <= 1.5 * 1024 * 1024;
  let src = original;
  if (!direct) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`Nie udało się przygotować obrazu „${name}”.`);
    const png = /^image\/(png|gif)$/.test(type) || (!/^image\/jpe?g$/.test(type) && hasAlpha(image));
    if (!png) {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    src = canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88);
    // Duże zdjęcie bez przezroczystości zapisane jako PNG — JPEG jest kilka razy mniejszy.
    if (png && dataUrlBytes(src) > 2.5 * 1024 * 1024 && !hasAlpha(image)) {
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      src = canvas.toDataURL('image/jpeg', 0.88);
    }
  }
  const bytes = dataUrlBytes(src);
  if (bytes > MAIL_INLINE_IMAGES.imageBytes) {
    throw new Error(`Obraz „${name}” ma po zmniejszeniu ${formatImageBytes(bytes)} — limit jednego obrazu to ${formatImageBytes(MAIL_INLINE_IMAGES.imageBytes)}.`);
  }
  return { src, width: Math.min(width, MAIL_INLINE_IMAGES.displayWidth), bytes };
}
