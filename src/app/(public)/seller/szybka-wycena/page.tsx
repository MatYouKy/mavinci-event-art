'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { flushSync } from 'react-dom';
import { ArrowRight, FileDown, Loader2, Save, SlidersHorizontal, Zap } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSellerPortalContext } from '@/lib/seller/portal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import SellerDatePicker from '../_components/SellerDatePicker';
import SellerClientFields from '@/components/seller/SellerClientFields';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import QuickQuoteCalculator, { type QuickQuoteState } from '@/components/seller/QuickQuoteCalculator';
import { useSellerCatalogImages, type CatalogProduct } from '@/components/seller/SellerOfferCatalog';
import { sellerItemLayout } from '@/lib/seller/offerPresentation';
import { validSellerDay } from '@/lib/seller/eventSchedule';
import type { SellerHotelContext } from '@/lib/seller/hotel';
import type { SellerArrangements } from '@/lib/seller/arrangements';
import {
  normalizeQuickQuoteConfig,
  quickQuoteCatalogMap,
  quickQuoteOfferDescription,
  quickQuoteOfferTitle,
  type QuickQuoteConfig,
} from '@/lib/seller/quickQuote';
import { HelpButton } from '@/components/help/HelpDrawer';

/*
 * Szybka wycena (`docs/seller-quick-quote.md`): rodzaj wydarzenia, liczba gości, czas, poziom i dodatki na jednym ekranie,
 * cena na żywo, a potem „Pobierz PDF”. Pod spodem zwykła oferta z katalogu: `save_seller_portal_offer_v5` (ceny z cennika
 * sprzedawcy liczy baza) i PDF z `/bridge/seller/offers/[id]` — jak w pełnym kreatorze, który zostaje pod „Dopracuj”.
 */

const fieldClass = 'min-h-11 w-full rounded-lg border border-white/10 bg-[#0f1119] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none placeholder:text-[#e5e4e2]/25 focus:border-[#d3bb73]/55';
const PRICE_NOTE = 'Ceny z Twojego cennika MAVINCI. Marżę, rabat albo własne pozycje dodasz w pełnym kreatorze.';

type EditorContext = {
  company_id: string;
  organization_id: string | null;
  branding: { id?: string; default_commercial_model?: 'markup' | 'commission' } | null;
  hotel: SellerHotelContext | null;
  arrangements: SellerArrangements | null;
};

const saveErrorText = (error: { code?: string; message?: string } | null | undefined) => {
  if (['42501', 'PGRST301', 'PGRST303'].includes(error?.code || '')) return 'Sesja wygasła. Zaloguj się ponownie i spróbuj jeszcze raz.';
  if (/Produkt nie jest dostępny/.test(error?.message || '')) return 'Jedna z usług nie jest już dostępna w Twoim cenniku. Odśwież stronę.';
  if (error?.code === 'P0001' && error.message) return error.message;
  return 'Nie udało się zapisać oferty. Dane są zachowane — spróbuj ponownie albo napisz do opiekuna.';
};

export default function SellerQuickQuotePage() {
  const router = useRouter();
  const { showSnackbar } = useSnackbar();
  const { context, loading: contextLoading } = useSellerPortalContext();
  const [editor, setEditor] = useState<EditorContext | null>(null);
  const [config, setConfig] = useState<QuickQuoteConfig | null>(null);
  const [catalogRows, setCatalogRows] = useState<Array<CatalogProduct & { audience_priced?: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [quote, setQuote] = useState<QuickQuoteState | null>(null);
  const [client, setClient] = useState({ name: '', company: '', email: '', phone: '' });
  const [venueOn, setVenueOn] = useState(false);
  const [eventDate, setEventDate] = useState('');
  const [dateValid, setDateValid] = useState(true);
  const [roomId, setRoomId] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveStage, setSaveStage] = useState('Zapisywanie oferty');
  const requestRef = useRef<string | null>(null);
  const pendingRef = useRef<{ offerId: string; contentKey: string; pdfRequest: string } | null>(null);

  useEffect(() => {
    if (!context) return;
    let active = true;
    setLoading(true); setLoadError('');
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('get_seller_offer_editor_context', { p_offer: null });
        if (error) throw error;
        if (!data?.company_id) throw new Error('Brak ustawień cennika. Skontaktuj się z opiekunem.');
        const [rules, catalog] = await Promise.all([
          supabase.rpc('get_seller_quick_quote', { p_company: data.company_id }),
          supabase.rpc('get_seller_portal_catalog_v2', { p_company_id: data.company_id }),
        ]);
        if (catalog.error) throw catalog.error;
        if (!active) return;
        setEditor(data as EditorContext);
        // Bez migracji albo bez włączonych reguł marki — informacja i pełny kreator.
        setConfig(rules.error || !rules.data?.config ? null : normalizeQuickQuoteConfig(rules.data.config));
        // Pakiety z kalkulatorem osób / stołów pomijamy — ich cenę w portalu liczy jeszcze cena bazowa.
        const audience = new Set<string>(Array.isArray(rules.data?.audience_product_ids) ? rules.data.audience_product_ids : []);
        setCatalogRows(((catalog.data || []) as any[]).map((product) => ({ ...product, variants: product.variants || [], audience_priced: audience.has(product.id) })));
      } catch (error: any) {
        if (active) setLoadError(error?.message || 'Nie udało się wczytać szybkiej wyceny.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [context]);

  const catalog = useMemo(() => quickQuoteCatalogMap(catalogRows), [catalogRows]);
  const imagePaths = useMemo(() => (quote?.result.lines || []).map((line) => line.image_path).filter((path): path is string => Boolean(path)), [quote]);
  const imageUrls = useSellerCatalogImages([], editor?.company_id || '', imagePaths);
  const rooms = editor?.hotel?.location?.rooms || [];
  const room = rooms.find((item) => item.id === roomId);
  const onQuoteChange = useCallback((state: QuickQuoteState) => setQuote(state), []);

  const brand = context?.brands.find((item) => item.my_company_id === editor?.company_id);
  const commissionEnabled = brand?.commission_enabled === true;
  const commercialModel = commissionEnabled ? editor?.branding?.default_commercial_model || 'markup' : 'markup';

  const save = async (mode: 'pdf' | 'draft' | 'wizard') => {
    if (saving || !editor || !config || !quote) return;
    setFormError('');
    if (!client.name.trim() && !client.company.trim()) { setFormError('Wpisz klienta — imię i nazwisko albo firmę.'); return; }
    if (mode === 'pdf' && !validSellerDay(eventDate)) { setFormError('Wybierz datę wydarzenia — bez niej PDF się nie wygeneruje. Szkic zapiszesz bez daty.'); return; }
    if (!dateValid) { setFormError('Popraw datę wydarzenia (DD.MM.RRRR).'); return; }
    if (!quote.result.lines.length) { setFormError('Wybierz poziom — wycena nie ma jeszcze pozycji.'); return; }
    if (!editor.organization_id) { setFormError('Poproś opiekuna o przypisanie Twojego hotelu w CRM.'); return; }
    const payload = {
      p_offer: {
        id: pendingRef.current?.offerId || null,
        my_company_id: editor.company_id,
        organization_id: editor.organization_id,
        branding_profile_id: editor.branding?.id || null,
        commercial_model: commercialModel,
        guest_count: quote.input.guests,
        commission_rate: commercialModel === 'commission' ? Number(brand?.default_commission_rate || 0) : 0,
        title: quickQuoteOfferTitle(config, quote.input),
        description: quickQuoteOfferDescription(config, quote.input),
        event_date: eventDate || null,
        event_location: editor.hotel?.location?.name || '',
        valid_until: null,
        client_name: client.name.trim(),
        client_company: client.company.trim(),
        client_email: client.email.trim(),
        client_phone: client.phone.trim(),
        recommended_items: [],
        ...(roomId ? { venue_selection: { room_id: roomId, revision: editor.arrangements?.values.revision || 0 } } : {}),
      },
      p_items: quote.result.lines.map((line, index) => ({
        product_id: line.product_id,
        product_variant_id: line.variant_id,
        name: line.name,
        description: line.description,
        unit: line.unit,
        quantity: line.quantity,
        days: 1,
        configuration_quote_id: null,
        client_unit_price: line.unit_price,
        is_custom: false,
        display_order: index + 1,
        page_layout: sellerItemLayout(null, 'default'),
      })),
    };
    const contentKey = JSON.stringify({ ...payload, p_offer: { ...payload.p_offer, id: null } });
    flushSync(() => { setSaving(true); setSaveStage('Zapisywanie oferty'); });
    let redirected = false;
    try {
      let pending = pendingRef.current;
      if (!pending || pending.contentKey !== contentKey) {
        requestRef.current ||= crypto.randomUUID();
        const { data, error } = await supabase.rpc('save_seller_portal_offer_v5', { ...payload, p_request_id: requestRef.current });
        if (error) throw error;
        if (typeof data?.offer_id !== 'string') throw new Error('Brak identyfikatora oferty.');
        pending = { offerId: data.offer_id, contentKey, pdfRequest: crypto.randomUUID() };
        pendingRef.current = pending;
        requestRef.current = null;
      }
      if (mode === 'wizard') { router.push(`/seller/offers/new?offer=${pending.offerId}`); redirected = true; return; }
      if (mode === 'draft') { router.push(`/seller/offers/${pending.offerId}?gotowe=1`); redirected = true; return; }
      setSaveStage('Generowanie oferty PDF');
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) throw new Error('Sesja wygasła.');
      const response = await fetch(`/bridge/seller/offers/${pending.offerId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', requestId: pending.pdfRequest }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.documentId !== 'string') throw new Error(result.error || 'Oferta jest zapisana, ale PDF się nie wygenerował. Spróbuj ponownie.');
      setSaveStage('Otwieranie gotowej oferty');
      router.push(`/seller/offers/${pending.offerId}?document=${encodeURIComponent(result.documentId)}&preview=1&gotowe=1`);
      redirected = true;
    } catch (error: any) {
      const message = error?.code ? saveErrorText(error) : error?.message || saveErrorText(null);
      setFormError(message);
      showSnackbar(message, 'error', 8000);
    } finally {
      if (!redirected) setSaving(false);
    }
  };

  if (contextLoading || loading) {
    return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-[#d3bb73]" /></div>;
  }
  if (loadError) {
    return <div role="alert" className="rounded-xl bg-amber-400/10 p-5 text-sm text-amber-100/85">{loadError}</div>;
  }
  if (!config) {
    return (
      <div className="mx-auto max-w-xl space-y-4 rounded-2xl bg-[#1c1f33] p-6 text-[#e5e4e2]">
        <h1 className="text-xl font-light">Szybka wycena</h1>
        <p className="text-sm leading-6 text-white/60">Twój opiekun jeszcze nie ustawił szybkiej wyceny dla Twojej marki. Ofertę przygotujesz w kreatorze — krok po kroku.</p>
        <Link href="/seller/offers/new" className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2.5 text-sm font-medium text-[#111522]">Otwórz kreator oferty <ArrowRight className="h-4 w-4" /></Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-[#e5e4e2]">
      <FullScreenLoader show={saving} title={saveStage} description="To potrwa chwilę — gotowa oferta otworzy się sama. Nie zamykaj strony." />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-light"><Zap className="h-6 w-6 text-[#d3bb73]" aria-hidden />Szybka wycena <HelpButton audience="seller" chapter="szybka-wycena" /></h1>
          <p className="mt-1 text-sm text-white/50">Ustaw kilka rzeczy — cena liczy się od razu. Potem pobierz PDF dla klienta.</p>
        </div>
        <Link href="/seller/offers/new" className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-white/60 hover:bg-white/10">
          <SlidersHorizontal className="h-4 w-4" /> Pełny kreator oferty
        </Link>
      </header>

      <QuickQuoteCalculator
        config={config}
        catalog={catalog}
        imageUrls={imageUrls}
        onChange={onQuoteChange}
        guestsLimit={room?.technical?.capacity ?? null}
        priceNote={PRICE_NOTE}
        footer={(
          <div className="mt-4 space-y-3 rounded-2xl bg-[#1c1f33] p-5">
            {editor && <SellerClientFields stacked companyId={editor.company_id} inputClass={fieldClass} value={client}
              onChange={(patch) => { setClient((current) => ({ ...current, ...patch })); setFormError(''); }} />}
            <SellerDatePicker label="Data wydarzenia" value={eventDate} onChange={setEventDate} onValidityChange={setDateValid} />
            {rooms.length > 0 && (
              <label className="flex min-h-10 cursor-pointer items-center gap-3 text-xs text-white/60">
                <input type="checkbox" checked={venueOn} className="h-5 w-5 accent-[#d3bb73]"
                  onChange={(event) => { setVenueOn(event.target.checked); if (!event.target.checked) setRoomId(''); }} />
                W sali lub na terenie hotelu
              </label>
            )}
            {rooms.length > 0 && venueOn && (
              <label className="block text-xs text-white/50">Sala lub teren
                <select value={roomId} onChange={(event) => setRoomId(event.target.value)} className={`${fieldClass} mt-1`}>
                  <option value="">Do ustalenia</option>
                  {rooms.map((item) => <option key={item.id} value={item.id}>{item.name}{item.technical?.capacity ? ` · do ${item.technical.capacity} os.` : ''}</option>)}
                </select>
              </label>
            )}
            {formError && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-200">{formError}</p>}
            <button type="button" onClick={() => void save('pdf')} disabled={saving || !quote?.result.lines.length}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#d3bb73] px-4 text-sm font-semibold text-[#111522] disabled:opacity-40">
              <FileDown className="h-5 w-5" /> Pobierz PDF oferty
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void save('draft')} disabled={saving || !quote?.result.lines.length}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-white/5 px-3 text-xs text-white/70 hover:bg-white/10 disabled:opacity-40">
                <Save className="h-4 w-4" /> Zapisz szkic
              </button>
              <button type="button" onClick={() => void save('wizard')} disabled={saving || !quote?.result.lines.length}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-white/5 px-3 text-xs text-white/70 hover:bg-white/10 disabled:opacity-40">
                <SlidersHorizontal className="h-4 w-4" /> Dopracuj
              </button>
            </div>
            <p className="text-[11px] leading-4 text-white/35">„Dopracuj” zapisuje ofertę i otwiera ją w pełnym kreatorze: marża, rabat, własne pozycje, dane kontaktowe klienta.</p>
          </div>
        )}
      />
    </div>
  );
}
