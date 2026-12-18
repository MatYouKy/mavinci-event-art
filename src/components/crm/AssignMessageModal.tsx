'use client';

import { useState, useEffect } from 'react';
import { X, User, Check } from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { supabase } from '@/lib/supabase/browser';
import { AvatarPhoto, type AvatarMetadataLike } from '@/components/team/FramedPhoto';

interface Employee {
  id: string;
  name: string;
  surname: string;
  email: string;
  avatar_url: string | null;
  /** Kadr awatara (u515). */
  avatar_metadata?: AvatarMetadataLike;
}

interface AssignMessageModalProps {
  messageId: string;
  messageType: 'contact_form' | 'received';
  currentAssignee?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export default function AssignMessageModal({
  messageId,
  messageType,
  currentAssignee,
  onClose,
  onSuccess,
}: AssignMessageModalProps) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<string | null>(currentAssignee || null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const { showSnackbar } = useSnackbar();
  const { employee: currentEmployee } = useCurrentEmployee();

  useEffect(() => {
    fetchEmployees();
  }, []);

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('employees')
        .select('id, name, surname, email, avatar_url, avatar_metadata, permissions, role')
        .eq('is_active', true)
        .order('name');

      if (error) throw error;

      const filteredEmployees = (data || []).filter((emp) => {
        return (
          emp.role === 'admin' ||
          (emp.permissions &&
            (emp.permissions.includes('messages_view') ||
              emp.permissions.includes('messages_manage') ||
              emp.permissions.includes('messages_assign')))
        );
      });

      setEmployees(filteredEmployees);
    } catch (err) {
      console.error('Error fetching employees:', err);
      showSnackbar('Błąd podczas ładowania pracowników', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAssign = async () => {
    if (!selectedEmployee) {
      showSnackbar('Wybierz pracownika', 'warning');
      return;
    }

    setSaving(true);
    try {
      const tableName = messageType === 'contact_form' ? 'contact_messages' : 'received_emails';

      let request = supabase
        .from(tableName)
        .update({
          assigned_to: selectedEmployee,
          assigned_at: new Date().toISOString(),
          assigned_by: currentEmployee?.id || null,
        })
        .eq('id', messageId);
      request = currentAssignee ? request.eq('assigned_to', currentAssignee) : request.is('assigned_to', null);
      const { data, error } = await request.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Przypisanie już się zmieniło. Odśwież wiadomość.');

      showSnackbar('Wiadomość została przypisana', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      console.error('Error assigning message:', err);
      showSnackbar((err as { message?: string })?.message || 'Błąd przypisywania wiadomości', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUnassign = async () => {
    setSaving(true);
    try {
      const tableName = messageType === 'contact_form' ? 'contact_messages' : 'received_emails';

      let request = supabase
        .from(tableName)
        .update({
          assigned_to: null,
          assigned_at: null,
          assigned_by: null,
        })
        .eq('id', messageId);
      request = currentAssignee ? request.eq('assigned_to', currentAssignee) : request.is('assigned_to', null);
      const { data, error } = await request.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Przypisanie już się zmieniło. Odśwież wiadomość.');

      showSnackbar('Przypisanie zostało usunięte', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      console.error('Error unassigning message:', err);
      showSnackbar((err as { message?: string })?.message || 'Błąd usuwania przypisania', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] shadow-2xl">
        <div className="border-b border-[#d3bb73]/10 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-[#e5e4e2]">Przypisz wiadomość</h2>
            <button
              onClick={onClose}
              className="text-[#e5e4e2]/60 transition-colors hover:text-[#e5e4e2]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="py-8 text-center text-[#e5e4e2]/60">Ładowanie...</div>
          ) : (
            <div className="max-h-96 space-y-2 overflow-y-auto">
              {employees.map((employee) => (
                <button
                  key={employee.id}
                  onClick={() => setSelectedEmployee(employee.id)}
                  className={`flex w-full items-center gap-3 rounded-lg border p-3 transition-all ${
                    selectedEmployee === employee.id
                      ? 'border-[#d3bb73] bg-[#d3bb73]/10'
                      : 'border-[#d3bb73]/20 hover:border-[#d3bb73]/40 hover:bg-[#0f1119]'
                  }`}
                >
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#d3bb73]/20">
                    {employee.avatar_url ? (
                      <AvatarPhoto src={employee.avatar_url} metadata={employee.avatar_metadata} size={40} alt={employee.name} />
                    ) : (
                      <User className="h-5 w-5 text-[#d3bb73]" />
                    )}
                  </div>
                  <div className="flex-1 text-left">
                    <div className="font-medium text-[#e5e4e2]">
                      {employee.nickname || employee.name}
                    </div>
                    <div className="text-sm text-[#e5e4e2]/60">{employee.email}</div>
                  </div>
                  {selectedEmployee === employee.id && <Check className="h-5 w-5 text-[#d3bb73]" />}
                </button>
              ))}
            </div>
          )}
          {messageType === 'received' && (
            <p className="mt-3 text-xs text-[#e5e4e2]/50">Kolejne wiadomości w tym wątku trafią do wybranej osoby.</p>
          )}
        </div>

        <div className="flex gap-3 border-t border-[#d3bb73]/10 p-6">
          {currentAssignee && (
            <button
              onClick={handleUnassign}
              disabled={saving}
              className="flex-1 rounded-lg bg-red-500/20 px-4 py-2 text-red-400 transition-colors hover:bg-red-500/30 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Usuń przypisanie
            </button>
          )}
          <button
            onClick={handleAssign}
            disabled={!selectedEmployee || saving}
            className="flex-1 rounded-lg bg-[#d3bb73] px-4 py-2 font-medium text-[#1c1f33] transition-colors hover:bg-[#c5ad65] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Przypisywanie...' : 'Przypisz'}
          </button>
        </div>
      </div>
    </div>
  );
}
