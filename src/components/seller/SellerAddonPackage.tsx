'use client';

/* eslint-disable @next/next/no-img-element */

import { Check, ImageOff, Minus, Plus, Truck } from 'lucide-react';
import { addonQuantity, configurationPrice, type OfferConfiguration, type ProductAddon } from '@/lib/CRM/Offers/offerAddons';
import type { SellerConfigurationPresentation } from '@/lib/seller/productConfiguration';
import { sellerMoney } from '@/lib/seller/portal';
import { TABLE_MAX_PER_KIND, isTableDrivenAddon, matchAddonVariant, tableCountsSummary, tableTotal, type TableCounts, type TableVariant } from '@/lib/seller/tablePackage';

/*
 * Konfigurator sprzedawcy dla pakietu z dodatkami (np. „Strefa kasynowa”): zdjęcie i opis pakietu, „W cenie pakietu”,
 * dodatki jako karty ze zdjęciem (zdjęcie wariantu, np. pojedynczego stołu) i przyciskami −/+, pozycje liczone raz za
 * realizację (logistyka) — automatycznie, bez pola do wpisywania. Wybór trafia do tej samej wyceny na serwerze
 * (`/bridge/seller/catalog/[id]/configuration`), cenę liczy serwer z cennika sprzedawcy.
 */

/** Pozycja liczona raz za realizację (np. logistyka strefy) — nie do zmiany przez sprzedawcę. */
export const isAutomaticAddon = (addon: ProductAddon) => addon.kind === 'quantity' && addon.unit === 'realizacja' && addon.quantity >= 1;

/** Dodatek wymagający wyceny opiekuna, który jest wybrany (blokuje zatwierdzenie — serwer odrzuci). */
export const unpricedAddon = (configuration: OfferConfiguration) =>
  configuration.addons.find((addon) => addon.price_on_request && addonQuantity(addon) > 0 && addon.unit_price <= 0) || null;

const cardShadow = 'shadow-[0_0_0_1px_rgba(211,187,115,0.35)]';

export default function SellerAddonPackage({ configuration, presentation, disabled, onChange, tableVariants, counts = {}, onCounts }: {
  configuration: OfferConfiguration;
  presentation?: SellerConfigurationPresentation;
  disabled: boolean;
  onChange: (configuration: OfferConfiguration) => void;
  /** Pakiet liczony od liczby stołów: rodzaje (warianty) i wybrana liczba każdego rodzaju. */
  tableVariants?: TableVariant[];
  counts?: TableCounts;
  onCounts?: (counts: TableCounts) => void;
}) {
  const tables = Boolean(tableVariants?.length);
  const automatic = configuration.addons.filter(isAutomaticAddon);
  const choices = configuration.addons.filter((addon) => !isAutomaticAddon(addon) && !(tables && isTableDrivenAddon(addon)));
  const tableRules = tables ? configuration.addons.filter((addon) => addon.kind === 'over_limit' && isTableDrivenAddon(addon)) : [];
  const total = tableTotal(counts);
  const surcharge = (variant: TableVariant) => configuration.addons.find((addon) => addon.kind === 'quantity' && isTableDrivenAddon(addon) && matchAddonVariant(addon.name, [variant]));
  const set = (id: string, patch: Partial<ProductAddon>) => onChange({ ...configuration, addons: configuration.addons.map((addon) => (addon.id === id ? { ...addon, ...patch } : addon)) });
  const chosen = configuration.addons.filter((addon) => addonQuantity(addon) > 0);
  const price = (addon: ProductAddon) => (addon.price_on_request ? 'Cena u opiekuna' : `+${sellerMoney(addon.unit_price)} / ${addon.unit}`);
  const unpriced = unpricedAddon(configuration);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 rounded-xl bg-white/[0.04] p-4 sm:grid-cols-[200px_minmax(0,1fr)]">
        {presentation?.image_url
          ? <img src={presentation.image_url} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
          : <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg bg-black/20"><ImageOff className="h-8 w-8 text-white/15" /></div>}
        <div className="space-y-2">
          <p className="text-xs uppercase tracking-wider text-white/40">W cenie pakietu</p>
          <p className="text-2xl font-light text-[#d3bb73]">{sellerMoney(configuration.base_unit_price)} <span className="text-sm text-white/40">netto</span></p>
          {presentation?.summary && <p className="text-sm leading-6 text-white/65">{presentation.summary}</p>}
          {automatic.map((addon) => (
            <p key={addon.id} className="flex items-center gap-2 text-xs text-white/55">
              <Truck className="h-4 w-4 shrink-0 text-[#d3bb73]/70" aria-hidden />
              {addon.name} — {addon.price_on_request ? 'cena u opiekuna' : `${sellerMoney(addon.unit_price * addon.quantity)}`} · raz za realizację, doliczane automatycznie
            </p>
          ))}
        </div>
      </div>

      {tables && tableVariants && (
        <div>
          <p className="text-xs uppercase tracking-wider text-white/40">Stoły — ile i jakie</p>
          <p className="mb-3 mt-1 text-xs leading-5 text-white/50">
            1 stół w cenie pakietu{tableRules.map((rule) => ` · ${rule.name.toLocaleLowerCase('pl-PL')}: +${sellerMoney(rule.unit_price)} / stół`).join('')}. Cena liczy się od łącznej liczby stołów.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tableVariants.map((variant) => {
              const look = presentation?.variants?.[variant.id];
              const count = counts[variant.id] || 0;
              const extra = surcharge(variant);
              const setCount = (next: number) => onCounts?.({ ...counts, [variant.id]: Math.min(Math.max(next, 0), TABLE_MAX_PER_KIND) });
              return (
                <div key={variant.id} className={`flex flex-col overflow-hidden rounded-xl bg-white/[0.04] ${count > 0 ? cardShadow : ''}`}>
                  {look?.image_url
                    ? <img src={look.image_url} alt="" className="aspect-[4/3] w-full object-cover" />
                    : <div className="flex aspect-[4/3] w-full items-center justify-center bg-black/20"><ImageOff className="h-7 w-7 text-white/15" /></div>}
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <p className="font-medium leading-5">{variant.name}</p>
                    {look?.caption && <p className="text-xs leading-5 text-white/50">{look.caption}</p>}
                    {extra && <p className={`text-sm ${extra.price_on_request ? 'text-amber-200/80' : 'text-white/70'}`}>{extra.price_on_request ? 'Dopłata u opiekuna' : `Dopłata +${sellerMoney(extra.unit_price)} / stół`}</p>}
                    <div className="mt-auto flex items-center justify-between gap-2 rounded-lg bg-black/25 p-1">
                      <button type="button" disabled={disabled || count <= 0} aria-label={`Mniej: ${variant.name}`} onClick={() => setCount(count - 1)}
                        className="flex h-10 w-10 items-center justify-center rounded-md bg-white/5 text-white/70 hover:bg-white/10 disabled:opacity-30"><Minus className="h-4 w-4" /></button>
                      <span className="text-lg tabular-nums" aria-live="polite">{count}</span>
                      <button type="button" disabled={disabled || count >= TABLE_MAX_PER_KIND} aria-label={`Więcej: ${variant.name}`} onClick={() => setCount(count + 1)}
                        className="flex h-10 w-10 items-center justify-center rounded-md bg-[#d3bb73]/15 text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-30"><Plus className="h-4 w-4" /></button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {total === 0 && <p role="alert" className="mt-2 text-xs text-amber-200">Wybierz co najmniej jeden stół.</p>}
        </div>
      )}

      {choices.length > 0 && (
        <div>
          <p className="mb-3 text-xs uppercase tracking-wider text-white/40">Dobierz do pakietu</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {choices.map((addon) => {
              const look = presentation?.addons?.[addon.id];
              const quantity = addon.kind === 'optional' ? (addon.enabled ? 1 : 0) : addon.quantity;
              const max = addon.max_quantity ?? 99;
              const active = addonQuantity(addon) > 0;
              return (
                <div key={addon.id} className={`flex flex-col overflow-hidden rounded-xl bg-white/[0.04] ${active ? cardShadow : ''}`}>
                  {look?.image_url
                    ? <img src={look.image_url} alt="" className="aspect-[4/3] w-full object-cover" />
                    : <div className="flex aspect-[4/3] w-full items-center justify-center bg-black/20"><ImageOff className="h-7 w-7 text-white/15" /></div>}
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <p className="font-medium leading-5">{addon.name}</p>
                    {look?.caption && <p className="text-xs leading-5 text-white/50">{look.caption}</p>}
                    <p className={`text-sm ${addon.price_on_request ? 'text-amber-200/80' : 'text-white/70'}`}>{price(addon)}</p>
                    {addon.kind === 'over_limit' && <p className="text-[11px] text-white/40">W cenie pakietu {addon.included_quantity} {addon.unit}</p>}
                    <div className="mt-auto pt-1">
                      {addon.kind === 'optional' ? (
                        <button type="button" disabled={disabled} aria-pressed={addon.enabled} onClick={() => set(addon.id, { enabled: !addon.enabled })}
                          className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm ${addon.enabled ? 'bg-[#d3bb73] font-medium text-[#200711]' : 'bg-white/[0.06] text-white/75 hover:bg-white/10'}`}>
                          {addon.enabled ? <><Check className="h-4 w-4" />Dodane</> : <><Plus className="h-4 w-4" />Dodaj</>}
                        </button>
                      ) : (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-black/25 p-1">
                          <button type="button" disabled={disabled || quantity <= 0} aria-label={`Mniej: ${addon.name}`}
                            onClick={() => set(addon.id, { quantity: Math.max(0, quantity - 1), enabled: quantity - 1 > 0 })}
                            className="flex h-10 w-10 items-center justify-center rounded-md bg-white/5 text-white/70 hover:bg-white/10 disabled:opacity-30"><Minus className="h-4 w-4" /></button>
                          <span className="text-lg tabular-nums" aria-live="polite">{quantity}</span>
                          <button type="button" disabled={disabled || quantity >= max} aria-label={`Więcej: ${addon.name}`}
                            onClick={() => set(addon.id, { quantity: Math.min(max, quantity + 1), enabled: true })}
                            className="flex h-10 w-10 items-center justify-center rounded-md bg-[#d3bb73]/15 text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-30"><Plus className="h-4 w-4" /></button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="rounded-xl bg-black/25 p-4">
        <ul className="space-y-1 text-sm text-white/65">
          <li className="flex justify-between gap-3"><span>{tables ? `Pakiet (1 stół)` : 'Pakiet'}</span><span>{sellerMoney(configuration.base_unit_price)}</span></li>
          {tables && total > 0 && <li className="text-xs text-white/45">Stoły: {tableCountsSummary(tableVariants || [], counts)}</li>}
          {chosen.map((addon) => (
            <li key={addon.id} className="flex justify-between gap-3">
              <span>{addonQuantity(addon) > 1 || addon.kind !== 'optional' ? `${addonQuantity(addon)} × ` : ''}{addon.name}</span>
              <span>{addon.price_on_request ? 'u opiekuna' : sellerMoney(addon.unit_price * addonQuantity(addon))}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex items-baseline justify-between border-t border-white/5 pt-3">
          <span className="text-sm text-white/50">Razem netto</span>
          <span className="text-2xl font-light text-[#d3bb73]">{sellerMoney(configurationPrice(configuration))}</span>
        </p>
        {unpriced && <p role="alert" className="mt-2 text-xs text-amber-200">„{unpriced.name}” wymaga wyceny opiekuna. Usuń tę pozycję albo napisz do opiekuna o stawkę.</p>}
      </div>
    </div>
  );
}
