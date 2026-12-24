import PDFKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: Okno „Dodaj dokument spoza KSeF” (Finanse → Wszystkie dokumenty)
//
// Osobne okno macOS (`FormWindows.swift`, rodzaj `.externalDocument`): z lewej plik dokumentu — podgląd PDF albo zdjęć stron,
// przeciąganie z Findera, „Wybierz plik…”, „Skaner…” (`DocumentScannerSheet`), „Z iPhone'a” (Continuity Camera) i „Wklej”;
// z prawej odczyt AI, możliwe duplikaty (z podglądem istniejącego dokumentu) i formularz jak w CRM (`InvoiceFormModal`).
// „Zapisz i dodaj następny” zostawia okno otwarte dla kolejnego dokumentu. Dane i czynności: `ExternalDocumentModel.swift`.

@MainActor struct ExternalDocumentWindow: View {
    let request: ExternalDocumentRequest
    @ObservedObject var store: FinanceBankStore
    @EnvironmentObject private var state: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @StateObject private var model: ExternalDocumentModel
    @State private var importing = false
    @State private var scanning = false
    @State private var preview: BankPreviewItem?
    @State private var dropTargeted = false
    /// Przycisk, którym zapisywano („Zapisz i dodaj następny”) — powtórzony po „Zapisz mimo to”.
    @State private var pendingNext = false

    private static let warning = CrmTheme.rgb(0xfcd34d)
    private static let danger = CrmTheme.rgb(0xfca5a5)

    init(request: ExternalDocumentRequest, store: FinanceBankStore) {
        self.request = request
        _store = ObservedObject(wrappedValue: store)
        _model = StateObject(wrappedValue: ExternalDocumentModel(request: request))
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            Divider()
            if model.setup == nil {
                loading
            } else {
                HStack(spacing: 0) {
                    documentPane.frame(minWidth: 420, idealWidth: 600, maxWidth: .infinity, maxHeight: .infinity)
                    Divider()
                    formPane.frame(minWidth: 520, idealWidth: 620, maxWidth: 700, maxHeight: .infinity)
                }
                Divider()
                footer
            }
        }
        .frame(minWidth: 1000, idealWidth: 1280, maxWidth: .infinity, minHeight: 680, idealHeight: 880, maxHeight: .infinity)
        .background(theme.page)
        .navigationTitle(windowTitle)
        .overlay { if let working = model.working { PendingOverlay(text: working) } }
        .interactiveDismissDisabled(model.working != nil)
        .task {
            model.workspace = state
            model.bank = store
            await model.load()
        }
        .task(id: model.draft.duplicateQuery) { await model.checkDuplicates() }
        .onChange(of: reviewKey) { model.paymentReviewed = false }
        .onDisappear { model.close() }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, .image], allowsMultipleSelection: true) { result in
            switch result {
            case .success(let urls): Task { await model.choose(urls) }
            case .failure(let error): model.problem = error.localizedDescription
            }
        }
        .sheet(isPresented: $scanning) {
            DocumentScannerSheet(title: "Skanuj dokument", intro: ExternalDocumentText.scanIntro, maxBytes: model.limits.fileBytes) { data, pages in
                Task { await model.scanned(data, pages: pages) }
            }
        }
        .sheet(item: $preview) { item in BankPreviewSheet(item: item, store: store) }
        .confirmationDialog("Ten dokument może już być w CRM", isPresented: $model.confirmDuplicate, titleVisibility: .visible) {
            Button("Zapisz mimo to", role: .destructive) {
                model.acknowledged = true
                Task { await save(next: pendingNext) }
            }
            Button("Wróć do formularza", role: .cancel) {}
        } message: {
            Text(duplicateMessage)
        }
    }

    /// Zmiana kwot, waluty albo daty zapłaty — potwierdzenie płatności po odczycie AI trzeba powtórzyć (jak w CRM).
    private var reviewKey: String {
        let draft = model.draft
        return [draft.gross, draft.currency, draft.paidAmount, draft.paymentDate, draft.bankDebit].joined(separator: "|")
    }

    private var duplicateMessage: String {
        let lines = model.blockingDuplicates.prefix(3).map { "• " + $0.reason + "\n  " + ExtText.duplicateLine($0) }
        return (lines + ["", "Zapisz tylko, jeśli to na pewno inny dokument (np. kolejna rata albo korekta)."]).joined(separator: "\n")
    }

    /// Tytuł: dodanie, edycja albo kopia (u546).
    private var windowTitle: String {
        request.isEdit ? "Edytuj dokument spoza KSeF" : request.copyFromID != nil ? "Duplikuj dokument spoza KSeF" : "Dodaj dokument spoza KSeF"
    }

    // MARK: Nagłówek
    private var header: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(windowTitle).font(.title2.bold())
            if request.isEdit {
                Text(model.bankLinks > 0
                     ? "Dokument jest powiązany z płatnościami z wyciągu (\(model.bankLinks)). Zmiana kwoty albo statusu przeliczy rozliczenie — sprawdź potem uzgodnienie wyciągów."
                     : "Zmień dane dokumentu. Nowy plik zastąpi dotychczasowy.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            } else if let copied = model.copiedFrom {
                Text("Kopia dokumentu \(copied) — uzupełnij numer i datę nowego dokumentu oraz dołącz jego plik.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            } else {
            Text(request.onSaved == nil
                 ? "Faktura zagraniczna, paragon, polisa, umowa albo nota — z pliku, skanera albo iPhone'a. Dane odczyta AI, a CRM sprawdzi, czy taki dokument już nie istnieje."
                 : "Po zapisie dokument wróci do „Dodaj fakturę kosztową” w podsumowaniu eventu — tam wybierzesz część i rodzaj kosztu.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding([.horizontal, .top], 20).padding(.bottom, 10)
    }

    @ViewBuilder private var loading: some View {
        if let error = model.loadError {
            ContentUnavailableView {
                Label("Nie można dodać dokumentu", systemImage: "exclamationmark.triangle")
            } description: { Text(error) } actions: {
                Button("Spróbuj ponownie") { Task { await model.load() } }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ProgressView("Przygotowanie formularza…").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    // MARK: Plik dokumentu
    private var documentPane: some View {
        VStack(spacing: 0) {
            if let file = model.file {
                HStack(spacing: 8) {
                    Image(systemName: "doc.text.fill").foregroundStyle(theme.accent)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(file.name).lineLimit(1).truncationMode(.middle)
                        Text("\(DocumentScanner.pagesLabel(file.pages)) · \(ExtText.size(file.bytes))\(model.uploaded == nil ? " · nie wysłano" : "")")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 8)
                    Button { Task { await model.reread() } } label: { Label("Odczytaj ponownie", systemImage: "sparkles") }
                        .disabled(model.uploaded == nil || model.working != nil)
                        .help("Odczyt AI jeszcze raz (np. po zmianie działalności albo błędzie usługi)")
                    Button(role: .destructive) { model.removeFile() } label: { Label("Usuń plik", systemImage: "trash") }
                        .disabled(model.working != nil)
                }
                .controlSize(.small)
                .padding(.horizontal, 14).padding(.vertical, 8)
                Divider()
            }
            Group {
                if let pdf = model.pdf {
                    ChatPDFView(document: pdf)
                } else if !model.images.isEmpty {
                    ScrollView {
                        VStack(spacing: 14) {
                            ForEach(Array(model.images.enumerated()), id: \.offset) { _, image in
                                Image(nsImage: image).resizable().scaledToFit().frame(maxWidth: .infinity)
                                    .shadow(color: .black.opacity(0.25), radius: 6, y: 2)
                            }
                        }
                        .padding(16)
                    }
                } else {
                    VStack(spacing: 0) {
                        if let name = model.existingFileName { existingFile(name) }
                        emptyDocument
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .overlay {
                if dropTargeted {
                    RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(theme.accent, lineWidth: 2).padding(8).allowsHitTesting(false)
                }
            }
            .dropDestination(for: URL.self) { urls, _ in
                let files = urls.filter(\.isFileURL)
                guard !files.isEmpty, model.working == nil else { return false }
                Task { await model.choose(files) }
                return true
            } isTargeted: { dropTargeted = $0 }
            if model.file != nil {
                Divider()
                HStack(spacing: 8) {
                    Text("Zamień plik:").font(.caption).foregroundStyle(.secondary)
                    sourceButtons
                    Spacer(minLength: 0)
                }
                .controlSize(.small)
                .padding(.horizontal, 14).padding(.vertical, 8)
            }
        }
    }

    /// Edycja: plik już wgrany do dokumentu — zostaje, dopóki nie dodasz nowego albo go nie usuniesz (u546).
    private func existingFile(_ name: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: model.removeExistingFile ? "doc.badge.ellipsis" : "doc.text.fill")
                .foregroundStyle(model.removeExistingFile ? Color.secondary : theme.accent)
            VStack(alignment: .leading, spacing: 1) {
                Text(model.removeExistingFile ? "Plik zostanie usunięty przy zapisie" : "Wgrany plik dokumentu").font(.callout.weight(.medium))
                Text(name).font(.caption).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
            }
            Spacer(minLength: 8)
            if model.removeExistingFile {
                Button("Zachowaj plik") { model.removeExistingFile = false }
            } else {
                Button(role: .destructive) { model.removeExistingFile = true } label: { Label("Usuń plik", systemImage: "trash") }
            }
        }
        .controlSize(.small)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(Color.primary.opacity(0.04))
    }

    private var emptyDocument: some View {
        VStack(spacing: 14) {
            Image(systemName: "doc.viewfinder").font(.system(size: 46, weight: .light)).foregroundStyle(theme.accent)
            Text("Plik dokumentu").font(.title3).textCase(.uppercase)
            Text("Przeciągnij tutaj PDF albo zdjęcia stron z Findera, wybierz plik, zeskanuj dokument skanerem albo zrób zdjęcie lub skan iPhone'em. Po dodaniu pliku AI odczyta dane, a CRM sprawdzi, czy taki dokument już nie istnieje.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary).frame(maxWidth: 440).fixedSize(horizontal: false, vertical: true)
            sourceButtons
            Text(ExternalDocumentText.sourcesHint).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                .frame(maxWidth: 440).fixedSize(horizontal: false, vertical: true)
        }
        .padding(30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color.secondary.opacity(0.35), style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
                .padding(16)
        }
    }

    /// Źródła pliku: Finder, skaner (ImageCaptureCore i skanery sieciowe), iPhone / iPad (Continuity Camera), schowek.
    private var sourceButtons: some View {
        HStack(spacing: 8) {
            Button { importing = true } label: { Label("Wybierz plik…", systemImage: "folder") }
            Button { scanning = true } label: { Label("Skaner…", systemImage: "scanner") }
                .help("Skaner podłączony do Maca albo w sieci — kilka stron w jeden PDF")
            ContinuityCameraButton { item in Task { await model.continuity(item) } }
                .fixedSize()
            Button { Task { await model.paste() } } label: { Label("Wklej", systemImage: "doc.on.clipboard") }
                .help("PDF albo zdjęcie ze schowka — także skopiowane na iPhonie (wspólny schowek)")
        }
        .disabled(model.working != nil || model.draft.companyID.isEmpty)
    }

    // MARK: Formularz
    private var formPane: some View {
        Form {
            if !model.duplicates.isEmpty { duplicatesSection }
            if model.file != nil { readingSection }
            documentSection
            sellerSection
            paymentSection
            amountsSection
            Section("Uwagi") {
                TextField("Uwagi", text: $model.draft.notes, axis: .vertical).lineLimit(2...5)
            }
        }
        .formStyle(.grouped)
    }

    private var duplicatesSection: some View {
        let blocking = !model.blockingDuplicates.isEmpty
        return Section {
            ForEach(model.duplicates) { item in duplicateRow(item) }
            if blocking {
                Text(model.acknowledged
                     ? "Zapiszesz dokument mimo możliwego duplikatu."
                     : "Sprawdź podgląd istniejącego dokumentu. Zapis zapyta o potwierdzenie.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        } header: {
            Label(blocking ? "Ten dokument może już być w CRM" : "Podobne dokumenty w CRM", systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(blocking ? Self.danger : Self.warning)
        }
    }

    private func duplicateRow(_ item: ExtDuplicate) -> some View {
        let color = item.blocking ? Self.danger : Self.warning
        return HStack(alignment: .top, spacing: 10) {
            Image(systemName: item.source == "ksef" ? "building.columns" : "doc.on.doc").foregroundStyle(color).frame(width: 18)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.reason).font(.callout.weight(.medium)).foregroundStyle(color).fixedSize(horizontal: false, vertical: true)
                Text(ExtText.duplicateLine(item)).font(.caption).foregroundStyle(.secondary).lineLimit(2).textSelection(.enabled)
                if let company = item.companyName {
                    Text("W działalności \(company).").font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 8)
            if item.previewable {
                Button("Podgląd") { Task { preview = await store.preview(source: item.source, id: item.documentID) } }
                    .controlSize(.small)
            }
        }
    }

    @ViewBuilder private var readingSection: some View {
        Section("Odczyt dokumentu (AI)") {
            if let error = model.readingError {
                Label(error, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(Self.warning)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let reading = model.reading {
                Label("AI uzupełniło pola — porównaj je z podglądem dokumentu.", systemImage: "sparkles").font(.caption)
                if let buyer = buyerText(reading) {
                    LabeledContent("Nabywca na dokumencie", value: buyer).font(.caption)
                }
                if let vat = reading.amountVat {
                    LabeledContent("VAT na dokumencie", value: FinFormat.money(vat, model.draft.currency)).font(.caption)
                }
                ForEach(reading.warnings, id: \.self) { warning in
                    Label(warning, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(Self.warning)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else if model.readingError == nil && model.uploaded == nil {
                Text("Plik nie został jeszcze wysłany.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func buyerText(_ reading: ExtReading) -> String? {
        var parts: [String] = []
        if let name = reading.buyerName { parts.append(name) }
        if let nip = reading.buyerNip { parts.append("NIP " + nip) }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    private var documentSection: some View {
        Section("Dokument") {
            Picker("Rodzaj dokumentu", selection: Binding(get: { model.draft.kind }, set: { model.setKind($0) })) {
                ForEach(model.setup?.kinds ?? []) { kind in Text(kind.label).tag(kind.value) }
            }
            Text(model.draft.kindHint).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if model.draft.isContract { contractFields }
            Picker("Działalność", selection: $model.draft.companyID) {
                if model.draft.companyID.isEmpty { Text("Wybierz działalność").tag("") }
                ForEach(model.companies) { company in Text(company.name).tag(company.id) }
            }
            Picker("Kategoria kosztu", selection: $model.draft.categoryID) {
                Text("Rozpoznaj automatycznie").tag("")
                ForEach(model.setup?.categories ?? []) { category in Text(category.name).tag(category.id) }
            }
        }
    }

    @ViewBuilder private var contractFields: some View {
        Picker("Zakres umowy", selection: $model.draft.contractTerm) {
            Text("Na czas określony").tag("fixed")
            Text("Na czas nieokreślony").tag("indefinite")
        }
        .pickerStyle(.segmented)
        dateField("Początek obowiązywania", \.contractStart)
        if model.draft.contractTerm == "indefinite" {
            Picker("Zakończenie", selection: $model.draft.contractEnding) {
                Text("Bez daty zakończenia").tag(false)
                Text("Umowa się kończy").tag(true)
            }
            .pickerStyle(.segmented)
        }
        if model.draft.contractNeedsEnd {
            dateField("Koniec obowiązywania (włącznie)", \.contractEnd, fallback: model.draft.contractStart)
        }
        Text(model.draft.contractTerm == "fixed"
             ? "Umowa na czas określony nie jest automatycznie dodawana do kolejnych miesięcy. Daty opisują jej rzeczywisty okres obowiązywania."
             : "Ta sama umowa będzie widoczna w kolejnych miesiącach od daty początku do daty zakończenia włącznie. Nie tworzymy kopii dokumentu, nowych faktur ani automatycznych płatności.")
            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
    }

    private var sellerSection: some View {
        Section("Wystawca") {
            if !(model.setup?.sellers.isEmpty ?? true) {
                TextField(model.draft.isInvoiceDocument ? "Zapisany sprzedawca" : "Zapisany wystawca / kontrahent",
                          text: $model.sellerQuery, prompt: Text("Szukaj po nazwie lub NIP…"))
                ForEach(model.sellerMatches) { seller in
                    Button { model.selectSeller(seller) } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(seller.name)
                                Text([seller.nip.isEmpty ? "" : "NIP \(seller.nip)", seller.count > 1 ? "użyto \(seller.count)×" : ""]
                                    .filter { !$0.isEmpty }.joined(separator: " · "))
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Image(systemName: "arrow.down.left.circle").foregroundStyle(theme.accent)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            TextField(model.draft.issuerLabel, text: $model.draft.sellerName)
            HStack(spacing: 8) {
                TextField(model.draft.nipLabel, text: $model.draft.sellerNip, prompt: Text("NIP lub zagraniczny VAT ID"))
                Button { Task { await model.fetchRegistry() } } label: {
                    if model.registryLoading { ProgressView().controlSize(.small) } else { Label("GUS", systemImage: "magnifyingglass") }
                }
                .disabled(model.registryLoading)
                .help("Pobierz nazwę firmy z GUS lub Białej Listy VAT")
            }
            TextField(model.draft.numberLabel, text: $model.draft.number)
            TextField(model.draft.labelLabel, text: $model.draft.label)
            if !model.draft.isPolicy {
                TextField("Numer konta u sprzedawcy (opcjonalnie)", text: $model.draft.accountRef, prompt: Text("np. Google Ads 970-187-1913"))
                    .help("Numer konta albo klienta u sprzedawcy z tytułu płatności (np. „GOOGLE *ADS 9701871913”) — uzgodnienie wyciągów podpowie ten dokument, także fakturę zbiorczą za kilka płatności.")
            }
            dateField(model.draft.dateLabel, \.date)
        }
    }

    private var paymentSection: some View {
        Section("Płatność") {
            Picker("Sposób płatności", selection: $model.draft.paymentMethod) {
                ForEach(model.setup?.paymentMethods ?? [], id: \.self) { method in Text(method).tag(method) }
            }
            Picker("Status płatności", selection: Binding(get: { model.draft.paymentStatus }, set: { model.setStatus($0) })) {
                ForEach(ExtText.paymentStatuses, id: \.0) { status in Text(status.1).tag(status.0) }
            }
            if model.draft.isPaid { dateField("Data zapłaty", \.paymentDate) }
            if model.draft.paymentStatus == "partially_paid" {
                TextField("Zapłacona kwota (\(model.draft.currency))", text: $model.draft.paidAmount, prompt: Text("0,00"))
                Text("Ta kwota jest potrzebna, aby kolejne przelewy rozliczały wyłącznie pozostałe saldo.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if model.aiApplied {
                Button { model.paymentReviewed.toggle() } label: {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: model.paymentReviewed ? "checkmark.square.fill" : "square")
                            .foregroundStyle(model.paymentReviewed ? theme.accent : Self.warning)
                        Text("Sprawdziłem status płatności oraz datę i kwotę zapłaty, jeśli dotyczą dokumentu. AI odczytuje treść dokumentu, ale nie potwierdza jego opłacenia.")
                            .font(.caption).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(model.paymentReviewed ? .isSelected : [])
            }
        }
    }

    private var amountsSection: some View {
        Section("Kwoty") {
            TextField("Kwota netto", text: $model.draft.net, prompt: Text("jeśli podana na dokumencie"))
            TextField(model.draft.grossLabel, text: $model.draft.gross)
            Picker("Waluta", selection: $model.draft.currency) {
                ForEach(currencies, id: \.0) { currency in Text(currency.1).tag(currency.0) }
            }
            if model.draft.currency != "PLN" || !model.draft.bankDebit.isEmpty {
                TextField("Kwota pobrana z konta (PLN)", text: $model.draft.bankDebit, prompt: Text("Opcjonalnie, np. 3 279,99"))
            }
        }
    }

    private var currencies: [(String, String)] {
        let list = ExtText.currencies
        return list.contains(where: { $0.0 == model.draft.currency }) ? list : list + [(model.draft.currency, model.draft.currency)]
    }

    /// Pole daty („rrrr-MM-dd” w formularzu; puste — `fallback` albo dziś).
    private func dateField(_ title: String, _ key: WritableKeyPath<ExtDraft, String>, fallback: String = "") -> some View {
        DatePicker(title, selection: Binding(
            get: { FinanceText.dayDate(model.draft[keyPath: key]) ?? FinanceText.dayDate(fallback) ?? Date() },
            set: { model.draft[keyPath: key] = FinanceText.dayString($0) }
        ), displayedComponents: .date)
        .environment(\.timeZone, MeetingDates.zone)
        .environment(\.locale, Locale(identifier: "pl_PL"))
    }

    // MARK: Zapis
    private var footer: some View {
        HStack(spacing: 10) {
            if let problem = model.problem {
                Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red).font(.callout)
                    .lineLimit(3).textSelection(.enabled)
            } else if model.needsPaymentReview {
                Label("Po odczycie AI potwierdź status i datę płatności (sekcja „Płatność”).", systemImage: "checkmark.square")
                    .font(.caption).foregroundStyle(Self.warning)
            } else if model.file == nil && (model.existingFileName == nil || model.removeExistingFile) {
                Label("Bez pliku zapiszesz same dane — dołącz PDF, skan albo zdjęcie, jeśli je masz.", systemImage: "info.circle")
                    .font(.caption).foregroundStyle(.secondary)
            } else if model.added > 0 {
                Label("Dodane w tym oknie: \(model.added)", systemImage: "checkmark.circle").font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            if model.checkingDuplicates {
                ProgressView().controlSize(.small).help("Sprawdzanie, czy taki dokument już jest w CRM…")
            }
            Button(model.added > 0 ? "Zamknij" : "Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
            if request.onSaved == nil && !request.isEdit {
                Button("Zapisz i dodaj następny") { Task { await save(next: true) } }
                    .disabled(model.working != nil)
            }
            Button(request.isEdit ? "Zapisz zmiany" : "Zapisz dokument") { Task { await save(next: false) } }
                .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(model.working != nil)
        }
        .padding(16)
    }

    private func save(next: Bool) async {
        pendingNext = next
        if await model.save(next: next), !next { dismiss() }
    }
}

enum ExternalDocumentText {
    static let scanIntro = "Połóż dokument na szybie albo w podajniku skanera. Kilka stron połączy się w jeden PDF, który od razu odczyta AI."
    static let sourcesHint = "„Z iPhone'a” działa z iPhone'em lub iPadem w pobliżu (to samo konto Apple, Wi-Fi i Bluetooth): „Zrób zdjęcie” albo „Skanuj dokumenty”. Kilka zdjęć to strony jednego dokumentu."
}
