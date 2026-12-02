/*
 * Kilka plików dokumentu pojazdu (np. strony dowodu rejestracyjnego) → jeden PDF: strony z PDF bez zmian, zdjęcie JPG albo PNG
 * jako strona A4 w orientacji zdjęcia (zdjęcie w całości, bez ponownej kompresji). Ten sam kod w przeglądarce
 * (`VehicleDocumentsPanel`, pdf-lib ładowany dopiero przy łączeniu) i na serwerze CRM (`mergeVehicleDocument` w
 * `src/lib/native/fleet.ts` — łączenie dla aplikacji mobilnej). Mac łączy strony sam (PDFKit, `ScanPages.swift`).
 */

export type VehicleDocumentPdfPart = { name: string; bytes: Uint8Array };

/** A4 w punktach PDF. */
const A4 = { width: 595.28, height: 841.89 };

const isPdf = (bytes: Uint8Array) => bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
const isJpeg = (bytes: Uint8Array) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const isPng = (bytes: Uint8Array) => bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;

/** Czy plik da się dołączyć jako strony (PDF, JPG, PNG) — po zawartości. */
export const vehicleDocumentPdfMergeable = (bytes: Uint8Array) => isPdf(bytes) || isJpeg(bytes) || isPng(bytes);

/** Części w kolejności z listy → jeden PDF (bajty). Plik innego rodzaju — błąd z jego nazwą. */
export async function mergeVehicleDocumentPdf(parts: VehicleDocumentPdfPart[], title = 'Dokument pojazdu'): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const merged = await PDFDocument.create();
  merged.setTitle(title);
  merged.setCreator('Mavinci CRM');
  merged.setProducer('Mavinci CRM');
  for (const part of parts) {
    const { bytes, name } = part;
    if (isPdf(bytes)) {
      const source = await PDFDocument.load(bytes, { ignoreEncryption: true }).catch(() => {
        throw new Error(`${name}: nie udało się odczytać pliku PDF.`);
      });
      const pages = await merged.copyPages(source, source.getPageIndices());
      pages.forEach((page) => merged.addPage(page));
      continue;
    }
    if (!isJpeg(bytes) && !isPng(bytes)) {
      throw new Error(`${name}: w jeden PDF łączą się tylko pliki PDF oraz zdjęcia JPG i PNG.`);
    }
    const image = isJpeg(bytes) ? await merged.embedJpg(bytes) : await merged.embedPng(bytes);
    const landscape = image.width > image.height;
    const box = landscape ? { width: A4.height, height: A4.width } : A4;
    const scale = Math.min(box.width / image.width, box.height / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    const page = merged.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }
  if (merged.getPageCount() === 0) throw new Error('Brak stron do połączenia.');
  return merged.save();
}
