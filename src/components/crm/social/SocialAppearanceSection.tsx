'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Facebook, Globe2, ImagePlus, Instagram, RefreshCw, RotateCcw } from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  socialGet, socialPost, uploadBrandImage, type SocialBrandProfile, type SocialBrandSettings, type SocialLinkRefresh,
} from './socialApi';
import { errorMessage, inputClass, primaryButton, secondaryButton } from './socialUi';

/*
 * Ustawienia social media → „Wygląd marki”: konta marki z Meta (nazwa i zdjęcie profilowe — te same w podglądach postów),
 * zdjęcie profilowe marki (podglądy, zdjęcie strony Facebook na żądanie, ikona strony www) i link do strony www marki
 * (tytuł i opis strony głównej, miniaturka og:image, ikona strony) z podglądem, jak link wygląda po wklejeniu.
 * Ten sam układ na Macu (`SocialSettingsSheet.swift`); API — `socialAppearance.server.ts`.
 */

const TITLE_SHOWN = 60;
const DESCRIPTION_SHOWN = 155;
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp';

const refreshText = (refresh: SocialLinkRefresh | null | undefined) => {
  if (!refresh || refresh.status === 'skipped') return ' Facebook pobierze nowy podgląd linku przy następnym udostępnieniu (najpóźniej do 30 dni).';
  if (refresh.status === 'refreshed') return ' Facebook odczytał już nowy podgląd linku.';
  return ` Facebook nie odczytał jeszcze nowego podglądu (${refresh.error || 'błąd Meta'}) — zrobi to przy następnym udostępnieniu.`;
};

function AccountRow({ icon, label, profile, fallback }: { icon: ReactNode; label: string; profile: SocialBrandProfile | null; fallback: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-[#0f1119] p-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1c1f33]">
        {profile?.pictureUrl ? <img src={profile.pictureUrl} alt="" className="h-full w-full object-cover" /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-[#e5e4e2]/45">{label}</span>
        {profile ? (
          <span className="block truncate text-sm">
            {profile.name}{profile.username && profile.username !== profile.name ? <span className="text-[#e5e4e2]/50"> · @{profile.username}</span> : null}
          </span>
        ) : <span className="block text-sm text-[#e5e4e2]/50">{fallback}</span>}
      </span>
      {profile?.link && <a href={profile.link} target="_blank" rel="noreferrer" className="text-xs text-[#d3bb73] underline">Otwórz</a>}
    </div>
  );
}

export default function SocialAppearanceSection({ companyId }: { companyId: string }) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showConfirm } = useDialog();
  const [data, setData] = useState<SocialBrandSettings | null>(null);
  const [profile, setProfile] = useState<{ imageUrl: string; iconUrl: string } | null>(null);
  const [applyToSite, setApplyToSite] = useState(true);
  const [site, setSite] = useState({ title: '', description: '', imageUrl: '' as string | null, iconUrl: '' as string | null });
  const [siteDirty, setSiteDirty] = useState(false);
  const profileInput = useRef<HTMLInputElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);

  const apply = useCallback((next: SocialBrandSettings) => {
    setData(next);
    setProfile(null);
    if (next.site) setSite({ title: next.site.title, description: next.site.description, imageUrl: next.site.imageUrl, iconUrl: next.site.iconUrl });
    setSiteDirty(false);
  }, []);

  useEffect(() => {
    socialGet<SocialBrandSettings>('appearance', { company: companyId }).then(apply)
      .catch((cause) => showSnackbar(errorMessage(cause, 'Nie udało się pobrać wyglądu marki.'), 'error'));
  }, [apply, companyId, showSnackbar]);

  const run = async <T,>(title: string, action: () => Promise<T>): Promise<T | null> => {
    showLoader(title);
    try {
      return await action();
    } catch (cause) {
      showSnackbar(errorMessage(cause, 'Nie udało się zapisać.'), 'error');
      return null;
    } finally {
      hideLoader();
    }
  };

  const pick = async (kind: 'profile' | 'share', file: File | undefined) => {
    if (!file) return;
    const result = await run(kind === 'profile' ? 'Przygotowuję zdjęcie profilowe' : 'Przygotowuję miniaturkę linku', () => uploadBrandImage(companyId, kind, file));
    if (!result) return;
    if (kind === 'profile' && result.iconUrl) setProfile({ imageUrl: result.imageUrl, iconUrl: result.iconUrl });
    if (kind === 'share') {
      setSite((current) => ({ ...current, imageUrl: result.imageUrl }));
      setSiteDirty(true);
    }
  };

  const saveProfile = async (remove = false) => {
    const siteToo = !remove && applyToSite && Boolean(data?.site && data.canEditSite);
    const result = await run('Zapisuję zdjęcie profilowe', () => socialPost<{ appearance: SocialBrandSettings; linkRefresh: SocialLinkRefresh | null }>('brandProfile', {
      companyId, imageUrl: remove ? null : profile?.imageUrl, iconUrl: remove ? null : profile?.iconUrl, applyToSite: siteToo,
    }));
    if (!result) return;
    apply(result.appearance);
    showSnackbar(remove ? 'Usunięto zdjęcie profilowe marki' : `Zapisano zdjęcie profilowe marki.${siteToo ? ` Ikona strony ${result.appearance.site?.host || ''} też.${refreshText(result.linkRefresh)}` : ''}`, 'success');
  };

  const facebookPicture = async () => {
    if (!data?.profileImageUrl) return;
    if (!(await showConfirm({
      title: 'Zmienić zdjęcie profilowe strony na Facebooku?',
      message: `Zdjęcie profilowe marki zostanie ustawione jako zdjęcie strony „${data.facebook?.name || 'marki'}” na Facebooku — zobaczą je wszyscy odwiedzający. Facebook może opublikować o tym informację na stronie.`,
      confirmText: 'Ustaw na Facebooku',
    }))) return;
    const result = await run('Ustawiam zdjęcie na Facebooku', () => socialPost<{ appearance: SocialBrandSettings }>('facebookPicture', { companyId }));
    if (!result) return;
    apply(result.appearance);
    showSnackbar('Zdjęcie profilowe strony na Facebooku zmienione', 'success');
  };

  const refreshAccounts = async () => {
    const result = await run('Pobieram dane kont z Meta', () => socialGet<SocialBrandSettings>('appearance', { company: companyId, refresh: 1 }));
    if (result) apply(result);
  };

  const saveSite = async () => {
    const result = await run('Zapisuję link do strony', () => socialPost<{ appearance: SocialBrandSettings; linkRefresh: SocialLinkRefresh | null }>('siteShare', {
      companyId, title: site.title, description: site.description, imageUrl: site.imageUrl || null, iconUrl: site.iconUrl || null,
    }));
    if (!result) return;
    apply(result.appearance);
    showSnackbar(`Zapisano wygląd linku do strony.${refreshText(result.linkRefresh)}`, 'success');
  };

  if (!data) return <section className="text-sm text-[#e5e4e2]/50">Wczytuję wygląd marki…</section>;

  const shownProfile = profile?.imageUrl || data.profileImageUrl;
  const defaults = data.site?.defaults;
  const previewTitle = site.title.trim() || defaults?.title || '';
  const previewDescription = site.description.trim() || defaults?.description || '';
  const previewImage = site.imageUrl || defaults?.imageUrl || null;
  const previewIcon = site.iconUrl || defaults?.iconUrl || null;
  const editSite = Boolean(data.site && data.canEditSite);

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-lg font-light">Wygląd marki</h3>
        {data.metaConnected && <button type="button" className={secondaryButton} onClick={() => void refreshAccounts()}><RefreshCw className="h-4 w-4" />Odśwież z Meta</button>}
      </div>
      <p className="text-xs text-[#e5e4e2]/55">Nazwy i zdjęcia kont z Facebooka i Instagrama — takie same widać w podglądach postów. Bez połączenia z Meta podglądy pokazują zdjęcie profilowe marki z ustawień.</p>
      <div className="grid gap-2 md:grid-cols-2">
        <AccountRow icon={<Facebook className="h-5 w-5 text-[#d3bb73]" />} label="Strona Facebook" profile={data.facebook}
          fallback={data.metaConnected ? 'Meta nie podała danych strony' : 'Meta niepołączona'} />
        <AccountRow icon={<Instagram className="h-5 w-5 text-[#d3bb73]" />} label="Profil Instagram" profile={data.instagram}
          fallback={data.metaConnected ? 'Brak połączonego konta Instagram' : 'Meta niepołączona'} />
      </div>

      <div className="space-y-3 rounded-lg bg-[#0f1119] p-3">
        <div className="text-sm">Zdjęcie profilowe marki <span className="text-xs text-[#e5e4e2]/40">(kwadrat, najlepiej co najmniej 1080 × 1080 px)</span></div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#d3bb73]/20 bg-[#1c1f33]">
            {shownProfile ? <img src={shownProfile} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-[#d3bb73]/60" />}
          </span>
          <div className="flex flex-wrap gap-2">
            <input ref={profileInput} type="file" accept={IMAGE_TYPES} className="hidden" onChange={(event) => { void pick('profile', event.target.files?.[0]); event.target.value = ''; }} />
            <button type="button" className={secondaryButton} onClick={() => profileInput.current?.click()}><ImagePlus className="h-4 w-4" />{shownProfile ? 'Zmień zdjęcie…' : 'Wybierz zdjęcie…'}</button>
            {profile && <button type="button" className={primaryButton} onClick={() => void saveProfile()}>Zapisz zdjęcie</button>}
            {profile && <button type="button" className={secondaryButton} onClick={() => setProfile(null)}>Anuluj</button>}
            {!profile && data.profileImageUrl && data.canSetFacebookPicture && (
              <button type="button" className={secondaryButton} onClick={() => void facebookPicture()}><Facebook className="h-4 w-4" />Ustaw na Facebooku</button>
            )}
            {!profile && data.profileImageUrl && <button type="button" className={secondaryButton} onClick={() => void saveProfile(true)}>Usuń</button>}
          </div>
        </div>
        {profile && data.site && data.canEditSite && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={applyToSite} onChange={(event) => setApplyToSite(event.target.checked)} />
            Użyj też jako ikony strony {data.site.host} (favicon, ikona na telefonie)
          </label>
        )}
        <p className="text-[11px] text-[#e5e4e2]/45">
          Instagram nie pozwala zmienić zdjęcia profilowego ani opisu profilu z zewnętrznych aplikacji — zmienisz je w aplikacji Instagram (Edytuj profil).
          Nazwę strony Facebook zmienia się w ustawieniach strony na Facebooku (Meta ją weryfikuje).
        </p>
      </div>

      {data.site && (
        <div className="space-y-3 rounded-lg bg-[#0f1119] p-3">
          <div className="flex items-center gap-2 text-sm"><Globe2 className="h-4 w-4 text-[#d3bb73]" />Link do strony {data.site.host}</div>
          <p className="text-xs text-[#e5e4e2]/55">
            Tak wygląda link do strony po wklejeniu na Facebooku, w Messengerze, WhatsAppie czy LinkedIn. Tytuł i opis to też tytuł i opis strony głównej w Google.
            Miniaturka jest też domyślna dla podstron bez własnej.
          </p>
          {!data.canEditSite && <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-2 text-xs text-amber-100">Zmiana wymaga uprawnienia do edycji strony www.</p>}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
            <div className="space-y-3">
              <label className="block text-sm">Tytuł <span className="text-xs text-[#e5e4e2]/40">({site.title.length}/{TITLE_SHOWN} widoczne w Google)</span>
                <input value={site.title} maxLength={120} disabled={!editSite} placeholder={defaults?.title}
                  onChange={(event) => { setSite({ ...site, title: event.target.value }); setSiteDirty(true); }} className={`${inputClass} mt-1`} />
              </label>
              <label className="block text-sm">Opis <span className="text-xs text-[#e5e4e2]/40">({site.description.length}/{DESCRIPTION_SHOWN} widoczne w Google)</span>
                <textarea value={site.description} maxLength={300} rows={3} disabled={!editSite} placeholder={defaults?.description}
                  onChange={(event) => { setSite({ ...site, description: event.target.value }); setSiteDirty(true); }} className={`${inputClass} mt-1`} />
              </label>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-full">Miniaturka linku <span className="text-xs text-[#e5e4e2]/40">(1200 × 630 px — kadr ze środka zdjęcia)</span></span>
                <input ref={shareInput} type="file" accept={IMAGE_TYPES} className="hidden" onChange={(event) => { void pick('share', event.target.files?.[0]); event.target.value = ''; }} />
                <button type="button" className={secondaryButton} disabled={!editSite} onClick={() => shareInput.current?.click()}><ImagePlus className="h-4 w-4" />Wybierz miniaturkę…</button>
                {site.imageUrl && <button type="button" className={secondaryButton} disabled={!editSite} onClick={() => { setSite({ ...site, imageUrl: null }); setSiteDirty(true); }}><RotateCcw className="h-4 w-4" />Domyślna</button>}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-full">Ikona strony (favicon)</span>
                <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-[#d3bb73]/15 bg-white">
                  {previewIcon && <img src={previewIcon} alt="" className="h-8 w-8 object-contain" />}
                </span>
                {data.profileIconUrl && site.iconUrl !== data.profileIconUrl && (
                  <button type="button" className={secondaryButton} disabled={!editSite} onClick={() => { setSite({ ...site, iconUrl: data.profileIconUrl }); setSiteDirty(true); }}>Zdjęcie profilowe marki</button>
                )}
                {site.iconUrl && <button type="button" className={secondaryButton} disabled={!editSite} onClick={() => { setSite({ ...site, iconUrl: null }); setSiteDirty(true); }}><RotateCcw className="h-4 w-4" />Domyślna</button>}
              </div>
              {editSite && <button type="button" className={primaryButton} disabled={!siteDirty} onClick={() => void saveSite()}>Zapisz link do strony</button>}
            </div>
            <div className="overflow-hidden rounded-lg border border-black/10 bg-white text-[#050505]">
              <div className="aspect-[1.91/1] w-full bg-[#e4e6eb]">{previewImage && <img src={previewImage} alt="" className="h-full w-full object-cover" />}</div>
              <div className="space-y-0.5 bg-[#f0f2f5] px-3 py-2">
                <div className="flex items-center gap-1 text-[11px] uppercase text-[#65676b]">
                  {previewIcon && <img src={previewIcon} alt="" className="h-3.5 w-3.5 object-contain" />}{data.site.host}
                </div>
                <div className="line-clamp-2 text-sm font-semibold">{previewTitle}</div>
                <div className="line-clamp-1 text-xs text-[#65676b]">{previewDescription}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
