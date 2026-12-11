import AppKit
import SwiftUI

/// Strzałki góra / dół przy polach liczb (u464) — jak w polach liczbowych przeglądarki (`<input type="number">` w CRM): natywny
/// `Stepper` obok pola. Kliknięcie zmienia wartość o krok, przyciągniętą do siatki kroku (jak w przeglądarce: 1,23 przy kroku
/// 0,05 → 1,25 w górę, 1,20 w dół), w zakresie pola. Wpisywanie w polu działa jak dotąd.
enum NumberStep {
    /// Zakres „bez ograniczeń” — granice pilnuje samo pole (zapis wartości).
    static let any: ClosedRange<Double> = -1_000_000_000...1_000_000_000

    /// Następna wartość po kliknięciu strzałki; bez szumu zmiennoprzecinkowego (0,1 + 0,2).
    static func next(_ value: Double, step: Double, up: Bool, in range: ClosedRange<Double>) -> Double {
        let start = value.isFinite ? value : 0
        guard step > 0, step.isFinite else { return Swift.min(range.upperBound, Swift.max(range.lowerBound, start)) }
        let ratio = start / step
        let near = ratio.rounded()
        // Wartość na siatce — o krok dalej; poza siatką — do najbliższej wartości siatki w tę stronę.
        let base = abs(ratio - near) < 1e-6 ? near : (up ? ratio.rounded(.down) : ratio.rounded(.up))
        let raw = (base + (up ? 1 : -1)) * step
        let digits = Swift.max(0.0, -log10(step).rounded(.down)) + 3
        let scale = pow(10.0, digits)
        let clean = (raw * scale).rounded() / scale
        return Swift.min(range.upperBound, Swift.max(range.lowerBound, clean))
    }

    /// Następna liczba całkowita (krok `step`, przyciągnięta do jego wielokrotności, w zakresie).
    static func next(_ value: Int, step: Int, up: Bool, in range: ClosedRange<Int>) -> Int {
        let s = Swift.max(1, step)
        let rest = ((value % s) + s) % s
        let base = rest == 0 ? value : (up ? value - rest : value + s - rest)
        let raw = up ? base + s : base - s
        return Swift.min(range.upperBound, Swift.max(range.lowerBound, raw))
    }
}

extension View {
    /// Pole liczby ze strzałkami góra / dół obok (natywny `Stepper`). `disabled` — strzałki wyłączone razem z polem. Od u497 także
    /// strzałki góra / dół z klawiatury, gdy pole ma fokus (z Shift — o 10 kroków).
    func numberStepper(_ value: Binding<Double>, step: Double = 1, in range: ClosedRange<Double> = NumberStep.any,
                       disabled: Bool = false) -> some View {
        HStack(spacing: 2) {
            self.background {
                NumberArrowKeys(disabled: disabled) { current, up, fast in
                    let next = NumberStep.next(current ?? value.wrappedValue, step: fast ? step * 10 : step, up: up, in: range)
                    value.wrappedValue = next
                    return next
                }
            }
            Stepper("", onIncrement: { value.wrappedValue = NumberStep.next(value.wrappedValue, step: step, up: true, in: range) },
                    onDecrement: { value.wrappedValue = NumberStep.next(value.wrappedValue, step: step, up: false, in: range) })
                .labelsHidden()
                .accessibilityLabel("Zmień wartość")
                .disabled(disabled)
        }
    }

    /// Jak wyżej, wartość opcjonalna: puste pole liczy się jako 0.
    func numberStepper(_ value: Binding<Double?>, step: Double = 1, in range: ClosedRange<Double> = NumberStep.any,
                       disabled: Bool = false) -> some View {
        let number = Binding<Double>(get: { value.wrappedValue ?? 0 }, set: { value.wrappedValue = $0 })
        return numberStepper(number, step: step, in: range, disabled: disabled)
    }

    /// Pole liczby całkowitej ze strzałkami góra / dół obok (i z klawiatury, jak wyżej).
    func numberStepper(_ value: Binding<Int>, step: Int = 1, in range: ClosedRange<Int> = Int(Int32.min)...Int(Int32.max),
                       disabled: Bool = false) -> some View {
        HStack(spacing: 2) {
            self.background {
                NumberArrowKeys(disabled: disabled) { current, up, fast in
                    let start = current.map { Int(Swift.min(Double(range.upperBound), Swift.max(Double(range.lowerBound), $0)).rounded()) }
                    let next = NumberStep.next(start ?? value.wrappedValue, step: fast ? step * 10 : step, up: up, in: range)
                    value.wrappedValue = next
                    return Double(next)
                }
            }
            Stepper("", onIncrement: { value.wrappedValue = NumberStep.next(value.wrappedValue, step: step, up: true, in: range) },
                    onDecrement: { value.wrappedValue = NumberStep.next(value.wrappedValue, step: step, up: false, in: range) })
                .labelsHidden()
                .accessibilityLabel("Zmień wartość")
                .disabled(disabled)
        }
    }
}

/// Strzałki góra / dół z klawiatury w polu z `numberStepper` (u497). Widok w tle pola (ta sama ramka) słucha klawiszy okna:
/// gdy edytowane jest pole, którego środek leży w tej ramce, strzałka zmienia wartość od liczby wpisanej w polu (bez wpisu —
/// od wartości) i od razu pokazuje nową w polu, kursor zostaje w polu. Pole wyłączone — strzałki jak zwykle w tekście.
private struct NumberArrowKeys: NSViewRepresentable {
    let disabled: Bool
    /// Nowa wartość po strzałce: (liczba wpisana w polu albo `nil`, w górę, o 10 kroków) → zapisana wartość.
    let change: (Double?, Bool, Bool) -> Double

    func makeNSView(context: Context) -> NumberArrowKeysView { NumberArrowKeysView() }

    func updateNSView(_ view: NumberArrowKeysView, context: Context) {
        view.enabled = !disabled && context.environment.isEnabled
        view.change = change
    }
}

final class NumberArrowKeysView: NSView {
    var enabled = true
    var change: ((Double?, Bool, Bool) -> Double)?
    private var monitor: Any?

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        guard window != nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            let handled = MainActor.assumeIsolated { () -> Bool in self?.arrow(event) ?? false }
            return handled ? nil : event
        }
    }

    private func arrow(_ event: NSEvent) -> Bool {
        guard enabled, let change, let window, event.window === window, !isHiddenOrHasHiddenAncestor else { return false }
        let up: Bool
        switch event.keyCode {
        case 126: up = true
        case 125: up = false
        default: return false
        }
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask).subtracting([.numericPad, .function])
        guard flags.subtracting(.shift).isEmpty,
              let editor = window.firstResponder as? NSTextView, editor.isFieldEditor,
              let field = editor.delegate as? NSTextField, field.window === window else { return false }
        let mine = convert(bounds, to: nil)
        let own = field.convert(field.bounds, to: nil)
        guard mine.contains(NSPoint(x: own.midX, y: own.midY)) else { return false }
        let value = change(NumberText.lenient(editor.string), up, flags.contains(.shift))
        // Pole z tekstem (`TextField(text:)`) pokaże nową wartość samo; pole z wartością (`TextField(value:format:)`) w trakcie
        // edycji nie odświeża tekstu — wtedy nowa liczba trafia do pola tutaj (separator dziesiętny systemu, jak w polu).
        DispatchQueue.main.async { [weak editor, weak field] in
            MainActor.assumeIsolated {
                guard let editor, let field, editor.window?.firstResponder === editor, (editor.delegate as? NSTextField) === field else { return }
                if let shown = NumberText.lenient(editor.string), abs(shown - value) < 1e-9 { return }
                let text = NumberText.format(value, 0...6)
                editor.string = text
                editor.setSelectedRange(NSRange(location: (text as NSString).length, length: 0))
            }
        }
        return true
    }
}

/// Pole liczby w formularzu (`Form`) ze strzałkami: tytuł jak przy `TextField(tytuł, value:)` (w kolumnie etykiet), pole
/// i strzałki po prawej; `digits` — miejsca po przecinku w polu.
struct NumberStepperRow: View {
    let title: String
    @Binding var value: Double
    var step: Double = 1
    var range: ClosedRange<Double> = 0...NumberStep.any.upperBound
    var digits: ClosedRange<Int> = 0...2

    var body: some View {
        LabeledContent(title) {
            // Od u497 pole ze strzałkami z klawiatury (`NumberField`).
            NumberField(title: title, value: $value, step: step, range: range, digits: digits)
        }
    }
}

// MARK: Pole liczby ze strzałkami z klawiatury i suwakiem (u497)

/// Tekst liczby w polu: wpisywanie z przecinkiem albo kropką, bez spacji; wyświetlanie z separatorem dziesiętnym systemu (jak
/// pozostałe pola liczb); `digits` — najmniej i najwięcej miejsc po przecinku.
enum NumberText {
    /// Separator dziesiętny z ustawień systemu (kropka albo przecinek — inne jak przecinek).
    static var separator: String { Locale.current.decimalSeparator == "." ? "." : "," }

    static func parse(_ text: String) -> Double? {
        let clean = text.replacingOccurrences(of: ",", with: ".").filter { !$0.isWhitespace }
        guard !clean.isEmpty, let value = Double(clean), value.isFinite else { return nil }
        return value
    }

    /// Liczba z tekstu dowolnego pola liczby (`numberStepper`): bez spacji i waluty; separator tysięcy z ustawień systemu (gdy to
    /// przecinek albo kropka, inny niż dziesiętny) pominięty; ostatni przecinek albo kropka — część dziesiętna.
    static func lenient(_ text: String) -> Double? {
        var clean = text.replacingOccurrences(of: "\u{2212}", with: "-")
        if let grouping = Locale.current.groupingSeparator, grouping == "," || grouping == ".", grouping != separator {
            clean = clean.replacingOccurrences(of: grouping, with: "")
        }
        clean = clean.filter { $0.isASCII && ($0.isNumber || $0 == "," || $0 == "." || $0 == "-") }
        if let last = clean.lastIndex(where: { $0 == "," || $0 == "." }) {
            let head = clean[..<last].filter { $0 != "," && $0 != "." }
            let tail = String(clean[clean.index(after: last)...])
            clean = head + "." + tail
        }
        guard !clean.isEmpty, let value = Double(clean), value.isFinite else { return nil }
        return value
    }

    static func format(_ value: Double, _ digits: ClosedRange<Int>) -> String {
        guard value.isFinite else { return "" }
        var text = String(format: "%.\(digits.upperBound)f", value)
        if text.contains(".") {
            var decimals = digits.upperBound
            while decimals > digits.lowerBound && text.hasSuffix("0") {
                text.removeLast()
                decimals -= 1
            }
            if text.hasSuffix(".") { text.removeLast() }
        }
        if text == "-0" { text = "0" }
        return text.replacingOccurrences(of: ".", with: separator)
    }

    /// Różnica mniejsza niż pół ostatniego miejsca po przecinku — ta sama liczba w polu.
    static func tolerance(_ digits: ClosedRange<Int>) -> Double { 0.5 * pow(10, -Double(digits.upperBound)) }
}

/// Pole liczby (u497): wpisywanie z przecinkiem albo kropką, strzałki góra / dół z klawiatury, gdy pole ma fokus, zmieniają
/// wartość o krok (z Shift — o 10 kroków), „−” / „+” obok (natywny `Stepper`). Wartość zapisuje Enter, wyjście z pola, strzałka
/// albo „−” / „+”; `live` — także każda poprawna liczba w trakcie pisania (np. razem z suwakiem).
struct NumberField: View {
    let title: String
    @Binding var value: Double
    var step: Double = 1
    var range: ClosedRange<Double> = NumberStep.any
    var digits: ClosedRange<Int> = 0...0
    var live = false
    var disabled = false

    var body: some View {
        HStack(spacing: 2) {
            NumberTextField(title: title, value: $value, step: step, range: range, digits: digits, live: live)
                .frame(minWidth: 44)
                .disabled(disabled)
            Stepper("", onIncrement: { value = NumberStep.next(value, step: step, up: true, in: range) },
                    onDecrement: { value = NumberStep.next(value, step: step, up: false, in: range) })
                .labelsHidden()
                .accessibilityLabel("Zmień wartość")
                .disabled(disabled)
        }
    }
}

/// Suwak z polem liczby (u497): suwak w zakresie `slider` (wartość przyciągnięta do kroku), pole — jak `NumberField`, w zakresie
/// `range` (może być szerszy niż suwak), zmiana na żywo.
struct SliderNumberField: View {
    let title: String
    @Binding var value: Double
    let slider: ClosedRange<Double>
    var step: Double = 1
    var range: ClosedRange<Double> = NumberStep.any
    var digits: ClosedRange<Int> = 0...0
    var disabled = false

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            HStack(spacing: 8) {
                Slider(value: Binding(get: { min(slider.upperBound, max(slider.lowerBound, value)) },
                                      set: { value = min(range.upperBound, max(range.lowerBound, ($0 / step).rounded() * step)) }),
                       in: slider)
                    .controlSize(.small)
                    .labelsHidden()
                    .accessibilityLabel(title)
                    .disabled(disabled)
                NumberField(title: title, value: $value, step: step, range: range, digits: digits, live: true, disabled: disabled)
                    .frame(width: 112)
            }
        }
    }
}

/// Pole tekstowe liczby (`NSTextField`): strzałki z klawiatury przez `control(_:textView:doCommandBy:)` — pole zostaje w edycji,
/// tekst w nim zmienia się od razu.
private struct NumberTextField: NSViewRepresentable {
    let title: String
    @Binding var value: Double
    let step: Double
    let range: ClosedRange<Double>
    let digits: ClosedRange<Int>
    let live: Bool

    final class Coordinator: NSObject, NSTextFieldDelegate {
        var parent: NumberTextField
        /// Wartość pokazana ostatnio w polu — w trakcie pisania tekst zmienia się tylko po zmianie wartości z zewnątrz.
        var shown: Double?
        init(_ parent: NumberTextField) { self.parent = parent }

        func controlTextDidChange(_ notification: Notification) {
            guard parent.live, let field = notification.object as? NSTextField, let number = NumberText.parse(field.stringValue),
                  parent.range.contains(number), abs(number - parent.value) > NumberText.tolerance(parent.digits) else { return }
            parent.value = number
        }

        func controlTextDidEndEditing(_ notification: Notification) {
            guard let field = notification.object as? NSTextField else { return }
            guard let number = NumberText.parse(field.stringValue) else {
                field.stringValue = NumberText.format(parent.value, parent.digits)
                return
            }
            let clamped = min(parent.range.upperBound, max(parent.range.lowerBound, number))
            if abs(clamped - parent.value) > NumberText.tolerance(parent.digits) { parent.value = clamped }
            field.stringValue = NumberText.format(clamped, parent.digits)
        }

        func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
            let move: (up: Bool, fast: Bool)
            switch selector {
            case #selector(NSResponder.moveUp(_:)): move = (true, false)
            case #selector(NSResponder.moveDown(_:)): move = (false, false)
            case #selector(NSResponder.moveUpAndModifySelection(_:)): move = (true, true)
            case #selector(NSResponder.moveDownAndModifySelection(_:)): move = (false, true)
            default: return false
            }
            let current = NumberText.parse(textView.string) ?? parent.value
            let next = NumberStep.next(current, step: move.fast ? parent.step * 10 : parent.step, up: move.up, in: parent.range)
            parent.value = next
            let text = NumberText.format(next, parent.digits)
            textView.string = text
            textView.setSelectedRange(NSRange(location: (text as NSString).length, length: 0))
            return true
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSTextField {
        let field = NSTextField(string: NumberText.format(value, digits))
        field.isBezeled = true
        field.bezelStyle = .roundedBezel
        field.usesSingleLineMode = true
        field.lineBreakMode = .byClipping
        field.cell?.isScrollable = true
        field.delegate = context.coordinator
        field.setAccessibilityLabel(title)
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return field
    }

    func updateNSView(_ field: NSTextField, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self
        let enabled = context.environment.isEnabled
        if field.isEnabled != enabled { field.isEnabled = enabled }
        let size = NumberTextField.controlSize(context.environment.controlSize)
        if field.controlSize != size {
            field.controlSize = size
            field.font = NSFont.systemFont(ofSize: NSFont.systemFontSize(for: size))
        }
        let tolerance = NumberText.tolerance(digits)
        let text = NumberText.format(value, digits)
        if let editor = field.currentEditor() as? NSTextView {
            // W trakcie pisania tekst zostaje (np. „1,” albo pusty); zmienia go tylko nowa wartość z zewnątrz (suwak, „+” / „−”),
            // chyba że pole już ją pokazuje.
            let changed = coordinator.shown.map { abs($0 - value) > tolerance } ?? true
            let typed = NumberText.parse(editor.string)
            if changed, typed.map({ abs($0 - value) > tolerance }) ?? true, editor.string != text {
                editor.string = text
                editor.setSelectedRange(NSRange(location: (text as NSString).length, length: 0))
            }
        } else if field.stringValue != text {
            field.stringValue = text
        }
        coordinator.shown = value
    }

    private static func controlSize(_ size: ControlSize) -> NSControl.ControlSize {
        switch size {
        case .mini: return .mini
        case .small: return .small
        case .large: return .large
        default: return .regular
        }
    }
}
