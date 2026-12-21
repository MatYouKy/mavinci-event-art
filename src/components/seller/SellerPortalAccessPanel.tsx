'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, KeyRound, Loader2, Mail, RefreshCw, Settings2 } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import {
  SELLER_ACCESS_DELIVERY_LABELS, SELLER_ACCESS_LINK_STATE_LABELS, SELLER_PORTAL_ACCESS_MIGRATION,
  parseSellerPortalAccess, sellerAccessDiagnosis, sellerAccessEventText,
  type SellerAccessLinkState, type SellerAccessTone, type SellerPortalAccess,
} from '@/lib/seller/portalAccess';
import { SellerDialog, SellerError, SellerLoading, errorText, formatSellerDateTime, isMissingRpc } from '@/components/crm/sellers/sellerUi';
import { requestPortalAccess, revokePortalLinks } from './CrmSellerProfileSettings';
import SellerPortalLinkButton from './SellerPortalLinkButton';

/** Kolory tonów diagnozy i zdarzeń — także lista sprzedawców (`/crm/salespeople`). */
export const SELLER_ACCESS_TONE_CLASS: Record<SellerAccessTone, string> = {
  success: 'bg-emerald-300/10 text-emerald-200',
  waiting: 'bg-sky-300/10 text-sky-100',
  warning: 'bg-amber-300/10 text-amber-100',
  danger: 'bg-red-400/10 text-red-200',
  neutral: 'bg-white/5 text-white/60',
};
const DOT_CLASS: Record<SellerAccessTone, string> = {
  success: 'bg-emerald-300', waiting: 'bg-sky-300', warning: 'bg-amber-300', danger: 'bg-red-400', neutral: 'bg-white/30',
};
const LINK_STATE_TONE: Record<SellerAccessLinkState, SellerAccessTone> = { active: 'waiting', used: 'success', expired: 'neutral', revoked: 'neutral' };

const day = (value: string | null | undefined) => formatSellerDateTime(value, '—');

/**
 * „Dostęp do portalu” w sprzedaży sprzedawcy (u522): co się dzieje z kontem i linkiem (diagnoza ze wspólnego
 * `portalAccess.ts`), nowy link e-mailem albo do skopiowania, unieważnienie linków, konto, linki i dziennik zdarzeń
 * (`get_seller_portal_access`). Te same dane i teksty na Macu (`SellerAccessView.swift`) i w aplikacji mobilnej.
 */
export default function SellerPortalAccessPanel({ partnerId, sellerName, onOpenSettings }: {
  partnerId: string;
  sellerName?: string | null;
  onOpenSettings?: () => void;
}) {
  const { showSnackbar } = useSnackbar();
  const [access, setAccess] = useState<SellerPortalAccess | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'email' | 'revoke' | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: rpcError } = await supabase.rpc('get_seller_portal_access', { p_partner: partnerId });
    if (rpcError) {
      setAccess(null);
      setError(isMissingRpc(rpcError) ? `Dostęp do portalu wymaga migracji ${SELLER_PORTAL_ACCESS_MIGRATION}.`
        : rpcError.code === '42501' ? 'Dostęp sprzedawcy do portalu widzi jego opiekun, zastępca albo administrator.'
        : errorText(rpcError, 'Nie udało się wczytać dostępu do portalu.'));
    } else {
      setAccess(parseSellerPortalAccess(data));
      setError('');
    }
    setLoading(false);
  }, [partnerId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener('seller-workspace-changed', refresh);
    return () => window.removeEventListener('seller-workspace-changed', refresh);
  }, [load]);

  const changed = () => window.dispatchEvent(new Event('seller-workspace-changed'));
  const sendEmail = async () => {
    setBusy('email');
    try {
      const result = await requestPortalAccess(partnerId, true);
      showSnackbar(result.emailSent ? `Link wysłano na ${result.email}.` : `Konto ${result.email} jest już połączone z portalem.`, 'success');
      changed();
    } catch (cause) {
      showSnackbar(cause instanceof Error ? cause.message : 'Nie udało się wysłać linku.', 'error');
    } finally { setBusy(null); }
  };
  const revoke = async () => {
    setBusy('revoke');
    try {
      const revoked = await revokePortalLinks(partnerId);
      showSnackbar(revoked ? 'Link unieważniony — sprzedawca nie ustawi nim hasła.' : 'Nie było ważnych linków do unieważnienia.', 'success');
      setConfirmRevoke(false);
      changed();
    } catch (cause) {
      showSnackbar(cause instanceof Error ? cause.message : 'Nie udało się unieważnić linku.', 'error');
    } finally { setBusy(null); }
  };

  if (loading && !access) return <SellerLoading label="Wczytywanie dostępu do portalu…" />;
  if (error) return <SellerError message={error} onRetry={() => void load()} />;
  if (!access) return <SellerError message="Brak danych o dostępie do portalu." onRetry={() => void load()} />;

  const diagnosis = sellerAccessDiagnosis(access);
  const account = access.account;
  const activeLink = access.links.find((link) => link.state === 'active');
  const canSend = access.enabled && access.status === 'active' && !access.account_missing;

  return <section className="space-y-4" aria-label="Dostęp do portalu">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-base font-medium">Dostęp do portalu</h3>
        <p className="mt-1 text-xs text-white/45">Konto, linki do ustawienia hasła i próby logowania sprzedawcy.</p>
      </div>
      <button type="button" onClick={() => void load()} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-[#d3bb73] hover:bg-white/10"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Odśwież</button>
    </header>

    <div className="rounded-2xl bg-[#1c1f33] p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${SELLER_ACCESS_TONE_CLASS[diagnosis.tone]}`}>{diagnosis.label}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{diagnosis.title}</p>
          {diagnosis.detail && <p className="mt-1 text-sm leading-6 text-white/60">{diagnosis.detail}</p>}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {canSend && (diagnosis.action === 'invite' || diagnosis.action === 'renew' || diagnosis.code === 'active' || diagnosis.code === 'password_set') && <>
          <button type="button" disabled={Boolean(busy)} onClick={() => void sendEmail()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-3 py-2 text-xs font-medium text-[#111522] hover:bg-[#dfca8b] disabled:opacity-50">
            {busy === 'email' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
            {diagnosis.action === 'invite' ? 'Wyślij zaproszenie e-mailem' : 'Wyślij nowy link e-mailem'}
          </button>
          <SellerPortalLinkButton partnerId={partnerId} sellerName={sellerName} label="Skopiuj nowy link"
            className="inline-flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-[#d3bb73] hover:bg-white/10 disabled:opacity-50" />
        </>}
        {diagnosis.action === 'settings' && onOpenSettings && <button type="button" onClick={onOpenSettings}
          className="inline-flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-[#d3bb73] hover:bg-white/10"><Settings2 className="h-3.5 w-3.5" />{diagnosis.actionLabel || 'Ustawienia dostępu'}</button>}
        {activeLink && <button type="button" disabled={Boolean(busy)} onClick={() => setConfirmRevoke(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-red-200 hover:bg-red-400/10 disabled:opacity-50"><Ban className="h-3.5 w-3.5" />Unieważnij link</button>}
      </div>
    </div>

    <dl className="grid gap-3 rounded-2xl bg-[#1c1f33] p-5 text-sm sm:grid-cols-2 xl:grid-cols-3">
      <Fact label="Login (adres konta)" value={account?.email || 'Brak konta'} />
      <Fact label="E-mail w kontakcie" value={access.contact_email || '—'} warn={Boolean(account && !account.email_matches)} />
      <Fact label="Hasło" value={!account ? '—' : account.has_password ? 'Ustawione' : 'Nieustawione'} warn={Boolean(account && !account.has_password)} />
      <Fact label="Konto utworzone" value={day(account?.created_at)} />
      <Fact label="Ostatnie logowanie" value={day(account?.last_sign_in_at)} />
      <Fact label="Nieudane logowania od ostatniego wejścia" value={String(access.failed_logins)} warn={access.failed_logins > 0} />
    </dl>

    <div className="overflow-x-auto rounded-2xl bg-[#1c1f33]">
      <table className="w-full min-w-[720px] text-left text-sm">
        <caption className="px-5 pt-4 text-left text-sm font-medium">Linki do ustawienia hasła</caption>
        <thead className="text-xs text-white/40">
          <tr><th className="px-5 py-2 font-normal">Utworzony</th><th className="px-3 py-2 font-normal">Sposób</th><th className="px-3 py-2 font-normal">Ważny do</th><th className="px-3 py-2 font-normal">Stan</th><th className="px-3 py-2 font-normal">Otwarcia</th><th className="px-5 py-2 font-normal">Zapis hasła</th></tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {access.links.map((link) => <tr key={link.id}>
            <td className="px-5 py-2.5">{day(link.created_at)}{link.created_by_name && <span className="block text-xs text-white/40">{link.created_by_name}</span>}</td>
            <td className="px-3 py-2.5 text-white/70">{link.delivery ? SELLER_ACCESS_DELIVERY_LABELS[link.delivery] : '—'}<span className="block text-xs text-white/40">{link.type === 'invite' ? 'pierwsze logowanie' : 'nowe hasło'}</span></td>
            <td className="px-3 py-2.5 text-white/70">{day(link.expires_at)}</td>
            <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[11px] ${SELLER_ACCESS_TONE_CLASS[LINK_STATE_TONE[link.state]]}`}>{link.state === 'revoked' && link.revoke_reason === 'replaced' ? 'Zastąpiony nowym' : SELLER_ACCESS_LINK_STATE_LABELS[link.state]}</span></td>
            <td className="px-3 py-2.5 text-white/70">{link.open_count ? `${link.open_count}× · ostatnio ${day(link.last_opened_at)}` : 'Nie otwarto'}</td>
            <td className="px-5 py-2.5 text-white/70">{link.used_at ? `Ustawione ${day(link.used_at)}` : link.redeem_count ? `Próby: ${link.redeem_count} · ${day(link.last_redeemed_at)}` : '—'}</td>
          </tr>)}
          {!access.links.length && <tr><td colSpan={6} className="px-5 py-6 text-center text-sm text-white/40">Nie wysłano jeszcze żadnego linku z CRM.</td></tr>}
        </tbody>
      </table>
    </div>

    <div className="rounded-2xl bg-[#1c1f33] p-5">
      <h4 className="text-sm font-medium">Co robił sprzedawca</h4>
      {access.events.length ? <ol className="mt-3 space-y-2.5">
        {access.events.map((event) => {
          const text = sellerAccessEventText(event);
          return <li key={event.id} className="flex gap-3 text-sm">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[text.tone]}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <p>{text.title}{text.detail && <span className="text-white/50"> · {text.detail}</span>}</p>
            </div>
            <time className="shrink-0 text-xs text-white/40" dateTime={event.at}>{day(event.at)}</time>
          </li>;
        })}
      </ol> : <p className="mt-3 flex items-center gap-2 text-sm text-white/40"><KeyRound className="h-4 w-4" />Brak zdarzeń — dziennik działa od wdrożenia tej wersji CRM.</p>}
      <p className="mt-4 text-xs text-white/35">„Otworzył link” — strona z linku wczytana w przeglądarce. Nowy link zastępuje poprzedni.</p>
    </div>

    <SellerDialog open={confirmRevoke} title="Unieważnić link?" busy={busy === 'revoke'} onClose={() => setConfirmRevoke(false)}
      description="Sprzedawca nie ustawi hasła żadnym wysłanym linkiem. Jeśli ma już hasło, nadal się zaloguje."
      footer={<>
        <button type="button" disabled={busy === 'revoke'} onClick={() => setConfirmRevoke(false)} className="rounded-lg bg-white/5 px-4 py-2 text-sm text-white/70 hover:bg-white/10">Anuluj</button>
        <button type="button" disabled={busy === 'revoke'} onClick={() => void revoke()} className="inline-flex items-center gap-2 rounded-lg bg-red-500/80 px-4 py-2 text-sm text-white hover:bg-red-500 disabled:opacity-50">
          {busy === 'revoke' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}Unieważnij</button>
      </>} />
  </section>;
}

function Fact({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return <div className="min-w-0">
    <dt className="text-xs text-white/40">{label}</dt>
    <dd className={`mt-0.5 truncate ${warn ? 'text-amber-200' : 'text-white/80'}`} title={value}>{value}</dd>
  </div>;
}
