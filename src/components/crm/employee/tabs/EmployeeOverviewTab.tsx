import React, { memo, useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import EmployeeAddressCardComponent from '../components/EmployeeAddressCardComponent';
import EmployeeBasicInfoCardComponent from '../components/EmployeeBasicInfoCardComponent';
import EmployeeSkillsCardComponent from '../components/EmployeeSkillsCardComponent';

import EmployeeNotesCardComponent from '../components/EmployeeNotesCardComponent';
import EmployeeEmailAccountsCardComponent from '../components/EmployeeEmailAccountsCardComponent';
import EmployeeWebsiteVisibilityCardComponent from '../components/EmployeeWebsiteVisibilityCardComponent';
import EmployeeStructureCard from '../components/EmployeeStructureCard';
import EmployeeSectionFrame, { type EmployeeSection } from '../components/EmployeeSectionFrame';
import { supabase } from '@/lib/supabase/browser';
import CommissionAccountCard from '@/components/crm/commissions/CommissionAccountCard';
import EmployeeSalesCommissionTermsCard from '@/components/crm/commissions/EmployeeSalesCommissionTermsCard';
import MyCommissionsPanel from '@/components/crm/commissions/MyCommissionsPanel';

interface EmployeeOverviewTabProps {
  employee: any;
  editedData: any;
  setEditedData: React.Dispatch<React.SetStateAction<any>>;
  /** Edytowana sekcja (każda karta ma własne „Edytuj / Zapisz”, jak w Magazynie); `null` — podgląd. */
  editingSection: EmployeeSection | null;
  sectionSaving: boolean;
  /** Informacje podstawowe, adres i notatki: „Zarządzanie pracownikami” albo własny profil. */
  canEditSections: boolean;
  onEditSection: (section: EmployeeSection) => void;
  onCancelSection: () => void;
  onSaveSection: (section: EmployeeSection) => void;
  isAdmin: boolean;
  accessLevels: any[];
  emailAccounts: any[];
  /** Profil zalogowanego pracownika — „Moje prowizje” i własne warunki (tylko do odczytu). */
  isOwnProfile?: boolean;
}

export const EmployeeOverviewTab: React.FC<EmployeeOverviewTabProps> = ({
  employee,
  editedData,
  setEditedData,
  editingSection,
  sectionSaving,
  canEditSections,
  onEditSection,
  onCancelSection,
  onSaveSection,
  isAdmin,
  accessLevels,
  emailAccounts,
  isOwnProfile = false,
}) => {
  const [sellerEmployeeId, setSellerEmployeeId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setSellerEmployeeId(null);
    supabase
      .from('sales_partner_profiles')
      .select('id')
      .eq('employee_id', employee.id)
      .in('status', ['active', 'onboarding'])
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error && data) setSellerEmployeeId(employee.id);
      });
    return () => {
      active = false;
    };
  }, [employee.id]);
  const frame = (section: EmployeeSection, allowed: boolean) => ({
    section,
    editing: editingSection,
    allowed,
    saving: sectionSaving,
    onEdit: () => onEditSection(section),
    onCancel: onCancelSection,
    onSave: () => onSaveSection(section),
  });
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <EmployeeSectionFrame {...frame('basic', canEditSections)}>
        <EmployeeBasicInfoCardComponent
          employee={employee}
          editedData={editedData}
          setEditedData={setEditedData}
          isEditing={editingSection === 'basic'}
          isAdmin={isAdmin}
          accessLevels={accessLevels}
        />
      </EmployeeSectionFrame>

      <EmployeeSectionFrame {...frame('address', canEditSections)}>
        <EmployeeAddressCardComponent
          employee={employee}
          editedData={editedData}
          setEditedData={setEditedData}
          isEditing={editingSection === 'address'}
        />
      </EmployeeSectionFrame>

      {/* Dział i przełożony — zakres planu w Spotkaniach → „Pracownicy” (docs/team-availability.md). */}
      <EmployeeStructureCard key={`structure:${employee.id}`} employeeId={employee.id} />

      {!!employee.skills?.length && <EmployeeSkillsCardComponent skills={employee.skills} />}

      {isAdmin && (
        <EmployeeSectionFrame {...frame('website', isAdmin)}>
          <EmployeeWebsiteVisibilityCardComponent
            employee={employee}
            editedData={editedData}
            setEditedData={setEditedData}
            isEditing={editingSection === 'website'}
          />
        </EmployeeSectionFrame>
      )}

      {(!!employee.notes || canEditSections) && (
        <EmployeeSectionFrame {...frame('notes', canEditSections)}>
          <EmployeeNotesCardComponent
            employee={employee}
            editedData={editedData}
            setEditedData={setEditedData}
            isEditing={editingSection === 'notes'}
          />
        </EmployeeSectionFrame>
      )}

      {!!emailAccounts.length && (
        <EmployeeEmailAccountsCardComponent emailAccounts={emailAccounts} />
      )}

      {/* Wynagrodzenie i koszt pracy (pensja / stawka) — w zakładce „Umowy i rozliczenia”. */}
      {sellerEmployeeId === employee.id && <CommissionAccountCard accountType="employee" accountId={employee.id} />}

      <EmployeeSalesCommissionTermsCard key={`sales-terms:${employee.id}`} employeeId={employee.id} isAdmin={isAdmin} isOwnProfile={isOwnProfile} />

      {isOwnProfile && <MyCommissionsPanel className="lg:col-span-2" />}

      {/* Administrator: rejestr prowizji pracownika (udział w sprzedaży), także bez profilu sprzedawcy. */}
      {isAdmin && !isOwnProfile && sellerEmployeeId !== employee.id && (
        <CommissionAccountCard className="lg:col-span-2" accountType="employee" accountId={employee.id} />
      )}
    </div>
  );
};

export default memo(EmployeeOverviewTab);
