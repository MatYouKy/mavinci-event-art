import { PolishCityCases } from '@/lib/polishCityCases';

function capitalize(value: string) {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

type Props = {
  cityCases: PolishCityCases;
  content: any;
};

// Domyślna lista (bez treści z bazy) — tylko sprzęt z magazynu MAVINCI; nagłośnienie główne: Meyer Sound.
const defaultEquipment = [
  {
    category: 'Nagłośnienie',
    items: [
      'Meyer Sound LINA (system liniowy)',
      'Subwoofery Meyer Sound',
      'Mikrofony bezprzewodowe Shure i Sennheiser',
      'Odsłuchy sceniczne i nagłośnienie konferencyjne',
      'Realizator dźwięku na miejscu',
    ],
  },
  {
    category: 'Oświetlenie',
    items: [
      'Głowy ruchome (spot, wash, beam)',
      'Oświetlenie dekoracyjne i architektoniczne LED',
      'Sterowanie ChamSys',
      'Efekty sceniczne dobierane do wydarzenia',
    ],
  },
  {
    category: 'Multimedia i wyświetlanie',
    items: [
      'Ekrany LED wewnętrzne i zewnętrzne',
      'Totemy i telewizory',
      'Kamery i streaming',
      'Obsługa prezentacji i multimediów',
    ],
  },
  {
    category: 'Scena i konstrukcje',
    items: [
      'Podesty sceniczne Alustage',
      'Konstrukcje aluminiowe (kratownice)',
      'Montaż i demontaż przez naszą ekipę',
    ],
  },
];

export default function TechStageCityEquipment({ cityCases, content }: Props) {
  const prep = cityCases.locative_preposition || 'w';
  const heading =
    content?.equipment_heading ||
    `Sprzęt, który dostarczamy ${prep} ${capitalize(cityCases.locative)}`;

  const equipment =
    content?.equipment_json && Array.isArray(content.equipment_json) && content.equipment_json.length > 0
      ? content.equipment_json
      : defaultEquipment;

  return (
    <section className="border-b border-[#d3bb73]/10 px-6 py-20">
      <div className="mx-auto max-w-7xl">
        <h2 className="mb-4 text-center text-3xl font-light text-[#e5e4e2] md:text-4xl">
          {heading}
        </h2>
        <p className="mx-auto mb-12 max-w-3xl text-center text-[#e5e4e2]/60">
          Własny park sprzętowy najwyższej klasy - dostarczamy kompletne rozwiązania techniczne
        </p>

        <div className="grid gap-8 md:grid-cols-2">
          {equipment.map((group: any, idx: number) => (
            <div
              key={idx}
              className="rounded-xl border border-[#d3bb73]/15 bg-[#1c1f33]/50 p-6"
            >
              <h3 className="mb-4 border-b border-[#d3bb73]/20 pb-3 text-xl font-medium text-[#d3bb73]">
                {group.category}
              </h3>
              <ul className="space-y-2">
                {(group.items || []).map((item: string, itemIdx: number) => (
                  <li
                    key={itemIdx}
                    className="flex items-start gap-2 text-[#e5e4e2]/80"
                  >
                    <span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#d3bb73]" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
