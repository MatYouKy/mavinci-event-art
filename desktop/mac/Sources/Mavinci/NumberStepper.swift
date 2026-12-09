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
    /// Pole liczby ze strzałkami góra / dół obok (natywny `Stepper`). `disabled` — strzałki wyłączone razem z polem.
    func numberStepper(_ value: Binding<Double>, step: Double = 1, in range: ClosedRange<Double> = NumberStep.any,
                       disabled: Bool = false) -> some View {
        HStack(spacing: 2) {
            self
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

    /// Pole liczby całkowitej ze strzałkami góra / dół obok.
    func numberStepper(_ value: Binding<Int>, step: Int = 1, in range: ClosedRange<Int> = Int(Int32.min)...Int(Int32.max),
                       disabled: Bool = false) -> some View {
        HStack(spacing: 2) {
            self
            Stepper("", onIncrement: { value.wrappedValue = NumberStep.next(value.wrappedValue, step: step, up: true, in: range) },
                    onDecrement: { value.wrappedValue = NumberStep.next(value.wrappedValue, step: step, up: false, in: range) })
                .labelsHidden()
                .accessibilityLabel("Zmień wartość")
                .disabled(disabled)
        }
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
            TextField(title, value: $value, format: .number.precision(.fractionLength(digits)))
                .labelsHidden()
                .numberStepper($value, step: step, in: range)
        }
    }
}
