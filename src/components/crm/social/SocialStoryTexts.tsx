'use client';

import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Image as ImageIcon, Plus, Trash2, Type } from 'lucide-react';
import {
  SOCIAL_STORY_TEXT_BACKGROUNDS, SOCIAL_STORY_TEXT_COLORS, SOCIAL_STORY_TEXT_FONTS, SOCIAL_STORY_TEXT_LIMITS, newSocialStoryLogo, newSocialStoryText,
  type SocialStoryLogoOption, type SocialStoryText, type SocialStoryTextBackground, type SocialStoryTextFont,
} from '@/lib/social/socialShared';
import { dangerButton, inputClass, secondaryButton } from './socialUi';

/*
 * Napisy na relacji (u508) — jak tekst w relacji Instagrama: dowolne miejsce na grafice 9:16, wielkość, kolor, tło (pasek
 * w kolorze napisu, cień albo gradient w kolorze marki — u509) i font tytułu albo podpisu z księgi znaku; logo z księgi znaku
 * (u509) w dowolnym miejscu. Położenie: przeciąganie numeru napisu na podglądzie (`StoryTextHandles` nad grafiką). Podgląd
 * na żywo to ten sam HTML co render — po zapisie serwer wypala napisy w grafice.
 */

const pill = (on: boolean) => `rounded-md border px-2 py-1 ${on ? 'border-[#d3bb73]/50 bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/10 text-[#e5e4e2]/60'}`;

/** Numery napisów nad podglądem grafiki (rodzic `relative`, rozmiar podglądu) — przeciągnięcie przesuwa napis. */
export function StoryTextHandles({ texts, selected, onSelect, onMove, disabled }: {
  texts: SocialStoryText[];
  selected: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  disabled: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; pointer: number } | null>(null);

  const place = (event: ReactPointerEvent) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !drag.current || event.pointerId !== drag.current.pointer) return;
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    onMove(drag.current.id, Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000);
  };
  const stop = () => { drag.current = null; };

  if (!texts.length) return null;
  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {texts.map((item, index) => (
        <button key={item.id} type="button" disabled={disabled} aria-label={`Przesuń napis ${index + 1}`} title="Przeciągnij, żeby przesunąć napis"
          className={`pointer-events-auto absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[11px] font-semibold shadow ${disabled ? 'cursor-default' : 'cursor-move'} ${selected === item.id ? 'border-[#d3bb73] bg-[#d3bb73] text-[#1c1f33]' : 'border-white/70 bg-black/55 text-white'}`}
          style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, touchAction: 'none' }}
          onPointerDown={(event) => {
            onSelect(item.id);
            if (disabled) return;
            drag.current = { id: item.id, pointer: event.pointerId };
            // Przechwycenie: ruch poza numerem (szybkie przeciąganie) dalej przesuwa napis.
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
          }}
          onPointerMove={place} onPointerUp={stop} onPointerCancel={stop}>
          {index + 1}
        </button>
      ))}
    </div>
  );
}

/** Lista napisów klatki: tekst albo logo, kolor, tło, font i wielkość; „Dodaj napis” — na środku grafiki, „Dodaj logo” — u góry. */
export default function SocialStoryTexts({ texts, onChange, selected, onSelect, disabled, label, logos }: {
  texts: SocialStoryText[];
  onChange: (texts: SocialStoryText[]) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  disabled: boolean;
  label: string;
  /** Logo z księgi znaku marki (u509). */
  logos: SocialStoryLogoOption[];
}) {
  const update = (id: string, patch: Partial<SocialStoryText>) => onChange(texts.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  const add = () => {
    if (texts.length >= SOCIAL_STORY_TEXT_LIMITS.count) return;
    const item = newSocialStoryText(texts);
    onChange([...texts, item]);
    onSelect(item.id);
  };
  const addLogo = () => {
    if (texts.length >= SOCIAL_STORY_TEXT_LIMITS.count || !logos.length) return;
    const item = newSocialStoryLogo(texts, logos[0].id);
    onChange([...texts, item]);
    onSelect(item.id);
  };
  const logoOf = (id: string | undefined) => logos.find((logo) => logo.id === id) || null;
  const remove = (id: string) => {
    const next = texts.filter((item) => item.id !== id);
    onChange(next);
    onSelect(next[next.length - 1]?.id || null);
  };

  return (
    <div className="space-y-2 rounded-lg border border-[#d3bb73]/10 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="flex items-center gap-2 text-sm font-medium"><Type className="h-4 w-4 text-[#d3bb73]" />Napisy</h4>
        <span className="text-xs text-[#e5e4e2]/45">{label} · {texts.length}/{SOCIAL_STORY_TEXT_LIMITS.count} · przeciągnij numer na podglądzie</span>
        <span className="flex-1" />
        {!disabled && (
          <>
            <button type="button" className={secondaryButton} onClick={add} disabled={texts.length >= SOCIAL_STORY_TEXT_LIMITS.count}>
              <Plus className="h-4 w-4" />Dodaj napis
            </button>
            {logos.length > 0 && (
              <button type="button" className={secondaryButton} onClick={addLogo} disabled={texts.length >= SOCIAL_STORY_TEXT_LIMITS.count}>
                <ImageIcon className="h-4 w-4" />Dodaj logo
              </button>
            )}
          </>
        )}
      </div>
      {texts.map((item, index) => (
        <div key={item.id} onFocusCapture={() => onSelect(item.id)} onPointerDown={() => onSelect(item.id)}
          className={`space-y-2 rounded-lg border p-2 ${selected === item.id ? 'border-[#d3bb73]/40 bg-[#d3bb73]/5' : 'border-[#d3bb73]/10'}`}>
          <div className="flex items-start gap-2">
            <span className="mt-2 w-4 text-center text-xs font-semibold text-[#d3bb73]">{index + 1}</span>
            {item.logo ? (
              <div className="flex flex-1 flex-wrap gap-1.5">
                {(logoOf(item.logo) ? logos : [...logos, { id: item.logo, label: 'Logo usunięte z księgi znaku', variant: '', src: '', aspect: null }]).map((logo) => (
                  <button key={logo.id} type="button" disabled={disabled || !logo.src} title={logo.label} aria-label={`Logo: ${logo.label}`}
                    onClick={() => update(item.id, { logo: logo.id })}
                    className={`flex h-11 items-center rounded-md border bg-[repeating-conic-gradient(#2a2d44_0_25%,#1c1f33_0_50%)] bg-[length:12px_12px] px-2 ${item.logo === logo.id ? 'border-[#d3bb73] ring-2 ring-[#d3bb73]/40' : 'border-[#d3bb73]/15'}`}>
                    {logo.src ? <img src={logo.src} alt="" className="max-h-8 max-w-[96px] object-contain" /> : <span className="text-[11px] text-amber-200">{logo.label}</span>}
                  </button>
                ))}
              </div>
            ) : (
              <textarea value={item.text} rows={2} maxLength={SOCIAL_STORY_TEXT_LIMITS.length} disabled={disabled} aria-label={`Napis ${index + 1}`}
                onChange={(event) => update(item.id, { text: event.target.value })} className={`${inputClass} min-h-[52px] flex-1`} />
            )}
            {!disabled && (
              <button type="button" className={dangerButton} onClick={() => remove(item.id)} aria-label={`Usuń napis ${index + 1}`}><Trash2 className="h-4 w-4" /></button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pl-6 text-xs">
            {/* Logo: kolor tylko dla tabliczki („Tło”). */}
            {(!item.logo || item.background === 'box') && SOCIAL_STORY_TEXT_COLORS.map((color) => (
              <button key={color} type="button" disabled={disabled} aria-label={`Kolor ${color}`} onClick={() => update(item.id, { color })}
                className={`h-5 w-5 rounded-full border ${item.color === color ? 'border-[#d3bb73] ring-2 ring-[#d3bb73]/60' : 'border-white/30'}`} style={{ background: color }} />
            ))}
            {(!item.logo || item.background === 'box') && <span className="mx-1 h-4 w-px bg-[#d3bb73]/15" />}
            {(Object.keys(SOCIAL_STORY_TEXT_BACKGROUNDS) as SocialStoryTextBackground[]).map((value) => (
              <button key={value} type="button" disabled={disabled} onClick={() => update(item.id, { background: value })} className={pill(item.background === value)}>
                {SOCIAL_STORY_TEXT_BACKGROUNDS[value]}
              </button>
            ))}
            {!item.logo && <span className="mx-1 h-4 w-px bg-[#d3bb73]/15" />}
            {!item.logo && (Object.keys(SOCIAL_STORY_TEXT_FONTS) as SocialStoryTextFont[]).map((value) => (
              <button key={value} type="button" disabled={disabled} onClick={() => update(item.id, { font: value })} className={pill(item.font === value)}>
                {SOCIAL_STORY_TEXT_FONTS[value]}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 pl-6 text-xs text-[#e5e4e2]/50">
            Wielkość
            <input type="range" min={item.logo ? SOCIAL_STORY_TEXT_LIMITS.logoMinSize : SOCIAL_STORY_TEXT_LIMITS.minSize}
              max={item.logo ? SOCIAL_STORY_TEXT_LIMITS.logoMaxSize : SOCIAL_STORY_TEXT_LIMITS.maxSize}
              step={item.logo ? SOCIAL_STORY_TEXT_LIMITS.logoStep : SOCIAL_STORY_TEXT_LIMITS.step}
              value={item.size} disabled={disabled} onChange={(event) => update(item.id, { size: Number(event.target.value) })} className="flex-1 accent-[#d3bb73]" />
            <span className="w-8 text-right tabular-nums">{item.size}</span>
          </label>
        </div>
      ))}
    </div>
  );
}
