'use client';

import { systemLabel } from '@/lib/ui/systemLabels';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  User,
  Mail,
  Phone,
  MapPin,
  Shield,
  Calendar,
  FileText,
  CheckSquare,
  Clock,
  CreditCard as Edit,
  Lock,
  Award,
  Trash2,
  Loader2,
  BadgePercent,
} from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { supabase } from '@/lib/supabase/browser';
import EmployeeEmailAccountsTab from '@/components/crm/EmployeeEmailAccountsTab';
import EmployeePermissionsTab from '@/components/crm/EmployeePermissionsTab';
import EmployeeQualificationsTab from '@/components/crm/EmployeeQualificationsTab';
import { Formik, Form } from 'formik';
import { IUploadImage, IImage, IImageMetadata } from '@/types/image';
import { ImageEditorField, ImageEditorFieldHandle } from '@/components/ImageEditorField';
import { AvatarEditorModal, AvatarEditorResult } from '@/components/AvatarEditorModal';
import { EmployeeAvatar } from '@/components/EmployeeAvatar';
import { uploadImage } from '@/lib/storage';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import PrivateTasksBoardTab from '@/components/crm/employee/tabs/PrivateTasksBoardTab';
import EmployeeTimelineTab from '@/components/crm/employee/tabs/EmployeeTimelineTab';
import ResponsiveActionBar, { Action } from '@/components/crm/ResponsiveActionBar';
import EmployeeEventsTab from '@/components/crm/employee/tabs/EmployeeEventsTab';
import { EmployeeDocumentsTab } from '@/components/crm/employee/tabs/EmployeeDocumentsTab';
import { PersonnelContractsPanel } from '@/components/crm/personnel/PersonnelContractsPanel';
import EmployeeOverviewTab from '@/components/crm/employee/tabs/EmployeeOverviewTab';
import EmployeeCommissionsTab from '@/components/crm/employee/tabs/EmployeeCommissionsTab';
import { useInvoiceFinanceAccess } from '@/hooks/useInvoiceFinanceAccess';
import EmployeeCompensationCard from '@/components/crm/personnel/EmployeeCompensationCard';
import EmployeeSectionFrame, { type EmployeeSection } from '@/components/crm/employee/components/EmployeeSectionFrame';
import { useDialog } from '@/contexts/DialogContext';
import { IEmployee } from '../../employees/type';

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  task_list_id: string | null;
}

interface EventAssignment {
  id: string;
  role_in_event: string;
  hours_worked: number | null;
  hourly_rate: number | null;
  created_at: string;
  event: {
    id: string;
    name: string;
    event_date: string;
    status: string;
  };
}

export default function EmployeeDetailPage() {
  const params = useParams();
  const router = useRouter();
  const employeeId = params.id as string;

  const [employee, setEmployee] = useState<IEmployee | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<EventAssignment[]>([]);
  const [emailAccounts, setEmailAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const profileSearchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<string>(() => {
    const tab = profileSearchParams.get('tab');
    return tab === 'permissions' || tab === 'timeline' || tab === 'commissions' ? tab : 'overview';
  });
  // Edycja sekcjami: każda karta ma własne „Edytuj / Zapisz” (jak karta sprzętu w Magazynie na Macu).
  const [editingSection, setEditingSection] = useState<EmployeeSection | null>(null);
  const [sectionSaving, setSectionSaving] = useState(false);
  const isEditing = editingSection !== null;
  const backgroundEditing = editingSection === 'background';
  const [editedData, setEditedData] = useState<Partial<IEmployee>>({});
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [accessLevels, setAccessLevels] = useState<
    Array<{ id: string; name: string; description: string }>
  >([]);
  const [pendingBackgroundImage, setPendingBackgroundImage] = useState<
    IUploadImage | IImage | null
  >(null);

  const backgroundEditorRef = useRef<ImageEditorFieldHandle>(null);

  const { showConfirm } = useDialog();
  const { showSnackbar } = useSnackbar();

  const {
    employee: currentEmployee,
    isAdmin,
    canManageModule,
    canViewModule,
    loading: currentUserLoading,
  } = useCurrentEmployee();

  useEffect(() => {
    if (!employeeId || !currentEmployee) return;

    const loadEmployee = async () => {
      const isActiveEmployee = await fetchEmployeeDetails();

      if (!isActiveEmployee) return;

      await Promise.all([
        fetchTasks(),
        fetchEvents(),
        fetchEmailAccounts(),
        fetchAccessLevels(),
      ]);
    };

    void loadEmployee();
  }, [employeeId, currentEmployee]);

  const canEdit = canManageModule('employees');
  const isOwnProfile = currentEmployee?.id === employeeId;
  // Zdjęcie i kadry: jak sekcje karty (administrator, „Zarządzanie pracownikami” albo własny profil).
  const canEditPhoto = canEdit || isOwnProfile;
  const canViewOwnProfile = isOwnProfile || canEdit || isAdmin;
  // Zakładka „Prowizje” (u498): własne konto albo dostęp do rozliczeń prowizji (jak commission_settlement_can_access w bazie —
  // finanse wydarzeń albo działalności od poziomu „Faktury”). Dostęp do danych i tak sprawdza baza.
  const { access: financeAccess } = useInvoiceFinanceAccess();
  const canViewCommissions = isOwnProfile || isAdmin || canViewModule('finances')
    || Boolean(financeAccess && (financeAccess.isAdmin || financeAccess.canViewEventFinance || financeAccess.invoiceViewCompanyIds.length > 0));

  const fetchEmployeeDetails = async (): Promise<boolean> => {
    try {
      setLoading(true);
  
      const { data, error } = await supabase
        .from('employees')
        .select('*')
        .eq('id', employeeId)
        .maybeSingle();
  
      if (error) throw error;
  
      if (!data) {
        showSnackbar(
          'Nie znaleziono pracownika.',
          'error',
        );
  
        router.replace('/crm/employees');
        return false;
      }
  
      if (!data.is_active) {
        showSnackbar(
          `${data.name} ${data.surname} nie jest już aktywnym pracownikiem.`,
          'error',
        );
  
        router.replace('/crm/employees');
        return false;
      }
  
      setEmployee(data as IEmployee);
      setEditedData(data as Partial<IEmployee>);
  
      return true;
    } catch (err: unknown) {
      console.error('Error fetching employee:', err);
  
      showSnackbar(
        'Nie udało się pobrać danych pracownika.',
        'error',
      );
  
      router.replace('/crm/employees');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const fetchTasks = async () => {
    try {
      const { data, error } = await supabase
        .from('task_assignees')
        .select('*, tasks(*)')
        .eq('employee_id', employeeId);

      if (!error && data) {
        // Zapytania (wiersze `is_inquiry`) są w lejku sprzedaży, nie na liście zadań pracownika.
        setTasks(data.map((item: any) => item.tasks).filter((task: any) => task && !task.is_inquiry));
      }
    } catch (err) {
      console.error('Error fetching tasks:', err);
    }
  };

  const fetchAccessLevels = async () => {
    try {
      const { data, error } = await supabase
        .from('access_levels')
        .select('id, name, description')
        .eq('is_company_role', true)
        .order('order_index');

      if (!error && data) {
        setAccessLevels(data);
      }
    } catch (err) {
      console.error('Error fetching access levels:', err);
    }
  };

  const fetchEvents = async () => {
    try {
      const { data, error } = await supabase
        .from('employee_assignments')
        .select('*, event:events(id, name, event_date, status)')
        .eq('employee_id', employeeId)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setEvents(data as any);
      }
    } catch (err) {
      console.error('Error fetching events:', err);
    }
  };

  const fetchEmailAccounts = async () => {
    try {
      const { data, error } = await supabase
        .from('employee_email_accounts')
        .select('*')
        .eq('employee_id', employeeId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setEmailAccounts(data);
      }
    } catch (err) {
      console.error('Error fetching email accounts:', err);
    }
  };

  /** Pola sekcji karty pracownika — zapis obejmuje tylko pola edytowanej sekcji. */
  const SECTION_KEYS: Record<Exclude<EmployeeSection, 'background'>, string[]> = {
    basic: ['name', 'surname', 'nickname', 'email', 'personal_email', 'notification_email_preference', 'phone_number', 'occupation', 'access_level_id'],
    address: ['address_street', 'address_postal_code', 'address_city', 'region'],
    website: ['show_on_website', 'order_index', 'website_bio', 'linkedin_url', 'instagram_url', 'facebook_url'],
    notes: ['notes'],
  };
  const ADMIN_KEYS = new Set(['personal_email', 'notification_email_preference', 'access_level_id', 'show_on_website', 'order_index', 'website_bio',
    'linkedin_url', 'instagram_url', 'facebook_url']);

  const startSection = (section: EmployeeSection) => {
    if (!employee || editingSection) return;
    setEditedData(employee as Partial<IEmployee>);
    setEditingSection(section);
  };

  const cancelSection = () => {
    if (editingSection === 'background') {
      backgroundEditorRef.current?.closeEditor();
      setPendingBackgroundImage(null);
    }
    setEditingSection(null);
    if (employee) setEditedData(employee as Partial<IEmployee>);
  };

  const handleSaveSection = async (section: EmployeeSection) => {
    if (!employee || sectionSaving) return;
    const changes: Record<string, unknown> = {};
    if (section === 'background') {
      const currentBackgroundImage = backgroundEditorRef.current?.getCurrentImage();
      if (currentBackgroundImage?.image_metadata) changes.background_metadata = currentBackgroundImage.image_metadata;
    } else {
      if (section === 'basic' && (!String(editedData.name ?? '').trim() || !String(editedData.surname ?? '').trim())) {
        showSnackbar('Imię i nazwisko są wymagane.', 'error');
        return;
      }
      const edited = editedData as Record<string, unknown>;
      const saved = employee as unknown as Record<string, unknown>;
      for (const key of SECTION_KEYS[section]) {
        if (ADMIN_KEYS.has(key) && !isAdmin) continue;
        const raw = edited[key];
        const next = typeof raw === 'string' ? raw.trim() || null : raw ?? null;
        const before = typeof saved[key] === 'string' ? String(saved[key]).trim() || null : saved[key] ?? null;
        if (next !== before) changes[key] = next;
      }
    }
    if (!Object.keys(changes).length) {
      cancelSection();
      return;
    }
    setSectionSaving(true);
    try {
      const { data, error } = await supabase
        .from('employees')
        .update(changes)
        .eq('id', employeeId)
        .eq('is_active', true)
        .select('*');
      if (error) throw error;
      if (!data?.length) throw new Error('Nie masz uprawnień do zmiany tego profilu — zmienia go administrator albo sam pracownik.');
      const updatedEmployee = data[0] as IEmployee;
      setEmployee(updatedEmployee);
      setEditedData(updatedEmployee as Partial<IEmployee>);
      if (section === 'background') {
        setPendingBackgroundImage(null);
        backgroundEditorRef.current?.closeEditor();
      }
      setEditingSection(null);
      showSnackbar('Zmiany zapisane pomyślnie', 'success');
    } catch (err) {
      console.error('Error updating employee:', err);
      showSnackbar(err instanceof Error && err.message ? err.message : 'Błąd podczas zapisywania zmian', 'error');
    } finally {
      setSectionSaving(false);
    }
  };

  const handleDeleteEmployee = async () => {
    if (!employee || isDeleting) return;

    if (isAdmin !== true) {
      showSnackbar?.('Nie masz uprawnień do trwałego usuwania pracowników.', 'error');
      return;
    }

    const confirmed = await showConfirm(
      `Czy na pewno chcesz trwale usunąć pracownika:\n\n${employee.name} ${employee.surname}?\n\nTej operacji nie można cofnąć. Autorstwo eventów i wymaganych dokumentów przejmie Twoje konto administratora, a przypisania tego pracownika zostaną usunięte.`,
      'Usuń trwale',
    );

    if (!confirmed) return;

    try {
      setIsDeleting(true);

      const { error } = await supabase.rpc('delete_employee_completely', {
        p_employee_id: employee.id,
      });

      if (error) {
        console.error('RPC delete_employee_completely error:', error);
        throw error;
      }

      showSnackbar?.('Pracownik został trwale usunięty.', 'success');

      router.push('/crm/employees');
    } catch (err: unknown) {
      console.error('Error deleting employee:', err);

      const message =
        err instanceof Error ? err.message : 'Nie udało się trwale usunąć pracownika.';

      showSnackbar?.(message, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Edycja — przyciskami „Edytuj” przy sekcjach; w pasku zostaje trwałe usunięcie (administrator, cudzy profil).
  const profileActions = useMemo<Action[]>(
    () => [
      {
        label: isDeleting ? 'Usuwanie...' : 'Usuń pracownika',
        onClick: handleDeleteEmployee,
        icon: isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />,
        variant: 'danger',
        show: isAdmin === true && !isOwnProfile,
        disabled: isDeleting || isEditing,
      },
    ],
    [isAdmin, isOwnProfile, handleDeleteEmployee, isDeleting, isEditing],
  );

  const handleSaveImage = async (
    imageType: 'avatar' | 'background',
    payload: { file?: File; image: IUploadImage | IImage },
  ) => {
    try {
      let imageUrl = imageType === 'avatar' ? employee?.avatar_url : employee?.background_image_url;

      if (payload.file) {
        const folder = imageType === 'avatar' ? 'employee-avatars' : 'employee-backgrounds';

        imageUrl = await uploadImage(payload.file, folder);
      }

      if (!imageUrl) {
        throw new Error('Nie udało się uzyskać URL zdjęcia po uploadzie.');
      }

      const imageMetadata: IImageMetadata = {
        desktop: {
          src: imageUrl,
          position: payload.image.image_metadata?.desktop?.position || {
            posX: 0,
            posY: 0,
            scale: 1,
          },
          objectFit:
            payload.image.image_metadata?.desktop?.objectFit ||
            (imageType === 'avatar' ? 'contain' : 'cover'),
        },
        mobile: {
          src: imageUrl,
          position: payload.image.image_metadata?.mobile?.position || {
            posX: 0,
            posY: 0,
            scale: 1,
          },
          objectFit:
            payload.image.image_metadata?.mobile?.objectFit ||
            (imageType === 'avatar' ? 'contain' : 'cover'),
        },
      };

      const updateData =
        imageType === 'avatar'
          ? {
              avatar_url: imageUrl,
              avatar_metadata: imageMetadata,
            }
          : {
              background_image_url: imageUrl,
              background_metadata: imageMetadata,
            };

      const { data: updatedEmployee, error } = await supabase
        .from('employees')
        .update(updateData)
        .eq('id', employeeId)
        .eq('is_active', true)
        .select('*')
        .single();
      if (error) throw error;

      setEmployee(updatedEmployee as IEmployee);

      setEditedData((prev) => ({
        ...prev,
        ...updateData,
      }));
    } catch (err) {
      console.error('Error saving image:', err);
      throw err;
    }
  };

  // Zdjęcie i dwa kadry z AvatarEditorModal: awatar (CRM, Mac, telefon) i karta na stronie /zespół.
  // Kadr strony zapisujemy bez `src` — strona bierze wtedy aktualne `avatar_url`, więc nowe zdjęcie od razu się na niej pojawia.
  const handleSaveAvatar = async ({ file, avatar, site }: AvatarEditorResult) => {
    const avatarUrl = file ? await uploadImage(file, 'employee-avatars') : employee?.avatar_url;
    if (!avatarUrl) throw new Error('Najpierw wybierz zdjęcie.');

    const avatarMetadata: IImageMetadata = {
      desktop: { src: avatarUrl, position: avatar, objectFit: 'cover' },
      mobile: { src: avatarUrl, position: avatar, objectFit: 'cover' },
    };
    const teamPageMetadata: IImageMetadata = {
      desktop: { position: site, objectFit: 'cover' },
    };
    const changes = {
      avatar_url: avatarUrl,
      avatar_metadata: avatarMetadata,
      team_page_metadata: teamPageMetadata,
    };

    const { data: updatedRows, error } = await supabase
      .from('employees')
      .update(changes)
      .eq('id', employeeId)
      .eq('is_active', true)
      .select('*');
    if (error) throw new Error(error.message || 'Nie udało się zapisać zdjęcia.');
    // RLS: zdjęcie zmienia administrator albo sam pracownik na swoim profilu.
    if (!updatedRows?.length) throw new Error('Zdjęcie tego pracownika zmienia administrator albo sam pracownik na swoim profilu.');
    const updatedEmployee = updatedRows[0];

    setEmployee(updatedEmployee as IEmployee);
    // Formularz edycji zapisuje cały wiersz — bez tego „Zapisz” przywróciłby stare zdjęcie i kadry.
    setEditedData((prev) => ({ ...prev, ...changes }));
  };

  const getRoleLabel = (role: string) => {
    const labels: Record<string, string> = {
      admin: 'Administrator',
      manager: 'Menedżer',
      event_manager: 'Menedżer eventów',
      sales: 'Sprzedaż',
      logistics: 'Logistyka',
      technician: 'Technik',
      support: 'Wsparcie',
      freelancer: 'Freelancer',
      dj: 'DJ',
      mc: 'Konferansjer',
      assistant: 'Asystent',
      unassigned: 'Nieprzypisany',
    };
    return labels[role] || systemLabel(role, 'role');
  };

  const getAccessLevelLabel = (level: string) => {
    const labels: Record<string, string> = {
      admin: 'Pełny dostęp',
      manager: 'Menedżer',
      lead: 'Kierownik',
      operator: 'Operator',
      external: 'Zewnętrzny',
      guest: 'Gość',
      unassigned: 'Nieprzypisany',
      instructor: 'Instruktor',
    };
    return labels[level] || systemLabel(level, 'access');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-[#d3bb73]"></div>
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="text-[#e5e4e2]/60">Nie znaleziono pracownika</div>
      </div>
    );
  }

  const avatarImageData: IUploadImage = {
    alt: employee.name,
    image_metadata: {
      desktop: {
        src: employee.avatar_url || undefined,
        position: employee.avatar_metadata?.desktop?.position || { posX: 0, posY: 0, scale: 1 },
        objectFit: employee.avatar_metadata?.desktop?.objectFit || 'cover',
      },
      mobile: {
        src: employee.avatar_url || undefined,
        position: employee.avatar_metadata?.mobile?.position || { posX: 0, posY: 0, scale: 1 },
        objectFit: employee.avatar_metadata?.mobile?.objectFit || 'cover',
      },
    },
  };

  const backgroundImageData: IUploadImage = {
    alt: `${employee.name} ${employee.surname} background`,
    image_metadata: {
      desktop: {
        src: employee.background_image_url || undefined,
        position: employee.background_metadata?.desktop?.position || { posX: 0, posY: 0, scale: 1 },
        objectFit: employee.background_metadata?.desktop?.objectFit || 'cover',
      },
      mobile: {
        src: employee.background_image_url || undefined,
        position: employee.background_metadata?.mobile?.position || { posX: 0, posY: 0, scale: 1 },
        objectFit: employee.background_metadata?.mobile?.objectFit || 'cover',
      },
    },
  };

  return (
    <div className="w-full space-y-6">
      {isDeleting && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 rounded-xl border border-red-500/30 bg-[#1c1f33] p-6 shadow-2xl">
            <Loader2 className="h-8 w-8 animate-spin text-red-400" />
            <div className="text-center">
              <div className="text-base font-medium text-[#e5e4e2]">Usuwanie pracownika...</div>
              <div className="mt-1 text-sm text-[#e5e4e2]/60">
                Trwa usuwanie powiązanych rekordów. Nie zamykaj strony.
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center gap-4">
        <button
          onClick={() => router.push('/crm/employees')}
          className="rounded-lg p-2 transition-colors hover:bg-[#1c1f33]"
        >
          <ArrowLeft className="h-5 w-5 text-[#e5e4e2]" />
        </button>
        <div className="flex-1">
          <h2 className="text-2xl font-light text-[#e5e4e2]">
            {employee.name} {employee.surname}
          </h2>
          <p className="text-sm text-[#e5e4e2]/60">
            {employee.occupation || getRoleLabel(employee.role)}
          </p>
        </div>
        <ResponsiveActionBar actions={profileActions} />
      </div>

      <Formik
        key={`${employee.id}-${employee.avatar_url || ''}-${employee.background_image_url || ''}`}
        initialValues={{
          avatar: avatarImageData,
          background: backgroundImageData,
        }}
        onSubmit={() => {}}
        enableReinitialize
      >
        {() => (
          <Form>
            <EmployeeSectionFrame
              section="background"
              editing={editingSection}
              allowed={canEdit}
              saving={sectionSaving}
              onEdit={() => startSection('background')}
              onCancel={cancelSection}
              onSave={() => void handleSaveSection('background')}
              editLabel="Edytuj tło"
              className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]"
            >
              <div
                className="relative h-48 overflow-hidden rounded-t-xl"
                style={{ zIndex: backgroundEditing ? 100 : 1 }}
              >
                <ImageEditorField
                  ref={backgroundEditorRef}
                  fillParent
                  fieldName="background"
                  image={backgroundImageData}
                  isAdmin={backgroundEditing && canEdit}
                  withMenu={backgroundEditing && canEdit}
                  menuPosition="left-top"
                  onImageChange={(image) => {
                    setPendingBackgroundImage(image);
                  }}
                  onSave={async (payload) => {
                    setPendingBackgroundImage(payload.image);
                    await handleSaveImage('background', payload);
                  }}
                />
              </div>
              <div className="relative" style={{ zIndex: backgroundEditing ? 50 : 10 }}>
                <div className="absolute -top-16 left-6" style={{ zIndex: backgroundEditing ? 50 : 10 }}>
                  <div className="relative">
                    <EmployeeAvatar
                      avatarUrl={employee.avatar_url}
                      avatarMetadata={employee.avatar_metadata}
                      employeeName={employee.name}
                      size={128}
                      onClick={() => {
                        if (canEditPhoto) setShowAvatarModal(true);
                      }}
                      showHoverEffect={canEditPhoto}
                    />
                    {canEditPhoto && (
                      <button
                        type="button"
                        onClick={() => setShowAvatarModal(true)}
                        className="absolute -bottom-2 -right-2 rounded-full bg-[#d3bb73] p-2 text-[#1c1f33] shadow-lg transition-colors hover:bg-[#d3bb73]/90"
                        title="Zdjęcie i kadr"
                        aria-label="Zdjęcie i kadr"
                      >
                        <Edit className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="px-6 pb-6 pt-20">
                <div className="mb-4 flex items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs ${
                      employee.is_active
                        ? 'bg-green-500/20 text-green-400'
                        : 'bg-red-500/20 text-red-400'
                    }`}
                  >
                    {employee.is_active ? 'Aktywny' : 'Nieaktywny'}
                  </span>
                  <span className="rounded-full bg-blue-500/20 px-3 py-1 text-xs text-blue-400">
                    <Shield className="mr-1 inline h-3 w-3" />
                    {getAccessLevelLabel(employee.access_level)}
                  </span>
                  <span className="rounded-full bg-purple-500/20 px-3 py-1 text-xs text-purple-400">
                    {getRoleLabel(employee.role)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 text-sm md:grid-cols-3">
                  <div className="flex items-center gap-2 text-[#e5e4e2]/70">
                    <Mail className="h-4 w-4" />
                    <span>{employee.email}</span>
                  </div>
                  {employee.phone_number && (
                    <div className="flex items-center gap-2 text-[#e5e4e2]/70">
                      <Phone className="h-4 w-4" />
                      <span>{employee.phone_number}</span>
                    </div>
                  )}
                  {employee.region && (
                    <div className="flex items-center gap-2 text-[#e5e4e2]/70">
                      <MapPin className="h-4 w-4" />
                      <span>{employee.region}</span>
                    </div>
                  )}
                </div>
              </div>
            </EmployeeSectionFrame>
          </Form>
        )}
      </Formik>

      <div className="flex gap-2 overflow-x-auto border-b border-[#d3bb73]/10">
        {[
          { id: 'overview', label: 'Przegląd', icon: User },
          ...(isOwnProfile || canViewModule('personnel') ? [{id:'personnel',label:'Umowy i rozliczenia',icon:FileText}] : []),
          ...(isAdmin ? [{ id: 'qualifications', label: 'Kwalifikacje', icon: Award }] : []),
          ...(isAdmin ? [{ id: 'emails', label: 'Konta Email', icon: Mail }] : []),
          ...(isAdmin ? [{ id: 'permissions', label: 'Uprawnienia', icon: Lock }] : []),
          ...(currentEmployee?.id === employeeId || isAdmin || canEdit
            ? [{ id: 'documents', label: 'Dokumenty', icon: FileText }]
            : []),
          ...(currentEmployee?.id === employeeId
            ? [{ id: 'tasks', label: 'Zadania', icon: CheckSquare }]
            : []),
          ...(canViewCommissions ? [{ id: 'commissions', label: 'Prowizje', icon: BadgePercent }] : []),
          ...(canViewOwnProfile ? [{ id: 'events', label: 'Eventy', icon: Calendar }] : []),
          ...(canViewOwnProfile ? [{ id: 'timeline', label: 'Oś czasu', icon: Clock }] : []),
        ].map((tab) => (
          <button data-crm-tab-active={activeTab === tab.id}
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 transition-colors ${
              activeTab === tab.id
                ? 'border-[#d3bb73] text-[#d3bb73]'
                : 'border-transparent text-[#e5e4e2]/60 hover:text-[#e5e4e2]'
            }`}
          >
            <tab.icon className="h-4 w-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'qualifications' && isAdmin && (
        <EmployeeQualificationsTab employeeId={employeeId} canEdit={canEdit} />
      )}

      {activeTab === 'emails' && isAdmin && (
        <EmployeeEmailAccountsTab
          employeeId={employeeId}
          employeeEmail={employee.email}
          isAdmin={isAdmin}
        />
      )}

      {activeTab === 'permissions' && isAdmin && (
        <EmployeePermissionsTab
          employeeId={employeeId}
          isAdmin={isAdmin}
          targetEmployeeRole={employee?.role}
          currentEmployeeId={currentEmployee?.id}
        />
      )}

      {activeTab === 'personnel' && (
        <div className="space-y-6">
          {/* Wynagrodzenie i koszt pracy (pensja miesięczna albo stawka godzinowa) — ta sama karta co na Macu. */}
          <EmployeeCompensationCard key={`compensation:${employee.id}`} employeeId={employee.id} />
          <PersonnelContractsPanel employeeId={employeeId} onChanged={() => {
            void supabase.from('employees').select('address_street,address_city,address_postal_code').eq('id', employeeId).single().then(({ data, error }) => {
              if (error || !data) return;
              setEmployee(current => current ? { ...current, ...data } : current);
              if (!isEditing) setEditedData(current => ({ ...current, ...data }));
            });
          }}/>
        </div>
      )}
      {activeTab === 'overview' && (
        <EmployeeOverviewTab
          employee={employee}
          editedData={editedData}
          setEditedData={setEditedData}
          editingSection={editingSection}
          sectionSaving={sectionSaving}
          canEditSections={canEdit || isOwnProfile}
          onEditSection={startSection}
          onCancelSection={cancelSection}
          onSaveSection={(section) => void handleSaveSection(section)}
          isAdmin={isAdmin}
          accessLevels={accessLevels}
          emailAccounts={emailAccounts}
        />
      )}

      {/* Prowizje i ich rozliczenia (u498) — osobna zakładka; pracownik widzi własne (tylko do odczytu). */}
      {activeTab === 'commissions' && canViewCommissions && (
        <EmployeeCommissionsTab employeeId={employeeId} isAdmin={isAdmin} isOwnProfile={isOwnProfile} />
      )}

      {/* Dokumenty pracownika — Dysk → Pracownicy → pracownik → Dokumenty (ten sam folder w Finderze, na Macu i w telefonie). */}
      {activeTab === 'documents' && <EmployeeDocumentsTab employeeId={employeeId} />}

      {activeTab === 'tasks' && (
        <PrivateTasksBoardTab
          employeeId={employeeId as string}
          isOwnProfile={currentEmployee?.id === employeeId}
          tasksState={tasks as unknown as any[]}
        />
      )}

      {activeTab === 'events' && (
        <EmployeeEventsTab
          events={events}
          onOpenEvent={(eventId) => router.push(`/crm/events/${eventId}`)}
        />
      )}

      {activeTab === 'timeline' && canViewOwnProfile && (
        <EmployeeTimelineTab employeeId={employeeId} canEdit={canEdit} initialDate={profileSearchParams.get('date')} />
      )}


      <AvatarEditorModal
        open={showAvatarModal}
        onClose={() => setShowAvatarModal(false)}
        imageUrl={employee.avatar_url}
        avatarFrame={employee.avatar_metadata?.desktop?.position}
        siteFrame={employee.team_page_metadata?.desktop?.position}
        onSave={handleSaveAvatar}
        employeeName={`${employee.name ?? ''} ${employee.surname ?? ''}`.trim() || 'Pracownik'}
        occupation={employee.occupation}
        showOnWebsite={employee.show_on_website}
      />
    </div>
  );
}
