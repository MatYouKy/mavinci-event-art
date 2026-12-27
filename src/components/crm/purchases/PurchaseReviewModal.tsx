'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Link2, Loader2, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import { purchasesApi } from '@/lib/purchases/purchasesClient';
import { purchaseKindLabel, purchaseMoney, type PurchaseDocument, type PurchaseReading, type PurchaseReviewInfo } from '@/lib/purchases/purchaseShared';
import { PurchaseErrorBox, PurchaseModal, purchaseButton, purchaseDangerButton, purchaseInput, purchasePrimaryButton } from './purchasesUi';

/*
 * Weryfikacja zakupu pracownika (u570): po lewej plik dokumentu, po prawej dane wpisane przez pracownika obok odczytu AI
 * (różnice podświetlone, „Użyj” przenosi wartość AI) i decyzja:
 * - „Akceptuj — do faktur spoza KSeF” (z poprawionymi danymi) — od tej chwili liczy się w kosztach i uzgodnieniu wyciągów;
 * - „Powiąż z fakturą z KSeF” — gdy to faktura z KSeF (koszt liczy się z niej, zakup zostaje w rozliczeniu z plikiem);
 * - „Odrzuć” z uwagą dla pracownika; „Cofnij decyzję” — z powrotem do weryfikacji.
 */

type FieldKey = 'seller_name' | 'seller_nip' | 'invoice_number' | 'invoice_date' | 'label' | 'amount_net' | 'amount_gross';
const FIELDS: Array<[FieldKey, string]> = [
  ['seller_name', 'Sprzedawca'], ['seller_nip', 'NIP sprzedawcy'], ['invoice_number', 'Numer'], ['invoice_date', 'Data'],
  ['label', 'Co kupiono'], ['amount_net', 'Netto'], ['amount_gross', 'Brutto'],
];
const REVIEW_LABEL: Record<string, string> = { pending: 'Do weryfikacji', accepted: 'Zaakceptowany', rejected: 'Odrzucony', ksef: 'Powiązany z KSeF' };

const asText = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const same = (a: string, b: string, key: FieldKey) => {
  if (key === 'seller_nip') return a.replace(/\D/g, '') === b.replace(/\D/g, '');
  if (key === 'amount_net' || key === 'amount_gross') return !a || !b ? a === b : Math.abs(Number(a.replace(',', '.')) - Number(b.replace(',', '.'))) < 0.01;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
};

export default function PurchaseReviewModal({ document, onClose, onDone }: {
  document: PurchaseDocument;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [info, setInfo] = useState<PurchaseReviewInfo | null>(null);
  const [form, setForm] = useState<Record<FieldKey, string> | null>(null);
  const [reading, setReading] = useState<PurchaseReading | null>(null);
  const [readingState, setReadingState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [readingError, setReadingError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = useCallback(async () => {
    setReadingState('busy');
    setReadingError(null);
    try {
      const result = await purchasesApi.analyze(document.id);
      setReading(result.reading);
      setReadingError(result.readingError);
    } catch (failure) {
      setReadingError((failure as Error).message);
    } finally {
      setReadingState('done');
    }
  }, [document.id]);

  useEffect(() => {
    purchasesApi.reviewInfo(document.id).then((data) => {
      setInfo(data);
      setForm(Object.fromEntries(FIELDS.map(([key]) => [key, asText(data.fields[key])])) as Record<FieldKey, string>);
      if (data.file) void analyze();
    }).catch((failure: Error) => setError(failure.message));
  }, [analyze, document.id]);

  const decide = async (action: 'accept' | 'ksef' | 'reject' | 'reopen', extra: { ksefInvoiceId?: string } = {}) => {
    if (!info || !form) return;
    if (action === 'reject' && !note.trim()) { setError('Napisz pracownikowi, dlaczego dokument jest odrzucony.'); return; }
    setBusy(true);
    setError(null);
    try {
      await purchasesApi.reviewDecide({
        id: info.id, action, note: note.trim() || undefined, ...extra,
        ...(action === 'accept' ? { fields: { ...form, amount_net: form.amount_net.replace(',', '.'), amount_gross: form.amount_gross.replace(',', '.') } } : {}),
      });
      onDone(action === 'accept' ? 'Zaakceptowano — dokument jest w fakturach spoza KSeF.' : action === 'ksef' ? 'Powiązano z fakturą z KSeF.'
        : action === 'reject' ? 'Dokument odrzucony — pracownik zobaczy uwagę.' : 'Dokument wrócił do weryfikacji.');
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const ai = reading?.fields;
  const aiValue = (key: FieldKey) => asText(ai ? ai[key] : null);
  const decided = info && info.review !== 'pending';

  return (
    <PurchaseModal wide title="Weryfikacja zakupu" subtitle={`${purchaseKindLabel(document.kind)} ${document.number} · ${document.seller_name} · ${purchaseMoney(document.gross, document.currency)}`}
      onClose={onClose}
      footer={info && form ? (
        <>
          {decided && <button type="button" className={purchaseButton} disabled={busy} onClick={() => void decide('reopen')}><RotateCcw className="h-4 w-4" />Cofnij decyzję</button>}
          {rejecting ? (
            <>
              <button type="button" className={purchaseButton} disabled={busy} onClick={() => setRejecting(false)}>Anuluj</button>
              <button type="button" className={purchaseDangerButton} disabled={busy || !note.trim()} onClick={() => void decide('reject')}><XCircle className="h-4 w-4" />Odrzuć dokument</button>
            </>
          ) : (
            <>
              <button type="button" className={purchaseDangerButton} disabled={busy} onClick={() => setRejecting(true)}><XCircle className="h-4 w-4" />Odrzuć…</button>
              <button type="button" className={purchasePrimaryButton} disabled={busy} onClick={() => void decide('accept')}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Akceptuj — do faktur spoza KSeF
              </button>
            </>
          )}
        </>
      ) : undefined}>
      {!info || !form ? (
        error ? <PurchaseErrorBox message={error} /> : <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin" />Wczytywanie dokumentu…</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="min-h-[420px] overflow-hidden rounded-xl border border-white/10 bg-black/30">
            {!info.file ? <p className="p-4 text-sm text-amber-200">Dokument nie ma pliku.</p>
              : info.file.mime === 'application/pdf'
                ? <iframe src={info.file.url} title="Plik dokumentu" className="h-[70vh] w-full" />
                : <img src={info.file.url} alt="Plik dokumentu" className="max-h-[70vh] w-full object-contain" />}
            {info.file && <a href={info.file.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 border-t border-white/10 px-3 py-2 text-xs text-[#d3bb73] hover:underline"><ExternalLink className="h-3.5 w-3.5" />Otwórz plik w nowej karcie</a>}
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-xs text-[#e5e4e2]/80">{REVIEW_LABEL[info.review] || info.review}</span>
              {info.ksefDeclared && <span className="rounded-full bg-sky-400/15 px-2.5 py-0.5 text-xs text-sky-200">Pracownik: faktura w KSeF</span>}
              {info.note && <span className="text-xs text-[#e5e4e2]/55">Uwaga: {info.note}</span>}
            </div>

            <div className="rounded-xl border border-white/10">
              <div className="flex items-center justify-between border-b border-white/5 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-[#e5e4e2]/55">Dane dokumentu</p>
                <span className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/55">
                  <Sparkles className="h-3.5 w-3.5 text-[#d3bb73]" />
                  {readingState === 'busy' ? 'Analiza AI…' : reading ? 'Odczyt AI obok' : readingError ? 'Bez odczytu AI' : ''}
                  {readingState === 'done' && <button type="button" className="text-[#d3bb73] hover:underline" onClick={() => void analyze()}>ponów</button>}
                </span>
              </div>
              <div className="divide-y divide-white/5">
                {FIELDS.map(([key, label]) => {
                  const value = aiValue(key);
                  const differs = Boolean(ai) && Boolean(value) && !same(form[key], value, key);
                  return (
                    <div key={key} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 px-3 py-2">
                      <span className="text-xs text-[#e5e4e2]/55">{label}</span>
                      <div className="space-y-1">
                        <input className={`${purchaseInput} py-1.5 ${differs ? 'border-amber-400/50' : ''}`} value={form[key]} type={key === 'invoice_date' ? 'date' : 'text'}
                          onChange={(event) => setForm((current) => (current ? { ...current, [key]: event.target.value } : current))} />
                        {differs && (
                          <p className="flex items-center gap-2 text-xs text-amber-200">
                            AI: {value}
                            <button type="button" className="text-[#d3bb73] hover:underline" onClick={() => setForm((current) => (current ? { ...current, [key]: value } : current))}>Użyj</button>
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {(reading?.warnings?.length || readingError) && (
                <div className="space-y-1 border-t border-white/5 px-3 py-2">
                  {readingError && <p className="text-xs text-[#e5e4e2]/55">{readingError}</p>}
                  {reading?.warnings.map((warning, index) => (
                    <p key={index} className="flex items-start gap-1.5 text-xs text-amber-200"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/10 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs uppercase tracking-wide text-[#e5e4e2]/55"><Link2 className="h-3.5 w-3.5" />Faktury z KSeF — ten sam NIP, numer albo kwota (±60 dni)</p>
              {!info.ksefCandidates.length ? (
                <p className="text-sm text-[#e5e4e2]/50">
                  {info.ksefDeclared ? 'W KSeF nie ma pasującej faktury — sprawdź, czy KSeF jest zsynchronizowany, albo zaakceptuj jako dokument spoza KSeF.' : 'Brak pasujących faktur w KSeF.'}
                </p>
              ) : (
                <ul className="space-y-2">
                  {info.ksefCandidates.map((candidate) => (
                    <li key={candidate.id} className={`flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-2 text-sm ${info.ksefInvoiceId === candidate.id ? 'bg-emerald-400/10' : 'bg-white/[0.03]'}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[#e5e4e2]">{candidate.number} · {candidate.seller}</p>
                        <p className="text-xs text-[#e5e4e2]/50">{candidate.date || '—'} · {purchaseMoney(candidate.gross, candidate.currency)} · zgodne: {candidate.reasons.join(', ')}</p>
                      </div>
                      {info.ksefInvoiceId === candidate.id ? <span className="text-xs text-emerald-300">Powiązana</span> : (
                        <button type="button" className={purchaseButton} disabled={busy} onClick={() => void decide('ksef', { ksefInvoiceId: candidate.id })}>Powiąż</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {rejecting && (
              <label className="block space-y-1">
                <span className="text-xs uppercase tracking-wide text-[#e5e4e2]/55">Dlaczego odrzucasz (pracownik zobaczy)</span>
                <textarea className={`${purchaseInput} min-h-[80px]`} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} autoFocus />
              </label>
            )}
            <PurchaseErrorBox message={error} />
          </div>
        </div>
      )}
    </PurchaseModal>
  );
}
