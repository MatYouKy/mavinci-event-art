'use client';

import CommissionAccountCard from '@/components/crm/commissions/CommissionAccountCard';
import EmployeeSalesCommissionTermsCard from '@/components/crm/commissions/EmployeeSalesCommissionTermsCard';

/**
 * Zakładka „Prowizje” karty pracownika (u498): warunki „Prowizja od sprzedaży” i rozliczenia prowizji — okresy (miesiąc,
 * nierozliczone do dnia), zaznaczanie eventów, „Rozlicz zaznaczone” z wyliczeniem (brutto / netto albo gotówka po CIT
 * i dywidendzie) i lista rozliczeń. Pracownik widzi tu własne prowizje i rozliczenia (tylko do odczytu), jak na Macu.
 */
export default function EmployeeCommissionsTab({ employeeId, isAdmin, isOwnProfile }: {
  employeeId: string;
  isAdmin: boolean;
  isOwnProfile: boolean;
}) {
  return <div className="space-y-6">
    <EmployeeSalesCommissionTermsCard key={`sales-terms:${employeeId}`} employeeId={employeeId} isAdmin={isAdmin} isOwnProfile={isOwnProfile} />
    <div className="rounded-xl bg-[#1c1f33] p-5 sm:p-6">
      <CommissionAccountCard accountType="employee" accountId={employeeId} />
    </div>
  </div>;
}
