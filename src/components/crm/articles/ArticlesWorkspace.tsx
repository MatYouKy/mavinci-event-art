'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ImagePlus, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  ARTICLE_LIMITS, articleReadingMinutes, renderArticleMarkdown, type ArticleItem, type ArticlesHome,
} from '@/lib/articles/articlesShared';
import { inputClass, primaryButton, secondaryButton, dangerButton, errorMessage } from '@/components/crm/social/socialUi';
import { articlesGet, articlesPost, uploadArticleCover } from './articlesApi';

/*
 * Marketing → „Poradniki”: artykuły na stronę /poradniki — lista, edytor (tytuł, adres, wstęp, treść w Markdownie z podglądem,
 * okładka 1200×630, miasta powiązane), szkic z asystentem AI, publikacja i wycofanie. Ten sam układ na Macu (`Articles/`).
 */

type Draft = Pick<ArticleItem, 'title' | 'slug' | 'lead' | 'body' | 'coverUrl' | 'coverAlt' | 'citySlugs'>;
const draftOf = (item: ArticleItem): Draft => ({
  title: item.title, slug: item.slug, lead: item.lead, body: item.body, coverUrl: item.coverUrl, coverAlt: item.coverAlt, citySlugs: item.citySlugs,
});
const HELP = '## Nagłówek sekcji · ### Podnagłówek · - punkt listy · 1. lista numerowana · **pogrubienie** · *kursywa* · [tekst](https://… albo /oferta/…)';

export default function ArticlesWorkspace() {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showConfirm } = useDialog();
  const [home, setHome] = useState<ArticlesHome | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [aiCities, setAiCities] = useState<string[]>([]);
  const coverInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setHome(await articlesGet<ArticlesHome>('home'));
      setError('');
    } catch (cause) {
      setError(errorMessage(cause, 'Nie udało się pobrać poradników.'));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const current = home?.items.find((item) => item.id === openId) || null;
  // Kopia w edytorze = zapisana wersja (po otwarciu, zapisie, publikacji); obiekt poradnika zmienia się tylko po odpowiedzi serwera.
  useEffect(() => { setDraft(current ? draftOf(current) : null); }, [current]);
  const dirty = Boolean(current && draft && JSON.stringify(draftOf(current)) !== JSON.stringify(draft));
  const items = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('pl');
    return (home?.items || []).filter((item) => !needle || item.title.toLocaleLowerCase('pl').includes(needle));
  }, [home, query]);
  const preview = useMemo(() => renderArticleMarkdown(draft?.body || ''), [draft?.body]);

  const run = async <T,>(title: string, action: () => Promise<T>, success?: string): Promise<T | null> => {
    showLoader(title);
    try {
      const result = await action();
      if (success) showSnackbar(success, 'success');
      return result;
    } catch (cause) {
      showSnackbar(errorMessage(cause, 'Operacja nie powiodła się.'), 'error');
      return null;
    } finally {
      hideLoader();
    }
  };

  const replace = (item: ArticleItem) => setHome((value) => value ? { ...value, items: [item, ...value.items.filter((other) => other.id !== item.id)] } : value);

  const open = async (id: string | null) => {
    if (dirty && !(await showConfirm({ title: 'Niezapisane zmiany', message: 'Poradnik ma niezapisane zmiany. Przejść bez zapisu?', confirmText: 'Przejdź bez zapisu' }))) return;
    setOpenId(id);
  };

  const create = async (fields: Partial<Draft> & { title: string }) => {
    const result = await run('Tworzę poradnik', () => articlesPost<{ item: ArticleItem }>('create', fields), 'Utworzono kopię roboczą poradnika');
    if (result) { replace(result.item); setOpenId(result.item.id); }
  };

  const save = async () => {
    if (!current || !draft) return null;
    const result = await run('Zapisuję poradnik', () => articlesPost<{ item: ArticleItem }>('save', { id: current.id, updatedAt: current.updatedAt, ...draft }), 'Zapisano poradnik');
    if (result) replace(result.item);
    return result;
  };

  const setStatus = async (publish: boolean) => {
    if (!current) return;
    if (dirty && !(await save())) return;
    if (!publish && !(await showConfirm({ title: 'Wycofać poradnik ze strony?', message: 'Poradnik zniknie ze strony i wróci do kopii roboczych.', confirmText: 'Wycofaj' }))) return;
    const result = await run(publish ? 'Publikuję poradnik' : 'Wycofuję poradnik',
      () => articlesPost<{ item: ArticleItem }>(publish ? 'publish' : 'unpublish', { id: current.id }), publish ? 'Poradnik jest na stronie' : 'Poradnik wycofany ze strony');
    if (result) replace(result.item);
  };

  const remove = async () => {
    if (!current) return;
    if (!(await showConfirm({ title: 'Usunąć poradnik?', message: `„${current.title}” zostanie usunięty${current.status === 'published' ? ' także ze strony' : ''}. Tej operacji nie można cofnąć.`, confirmText: 'Usuń' }))) return;
    const result = await run('Usuwam poradnik', () => articlesPost('delete', { id: current.id }), 'Usunięto poradnik');
    if (result) { setHome((value) => value ? { ...value, items: value.items.filter((item) => item.id !== current.id) } : value); setOpenId(null); }
  };

  const cover = async (file: File | undefined) => {
    if (!file || !current || !draft) return;
    const result = await run('Przygotowuję okładkę', () => uploadArticleCover(current.id, file));
    if (result) setDraft({ ...draft, coverUrl: result.coverUrl });
  };

  const assist = async () => {
    const result = await run('Asystent AI pisze szkic', () => articlesPost<{ draft: Draft }>('assist', { topic, citySlugs: aiCities }));
    if (!result) return;
    setAiOpen(false);
    setTopic('');
    if (current && draft && !draft.body.trim()) setDraft({ ...draft, ...result.draft, slug: draft.slug, coverUrl: draft.coverUrl });
    else await create(result.draft);
    showSnackbar('Szkic gotowy — sprawdź fakty, dopisz własne doświadczenia i zapisz', 'success');
  };

  const toggleCity = (list: string[], slug: string) => (list.includes(slug) ? list.filter((value) => value !== slug) : [...list, slug].slice(0, ARTICLE_LIMITS.cities));
  const cityChips = (selected: string[], onChange: (next: string[]) => void) => (
    <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
      {(home?.cities || []).map((city) => <button key={city.slug} type="button" onClick={() => onChange(toggleCity(selected, city.slug))}
        className={`rounded-lg border px-2 py-1 text-xs ${selected.includes(city.slug) ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/10 text-[#e5e4e2]/70'}`}>{city.name}</button>)}
    </div>
  );

  return (
    <main className="min-h-screen bg-[#0f1119] p-4 text-[#e5e4e2] md:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-2xl font-light uppercase">Poradniki</h1>
        {home?.aiEnabled && <button type="button" className={secondaryButton} onClick={() => setAiOpen(true)}><Sparkles className="h-4 w-4" />Szkic z AI</button>}
        <button type="button" className={primaryButton} onClick={() => void create({ title: 'Nowy poradnik' })}><Plus className="h-4 w-4" />Nowy poradnik</button>
      </div>
      <p className="mb-4 max-w-3xl text-xs text-[#e5e4e2]/55">Poradniki na stronie mavinci.pl/poradniki — praktyczne teksty dla organizatorów (konferencje, eventy firmowe, technika). Pomagają trafić do osób, które dopiero szukają informacji. Pisz z własnego doświadczenia, bez wymyślonych realizacji i cen.</p>
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-2">
          <label className="relative block"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#e5e4e2]/40" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Szukaj poradnika" className={`${inputClass} pl-9`} /></label>
          {!home && !error && <p className="text-sm text-[#e5e4e2]/50">Ładowanie…</p>}
          {home && items.length === 0 && <p className="text-sm text-[#e5e4e2]/50">Brak poradników — zacznij od „Nowy poradnik” albo „Szkic z AI”.</p>}
          {items.map((item) => <button key={item.id} type="button" onClick={() => void open(item.id)}
            className={`block w-full rounded-xl border p-3 text-left ${item.id === openId ? 'border-[#d3bb73]/60 bg-[#d3bb73]/10' : 'border-[#d3bb73]/10 bg-[#1c1f33] hover:border-[#d3bb73]/30'}`}>
            <span className="block text-sm text-white">{item.title}</span>
            <span className="mt-1 block text-xs text-[#e5e4e2]/50">{item.status === 'published' ? 'Na stronie' : 'Kopia robocza'} · {articleReadingMinutes(item.body)} min · {new Date(item.updatedAt).toLocaleDateString('pl-PL')}</span>
          </button>)}
        </aside>
        {current && draft ? (
          <section className="space-y-4 rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-xs ${current.status === 'published' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-[#e5e4e2]/70'}`}>{current.status === 'published' ? 'Na stronie' : 'Kopia robocza'}</span>
              <span className="flex-1" />
              {current.status === 'published' && <a href={`/poradniki/${current.slug}`} target="_blank" rel="noreferrer" className={secondaryButton}><ExternalLink className="h-4 w-4" />Zobacz na stronie</a>}
              <button type="button" className={secondaryButton} disabled={!dirty} onClick={() => void save()}>Zapisz</button>
              {current.status === 'published'
                ? <button type="button" className={secondaryButton} onClick={() => void setStatus(false)}>Wycofaj ze strony</button>
                : <button type="button" className={primaryButton} onClick={() => void setStatus(true)}>Opublikuj</button>}
              <button type="button" className={dangerButton} onClick={() => void remove()}><Trash2 className="h-4 w-4" />Usuń</button>
            </div>
            <label className="block text-sm">Tytuł <span className="text-xs text-[#e5e4e2]/40">({draft.title.length}/70 widoczne w Google)</span>
              <input value={draft.title} maxLength={ARTICLE_LIMITS.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="block text-sm">Adres <span className="text-xs text-[#e5e4e2]/40">{current.status === 'published' ? '(opublikowany — adres się nie zmienia)' : 'mavinci.pl/poradniki/…'}</span>
              <input value={draft.slug} disabled={current.status === 'published'} maxLength={ARTICLE_LIMITS.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="block text-sm">Wstęp <span className="text-xs text-[#e5e4e2]/40">({draft.lead.length}/155 widoczne w Google)</span>
              <textarea value={draft.lead} rows={2} maxLength={ARTICLE_LIMITS.lead} onChange={(event) => setDraft({ ...draft, lead: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <div className="grid gap-4 xl:grid-cols-2">
              <label className="block text-sm">Treść <span className="text-xs text-[#e5e4e2]/40">({draft.body.split(/\s+/).filter(Boolean).length} słów)</span>
                <textarea value={draft.body} rows={22} maxLength={ARTICLE_LIMITS.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} className={`${inputClass} mt-1 font-mono text-[13px]`} />
                <span className="mt-1 block text-[11px] text-[#e5e4e2]/45">{HELP}</span></label>
              <div className="text-sm">Podgląd
                <div className="mt-1 max-h-[560px] space-y-3 overflow-y-auto rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] p-4 leading-7 text-[#e5e4e2]/85 [&_a]:text-[#d3bb73] [&_a]:underline [&_h2]:text-xl [&_h2]:text-white [&_h3]:text-lg [&_h3]:text-white [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc"
                  dangerouslySetInnerHTML={{ __html: preview }} />
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <div>Okładka <span className="text-xs text-[#e5e4e2]/40">(1200 × 630 — kadr ze środka zdjęcia; też miniaturka linku)</span></div>
              <div className="flex flex-wrap items-center gap-3">
                {draft.coverUrl && <img src={draft.coverUrl} alt="" className="h-24 w-[182px] rounded-lg object-cover" />}
                <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { void cover(event.target.files?.[0]); event.target.value = ''; }} />
                <button type="button" className={secondaryButton} onClick={() => coverInput.current?.click()}><ImagePlus className="h-4 w-4" />{draft.coverUrl ? 'Zmień okładkę…' : 'Wybierz okładkę…'}</button>
                {draft.coverUrl && <button type="button" className={secondaryButton} onClick={() => setDraft({ ...draft, coverUrl: null })}>Bez okładki</button>}
              </div>
              <input value={draft.coverAlt} maxLength={ARTICLE_LIMITS.coverAlt} placeholder="Opis zdjęcia (alt) — co widać na okładce" onChange={(event) => setDraft({ ...draft, coverAlt: event.target.value })} className={inputClass} />
            </div>
            <div className="space-y-2 text-sm">
              <div>Miasta powiązane <span className="text-xs text-[#e5e4e2]/40">(pod poradnikiem — linki do ofert w tych miastach; do {ARTICLE_LIMITS.cities})</span></div>
              {cityChips(draft.citySlugs, (citySlugs) => setDraft({ ...draft, citySlugs }))}
            </div>
          </section>
        ) : <section className="rounded-xl border border-dashed border-[#d3bb73]/15 p-10 text-center text-sm text-[#e5e4e2]/50">Wybierz poradnik z listy albo utwórz nowy.</section>}
      </div>
      {aiOpen && <Modal open onClose={() => setAiOpen(false)} title="Szkic poradnika z AI">
        <div className="space-y-3 text-sm">
          <p className="text-xs text-[#e5e4e2]/55">Asystent napisze tytuł, wstęp i treść (700–1100 słów). Nie wymyśla realizacji, klientów ani cen — przed publikacją dopisz własne doświadczenia i sprawdź fakty.{current && draft && !draft.body.trim() ? ' Szkic trafi do otwartego, pustego poradnika.' : ' Szkic trafi do nowej kopii roboczej.'}</p>
          <label className="block">Temat
            <textarea value={topic} rows={3} maxLength={ARTICLE_LIMITS.topic} onChange={(event) => setTopic(event.target.value)} className={`${inputClass} mt-1`}
              placeholder="np. Jak przygotować nagłośnienie konferencji w hotelu — pytania do obiektu i najczęstsze błędy" /></label>
          <div>Miasta (opcjonalnie)</div>
          {cityChips(aiCities, setAiCities)}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={secondaryButton} onClick={() => setAiOpen(false)}>Anuluj</button>
            <button type="button" className={primaryButton} disabled={topic.trim().length < 10} onClick={() => void assist()}><Sparkles className="h-4 w-4" />Napisz szkic</button>
          </div>
        </div>
      </Modal>}
    </main>
  );
}
