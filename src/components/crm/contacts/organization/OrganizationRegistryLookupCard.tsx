'use client';

import { AlertTriangle, CheckCircle2, Circle, Database, Scale, XCircle } from 'lucide-react';
import {
  registryFieldLabels,
  registryFieldSummary,
  registrySourceLabels,
  type GUSCompanyData,
  type GUSRegistryCheck,
} from '@/lib/gus';

/*
 * Wynik „GUS / rejestry” przy formularzu organizacji: co odpowiedział każdy rejestr, które pola formularza uzupełniono
 * (same wartości są w polach, oznaczone „z KRS”, „z GUS”…), czego rejestry nie podały, informacje bez pola w formularzu
 * (status VAT, rachunki) i reprezentacja z rejestru — tylko do wglądu; osoby do podpisu wskazuje się w karcie organizacji.
 */

const checkStyle: Record<GUSRegistryCheck['status'], { icon: typeof CheckCircle2; className: string; label: string }> = {
  ok: { icon: CheckCircle2, className: 'text-emerald-300', label: 'dane pobrane' },
  not_found: { icon: Circle, className: 'text-gray-400', label: 'brak podmiotu' },
  error: { icon: XCircle, className: 'text-amber-300', label: 'błąd' },
  skipped: { icon: Circle, className: 'text-gray-500', label: 'pominięty' },
};

export default function OrganizationRegistryLookupCard({
  data,
  representationNote,
}: {
  data: GUSCompanyData | null;
  /** Co dzieje się z reprezentacją z rejestru (dodawanie — zapis w karcie; edycja — sekcja „Reprezentacja”). */
  representationNote?: string;
}) {
  if (!data) return null;

  const { filled, missing } = registryFieldSummary(data);
  const checks = data.registryChecks?.length
    ? data.registryChecks
    : (data.dataSources?.length ? data.dataSources : data.source ? [data.source] : []).map((source) => ({ source, status: 'ok' as const, note: '' }));
  const problems = checks.filter((check) => check.status === 'error' || (check.status === 'skipped' && /klucz|token/i.test(check.note)));
  const extras = [
    data.vatStatus ? `Status VAT: ${data.vatStatus}` : '',
    data.bankAccountCount ? `Rachunki na białej liście: ${data.bankAccountCount}` : '',
    data.registrationDate ? `Początek działalności: ${data.registrationDate}` : '',
  ].filter(Boolean);
  const people = data.registryRoles?.length
    ? data.registryRoles.map((role) => `${role.title}${role.fullName ? ` — ${role.fullName}` : ''}`)
    : (data.representatives || []).map((person) => `${person.title ? `${person.title} — ` : ''}${person.fullName}`);

  return (
    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-2 font-medium text-white">
          <Database className="h-4 w-4 text-emerald-300" />
          Dane z rejestrów
        </span>
        {checks.map((check) => {
          const style = checkStyle[check.status];
          const Icon = style.icon;
          return (
            <span key={check.source} title={check.note || style.label} className={`flex items-center gap-1 text-xs ${style.className}`}>
              <Icon className="h-3.5 w-3.5" />
              {registrySourceLabels[check.source] || check.source}
            </span>
          );
        })}
      </div>

      {problems.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-amber-300/90">
          {problems.map((check) => (
            <li key={check.source}>{registrySourceLabels[check.source]}: {check.note}</li>
          ))}
        </ul>
      )}

      <div className="mt-3 space-y-1.5 text-xs leading-5">
        <p className="text-gray-300">
          <span className="text-emerald-300">Uzupełnione pola:</span>{' '}
          {filled.length ? filled.map((field) => registryFieldLabels[field]).join(' · ') : 'żadne'}
        </p>
        {missing.length > 0 && (
          <p className="text-gray-400">
            <span className="text-gray-300">Rejestry nie podały:</span> {missing.map((field) => registryFieldLabels[field]).join(' · ')} — uzupełnij ręcznie, jeśli są potrzebne.
          </p>
        )}
        {extras.length > 0 && <p className="text-gray-400">{extras.join(' · ')}</p>}
      </div>

      {data.formerKrs && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Wpis KRS {data.formerKrs} jest wykreślony (np. po przekształceniu) — pobrano dane obecnego podmiotu, KRS {data.krs}.
        </p>
      )}
      {data.legalFormSource === 'inference' && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Formę prawną rozpoznano po nazwie — sprawdź ją przed zapisaniem.
        </p>
      )}

      {(data.representationRule || people.length > 0) && (
        <div className="mt-3 border-t border-emerald-500/15 pt-3 text-xs leading-5">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-gray-200">
            <Scale className="h-3.5 w-3.5 text-[#d3bb73]" />
            Reprezentacja{data.representationBasis ? ` (${data.representationBasis})` : ''}
          </div>
          {data.representationRule && <p className="text-gray-200">{data.representationRule}</p>}
          {people.length > 0 && <p className="text-gray-400">{people.join(' · ')}</p>}
          {representationNote && <p className="mt-1 text-gray-500">{representationNote}</p>}
        </div>
      )}
    </div>
  );
}
