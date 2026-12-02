/*
 * Dokumenty pojazdu (karta pojazdu → „Dokumenty”: dowód rejestracyjny, polisy, przeglądy, umowy, faktury, gwarancje).
 * Wspólne dla CRM, serwera aplikacji na Maca (`src/lib/native/fleet.ts`) i aplikacji mobilnej — kopia w
 * `mobile/src/lib/vehicleDocuments.ts` (identyczność pilnuje `scripts/ci/check-shared-copies.mjs`).
 *
 * Wpis: tabela `vehicle_documents`; plik: prywatny magazyn `vehicle-documents` pod `<id pojazdu>/<znacznik>-<nazwa>`,
 * a w `vehicle_documents.file_url` zapisana jest ta ścieżka (otwierany adresem podpisanym). Uprawnienia rozstrzyga baza
 * (migracja 20261208100000_vehicle_documents.sql): podgląd — podgląd floty, zarządzanie flotą, administrator i kierowca,
 * który ma pojazd; dodawanie, edycja i usuwanie — zarządzanie flotą i administrator.
 */

export const VEHICLE_DOCUMENTS_BUCKET = 'vehicle-documents';
/** Limit pliku — jak `file_size_limit` magazynu. */
export const VEHICLE_DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;
/** Dokument z terminem ważności krótszym niż tyle dni jest oznaczony „Wygasa za …”. */
export const VEHICLE_DOCUMENT_EXPIRING_DAYS = 30;

export type VehicleDocumentType =
  | 'registration'
  | 'insurance'
  | 'technical_inspection'
  | 'lease_agreement'
  | 'purchase_invoice'
  | 'warranty'
  | 'service'
  | 'other';

export type VehicleDocumentTypeOption = {
  value: VehicleDocumentType;
  label: string;
  /** Podpowiedź pod wyborem rodzaju. */
  hint: string;
  /** Rodzaj, którego brak warto zauważyć na karcie (dowód, polisa, przegląd). */
  essential: boolean;
};

/** Rodzaje w kolejności wyświetlania (jak `valid_document_type` w bazie). */
export const VEHICLE_DOCUMENT_TYPES: VehicleDocumentTypeOption[] = [
  { value: 'registration', label: 'Dowód rejestracyjny', hint: 'Skan lub zdjęcia obu stron dowodu.', essential: true },
  { value: 'insurance', label: 'Polisa ubezpieczeniowa', hint: 'OC, AC, NNW, assistance — polisa lub potwierdzenie zawarcia.', essential: true },
  { value: 'technical_inspection', label: 'Przegląd techniczny', hint: 'Zaświadczenie lub wpis z badania technicznego.', essential: true },
  { value: 'lease_agreement', label: 'Umowa leasingu lub najmu', hint: 'Umowa, harmonogram, aneksy.', essential: false },
  { value: 'purchase_invoice', label: 'Faktura zakupu', hint: 'Faktura lub umowa kupna pojazdu.', essential: false },
  { value: 'warranty', label: 'Gwarancja', hint: 'Karta gwarancyjna, warunki gwarancji.', essential: false },
  { value: 'service', label: 'Serwis i naprawy', hint: 'Faktury, protokoły, książka serwisowa.', essential: false },
  { value: 'other', label: 'Inne', hint: 'Np. karta pojazdu, homologacja, legalizacja tachografu.', essential: false },
];

export const isVehicleDocumentType = (value: unknown): value is VehicleDocumentType =>
  VEHICLE_DOCUMENT_TYPES.some((option) => option.value === value);

export const vehicleDocumentTypeLabel = (type: unknown) =>
  VEHICLE_DOCUMENT_TYPES.find((option) => option.value === type)?.label ?? 'Inne';

export const vehicleDocumentTypeOrder = (type: unknown) => {
  const index = VEHICLE_DOCUMENT_TYPES.findIndex((option) => option.value === type);
  return index < 0 ? VEHICLE_DOCUMENT_TYPES.length : index;
};

/** Typy plików przyjmowane przez magazyn (`allowed_mime_types` w migracji). */
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  gif: 'image/gif',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
};

/** Wartość `accept` pola wyboru pliku. */
export const VEHICLE_DOCUMENT_ACCEPT = Object.keys(MIME_BY_EXTENSION).map((extension) => `.${extension}`).join(',');

export const vehicleDocumentExtension = (fileName: string) => {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
};

/**
 * Typ pliku do zapisu w magazynie: podany przez system, jeśli magazyn go przyjmuje, inaczej z rozszerzenia
 * (przeglądarki często nie podają typu zdjęć HEIC). `null` — plik nieobsługiwany.
 */
export function vehicleDocumentMime(fileName: string, type?: string | null): string | null {
  const given = (type || '').toLowerCase().split(';')[0].trim();
  if (given && Object.values(MIME_BY_EXTENSION).includes(given)) return given;
  return MIME_BY_EXTENSION[vehicleDocumentExtension(fileName)] ?? null;
}

/** Najwięcej plików łączonych w jeden PDF (strony jednego dokumentu). */
export const VEHICLE_DOCUMENT_MAX_PARTS = 30;

/**
 * Czy plik połączy się z innymi w jeden PDF (strony jednego dokumentu): PDF, JPG i PNG. Pozostałe (Word, Excel, HEIC…)
 * zapisują się jako osobne części dokumentu („Tytuł (1/2)”).
 */
export const vehicleDocumentMergeable = (fileName: string, type?: string | null) =>
  ['application/pdf', 'image/jpeg', 'image/png'].includes(vehicleDocumentMime(fileName, type) || '');

/** Komunikat, gdy pliku nie da się dodać; `null` — plik w porządku. */
export function vehicleDocumentFileProblem(fileName: string, size: number, type?: string | null): string | null {
  if (!vehicleDocumentMime(fileName, type)) return `${fileName}: obsługiwane są PDF, zdjęcia (JPG, PNG, HEIC, WebP, TIFF) i dokumenty Word/Excel.`;
  if (size > VEHICLE_DOCUMENT_MAX_BYTES) return `${fileName}: plik jest większy niż 25 MB.`;
  if (size <= 0) return `${fileName}: plik jest pusty.`;
  return null;
}

/** Nazwa pliku bez znaków spoza ASCII (ścieżka w magazynie), np. „Dowód ząb.pdf” → „Dowod-zab”. */
const safeBase = (fileName: string) => {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ascii = base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return ascii || 'dokument';
};

/** Ścieżka pliku w magazynie: `<id pojazdu>/<znacznik>-<nazwa>.<rozszerzenie>`; `unique` — np. czas i losowy ciąg. */
export function vehicleDocumentPath(vehicleId: string, fileName: string, unique: string): string {
  const extension = vehicleDocumentExtension(fileName).replace(/[^a-z0-9]/g, '');
  const marker = unique.replace(/[^A-Za-z0-9_-]+/g, '') || 'plik';
  return `${vehicleId}/${marker}-${safeBase(fileName)}${extension ? `.${extension}` : ''}`;
}

/** Tytuły kilku plików dodanych naraz bez łączenia w jeden PDF (np. Word i zdjęcie): „Dowód (1/2)”, „Dowód (2/2)”. */
export const vehicleDocumentPartTitle = (title: string, index: number, count: number) =>
  count > 1 ? `${title} (${index + 1}/${count})` : title;

export type VehicleDocumentExpiryState = 'none' | 'valid' | 'expiring' | 'expired';
export type VehicleDocumentExpiry = { state: VehicleDocumentExpiryState; days: number | null; label: string };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2026-12-31` → `31.12.2026`. */
export const vehicleDocumentDay = (value: string | null | undefined) => {
  const match = DAY.exec((value || '').slice(0, 10));
  return match ? `${match[3]}.${match[2]}.${match[1]}` : '';
};

const dayWord = (days: number) => (days === 1 ? 'dzień' : 'dni');

/** Stan terminu ważności liczony od dzisiejszej daty (kalendarzowo). */
export function vehicleDocumentExpiry(expiryDate: string | null | undefined, today: Date = new Date()): VehicleDocumentExpiry {
  const match = DAY.exec((expiryDate || '').slice(0, 10));
  if (!match) return { state: 'none', days: null, label: '' };
  const end = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((end - start) / 86_400_000);
  const day = vehicleDocumentDay(expiryDate);
  if (days < 0) return { state: 'expired', days, label: `Wygasł ${day}` };
  if (days === 0) return { state: 'expiring', days, label: 'Wygasa dziś' };
  if (days <= VEHICLE_DOCUMENT_EXPIRING_DAYS) return { state: 'expiring', days, label: `Wygasa za ${days} ${dayWord(days)}` };
  return { state: 'valid', days, label: `Ważny do ${day}` };
}

/** Rozmiar pliku: „850 KB”, „2,4 MB”. */
export function vehicleDocumentSize(bytes: number | null | undefined): string {
  const value = Number(bytes) || 0;
  if (value <= 0) return '';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Rodzaj pliku do ikony: PDF, zdjęcie albo inny dokument. */
export function vehicleDocumentKind(fileName: string | null | undefined, type?: string | null): 'pdf' | 'image' | 'file' {
  const mime = vehicleDocumentMime(fileName || '', type) || '';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  return 'file';
}

type SortableDocument = { type: string; expiry_date?: string | null; created_at?: string | null; title?: string | null };

/** Kolejność listy: rodzaj (jak `VEHICLE_DOCUMENT_TYPES`), w rodzaju najdłużej ważne i najnowsze na górze. */
export function compareVehicleDocuments(left: SortableDocument, right: SortableDocument): number {
  const type = vehicleDocumentTypeOrder(left.type) - vehicleDocumentTypeOrder(right.type);
  if (type !== 0) return type;
  const expiry = (right.expiry_date || '').localeCompare(left.expiry_date || '');
  if (expiry !== 0) return expiry;
  const created = (right.created_at || '').localeCompare(left.created_at || '');
  if (created !== 0) return created;
  return (left.title || '').localeCompare(right.title || '', 'pl');
}

/**
 * Najważniejsze dokumenty pojazdu (dowód, polisa, przegląd): czy są i do kiedy ważne — najdłużej ważny dokument
 * danego rodzaju; brak terminu liczy się jak dokument bezterminowy.
 */
export function vehicleEssentialDocuments(
  documents: { type: string; expiry_date?: string | null }[],
  today: Date = new Date(),
): { type: VehicleDocumentType; label: string; present: boolean; expiry: VehicleDocumentExpiry }[] {
  return VEHICLE_DOCUMENT_TYPES.filter((option) => option.essential).map((option) => {
    const own = documents.filter((document) => document.type === option.value);
    if (!own.length) return { type: option.value, label: option.label, present: false, expiry: { state: 'none', days: null, label: '' } };
    const open = own.find((document) => !document.expiry_date);
    if (open) return { type: option.value, label: option.label, present: true, expiry: { state: 'none', days: null, label: '' } };
    const latest = own.reduce((best, document) => ((document.expiry_date || '') > (best.expiry_date || '') ? document : best));
    return { type: option.value, label: option.label, present: true, expiry: vehicleDocumentExpiry(latest.expiry_date, today) };
  });
}
