'use client';

import { useState, useEffect, useRef } from 'react';
import { Mail, Plus, Trash2, Eye, EyeOff, CreditCard as Edit, CheckSquare, Square, X, Save, Upload, Image as ImageIcon, Pencil, Copy } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { uploadImage } from '@/lib/storage';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { useDialog } from '@/contexts/DialogContext';
import { useSnackbar } from '@/contexts/SnackbarContext';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import { buildCompanySignatureHtml } from '@/lib/buildCompanySignature';

interface EmailAccount {
  id: string;
  account_name: string;
  email_address: string;
  account_type: 'personal' | 'shared' | 'system';
  department: string | null;
  description: string | null;
  is_active: boolean;
  employee_id: string | null;
}

interface AccountAssignment {
  id: string;
  email_account_id: string;
  employee_id: string;
  can_send: boolean;
  can_receive: boolean;
  can_receive_contact_forms: boolean;
}

interface Props {
  employeeId: string;
  employeeEmail: string;
  isAdmin: boolean;
}

interface Employee {
  can_receive_contact_forms: boolean;
  personal_email: string | null;
  notification_email_preference: 'work' | 'personal' | 'both' | 'none';
  signature_thumb: string | null;
}

export default function EmployeeEmailAccountsTab({ employeeId, employeeEmail, isAdmin }: Props) {
  const router = useRouter();
  const [allAccounts, setAllAccounts] = useState<EmailAccount[]>([]);
  const [assignments, setAssignments] = useState<AccountAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [isEditingPersonalEmail, setIsEditingPersonalEmail] = useState(false);
  const [personalEmailInput, setPersonalEmailInput] = useState('');
  const [notificationPreference, setNotificationPreference] = useState<
    'work' | 'personal' | 'both' | 'none'
  >('work');
  const [showPersonalAccountModal, setShowPersonalAccountModal] = useState(false);
  // Pracownik może mieć kilka kont osobistych (np. osobne skrzynki dla każdej firmy) — edytowane konto albo `null` (nowe).
  const [editingPersonalAccountId, setEditingPersonalAccountId] = useState<string | null>(null);
  const [personalAccountSaving, setPersonalAccountSaving] = useState(false);
  const { showConfirm } = useDialog();
  const { showSnackbar } = useSnackbar();
  const [personalAccountData, setPersonalAccountData] = useState({
    account_name: '',
    from_name: '',
    email_address: '',
    imap_host: '',
    imap_port: 993,
    imap_username: '',
    imap_password: '',
    imap_use_ssl: true,
    smtp_host: '',
    smtp_port: 587,
    smtp_username: '',
    smtp_password: '',
    smtp_use_tls: true,
    description: '',
  });
  const [showPasswords, setShowPasswords] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [pendingThumbFile, setPendingThumbFile] = useState<File | null>(null);
  const [pendingThumbPreview, setPendingThumbPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchAccountsAndAssignments();
    fetchEmployee();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);

  useEffect(() => {
    if (employee) {
      setPersonalEmailInput(employee.personal_email || '');
      setNotificationPreference(employee.notification_email_preference || 'work');
    }
  }, [employee]);

  const fetchEmployee = async () => {
    try {
      const { data, error } = await supabase
        .from('employees')
        .select('can_receive_contact_forms, personal_email, notification_email_preference, signature_thumb')
        .eq('id', employeeId)
        .maybeSingle();

      if (error) throw error;
      setEmployee(data);
    } catch (err) {
      console.error('Error fetching employee:', err);
    }
  };

  const fetchAccountsAndAssignments = async () => {
    try {
      setLoading(true);

      // Fetch ALL active accounts (personal, shared, system)
      const [accountsRes, assignmentsRes] = await Promise.all([
        supabase
          .from('employee_email_accounts')
          .select('*')
          .eq('is_active', true)
          .order('account_type', { ascending: false })
          .order('account_name', { ascending: true }),

        supabase
          .from('employee_email_account_assignments')
          .select('*')
          .eq('employee_id', employeeId),
      ]);

      if (accountsRes.error) throw accountsRes.error;
      if (assignmentsRes.error) throw assignmentsRes.error;

      setAllAccounts(accountsRes.data || []);
      setAssignments(assignmentsRes.data || []);
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoading(false);
    }
  };

  const isAssigned = (accountId: string): boolean => {
    return assignments.some((a) => a.email_account_id === accountId);
  };

  const toggleAssignment = async (accountId: string, accountType: string) => {
    if (!isAdmin) {
      alert('Tylko administrator może zarządzać przypisaniami kont email');
      return;
    }

    const assigned = isAssigned(accountId);

    try {
      if (assigned) {
        const assignment = assignments.find((a) => a.email_account_id === accountId);
        if (!assignment) return;

        const { error } = await supabase
          .from('employee_email_account_assignments')
          .delete()
          .eq('id', assignment.id);

        if (error) throw error;
        alert('✓ Dostęp do konta został odebrany.');
      } else {
        if (accountType === 'personal') {
          alert('Konta osobiste są automatycznie przypisane do właściciela');
          return;
        }

        const userData = await supabase.auth.getUser();

        const { error } = await supabase.from('employee_email_account_assignments').insert({
          email_account_id: accountId,
          employee_id: employeeId,
          can_send: true,
          can_receive: true,
          can_receive_contact_forms: false,
          assigned_by: userData.data.user?.id,
        });

        if (error) throw error;
        alert('✓ Konto zostało przypisane.');
      }

      await fetchAccountsAndAssignments();
    } catch (err) {
      console.error('Error toggling assignment:', err);
      alert('Błąd podczas zarządzania przypisaniem: ' + JSON.stringify(err));
    }
  };

  const toggleContactFormAccess = async () => {
    if (!isAdmin) return;

    try {
      const { error } = await supabase
        .from('employees')
        .update({
          can_receive_contact_forms: !employee?.can_receive_contact_forms,
        })
        .eq('id', employeeId);

      if (error) throw error;

      await fetchEmployee();
      alert('✓ Dostęp do formularza kontaktowego został zaktualizowany.');
    } catch (err) {
      console.error('Error toggling contact form access:', err);
      alert('Błąd podczas zmiany dostępu do formularza: ' + JSON.stringify(err));
    }
  };

  const updatePersonalEmail = async () => {
    if (!isAdmin) {
      alert('Tylko administrator może edytować email osobisty');
      return;
    }

    try {
      const emailToSave = personalEmailInput.trim() || null;

      if (notificationPreference === 'personal' || notificationPreference === 'both') {
        if (!emailToSave) {
          alert(
            'Email osobisty jest wymagany gdy preferencja powiadomień to "personal" lub "both"',
          );
          return;
        }
      }

      const { error } = await supabase
        .from('employees')
        .update({
          personal_email: emailToSave,
          notification_email_preference: notificationPreference,
        })
        .eq('id', employeeId);

      if (error) throw error;

      await fetchEmployee();
      setIsEditingPersonalEmail(false);
      alert('✓ Email osobisty został zaktualizowany.');
    } catch (err: any) {
      console.error('Error updating personal email:', err);
      alert('Błąd podczas aktualizacji: ' + (err?.message || JSON.stringify(err)));
    }
  };

  const cancelEditPersonalEmail = () => {
    setPersonalEmailInput(employee?.personal_email || '');
    setNotificationPreference(employee?.notification_email_preference || 'work');
    setIsEditingPersonalEmail(false);
  };

  const stageThumbFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      alert('Plik musi być obrazem');
      return;
    }
    if (pendingThumbPreview) URL.revokeObjectURL(pendingThumbPreview);
    setPendingThumbFile(file);
    setPendingThumbPreview(URL.createObjectURL(file));
  };

  const cancelPendingThumb = () => {
    if (pendingThumbPreview) URL.revokeObjectURL(pendingThumbPreview);
    setPendingThumbFile(null);
    setPendingThumbPreview(null);
  };

  const saveSignatureThumb = async () => {
    if (!pendingThumbFile) return;
    try {
      setUploadingThumb(true);
      const url = await uploadImage(pendingThumbFile, 'employee-avatars');
      const { error } = await supabase
        .from('employees')
        .update({ signature_thumb: url })
        .eq('id', employeeId);
      if (error) throw error;
      cancelPendingThumb();
      await fetchEmployee();
      alert('Miniaturka do stopki została zapisana.');
    } catch (err: any) {
      console.error('Error uploading signature thumb:', err);
      alert('Błąd podczas wgrywania zdjęcia: ' + (err?.message || JSON.stringify(err)));
    } finally {
      setUploadingThumb(false);
    }
  };

  /**
   * Schowek po pobraniu treści (Safari wymaga zapisu w geście kliknięcia — `ClipboardItem` z obietnicą); błąd z `reason`
   * „empty” — brak treści do skopiowania.
   */
  const copyWhenReady = async (text: Promise<string>) => {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) })]);
    } else {
      await navigator.clipboard.writeText(await text);
    }
  };

  // Link do miniaturki (u358) — ten sam plik, który CRM dołącza do stopki wiadomości (np. do stopki w Thunderbirdzie).
  const copyThumbLink = async () => {
    if (!employee?.signature_thumb) return;
    try {
      await navigator.clipboard.writeText(employee.signature_thumb);
      showSnackbar('Skopiowano link do zdjęcia ze stopki.', 'success');
    } catch {
      showSnackbar('Nie udało się skopiować linku.', 'error');
    }
  };

  /**
   * Stopka do Thunderbirda (u358): ten sam HTML co w wiadomościach z CRM, a logo i miniatura jako publiczne adresy —
   * Thunderbird pobiera obrazy i dołącza je do wiadomości tak jak CRM.
   */
  const copyThunderbirdSignature = async (account: EmailAccount) => {
    const html = buildCompanySignatureHtml({ employeeId, emailAccountId: account.id, imageLinks: true }).then((signature) => {
      if (!signature.html.trim()) throw new Error('empty');
      return signature.html;
    });
    try {
      await copyWhenReady(html);
      showSnackbar('Skopiowano stopkę. W Thunderbirdzie: Ustawienia kont → konto → „Tekst podpisu” → zaznacz „Użyj HTML” i wklej.', 'success');
    } catch {
      const empty = await html.then(() => false, (error: unknown) => error instanceof Error && error.message === 'empty');
      showSnackbar(empty ? 'To konto nie ma stopki do skopiowania.' : 'Nie udało się skopiować stopki.', empty ? 'warning' : 'error');
    }
  };

  const removeSignatureThumb = async () => {
    if (!confirm('Usunąć miniaturkę do stopki email?')) return;
    try {
      const { error } = await supabase
        .from('employees')
        .update({ signature_thumb: null })
        .eq('id', employeeId);
      if (error) throw error;
      await fetchEmployee();
    } catch (err: any) {
      console.error('Error removing signature thumb:', err);
      alert('Błąd: ' + (err?.message || JSON.stringify(err)));
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) stageThumbFile(file);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) stageThumbFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openPersonalAccountModal = (existingAccount?: EmailAccount) => {
    setEditingPersonalAccountId(existingAccount?.id ?? null);
    if (existingAccount) {
      setPersonalAccountData({
        account_name: existingAccount.account_name,
        from_name: (existingAccount as any).from_name || '',
        email_address: existingAccount.email_address,
        imap_host: (existingAccount as any).imap_host || '',
        imap_port: (existingAccount as any).imap_port || 993,
        imap_username: (existingAccount as any).imap_username || '',
        imap_password: (existingAccount as any).imap_password || '',
        imap_use_ssl: (existingAccount as any).imap_use_ssl ?? true,
        smtp_host: (existingAccount as any).smtp_host || '',
        smtp_port: (existingAccount as any).smtp_port || 587,
        smtp_username: (existingAccount as any).smtp_username || '',
        smtp_password: (existingAccount as any).smtp_password || '',
        smtp_use_tls: (existingAccount as any).smtp_use_tls ?? true,
        description: existingAccount.description || '',
      });
    } else {
      setPersonalAccountData({
        account_name: '',
        from_name: '',
        email_address: '',
        imap_host: '',
        imap_port: 993,
        imap_username: '',
        imap_password: '',
        imap_use_ssl: true,
        smtp_host: '',
        smtp_port: 587,
        smtp_username: '',
        smtp_password: '',
        smtp_use_tls: true,
        description: '',
      });
    }
    setShowPasswords(false);
    setShowPersonalAccountModal(true);
  };

  const savePersonalAccount = async () => {
    if (!isAdmin) {
      showSnackbar('Tylko administrator może zarządzać kontami osobistymi', 'error');
      return;
    }

    if (!personalAccountData.account_name.trim() || !personalAccountData.email_address.trim()) {
      showSnackbar('Nazwa konta i adres email są wymagane', 'error');
      return;
    }

    if (personalAccountSaving) return;
    setPersonalAccountSaving(true);
    try {
      const existingAccount = editingPersonalAccountId
        ? personalAccounts.find((account) => account.id === editingPersonalAccountId) ?? null
        : null;
      if (editingPersonalAccountId && !existingAccount) throw new Error('Nie znaleziono edytowanego konta — odśwież stronę.');

      // Ten sam adres nie może być drugim aktywnym kontem w CRM (wiadomości pobierałyby się dwa razy).
      const address = personalAccountData.email_address.trim();
      const { data: sameAddress, error: sameError } = await supabase
        .from('employee_email_accounts')
        .select('id')
        .eq('is_active', true)
        .ilike('email_address', address.replace(/[\\%_]/g, (match) => `\\${match}`))
        .limit(5);
      if (sameError) throw sameError;
      if ((sameAddress || []).some((row: { id: string }) => row.id !== existingAccount?.id)) {
        throw new Error('To konto email jest już w CRM. Użyj innego adresu albo przypisz dostęp do istniejącego konta.');
      }

      const accountPayload = {
        ...personalAccountData,
        email_address: address,
        account_type: 'personal' as const,
        employee_id: employeeId,
        is_active: true,
      };

      if (existingAccount) {
        const { error } = await supabase
          .from('employee_email_accounts')
          .update(accountPayload)
          .eq('id', existingAccount.id);

        if (error) throw error;
        showSnackbar('Konto osobiste zostało zaktualizowane.', 'success');
      } else {
        const { error } = await supabase.from('employee_email_accounts').insert([accountPayload]);

        if (error) throw error;
        showSnackbar('Konto osobiste zostało dodane.', 'success');
      }

      setShowPersonalAccountModal(false);
      setEditingPersonalAccountId(null);
      await fetchAccountsAndAssignments();
    } catch (err: any) {
      console.error('Error saving personal account:', err);
      showSnackbar('Błąd podczas zapisywania konta: ' + (err?.message || JSON.stringify(err)), 'error');
    } finally {
      setPersonalAccountSaving(false);
    }
  };

  /** Odłączenie konta osobistego (jak w Ustawieniach → Konta email: konto nieaktywne, pobrane wiadomości zostają). */
  const deactivatePersonalAccount = async (account: EmailAccount) => {
    if (!isAdmin) return;
    const confirmed = await showConfirm({
      title: 'Odłącz konto osobiste',
      message: `Odłączyć konto ${account.email_address}? Zniknie z Wiadomości pracownika i przestanie się synchronizować. Pobrane wiadomości zostają w CRM.`,
      confirmText: 'Odłącz konto',
    });
    if (!confirmed) return;
    try {
      const { error } = await supabase
        .from('employee_email_accounts')
        .update({ is_active: false })
        .eq('id', account.id)
        .eq('account_type', 'personal')
        .eq('employee_id', employeeId);
      if (error) throw error;
      showSnackbar('Konto zostało odłączone.', 'success');
      await fetchAccountsAndAssignments();
    } catch (err: any) {
      console.error('Error deactivating personal account:', err);
      showSnackbar('Błąd podczas odłączania konta: ' + (err?.message || JSON.stringify(err)), 'error');
    }
  };

  if (loading) {
    return <div className="py-8 text-center text-[#e5e4e2]/60">Ładowanie...</div>;
  }

  const personalAccounts = allAccounts.filter(
    (a) => a.account_type === 'personal' && a.employee_id === employeeId,
  );
  const sharedAccounts = allAccounts.filter((a) => a.account_type === 'shared');
  const systemAccounts = allAccounts.filter((a) => a.account_type === 'system');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-light text-[#e5e4e2]">Konta Email</h3>
          <p className="mt-1 text-sm text-[#e5e4e2]/60">
            {isEditing
              ? 'Zaznacz/odznacz checkboxy przy kontach wspólnych i systemowych - zmiany są zapisywane automatycznie'
              : 'Lista kont email dostępnych dla pracownika. Admin może zarządzać dostępem do kont wspólnych i systemowych.'}
          </p>
        </div>
        {isAdmin && (
          <div className="flex gap-2">
            {isEditing ? (
              <>
                <button
                  onClick={() => setIsEditing(false)}
                  className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-sm font-medium text-[#e5e4e2] hover:bg-[#1c1f33]/80"
                >
                  Anuluj
                </button>
                <button
                  onClick={() => router.push('/crm/settings/email-accounts')}
                  className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/40 bg-[#d3bb73]/20 px-4 py-2 text-sm font-medium text-[#d3bb73] hover:bg-[#d3bb73]/30"
                >
                  <Plus className="h-4 w-4" />
                  Dodaj konta
                </button>
              </>
            ) : (
              <button
                onClick={() => setIsEditing(true)}
                className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90"
              >
                <Edit className="h-4 w-4" />
                Zarządzaj dostępem
              </button>
            )}
          </div>
        )}
      </div>

      {allAccounts.length === 0 ? (
        <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-12 text-center">
          <Mail className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
          <p className="mb-4 text-[#e5e4e2]/60">Brak skonfigurowanych kont email</p>
          {isAdmin && (
            <button
              onClick={() => router.push('/crm/settings/email-accounts')}
              className="text-sm text-[#d3bb73] hover:text-[#d3bb73]/80"
            >
              Dodaj konta email w ustawieniach
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Email osobisty pracownika - tylko admin */}
          {isAdmin && (
            <div className="border-b border-[#d3bb73]/10 pb-6">
              <h4 className="mb-3 flex items-center gap-2 font-medium text-[#d3bb73]">
                <Mail className="h-5 w-5" />
                Email osobisty pracownika
              </h4>
              <p className="mb-3 text-xs text-[#e5e4e2]/60">
                Email prywatny pracownika używany do powiadomień poza systemem. Tylko admin może
                edytować.
              </p>
              <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
                {isEditingPersonalEmail ? (
                  <div className="space-y-4">
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                        Email osobisty
                      </label>
                      <input
                        type="email"
                        value={personalEmailInput}
                        onChange={(e) => setPersonalEmailInput(e.target.value)}
                        placeholder="np. jan.kowalski@gmail.com"
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                        Preferencja powiadomień email
                      </label>
                      <select
                        value={notificationPreference}
                        onChange={(e) => setNotificationPreference(e.target.value as any)}
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      >
                        <option value="work">Tylko służbowy ({employeeEmail})</option>
                        <option value="personal">Tylko osobisty</option>
                        <option value="both">Oba (służbowy + osobisty)</option>
                        <option value="none">Brak emaili (tylko powiadomienia w systemie)</option>
                      </select>
                      <p className="mt-1 text-xs text-[#e5e4e2]/50">
                        Wybierz na jaki adres wysyłać powiadomienia o eventach i zadaniach
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={updatePersonalEmail}
                        className="rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90"
                      >
                        Zapisz
                      </button>
                      <button
                        onClick={cancelEditPersonalEmail}
                        className="rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-sm font-medium text-[#e5e4e2] hover:bg-[#1c1f33]/80"
                      >
                        Anuluj
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex items-center gap-2">
                        <p className="font-medium text-[#e5e4e2]">
                          {employee?.personal_email || (
                            <span className="italic text-[#e5e4e2]/40">Nie ustawiono</span>
                          )}
                        </p>
                      </div>
                      <p className="text-xs text-[#e5e4e2]/60">
                        Preferencja powiadomień:{' '}
                        <span className="font-medium text-[#d3bb73]">
                          {notificationPreference === 'work' && 'Tylko służbowy'}
                          {notificationPreference === 'personal' && 'Tylko osobisty'}
                          {notificationPreference === 'both' && 'Oba (służbowy + osobisty)'}
                          {notificationPreference === 'none' && 'Brak emaili'}
                        </span>
                      </p>
                    </div>
                    <button
                      onClick={() => setIsEditingPersonalEmail(true)}
                      className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-1.5 text-sm font-medium text-[#e5e4e2] hover:bg-[#1c1f33]"
                    >
                      <Edit className="h-4 w-4" />
                      Edytuj
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Miniatura do stopki email */}
          {isAdmin && (
            <div className="border-b border-[#d3bb73]/10 pb-6">
              <h4 className="mb-3 flex items-center gap-2 font-medium text-[#d3bb73]">
                <ImageIcon className="h-5 w-5" />
                Miniatura do stopki email
              </h4>
              <p className="mb-3 text-xs text-[#e5e4e2]/60">
                Dedykowane zdjęcie używane w stopkach wszystkich emaili. Niezależne od głównego
                avatara - dzięki temu można je zoptymalizować pod kątem wyświetlania w mailach.
              </p>
              <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
                <div className="flex items-start gap-4">
                  {employee?.signature_thumb && !pendingThumbPreview && (
                    <div className="flex-shrink-0">
                      <p className="mb-2 text-xs text-[#e5e4e2]/60">Aktualna miniaturka</p>
                      <Image
                        width={128}
                        height={128}
                        src={employee.signature_thumb}
                        alt="Signature thumbnail"
                        className="h-full w-32 rounded-lg border border-[#d3bb73]/20 object-cover"
                      />
                    </div>
                  )}
                  {pendingThumbPreview && (
                    <div className="flex-shrink-0">
                      <p className="mb-2 text-xs text-[#d3bb73]">Podgląd (niezapisana)</p>
                      <Image
                        width={128}
                        height={128}
                        src={pendingThumbPreview}
                        alt="Pending thumbnail"
                        className="h-full w-32 rounded-lg border-2 border-[#d3bb73] object-cover"
                      />
                    </div>
                  )}
                  <div className="flex-1">
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 transition-all ${
                        isDragging
                          ? 'border-[#d3bb73] bg-[#d3bb73]/10'
                          : 'border-[#d3bb73]/30 bg-[#0f1119] hover:border-[#d3bb73]/60 hover:bg-[#0f1119]/60'
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFileSelect}
                        className="hidden"
                      />
                      <Upload className="mb-2 h-8 w-8 text-[#d3bb73]" />
                      <p className="text-center text-sm text-[#e5e4e2]">
                        <span className="font-medium text-[#d3bb73]">Kliknij</span> lub przeciągnij i upuść
                      </p>
                      <p className="mt-1 text-xs text-[#e5e4e2]/50">
                        PNG, JPG lub WebP (max 2MB)
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {pendingThumbFile && (
                        <>
                          <button
                            onClick={saveSignatureThumb}
                            disabled={uploadingThumb}
                            className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-50"
                          >
                            <Save className="h-4 w-4" />
                            {uploadingThumb ? 'Zapisywanie...' : 'Zapisz miniaturkę'}
                          </button>
                          <button
                            onClick={cancelPendingThumb}
                            disabled={uploadingThumb}
                            className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-sm font-medium text-[#e5e4e2] hover:bg-[#1c1f33] disabled:opacity-50"
                          >
                            <X className="h-4 w-4" />
                            Anuluj
                          </button>
                        </>
                      )}
                      {employee?.signature_thumb && !pendingThumbFile && (
                        <>
                          <button
                            type="button"
                            onClick={() => void copyThumbLink()}
                            title={employee.signature_thumb}
                            className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-1.5 text-xs text-[#e5e4e2] hover:bg-[#1c1f33]"
                          >
                            <Copy className="h-3 w-3" />
                            Kopiuj link do zdjęcia
                          </button>
                          <button
                            onClick={removeSignatureThumb}
                            className="flex items-center gap-2 text-xs text-red-400 hover:text-red-300"
                          >
                            <Trash2 className="h-3 w-3" />
                            Usuń miniaturkę
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Konta osobiste */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h4 className="flex items-center gap-2 font-medium text-[#d3bb73]">
                  <Mail className="h-5 w-5" />
                  Konta osobiste
                </h4>
                <p className="mt-1 text-xs text-[#e5e4e2]/60">
                  Konta przypisane bezpośrednio do tego pracownika
                </p>
              </div>
              {isAdmin && (
                <button
                  onClick={() => openPersonalAccountModal()}
                  className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-1.5 text-sm font-medium text-[#e5e4e2] hover:bg-[#1c1f33]"
                  title="Kolejne konto osobiste, np. skrzynka w innej firmie"
                >
                  <Plus className="h-4 w-4" />
                  Dodaj konto
                </button>
              )}
            </div>
            {personalAccounts.length === 0 ? (
              <p className="text-sm italic text-[#e5e4e2]/40">Brak kont osobistych</p>
            ) : (
              <div className="space-y-2">
                {personalAccounts.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    isAssigned={true}
                    onToggle={() => {}}
                    isAdmin={false}
                    isPersonal={true}
                    isEditing={isEditing}
                    actions={
                      <>
                        {/* Stopka jak w wiadomościach z CRM — do wklejenia w Thunderbirdzie (u358). */}
                        <button
                          type="button"
                          onClick={() => void copyThunderbirdSignature(account)}
                          title="Ten sam HTML co stopka w wiadomościach z CRM — do wklejenia w Thunderbirdzie"
                          className="flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-xs text-[#e5e4e2] hover:bg-[#1c1f33]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Stopka do Thunderbirda
                        </button>
                        {isAdmin ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openPersonalAccountModal(account)}
                            className="flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-xs text-[#e5e4e2] hover:bg-[#1c1f33]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edytuj
                          </button>
                          <button
                            type="button"
                            onClick={() => void deactivatePersonalAccount(account)}
                            className="flex items-center gap-1.5 rounded-lg border border-red-500/20 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                            title="Konto przestanie się synchronizować; pobrane wiadomości zostają"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Odłącz
                          </button>
                        </>
                        ) : null}
                      </>
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {/* Konta wspólne */}
          <div>
            <h4 className="mb-3 flex items-center gap-2 font-medium text-[#d3bb73]">
              <Mail className="h-5 w-5" />
              Konta wspólne (działowe)
            </h4>
            <p className="mb-3 text-xs text-[#e5e4e2]/60">
              Konta współdzielone przez zespół. Admin może przypisywać dostęp.
            </p>
            {sharedAccounts.length === 0 ? (
              <p className="text-sm italic text-[#e5e4e2]/40">Brak kont wspólnych</p>
            ) : (
              <div className="space-y-2">
                {sharedAccounts.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    isAssigned={isAssigned(account.id)}
                    onToggle={() => toggleAssignment(account.id, account.account_type)}
                    isAdmin={isAdmin}
                    isPersonal={false}
                    isEditing={isEditing}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Konta systemowe */}
          <div>
            <h4 className="mb-3 flex items-center gap-2 font-medium text-[#d3bb73]">
              <Mail className="h-5 w-5" />
              Konta systemowe
            </h4>
            <p className="mb-3 text-xs text-[#e5e4e2]/60">
              Konta używane do automatycznych powiadomień systemowych. Admin przypisuje dostęp.
            </p>
            {systemAccounts.length === 0 ? (
              <p className="text-sm italic text-[#e5e4e2]/40">Brak kont systemowych</p>
            ) : (
              <div className="space-y-2">
                {systemAccounts.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    isAssigned={isAssigned(account.id)}
                    onToggle={() => toggleAssignment(account.id, account.account_type)}
                    isAdmin={isAdmin}
                    isPersonal={false}
                    isEditing={isEditing}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Dostęp do formularza kontaktowego - niezależna sekcja */}
          <div className="border-t border-[#d3bb73]/10 pt-6">
            <h4 className="mb-3 flex items-center gap-2 font-medium text-[#d3bb73]">
              <CheckSquare className="h-5 w-5" />
              Formularz kontaktowy
            </h4>
            <p className="mb-3 text-xs text-[#e5e4e2]/60">
              Dostęp do wiadomości z formularza kontaktowego na stronie. Niezależny od kont email.
            </p>
            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="rounded-full bg-green-500/20 p-2">
                    <CheckSquare className="h-5 w-5 text-green-400" />
                  </div>
                  <div>
                    <p className="font-medium text-[#e5e4e2]">Dostęp do formularza kontaktowego</p>
                    <p className="text-xs text-[#e5e4e2]/60">
                      {employee?.can_receive_contact_forms
                        ? 'Pracownik widzi wiadomości z formularza'
                        : 'Pracownik nie ma dostępu do formularza'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={toggleContactFormAccess}
                  disabled={!isAdmin || !isEditing}
                  className={`rounded-lg p-2 transition-all ${
                    !isAdmin || !isEditing ? 'cursor-not-allowed opacity-50' : 'hover:bg-[#0f1119]'
                  }`}
                  title={
                    !isAdmin
                      ? 'Tylko admin może zarządzać'
                      : !isEditing
                        ? 'Włącz tryb edycji'
                        : employee?.can_receive_contact_forms
                          ? 'Odbierz dostęp'
                          : 'Nadaj dostęp'
                  }
                >
                  {employee?.can_receive_contact_forms ? (
                    <CheckSquare className="h-6 w-6 text-green-400" />
                  ) : (
                    <Square className="h-6 w-6 text-[#e5e4e2]/30" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-4">
        <h5 className="mb-2 font-medium text-[#d3bb73]">Jak to działa?</h5>
        <ul className="space-y-2 text-sm text-[#e5e4e2]/70">
          <li className="flex gap-2">
            <span className="font-bold text-[#d3bb73]">•</span>
            <span>
              <strong>Email osobisty:</strong> Admin ustawia prywatny email pracownika i wybiera
              gdzie wysyłać powiadomienia (służbowy/osobisty/oba/brak)
            </span>
          </li>
          <li className="flex gap-2">
            <span className="font-bold text-[#d3bb73]">•</span>
            <span>
              <strong>Konta osobiste:</strong> Przypisane automatycznie do właściciela, nie można
              ich odebrać. Pracownik może mieć kilka kont osobistych — np. osobne skrzynki w każdej firmie
              („Dodaj konto”)
            </span>
          </li>
          <li className="flex gap-2">
            <span className="font-bold text-[#d3bb73]">•</span>
            <span>
              <strong>Konta wspólne i systemowe:</strong> Admin przypisuje dostęp ręcznie - kliknij
              &quot;Zarządzaj dostępem&quot; i zaznacz checkbox przy koncie
            </span>
          </li>
          <li className="flex gap-2">
            <span className="font-bold text-[#d3bb73]">•</span>
            <span>
              <strong>Formularz kontaktowy:</strong> Niezależna opcja kontrolująca dostęp do
              wiadomości z formularza na stronie
            </span>
          </li>
          <li className="flex gap-2">
            <span className="font-bold text-[#d3bb73]">•</span>
            <span>
              <strong>Efekt w /crm/messages:</strong> Pracownik widzi tylko wiadomości z kont, do
              których ma dostęp
            </span>
          </li>
          <li className="flex gap-2">
            <span className="font-bold text-[#d3bb73]">•</span>
            <span>
              <strong>Zarządzanie kontami:</strong> Edycja/usuwanie/dodawanie kont w /crm/settings
              (tylko admin)
            </span>
          </li>
        </ul>
      </div>

      <FullScreenLoader show={personalAccountSaving} title="Zapisywanie konta" description="Zapisuję konto osobiste…" />

      {/* Modal dodawania/edycji konta osobistego */}
      {showPersonalAccountModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#d3bb73]/20 bg-[#0f1119] shadow-xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-[#d3bb73]/20 bg-[#0f1119] p-6">
              <h3 className="text-xl font-medium text-[#e5e4e2]">
                {editingPersonalAccountId ? 'Edytuj konto osobiste' : 'Dodaj konto osobiste'}
              </h3>
              <button
                onClick={() => setShowPersonalAccountModal(false)}
                className="rounded-lg p-2 text-[#e5e4e2]/60 hover:bg-[#1c1f33] hover:text-[#e5e4e2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-6 p-6">
              {/* Podstawowe informacje */}
              <div>
                <h4 className="mb-4 font-medium text-[#d3bb73]">Podstawowe informacje</h4>
                <div className="space-y-4">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Nazwa konta <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={personalAccountData.account_name}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          account_name: e.target.value,
                        })
                      }
                      placeholder="np. Boston, Jan Kowalski"
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Nazwa nadawcy <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={personalAccountData.from_name}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          from_name: e.target.value,
                        })
                      }
                      placeholder="np. Jan Kowalski"
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Adres email <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="email"
                      value={personalAccountData.email_address}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          email_address: e.target.value,
                        })
                      }
                      placeholder="np. boston@mavinci.pl"
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">Opis</label>
                    <textarea
                      value={personalAccountData.description}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          description: e.target.value,
                        })
                      }
                      placeholder="Opcjonalny opis konta"
                      rows={2}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Ustawienia IMAP */}
              <div>
                <h4 className="mb-4 font-medium text-[#d3bb73]">Konfiguracja IMAP (odbieranie)</h4>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                        Host <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={personalAccountData.imap_host}
                        onChange={(e) =>
                          setPersonalAccountData({
                            ...personalAccountData,
                            imap_host: e.target.value,
                          })
                        }
                        placeholder="imap.gmail.com"
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                        Port <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="number"
                        value={personalAccountData.imap_port}
                        onChange={(e) =>
                          setPersonalAccountData({
                            ...personalAccountData,
                            imap_port: parseInt(e.target.value) || 993,
                          })
                        }
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Nazwa użytkownika <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={personalAccountData.imap_username}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          imap_username: e.target.value,
                        })
                      }
                      placeholder="Zazwyczaj adres email"
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Hasło <span className="text-red-400">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showPasswords ? 'text' : 'password'}
                        value={personalAccountData.imap_password}
                        onChange={(e) =>
                          setPersonalAccountData({
                            ...personalAccountData,
                            imap_password: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 pr-10 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswords(!showPasswords)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
                      >
                        {showPasswords ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="imap_ssl"
                      checked={personalAccountData.imap_use_ssl}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          imap_use_ssl: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-[#d3bb73]/20"
                    />
                    <label htmlFor="imap_ssl" className="text-sm text-[#e5e4e2]">
                      Użyj SSL
                    </label>
                  </div>
                </div>
              </div>

              {/* Ustawienia SMTP */}
              <div>
                <h4 className="mb-4 font-medium text-[#d3bb73]">Konfiguracja SMTP (wysyłanie)</h4>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                        Host <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={personalAccountData.smtp_host}
                        onChange={(e) =>
                          setPersonalAccountData({
                            ...personalAccountData,
                            smtp_host: e.target.value,
                          })
                        }
                        placeholder="smtp.gmail.com"
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                        Port <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="number"
                        value={personalAccountData.smtp_port}
                        onChange={(e) =>
                          setPersonalAccountData({
                            ...personalAccountData,
                            smtp_port: parseInt(e.target.value) || 587,
                          })
                        }
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Nazwa użytkownika <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={personalAccountData.smtp_username}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          smtp_username: e.target.value,
                        })
                      }
                      placeholder="Zazwyczaj adres email"
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] placeholder:text-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Hasło <span className="text-red-400">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showPasswords ? 'text' : 'password'}
                        value={personalAccountData.smtp_password}
                        onChange={(e) =>
                          setPersonalAccountData({
                            ...personalAccountData,
                            smtp_password: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 pr-10 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="smtp_tls"
                      checked={personalAccountData.smtp_use_tls}
                      onChange={(e) =>
                        setPersonalAccountData({
                          ...personalAccountData,
                          smtp_use_tls: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-[#d3bb73]/20"
                    />
                    <label htmlFor="smtp_tls" className="text-sm text-[#e5e4e2]">
                      Użyj TLS
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 flex justify-end gap-3 border-t border-[#d3bb73]/20 bg-[#0f1119] p-6">
              <button
                onClick={() => setShowPersonalAccountModal(false)}
                className="rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-sm font-medium text-[#e5e4e2] hover:bg-[#1c1f33]/80"
              >
                Anuluj
              </button>
              <button
                onClick={savePersonalAccount}
                disabled={personalAccountSaving}
                className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {personalAccountSaving ? 'Zapisywanie…' : 'Zapisz'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AccountRow({
  account,
  isAssigned,
  onToggle,
  isAdmin,
  isPersonal,
  isEditing,
  actions,
}: {
  account: EmailAccount;
  isAssigned: boolean;
  onToggle: () => void;
  isAdmin: boolean;
  isPersonal: boolean;
  isEditing: boolean;
  /** Czynności przy koncie osobistym (Edytuj, Odłącz — administrator). */
  actions?: React.ReactNode;
}) {
  const getAccountTypeLabel = (type: string) => {
    switch (type) {
      case 'personal':
        return 'Osobiste';
      case 'shared':
        return 'Wspólne';
      case 'system':
        return 'Systemowe';
      default:
        return type;
    }
  };

  const getAccountTypeColor = (type: string) => {
    switch (type) {
      case 'personal':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'shared':
        return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'system':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      default:
        return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };

  return (
    <div
      className={`rounded-lg border bg-[#0f1119] p-4 transition-all ${
        isAssigned
          ? 'border-[#d3bb73]/40 bg-[#d3bb73]/5'
          : 'border-[#d3bb73]/10 hover:border-[#d3bb73]/20'
      } `}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex items-center gap-2">
            <h5 className="truncate font-medium text-[#e5e4e2]">{account.account_name}</h5>
            <span
              className={`rounded border px-2 py-0.5 text-xs ${getAccountTypeColor(account.account_type)}`}
            >
              {getAccountTypeLabel(account.account_type)}
            </span>
            {isAssigned && !isEditing && (
              <span className="rounded border border-[#d3bb73]/30 bg-[#d3bb73]/20 px-2 py-0.5 text-xs text-[#d3bb73]">
                Przypisane
              </span>
            )}
          </div>
          <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/70">
            <Mail className="h-4 w-4" />
            {account.email_address}
          </p>
          {account.department && (
            <p className="mt-1 text-xs text-[#e5e4e2]/50">Dział: {account.department}</p>
          )}
          {account.description && (
            <p className="mt-1 text-xs text-[#e5e4e2]/50">{account.description}</p>
          )}
        </div>

        {isEditing && isAdmin && !isPersonal && (
          <div className="flex flex-col items-end gap-2">
            <label className="group flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={isAssigned} onChange={onToggle} className="hidden" />
              <div
                className={`relative h-5 w-5 rounded border-2 transition-all ${
                  isAssigned
                    ? 'border-[#d3bb73] bg-[#d3bb73]'
                    : 'border-[#e5e4e2]/30 group-hover:border-[#d3bb73]/50'
                } `}
              >
                {isAssigned && (
                  <CheckSquare
                    className="absolute inset-0.5 h-4 w-4 text-[#1c1f33]"
                    strokeWidth={3}
                  />
                )}
              </div>
              <span className="text-sm text-[#e5e4e2]/70 group-hover:text-[#e5e4e2]">
                {isAssigned ? 'Ma dostęp' : 'Brak dostępu'}
              </span>
            </label>
          </div>
        )}
        {isPersonal && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {actions}
            {!isEditing && (
              <span className="rounded-lg border border-blue-500/20 bg-blue-500/10 px-3 py-1.5 text-xs text-blue-400">
                Właściciel
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
