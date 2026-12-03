'use client';

import { useState } from 'react';
import { AtSign, MapPin, Plus, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useDialog } from '@/contexts/DialogContext';
import {
  SOCIAL_TAG_HINTS, SOCIAL_TAG_LIMITS, socialTagsSummary, socialUsername, socialUsernames, type SocialChannel, type SocialPlace,
  type SocialPostTags,
} from '@/lib/social/socialShared';
import { socialPost } from './socialApi';
import { inputClass, secondaryButton } from './socialUi';

type Run = <T>(title: string, action: () => Promise<T>, success?: string) => Promise<T | null>;

/**
 * Oznaczenia posta (u338): lokalizacja z listy miejsc marki (strona na Facebooku z adresem), współtwórcy Instagram (do 3),
 * konta oznaczone na zdjęciach posta (numer zdjęcia; miejsce na zdjęciu ustala serwer) i w relacji. Zapis razem z postem.
 * Nowe miejsce: link albo numer ID strony na Facebooku (+ nazwa) — od razu zapisane na liście marki.
 */
export default function SocialTagsCard({
  tags, onChange, editable, channels, photoCount, places, placeSuggestion, companyId, run, onPlaces, embedded = false,
}: {
  tags: SocialPostTags;
  onChange: (tags: SocialPostTags) => void;
  editable: boolean;
  channels: SocialChannel[];
  photoCount: number;
  places: SocialPlace[];
  placeSuggestion: SocialPlace | null;
  companyId: string;
  run: Run;
  onPlaces: (places: SocialPlace[]) => void;
  /** Część większej karty (pod opisem posta) — bez własnej ramki i tła. */
  embedded?: boolean;
}) {
  const { showConfirm } = useDialog();
  const [adding, setAdding] = useState(false);
  const [facebook, setFacebook] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [collaborator, setCollaborator] = useState('');
  const [tagName, setTagName] = useState('');
  const [tagPhoto, setTagPhoto] = useState(1);
  const [storyName, setStoryName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const feed = channels.includes('instagram_feed');
  const story = channels.includes('instagram_story');
  const located = channels.includes('instagram_feed') || channels.includes('facebook_feed');
  const selected = tags.location ? places.find((place) => place.pageId === tags.location?.pageId) || null : null;
  const photos = Math.max(1, Math.min(SOCIAL_TAG_LIMITS.photos, photoCount));

  const addUsernames = (input: string, current: string[], limit: number, label: string): string[] | null => {
    const { usernames, invalid } = socialUsernames(input);
    if (invalid.length) { setError(`„${invalid[0]}” to nie jest nazwa konta Instagram.`); return null; }
    const next = Array.from(new Set([...current, ...usernames]));
    if (next.length > limit) { setError(`${label}: najwyżej ${limit}.`); return null; }
    setError(null);
    return next;
  };

  const savePlace = async () => {
    const result = await run('Dodaję miejsce', () => socialPost<{ place: SocialPlace; places: SocialPlace[] }>('placeSave', {
      companyId, facebook: facebook.trim(), name: placeName.trim(),
    }), 'Dodano miejsce do listy');
    if (!result) return;
    onPlaces(result.places);
    onChange({ ...tags, location: { pageId: result.place.pageId, name: result.place.name } });
    setAdding(false); setFacebook(''); setPlaceName('');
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
        <div className="flex gap-2">
          <select disabled={!editable} value={tags.location?.pageId || ''} aria-label="Lokalizacja posta" className={inputClass}
            onChange={(event) => {
              const place = places.find((item) => item.pageId === event.target.value);
              onChange({ ...tags, location: place ? { pageId: place.pageId, name: place.name } : null });
            }}>
            <option value="">Bez lokalizacji</option>
            {tags.location && !selected && <option value={tags.location.pageId}>{tags.location.name}</option>}
            {places.map((place) => <option key={place.id} value={place.pageId}>{place.name}{place.address ? ` · ${place.address}` : ''}</option>)}
          </select>
          {editable && selected && (
            <button type="button" className={secondaryButton} aria-label={`Usuń miejsce „${selected.name}” z listy`} title="Usuń z listy miejsc"
              onClick={() => void removePlace(selected)}><Trash2 className="h-4 w-4" /></button>
          )}
        </div>
        {editable && !tags.location && placeSuggestion && (
          <button type="button" className="text-xs text-[#d3bb73] hover:underline"
            onClick={() => onChange({ ...tags, location: { pageId: placeSuggestion.pageId, name: placeSuggestion.name } })}>
            Użyj miejsca eventu: {placeSuggestion.name}
          </button>
        )}
        {selected?.hasLocation === false && <p className="text-[11px] text-amber-200">Ta strona nie ma adresu — Instagram nie przyjmie lokalizacji (Facebook tak).</p>}
        {tags.location && !located && <p className="text-[11px] text-[#e5e4e2]/45">Lokalizacja działa w poście na Instagramie i Facebooku — włącz któryś z tych kanałów.</p>}
        {editable && (adding ? (
          <div className="space-y-2 rounded-lg bg-white/[0.03] p-2">
            <input value={facebook} onChange={(event) => setFacebook(event.target.value)} className={inputClass} aria-label="Strona miejsca na Facebooku"
              placeholder="Link do strony na Facebooku albo jej numer ID" />
            <input value={placeName} maxLength={SOCIAL_TAG_LIMITS.placeName} onChange={(event) => setPlaceName(event.target.value)} className={inputClass}
              aria-label="Nazwa miejsca" placeholder="Nazwa (puste — nazwa strony z Facebooka)" />
            <p className="text-[11px] text-[#e5e4e2]/45">Numer ID: na Facebooku strona miejsca → Informacje → Przejrzystość strony.</p>
            <div className="flex gap-2">
              <button type="button" className={secondaryButton} disabled={!facebook.trim()} onClick={() => void savePlace()}><Plus className="h-4 w-4" />Dodaj miejsce</button>
              <button type="button" className={secondaryButton} onClick={() => setAdding(false)}>Anuluj</button>
            </div>
          </div>
        ) : (
          <button type="button" className="text-xs text-[#d3bb73] hover:underline" onClick={() => setAdding(true)}>+ Nowe miejsce</button>
        ))}
        <p className="text-[11px] text-[#e5e4e2]/40">{SOCIAL_TAG_HINTS.location}</p>
      </div>

      <div className="space-y-1.5 border-t border-[#d3bb73]/10 pt-3">
        <div className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/70"><Users className="h-3.5 w-3.5" />Współtwórcy (Instagram)</div>
        <div className="flex flex-wrap gap-1">
          {tags.collaborators.map((name) => chip(`@${name}`, () => onChange({ ...tags, collaborators: tags.collaborators.filter((item) => item !== name) }), name))}
        </div>
        {editable && tags.collaborators.length < SOCIAL_TAG_LIMITS.collaborators && (
          <form className="flex gap-2" onSubmit={(event) => {
            event.preventDefault();
            const next = addUsernames(collaborator, tags.collaborators, SOCIAL_TAG_LIMITS.collaborators, 'Współtwórcy');
            if (next) { onChange({ ...tags, collaborators: next }); setCollaborator(''); }
          }}>
            <input value={collaborator} onChange={(event) => setCollaborator(event.target.value)} className={inputClass} aria-label="Współtwórca" placeholder="@konto" />
            <button type="submit" className={secondaryButton} disabled={!collaborator.trim()} aria-label="Dodaj współtwórcę"><UserPlus className="h-4 w-4" /></button>
          </form>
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
          <form className="flex gap-2" onSubmit={(event) => {
            event.preventDefault();
            const username = socialUsername(tagName);
            if (!username) { setError(`„${tagName.trim()}” to nie jest nazwa konta Instagram.`); return; }
            const photo = Math.min(tagPhoto, photos);
            setError(null);
            if (!tags.userTags.some((item) => item.username === username && item.photo === photo)) {
              onChange({ ...tags, userTags: [...tags.userTags, { username, photo }] });
            }
            setTagName('');
          }}>
            <input value={tagName} onChange={(event) => setTagName(event.target.value)} className={inputClass} aria-label="Konto do oznaczenia" placeholder="@konto" />
            {photos > 1 && (
              <select value={Math.min(tagPhoto, photos)} onChange={(event) => setTagPhoto(Number(event.target.value))} aria-label="Zdjęcie"
                className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-2 text-sm">
                {Array.from({ length: photos }, (_, index) => <option key={index} value={index + 1}>zdj. {index + 1}</option>)}
              </select>
            )}
            <button type="submit" className={secondaryButton} disabled={!tagName.trim()} aria-label="Dodaj oznaczenie"><Plus className="h-4 w-4" /></button>
          </form>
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
            <form className="flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              const next = addUsernames(storyName, tags.storyTags, SOCIAL_TAG_LIMITS.storyTags, 'Oznaczenia w relacji');
              if (next) { onChange({ ...tags, storyTags: next }); setStoryName(''); }
            }}>
              <input value={storyName} onChange={(event) => setStoryName(event.target.value)} className={inputClass} aria-label="Konto w relacji" placeholder="@konto" />
              <button type="submit" className={secondaryButton} disabled={!storyName.trim()} aria-label="Dodaj oznaczenie w relacji"><Plus className="h-4 w-4" /></button>
            </form>
          )}
          <p className="text-[11px] text-[#e5e4e2]/40">{SOCIAL_TAG_HINTS.storyTags}</p>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </section>
  );
}
