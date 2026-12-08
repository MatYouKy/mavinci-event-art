import type { SceneViewMode } from './VisualizationCanvas';

/*
 * Skróty widoku wizualizacji (u440): listy skrótów myszy i klawiatury dla bieżącego widoku (3D, rzuty, „Gość”, tryb „Sala”,
 * link dla klienta) — pokazuje je `VisualizationShortcuts.tsx` pod ikoną „Skróty”. Te same listy na Macu (`SceneShortcuts`
 * w `VisualizationCanvasView.swift`, symbole ⌘ ⌥ ⇧).
 */

export interface ShortcutRow { keys: string; text: string }
export interface ShortcutGroup { title: string; rows: ShortcutRow[] }

const row = (keys: string, text: string): ShortcutRow => ({ keys, text });

const WALK: ShortcutRow[] = [
  row('W / S albo ↑ / ↓', 'przód i tył'), row('A / D', 'w bok'), row('← / →', 'obrót'), row('Shift', 'szybciej'),
  row('Q / E', 'niżej / wyżej (do podłogi)'), row('Option / Alt + kółko', 'niżej / wyżej'),
  row('Przeciągnij', 'rozglądaj się'), row('Kółko', 'krok'), row('Dwuklik w podłogę', 'przejdź tam'),
];

const SELECT: ShortcutRow[] = [
  row('Klik', 'zaznacz (grupę w całości)'), row('Przeciągnij zaznaczone', 'przesuń'),
  row('Option / Alt + przeciągnij zaznaczone', 'kopia'), row('Cmd / Ctrl / Shift + klik', 'dodaj do zaznaczenia'),
  row('Cmd + przeciągnij zaznaczone', 'obróć'), row('Dwuklik', 'element w grupie'), row('Prawy przycisk', 'menu'),
];

const SELECT_SIDE: ShortcutRow[] = [
  row('Klik', 'zaznacz'), row('Przeciągnij zaznaczone', 'przesuń i zmień wysokość'),
  row('Option / Alt + przeciągnij zaznaczone', 'kopia'), row('Cmd / Ctrl / Shift + klik', 'dodaj do zaznaczenia'),
  row('Prawy przycisk', 'menu'),
];

const KEYS: ShortcutRow[] = [
  row('Cmd / Ctrl + S', 'zapisz'), row('Cmd / Ctrl + Z', 'cofnij (z Shift — ponów)'), row('Cmd / Ctrl + A', 'zaznacz wszystko w trybie'),
  row('Cmd / Ctrl + D', 'powiel zaznaczone'), row('Cmd / Ctrl + G', 'grupuj (z Shift — rozgrupuj), w aranżacji'),
  row('Delete / Backspace', 'usuń zaznaczone'), row('Strzałki', 'przesuń o 10 cm (z Shift — o 1 m)'),
  row('Page Up / Page Down', 'wyżej / niżej o 10 cm'), row('R', 'obróć o 15° (z Shift — w drugą stronę)'),
  row('Esc', 'odznacz, przerwij wskazywanie albo rysowanie'),
];

/**
 * Skróty dla bieżącego widoku: `viewer` — link dla klienta (sam widok), `editingRoom` — tryb „Sala” z prawem zmian, `plan` — sala
 * z rzutu (bez złotych narożników), `canEdit` — skróty klawiatury edycji.
 */
export function sceneShortcuts({ mode, viewer, editingRoom, plan, canEdit }: {
  mode: SceneViewMode; viewer: boolean; editingRoom: boolean; plan: boolean; canEdit: boolean;
}): ShortcutGroup[] {
  if (mode === 'walk') {
    return [{ title: 'Gość — oczami człowieka (od 1,65 m)', rows: viewer ? WALK : [...WALK, row('Klik', 'zaznacz')] }];
  }
  const zoom = row('Kółko albo dwa palce', 'przybliż');
  const view: ShortcutRow[] = mode === 'perspective'
    ? [
      row(viewer ? 'Przeciągnij (lewym albo prawym)' : 'Przeciągnij tło albo niezaznaczony element (lewym albo prawym)',
        'obróć widok wokół wskazanego miejsca (w dół — aż do podłogi, patrząc w górę)'),
      row('Shift + przeciągnij', 'przesuń widok'), zoom,
    ]
    : [row(viewer ? 'Przeciągnij' : 'Przeciągnij tło albo niezaznaczony element', 'przesuń widok'), zoom];
  if (viewer) return [{ title: 'Widok', rows: view }];
  const groups: ShortcutGroup[] = [];
  if (editingRoom) {
    groups.push({
      title: 'Sala', rows: [
        row('Środek obszaru', 'przesuń (z Alt — bez przyciągania)'), row('Alt + klik w obszar', 'usuń obszar'),
        row('Biały narożnik obszaru', 'zmień rozmiar'),
        ...(plan ? [] : [row('Złoty narożnik sali', 'przeciągnij — ściany co 15° (z Shift — co 45°)'), row('Środek ściany', 'nowy narożnik')]),
        row('Słupy, okna, drzwi', 'kliknij i przesuń'), row('„Prostokąt” / „Owal” w palecie', 'rysowanie obszaru'),
      ],
    });
  } else {
    groups.push({ title: 'Elementy', rows: mode === 'front' || mode === 'side' ? SELECT_SIDE : SELECT });
  }
  groups.push({ title: 'Widok', rows: view });
  if (canEdit) groups.push({ title: 'Klawiatura', rows: KEYS });
  return groups;
}
