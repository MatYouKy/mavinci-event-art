import { Dispatch, SetStateAction, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/browser';
import type { EquipmentTabsCarouselType } from '@/app/(crm)/crm/equipment/types/equipment.types';

interface TabCarouselProps {
  activeTab: string;
  setActiveTab: Dispatch<SetStateAction<EquipmentTabsCarouselType>>;
  equipment: any;
  units: number;
}

interface Tab {
  id: EquipmentTabsCarouselType;
  label: string;
}

export function TabCarousel({ activeTab, setActiveTab, equipment, units }: TabCarouselProps) {
  const isCable = !!equipment?.cable_specs;
  // „Biblioteka lampy” (u499) — dla urządzeń oświetleniowych (wpis „Wizualizacja” jako lampa) i kart z opisem lampy.
  const [isLight, setIsLight] = useState(false);
  useEffect(() => {
    const id = equipment?.id;
    if (!id) return;
    let alive = true;
    Promise.all([
      supabase.from('equipment_visual_profiles').select('kind').eq('equipment_id', id).maybeSingle(),
      supabase.from('equipment_fixture_profiles').select('equipment_id').eq('equipment_id', id).maybeSingle(),
    ]).then(([visual, fixture]) => {
      if (alive) setIsLight(visual.data?.kind === 'fixture' || !!fixture.data);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [equipment?.id]);

  const allTabs: Tab[] = [
    { id: 'details', label: 'Podstawowe' },
    { id: 'technical', label: 'Parametry techniczne' },
    { id: 'purchase', label: 'Informacje zakupowe' },
    { id: 'components', label: `Skład zestawu (${equipment?.equipment_compatible_items?.length || 0})` },
    { id: 'units', label: `Jednostki (${units || 0})` },
    { id: 'gallery', label: `Galeria (${equipment?.equipment_images?.length || 0})` },
    { id: 'files', label: `Pliki (${equipment?.equipment_files?.length || 0})` },
    { id: 'visual', label: 'Wizualizacja' },
    { id: 'library', label: 'Biblioteka lampy' },
    { id: 'history', label: 'Historia' },
  ];

  const tabs = allTabs.filter((tab) => !(isCable && tab.id === 'components') && (tab.id !== 'library' || isLight));

  return (
    <div className="relative border-b border-[#d3bb73]/10">
      <div
        role="tablist"
        data-crm-tabs="true"
        className="flex items-center overflow-x-auto gap-2 px-2"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            data-crm-tab-active={activeTab === tab.id ? 'true' : 'false'}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 text-sm whitespace-nowrap transition-colors flex-shrink-0 ${
              activeTab === tab.id
                ? 'text-[#d3bb73] border-b-2 border-[#d3bb73]'
                : 'text-[#e5e4e2]/60 hover:text-[#e5e4e2]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
}
