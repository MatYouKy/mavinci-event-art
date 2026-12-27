'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import TaskDueField from '@/components/crm/tasks/TaskDueField';
import TaskAttachmentDropzone from '@/components/crm/tasks/TaskAttachmentDropzone';
import { ChecklistDraftEditor, useChecklistDraft } from '@/components/crm/tasks/TaskChecklist';
import { taskDueIso, taskDueParts } from '@/lib/CRM/tasks/taskDue';

/*
 * Formularz zadania (nowe / edycja) — wspólny dla tablicy zadań (`/crm/tasks`) i tablic (whiteboard, u565): tytuł, opis,
 * lista do odhaczenia, załączniki (także wklejone obrazy), priorytet, kolumna, termin, przypisani pracownicy.
 * Zapis samego zadania robi wywołujący (`save` — tablica zadań: RTK, whiteboard: API zadań), formularz dokłada
 * listę do odhaczenia i załączniki; po błędzie załączników zadanie zostaje zapisane i można ponowić przesyłanie.
 */

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskBoardColumn = 'todo' | 'in_progress' | 'review' | 'completed';

export type TaskFormValues = {
  title: string;
  description: string;
  priority: TaskPriority;
  board_column: TaskBoardColumn;
  due_date: string;
  /** Godzina terminu (`HH:MM`, czas polski); pusta — cały dzień. */
  due_time: string;
  assigned_employees: string[];
};

/** Termin z formularza → ISO (albo brak). */
export const taskFormDue = (values: TaskFormValues) => (values.due_date ? taskDueIso(values.due_date, values.due_time || null) : null);

export type TaskFormTask = {
  id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  board_column: TaskBoardColumn;
  due_date: string | null;
  task_assignees: { employee_id: string }[];
};

type Employee = { id: string; name: string; surname: string; email: string };

const columns = [
  { id: 'todo', label: 'Do zrobienia' },
  { id: 'in_progress', label: 'W trakcie' },
  { id: 'review', label: 'Sprawdzenie' },
  { id: 'completed', label: 'Zakończone' },
];

function TaskAttachmentPreview({ file }: { file: File }) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith('image/')) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview
    ? <img src={preview} alt={file.name} className="h-12 w-12 shrink-0 rounded object-cover" />
    : <FileText className="h-12 w-12 shrink-0 p-2 text-[#d3bb73]" />;
}

export default function TaskFormModal({
  task, defaultColumn = 'todo', defaultAssignees = [], initialTitle = '', initialDescription = '', employeeId, canSave = true,
  overlayClassName = 'z-50', notify, save, onClose, onSaved,
}: {
  /** Edytowane zadanie; brak — nowe. */
  task: TaskFormTask | null;
  defaultColumn?: TaskBoardColumn;
  /** Osoby wpisane od razu w nowym zadaniu (tablica zadań: zalogowany pracownik; whiteboard: nikt). */
  defaultAssignees?: string[];
  initialTitle?: string;
  initialDescription?: string;
  /** Zalogowany pracownik (autor załączników); brak — formularz czeka. */
  employeeId: string | null;
  canSave?: boolean;
  overlayClassName?: string;
  notify: (message: string, kind: 'success' | 'error' | 'warning') => void;
  /** Zapis zadania (nowe — `editingId` pusty); zwraca identyfikator zadania. */
  save: (values: TaskFormValues, editingId: string | null) => Promise<string>;
  onClose: () => void;
  onSaved?: (taskId: string, created: boolean) => void;
}) {
  const [formData, setFormData] = useState<TaskFormValues>(() => (task ? {
    title: task.title,
    description: task.description || '',
    priority: task.priority,
    board_column: task.board_column,
    due_date: taskDueParts(task.due_date)?.day ?? '',
    due_time: taskDueParts(task.due_date)?.time ?? '',
    assigned_employees: task.task_assignees.map((a) => a.employee_id),
  } : {
    title: initialTitle,
    description: initialDescription,
    priority: 'medium',
    board_column: defaultColumn,
    due_date: '',
    due_time: '',
    assigned_employees: [...defaultAssignees],
  }));
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [dueDateValid, setDueDateValid] = useState(true);
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [filteredEmployees, setFilteredEmployees] = useState<Employee[]>([]);
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
  const [savedTaskId, setSavedTaskId] = useState<string | null>(null);
  const savedTaskIdRef = useRef<string | null>(null);
  // Lista do odhaczenia (u536) — zapis razem z zadaniem, przed załącznikami.
  const checklist = useChecklistDraft(task?.id ?? null, true);

  useEffect(() => {
    supabase.from('employees').select('id, name, surname, email').order('name')
      .then(({ data, error }) => {
        if (error) { console.error('Error fetching employees:', error); return; }
        setEmployees((data || []) as Employee[]);
      });
  }, []);

  const handleCloseModal = () => {
    if (savingRef.current) return;
    onClose();
  };

  /** Pliki z „Dodaj pliki” i przeciągnięte na strefę załączników — bez powtórzeń. */
  const addAttachmentFiles = (selected: File[]) => {
    setAttachmentFiles((previous) => [...previous, ...selected.filter((file) =>
      !previous.some((existing) => existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified),
    )]);
  };

  /** Wklejenie obrazu (np. zrzutu ekranu) w formularzu dodaje go do załączników; zwykły tekst wkleja się jak dotąd. */
  const handleAttachmentPaste = (e: React.ClipboardEvent) => {
    if (saving || savedTaskId) return;
    const pasted = Array.from(e.clipboardData?.files || []);
    if (!pasted.length) return;
    if (!e.clipboardData.getData('text/plain')) e.preventDefault();
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const named = pasted.map((file, index) => (file.name && file.name !== 'image.png'
      ? file
      : new File([file], `obraz-ze-schowka-${stamp}${index ? `-${index + 1}` : ''}.${(file.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png'}`,
        { type: file.type || 'image/png', lastModified: now.getTime() })));
    setAttachmentFiles((previous) => [...previous, ...named.filter((file) =>
      !previous.some((existing) => existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified),
    )]);
  };

  const uploadTaskAttachments = async (taskId: string) => {
    if (!employeeId) throw new Error('Brak zalogowanego pracownika');
    for (const file of attachmentFiles) {
      const extension = file.name.includes('.') ? file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') : '';
      const filePath = `task-attachments/${taskId}/${crypto.randomUUID()}${extension ? `.${extension}` : ''}`;
      const { error: uploadError } = await supabase.storage.from('event-files').upload(filePath, file);
      if (uploadError) throw new Error(`Nie udało się przesłać pliku „${file.name}”.`);
      const { data: { publicUrl } } = supabase.storage.from('event-files').getPublicUrl(filePath);
      const { error } = await supabase.from('task_attachments').insert({
        task_id: taskId,
        file_name: file.name,
        file_url: publicUrl,
        file_type: file.type || 'application/octet-stream',
        file_size: file.size,
        uploaded_by: employeeId,
      });
      if (error) {
        await supabase.storage.from('event-files').remove([filePath]);
        throw new Error(`Nie udało się zapisać załącznika „${file.name}”.`);
      }
      // Remove completed uploads so retrying never duplicates them.
      setAttachmentFiles((previous) => previous.filter((pending) => pending !== file));
    }
  };

  const handleEmployeeSearch = (value: string) => {
    setEmployeeSearch(value);
    if (value.trim()) {
      const filtered = employees.filter(
        (emp) =>
          !formData.assigned_employees.includes(emp.id) &&
          (`${emp.name} ${emp.surname}`.toLowerCase().includes(value.toLowerCase()) ||
            (emp.email || '').toLowerCase().includes(value.toLowerCase())),
      );
      setFilteredEmployees(filtered.slice(0, 5));
    } else {
      setFilteredEmployees([]);
    }
  };

  const handleAddEmployee = (id: string) => {
    setFormData({
      ...formData,
      assigned_employees: [...new Set([...formData.assigned_employees, id])],
    });
    setEmployeeSearch('');
    setFilteredEmployees([]);
  };

  const handleRemoveEmployee = (id: string) => {
    setFormData({
      ...formData,
      assigned_employees: formData.assigned_employees.filter((value) => value !== id),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current || !canSave) return;
    if (!dueDateValid) { notify('Podaj poprawną datę w formacie DD.MM.RRRR.', 'warning'); return; }

    if (!formData.title.trim()) {
      notify('Tytuł zadania jest wymagany', 'warning');
      return;
    }

    if (!employeeId) { notify('Poczekaj na załadowanie danych pracownika.', 'warning'); return; }
    savingRef.current = true;
    setSaving(true);
    let created = false;
    try {
      if (!savedTaskIdRef.current) {
        const id = await save(formData, task?.id ?? null);
        created = !task;
        savedTaskIdRef.current = id;
        setSavedTaskId(id);
      }

      if (savedTaskIdRef.current) await checklist.persist(savedTaskIdRef.current);
      if (savedTaskIdRef.current) await uploadTaskAttachments(savedTaskIdRef.current);
      notify(task ? 'Zadanie zostało zaktualizowane' : 'Zadanie zostało utworzone', 'success');
      savingRef.current = false;
      if (savedTaskIdRef.current) onSaved?.(savedTaskIdRef.current, created || !task);
      onClose();
    } catch (error) {
      console.error('Error saving task:', error);
      notify(savedTaskIdRef.current
        ? `Zadanie zapisane. ${error instanceof Error ? error.message : 'Nie udało się przesłać załączników.'} Ponów przesyłanie pozostałych plików.`
        : 'Błąd podczas zapisywania zadania', 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className={`fixed inset-0 ${overlayClassName} flex items-center justify-center bg-black/50 p-4`}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="border-b border-[#d3bb73]/10 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xl font-light text-[#e5e4e2]">
              {task ? 'Edytuj zadanie' : 'Nowe zadanie'}
            </h3>
            <button
              onClick={handleCloseModal}
              className="text-[#e5e4e2]/60 transition-colors hover:text-[#e5e4e2]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} onPaste={handleAttachmentPaste} className="space-y-4 p-6">
          <fieldset disabled={saving || Boolean(savedTaskId)} className="space-y-4">
          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/60">Tytuł *</label>
            <input
              type="text"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/30 focus:outline-none"
              placeholder="Wprowadź tytuł zadania"
              required
            />
          </div>

          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/60">Opis</label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={4}
              className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/30 focus:outline-none"
              placeholder="Wprowadź opis zadania"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/60">Do odhaczenia</label>
            <ChecklistDraftEditor value={checklist.rows} onChange={checklist.setRows} loaded={checklist.loaded} disabled={saving} />
          </div>

          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/60">Załączniki</label>
            <TaskAttachmentDropzone disabled={saving || Boolean(savedTaskId)} onFiles={addAttachmentFiles} />
            <div className="mt-3 space-y-2">
              {attachmentFiles.map((file, index) => (
                <div key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center gap-3 rounded-lg bg-[#e5e4e2]/5 p-2">
                  <TaskAttachmentPreview file={file} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-[#e5e4e2]" title={file.name}>{file.name}</p>
                    <p className="text-xs text-[#e5e4e2]/60">{(file.size / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} KB</p>
                  </div>
                  <button type="button" disabled={saving || Boolean(savedTaskId)} onClick={() => setAttachmentFiles((previous) => previous.filter((_, i) => i !== index))} aria-label={`Usuń załącznik ${file.name}`} className="rounded p-2 text-red-400 hover:bg-red-500/10 disabled:opacity-50">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-2 block text-sm text-[#e5e4e2]/60">Priorytet</label>
              <select
                value={formData.priority}
                onChange={(e) => setFormData({ ...formData, priority: e.target.value as any })}
                className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/30 focus:outline-none"
              >
                <option value="low">Niski</option>
                <option value="medium">Średni</option>
                <option value="high">Wysoki</option>
                <option value="urgent">Pilne</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm text-[#e5e4e2]/60">Kolumna</label>
              <select
                value={formData.board_column}
                onChange={(e) =>
                  setFormData({ ...formData, board_column: e.target.value as TaskBoardColumn })
                }
                className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/30 focus:outline-none"
              >
                {columns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <TaskDueField
              day={formData.due_date}
              time={formData.due_time}
              onChange={(due_date, due_time) => setFormData((previous) => ({ ...previous, due_date, due_time }))}
              onValidityChange={setDueDateValid}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/60">
              Przypisani pracownicy
            </label>

            {formData.assigned_employees.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {formData.assigned_employees.map((empId) => {
                  const employee = employees.find((e) => e.id === empId);
                  if (!employee) return null;
                  return (
                    <div
                      key={empId}
                      className="flex items-center gap-2 rounded-full bg-[#d3bb73]/20 px-3 py-1 text-sm text-[#d3bb73]"
                    >
                      <span>
                        {employee.name} {employee.surname}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveEmployee(empId)}
                        className="transition-colors hover:text-[#d3bb73]/70"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="relative">
              <input
                type="text"
                value={employeeSearch}
                onChange={(e) => handleEmployeeSearch(e.target.value)}
                placeholder="Wpisz imię, nazwisko lub email..."
                className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/30 focus:outline-none"
              />

              {filteredEmployees.length > 0 && (
                <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] shadow-lg">
                  {filteredEmployees.map((employee) => (
                    <button
                      key={employee.id}
                      type="button"
                      onClick={() => handleAddEmployee(employee.id)}
                      className="flex w-full items-center justify-between px-4 py-2 text-left text-sm text-[#e5e4e2] transition-colors hover:bg-[#d3bb73]/10"
                    >
                      <span>
                        {employee.name} {employee.surname}
                      </span>
                      <span className="text-xs text-[#e5e4e2]/60">{employee.email}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          </fieldset>
          {savedTaskId && !saving && <p role="status" className="text-sm text-amber-300">Zadanie jest zapisane. Pozostałe pliki oczekują na ponowne przesłanie.</p>}
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={handleCloseModal}
              className="flex-1 rounded-lg bg-[#e5e4e2]/10 px-4 py-2 text-[#e5e4e2] transition-colors hover:bg-[#e5e4e2]/20"
            >
              {savedTaskId ? 'Zamknij' : 'Anuluj'}
            </button>
            <button
              type="submit"
              disabled={saving || !dueDateValid}
              className="flex-1 rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:opacity-50"
            >
              {saving ? 'Zapisywanie…' : savedTaskId ? 'Ponów przesyłanie' : task ? 'Zapisz' : 'Utwórz'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
