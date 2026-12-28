'use client';

import { useState } from 'react';
import { AtSign, MapPin, Plus, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useDialog } from '@/contexts/DialogContext';
import {
  SOCIAL_TAG_HINTS, SOCIAL_TAG_LIMITS, socialTagsSummary, socialUsernames, type SocialChannel, type SocialPlace,
  type SocialPlaceSuggestion, type SocialPostTags,
} from '@/lib/social/socialShared';
import { socialPost } from './socialApi';
import { SocialAccountInput, SocialPlaceInput } from './SocialSuggest';
import { inputClass, secondaryButton } from './socialUi';

type Run = <T>(title: string, action: () => Promise<T>, success?: string) => Promise<T | null>;

/**
 * Oznaczenia posta (u338, podpowiedzi — u504): lokalizacja wyszukiwana po nazwie lub adresie (lista miejsc marki, wcześniejsze
 * posty, Lokalizacje CRM — u576, strony z Facebooka) albo z wklejonego linku do strony na Facebooku — miejsce spoza listy trafia
 * od razu na listę marki (lokalizacja z CRM — z powiązaniem i kontem miejsca na Instagramie); współtwórcy Instagram (do 3), konta oznaczone na zdjęciach posta (numer zdjęcia; miejsce na zdjęciu ustala serwer)
 * i w relacji — z podpowiedziami znanych kont i sprawdzeniem pełnej nazwy w Instagramie. Zapis razem z postem.
 */
export default function SocialTagsCard({
  tags, onChange, editable, channels, photoCount, places, placeSuggestion, companyId, eventId, run, onPlaces, embedded = false,
}: {
  tags: SocialPostTags;
  onChange: (tags: SocialPostTags) => void;
  editable: boolean;
  channels: SocialChannel[];
  photoCount: number;
  places: SocialPlace[];
  placeSuggestion: SocialPlace | null;
  companyId: string;
  /** Event posta — jego kontakty są pierwsze w podpowiedziach kont. */
  eventId: string | null;
  run: Run;
  onPlaces: (places: SocialPlace[]) => void;
  /** Część większej karty (pod opisem posta) — bez własnej ramki i tła. */
  embedded?: boolean;
}) {
  const { showConfirm } = useDialog();
  const [tagPhoto, setTagPhoto] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const feed = channels.includes('instagram_feed');
  const story = channels.includes('instagram_story');
  const located = channels.includes('instagram_feed') || channels.includes('facebook_feed');
  const selected = tags.location ? places.find((place) => place.pageId === tags.location?.pageId) || null : null;
  const photos = Math.max(1, Math.min(SOCIAL_TAG_LIMITS.photos, photoCount));

  /** Konta z pola (jedno albo kilka po przecinku); `null` i komunikat — wpis, który nie jest nazwą konta Instagram. */
  const accountNames = (input: string): string[] | null => {
    const { usernames, invalid } = socialUsernames(input);
    if (invalid.length || !usernames.length) {
      setError(`„${(invalid[0] || input).trim().slice(0, 60)}” to nie jest nazwa konta Instagram.`);
      return null;
    }
    setError(null);
    return usernames;
  };

  const addTo = (input: string, current: string[], limit: number, label: string, apply: (next: string[]) => void) => {
    const usernames = accountNames(input);
    if (!usernames) return false;
    const next = Array.from(new Set([...current, ...usernames]));
    if (next.length > limit) { setError(`${label}: najwyżej ${limit}.`); return false; }
    if (next.length !== current.length) apply(next);
    return true;
  };

  /** `false` — zapis miejsca się nie udał (formularz strony lokalizacji z CRM zostaje otwarty). */
  const choosePlace = async (place: SocialPlaceSuggestion, instagram?: string): Promise<boolean> => {
    if (place.source === 'saved' || place.source === 'used') {
      onChange({ ...tags, location: { pageId: place.pageId, name: place.name } });
      return true;
    }
    // Strona z Facebooka, z linku albo wklejona do lokalizacji z CRM — zapis na liście miejsc marki (nazwa i adres z Facebooka;
    // lokalizacja z CRM — z powiązaniem i kontem na Instagramie).
    const result = await run('Dodaję miejsce', () => socialPost<{ place: SocialPlace; places: SocialPlace[] }>('placeSave', {
      companyId, facebook: place.pageId, name: place.name,
      ...(place.source === 'crm' ? { locationId: place.locationId, instagram: instagram || '' } : {}),
    }), 'Dodano miejsce do listy');
    if (!result) return false;
    onPlaces(result.places);
    onChange({ ...tags, location: { pageId: result.place.pageId, name: result.place.name } });
    return true;
  };

  const removePlace = async (place: SocialPlace) => {
    if (!(await showConfirm({
      title: 'Usunąć miejsce z listy?',
      message: `„${place.name}” zniknie z listy miejsc marki. Posty z tą lokalizacją ją zachowają.`,
      confirmText: 'Usuń z listy',
    }))) return;
    const result = await run('Usuwam miejsce', () => socialPost<{ places: SocialPlace[] }>('placeDelete', { id: place.id }), 'Usunięto miejsce z listy');
    if (result) onPlaces(result.places);
  };

  const chip = (label: string, onRemove: () => void, key: string) => (
    <span key={key} className="inline-flex items-center gap-1 rounded-full border border-[#d3bb73]/20 bg-[#d3bb73]/10 px-2 py-0.5 text-xs text-[#e5e4e2]">
      {label}
      {editable && <button type="button" aria-label={`Usuń ${label}`} onClick={onRemove} className="text-[#e5e4e2]/50 hover:text-red-300"><X className="h-3 w-3" /></button>}
    </span>
  );

  return (
    <section className={embedded ? 'space-y-3 border-t border-[#d3bb73]/10 pt-4' : 'space-y-3 rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-4'}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">Oznaczenia</h3>
        <span className="truncate text-[11px] text-[#e5e4e2]/45">{socialTagsSummary(tags)}</span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/70"><MapPin className="h-3.5 w-3.5" />Lokalizacja</div>
        {tags.location ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-3 py-2 text-sm">
            <MapPin className="h-4 w-4 shrink-0 text-[#d3bb73]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{tags.location.name}</span>
              {selected?.address && <span className="block truncate text-xs text-[#e5e4e2]/45">{selected.address}</span>}
            </span>
            {editable && selected && (
              <button type="button" className="text-[#e5e4e2]/45 hover:text-red-300" aria-label={`Usuń miejsce „${selected.name}” z listy`} title="Usuń z listy miejsc"
                onClick={() => void removePlace(selected)}><Trash2 className="h-4 w-4" /></button>
            )}
            {editable && (
              <button type="button" className="text-[#e5e4e2]/45 hover:text-[#e5e4e2]" aria-label="Bez lokalizacji" title="Bez lokalizacji"
                onClick={() => onChange({ ...tags, location: null })}><X className="h-4 w-4" /></button>
            )}
          </div>
        ) : editable ? (
          <SocialPlaceInput companyId={companyId} className={inputClass} onPick={choosePlace} />
        ) : (
          <p className="text-sm text-[#e5e4e2]/45">Bez lokalizacji</p>
        )}
        {editable && !tags.location && placeSuggestion && (
          <button type="button" className="text-xs text-[#d3bb73] hover:underline"
            onClick={() => onChange({ ...tags, location: { pageId: placeSuggestion.pageId, name: placeSuggestion.name } })}>
            Użyj miejsca eventu: {placeSuggestion.name}
          </button>
        )}
        {selected?.hasLocation === false && <p className="text-[11px] text-amber-200">Ta strona nie ma adresu — Instagram nie przyjmie lokalizacji (Facebook tak).</p>}
        {tags.location && !located && <p className="text-[11px] text-[#e5e4e2]/45">Lokalizacja działa w poście na Instagramie i Facebooku — włącz któryś z tych kanałów.</p>}
        <p className="text-[11px] text-[#e5e4e2]/40">{SOCIAL_TAG_HINTS.location}</p>
      </div>

      <div className="space-y-1.5 border-t border-[#d3bb73]/10 pt-3">
        <div className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/70"><Users className="h-3.5 w-3.5" />Współtwórcy (Instagram)</div>
        <div className="flex flex-wrap gap-1">
          {tags.collaborators.map((name) => chip(`@${name}`, () => onChange({ ...tags, collaborators: tags.collaborators.filter((item) => item !== name) }), name))}
        </div>
        {editable && tags.collaborators.length < SOCIAL_TAG_LIMITS.collaborators && (
          <SocialAccountInput companyId={companyId} eventId={eventId} className={inputClass} ariaLabel="Współtwórca"
            onAdd={(input) => addTo(input, tags.collaborators, SOCIAL_TAG_LIMITS.collaborators, 'Współtwórcy', (collaborators) => onChange({ ...tags, collaborators }))}
            trailing={(add, empty) => (
              <button type="button" className={secondaryButton} disabled={empty} aria-label="Dodaj współtwórcę" onClick={add}><UserPlus className="h-4 w-4" /></button>
            )} />
        )}
        {tags.collaborators.length > 0 && !feed && <p className="text-[11px] text-amber-200">Współtwórcy działają w poście na Instagramie — włącz kanał „Instagram — post”.</p>}
        <p className="text-[11px] text-[#e5e4e2]/40">{SOCIAL_TAG_HINTS.collaborators}</p>
      </div>

      <div className="space-y-1.5 border-t border-[#d3bb73]/10 pt-3">
        <div className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/70"><AtSign className="h-3.5 w-3.5" />Oznaczone konta na zdjęciach</div>
        <div className="flex flex-wrap gap-1">
          {tags.userTags.map((tag) => chip(photos > 1 ? `@${tag.username} · zdj. ${tag.photo}` : `@${tag.username}`,
            () => onChange({ ...tags, userTags: tags.userTags.filter((item) => item !== tag) }), `${tag.username}:${tag.photo}`))}
        </div>
        {editable && tags.userTags.length < SOCIAL_TAG_LIMITS.userTags && (
          <SocialAccountInput companyId={companyId} eventId={eventId} className={inputClass} ariaLabel="Konto do oznaczenia"
            onAdd={(input) => {
              const usernames = accountNames(input);
              if (!usernames) return false;
              const photo = Math.min(tagPhoto, photos);
              const added = usernames.filter((username) => !tags.userTags.some((item) => item.username === username && item.photo === photo))
                .map((username) => ({ username, photo }));
              if (tags.userTags.length + added.length > SOCIAL_TAG_LIMITS.userTags) {
                setError(`Post może mieć najwyżej ${SOCIAL_TAG_LIMITS.userTags} oznaczeń kont.`);
                return false;
              }
              if (added.length) onChange({ ...tags, userTags: [...tags.userTags, ...added] });
              return true;
            }}
            trailing={(add, empty) => (
              <>
                {photos > 1 && (
                  <select value={Math.min(tagPhoto, photos)} onChange={(event) => setTagPhoto(Number(event.target.value))} aria-label="Zdjęcie"
                    className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-2 text-sm">
                    {Array.from({ length: photos }, (_, index) => <option key={index} value={index + 1}>zdj. {index + 1}</option>)}
                  </select>
                )}
                <button type="button" className={secondaryButton} disabled={empty} aria-label="Dodaj oznaczenie" onClick={add}><Plus className="h-4 w-4" /></button>
              </>
            )} />
        )}
        {tags.userTags.length > 0 && !feed && <p className="text-[11px] text-amber-200">Oznaczenia na zdjęciach działają w poście na Instagramie — włącz kanał „Instagram — post”.</p>}
        <p className="text-[11px] text-[#e5e4e2]/40">{SOCIAL_TAG_HINTS.userTags}</p>
      </div>

      {(story || tags.storyTags.length > 0) && (
        <div className="space-y-1.5 border-t border-[#d3bb73]/10 pt-3">
          <div className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/70"><AtSign className="h-3.5 w-3.5" />Oznaczone konta w relacji</div>
          <div className="flex flex-wrap gap-1">
            {tags.storyTags.map((name) => chip(`@${name}`, () => onChange({ ...tags, storyTags: tags.storyTags.filter((item) => item !== name) }), name))}
          </div>
          {editable && tags.storyTags.length < SOCIAL_TAG_LIMITS.storyTags && (
            <SocialAccountInput companyId={companyId} eventId={eventId} className={inputClass} ariaLabel="Konto w relacji"
              onAdd={(input) => addTo(input, tags.storyTags, SOCIAL_TAG_LIMITS.storyTags, 'Oznaczenia w relacji', (storyTags) => onChange({ ...tags, storyTags }))}
              trailing={(add, empty) => (
                <button type="button" className={secondaryButton} disabled={empty} aria-label="Dodaj oznaczenie w relacji" onClick={add}><Plus className="h-4 w-4" /></button>
              )} />
          )}
          <p className="text-[11px] text-[#e5e4e2]/40">{SOCIAL_TAG_HINTS.storyTags}</p>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </section>
  );
}
