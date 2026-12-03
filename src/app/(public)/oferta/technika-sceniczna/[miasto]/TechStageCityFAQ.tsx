import { PolishCityCases } from '@/lib/polishCityCases';

function capitalize(value: string) {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

type Props = {
  cityCases: PolishCityCases;
  content: any;
};

// Domyślne pytania (bez treści z bazy) — tylko to, co potwierdzamy; nagłośnienie główne: Meyer Sound.
const defaultFAQ = [
  {
    question: 'Jakie systemy nagłośnienia oferujecie?',
    answer:
      'Pracujemy na systemie liniowym Meyer Sound LINA z subwooferami Meyer Sound. Mniejsze sale i konferencje nagłaśniamy kompaktowym zestawem; system dobieramy do liczby gości i akustyki pomieszczenia.',
  },
  {
    question: 'Czy zapewniacie technikę na wydarzenia plenerowe?',
    answer:
      'Tak. Na plener dobieramy nagłośnienie, oświetlenie i ekrany LED zewnętrzne, a zasilanie, zadaszenie i wariant na wypadek pogody ustalamy z organizatorem przed wydarzeniem.',
  },
  {
    question: 'Jakie ekrany LED możecie dostarczyć?',
    answer:
      'Dostarczamy ekrany LED wewnętrzne i zewnętrzne, totemy i telewizory. Wielkość i ustawienie ekranu dobieramy do sali, odległości widzów i programu wydarzenia.',
  },
  {
    question: 'Czy zapewniacie scenę?',
    answer:
      'Tak. Budujemy sceny z podestów Alustage w konfiguracji dopasowanej do sali lub pleneru, ze schodami i konstrukcjami aluminiowymi pod oświetlenie.',
  },
  {
    question: 'Kto obsługuje sprzęt podczas wydarzenia?',
    answer:
      'Sprzęt montują i obsługują nasi realizatorzy dźwięku, światła i obrazu — od próby przed wydarzeniem po demontaż.',
  },
  {
    question: 'Ile czasu potrzebujecie na montaż?',
    answer:
      'Zależy od skali: konferencja to zwykle kilka godzin, większe wydarzenie z ekranem LED i sceną — dłużej. Czas na montaż i próbę ustalamy z obiektem przed wydarzeniem.',
  },
  {
    question: 'Czy obsługujecie wydarzenia wielodniowe?',
    answer:
      'Tak. Przy wydarzeniach wielodniowych planujemy grafik realizatorów i noclegi ekipy, a koszt uwzględniamy w ofercie.',
  },
];

export default function TechStageCityFAQ({ cityCases, content }: Props) {
  const prep = cityCases.locative_preposition || 'w';

  const faq =
    content?.faq_json && Array.isArray(content.faq_json) && content.faq_json.length > 0
      ? content.faq_json
      : defaultFAQ;

  return (
    <section className="border-b border-[#d3bb73]/10 px-6 py-20">
      <div className="mx-auto max-w-4xl">
        <h2 className="mb-12 text-center text-3xl font-light text-[#e5e4e2] md:text-4xl">
          Najczesciej zadawane pytania o technike sceniczna {prep} {capitalize(cityCases.locative)}
        </h2>

        <div className="space-y-4">
          {faq.map((item: any, idx: number) => (
            <details
              key={idx}
              className="group rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]/50 transition-colors open:border-[#d3bb73]/30"
            >
              <summary className="cursor-pointer list-none px-6 py-5 text-[#e5e4e2] transition-colors hover:text-[#d3bb73]">
                <div className="flex items-center justify-between">
                  <span className="pr-4 font-medium">{item.question}</span>
                  <span className="flex-shrink-0 text-[#d3bb73] transition-transform group-open:rotate-45">
                    +
                  </span>
                </div>
              </summary>
              <div className="border-t border-[#d3bb73]/10 px-6 py-4">
                <p className="leading-relaxed text-[#e5e4e2]/70">{item.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
