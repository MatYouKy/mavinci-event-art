import React, { memo } from 'react';
import { Mail } from 'lucide-react';
import EmployeeAddressCardComponent from '../components/EmployeeAddressCardComponent';
import EmployeeBasicInfoCardComponent from '../components/EmployeeBasicInfoCardComponent';
import EmployeeSkillsCardComponent from '../components/EmployeeSkillsCardComponent';

import EmployeeNotesCardComponent from '../components/EmployeeNotesCardComponent';
import EmployeeEmailAccountsCardComponent from '../components/EmployeeEmailAccountsCardComponent';
import EmployeeWebsiteVisibilityCardComponent from '../components/EmployeeWebsiteVisibilityCardComponent';
import EmployeeStructureCard from '../components/EmployeeStructureCard';
import EmployeeSectionFrame, { type EmployeeSection } from '../components/EmployeeSectionFrame';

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
}) => {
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

      {/* Wynagrodzenie i koszt pracy (pensja / stawka) — w zakładce „Umowy i rozliczenia”; prowizje i ich rozliczenia —
          w zakładce „Prowizje” (u498). */}
    </div>
  );
};

export default memo(EmployeeOverviewTab);
