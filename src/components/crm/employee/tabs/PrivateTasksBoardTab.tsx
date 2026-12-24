'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import TaskSearchInput, { useTaskSearch } from '@/components/crm/TaskSearchInput';
import {
  Plus,
  X,
  Trash2,
  CreditCard as Edit,
  GripVertical,
  Calendar,
  Play,
  Clock,
  FileText,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { shouldAutomateTaskTimer } from '@/lib/CRM/tasks/taskTimerPreference';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useMobile } from '@/hooks/useMobile';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import TaskAssigneeAvatars, { Assignee } from '@/components/crm/TaskAssigneeAvatars';
import TaskDueField from '@/components/crm/tasks/TaskDueField';
import TaskAttachmentDropzone from '@/components/crm/tasks/TaskAttachmentDropzone';
import { ChecklistDraftEditor, useChecklistDraft } from '@/components/crm/tasks/TaskChecklist';
import { taskDueIso, taskDueLabel, taskDueParts } from '@/lib/CRM/tasks/taskDue';

/** Miniatura wybranego załącznika (zdjęcie) albo ikona pliku — jak w formularzu „Zadania firmowe”. */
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

/** Obraz wklejony ze schowka (np. zrzut ekranu) dostaje czytelną, niepowtarzalną nazwę. */
function namePastedFile(file: File, index: number): File {
  if (file.name && file.name !== 'image.png') return file;
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const extension = (file.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
  return new File([file], `obraz-ze-schowka-${stamp}${index ? `-${index + 1}` : ''}.${extension}`, { type: file.type || 'image/png', lastModified: now.getTime() });
}

interface Task {
  owner_id: string;
  id: string;
  title: string;
  description: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'review' | 'completed' | 'cancelled';
  board_column: string;
  order_index: number;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  is_private: boolean;
  currently_working_by?: string | null;
  currently_working_employee?: {
    name: string;
    surname: string;
    avatar_url: string | null;
    avatar_metadata?: any;
  } | null;
  task_assignees?: {
    employee_id: string;
    employees: { name: string; surname: string; avatar_url: string | null; avatar_metadata?: any };
  }[];
}

interface PrivateTasksBoardProps {
  employeeId: string;
  isOwnProfile: boolean;
  tasksState: Task[];
}

export default function PrivateTasksBoardTab({
  employeeId,
  isOwnProfile,
  tasksState,
}: PrivateTasksBoardProps) {
  const router = useRouter();
  const { currentEmployee, isAdmin } = useCurrentEmployee();
  const [tasks, setTasks] = useState<Task[]>(tasksState);
  const { searchQuery, setSearchQuery, filteredTasks } = useTaskSearch(tasks);
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // Keep one ID for the lifetime of the form, including retries after a lost response.
  const newTaskIdRef = useRef<string | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  // Lista do odhaczenia (u536) — zapis razem z zadaniem, przed załącznikami.
  const checklist = useChecklistDraft(editingTask?.id ?? null, showModal);
  const [draggedTask, setDraggedTask] = useState<Task | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const autoScrollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [taskToStart, setTaskToStart] = useState<Task | null>(null);
  const [activeTimer, setActiveTimer] = useState<any>(null);
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);

  const isMobile = useMobile(1024);
  const [activeColumnIndex, setActiveColumnIndex] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    priority: 'medium' as 'low' | 'medium' | 'high' | 'urgent',
    board_column: 'todo',
    due_date: '',
    /** Godzina terminu (`HH:MM`, czas polski); pusta — cały dzień. */
    due_time: '',
  });
  const [dueValid, setDueValid] = useState(true);

  const columns = [
    { id: 'todo', label: 'Do zrobienia', color: 'border-yellow-500/30' },
    { id: 'in_progress', label: 'W trakcie', color: 'border-blue-500/30' },
    { id: 'review', label: 'Do sprawdzenia', color: 'border-purple-500/30' },
    { id: 'completed', label: 'Ukończone', color: 'border-green-500/30' },
  ];

  const priorityColors = {
    low: 'bg-gray-500/20 text-gray-400 border border-gray-500/30',
    medium: 'bg-blue-500/20 text-blue-400 border border-blue-500/30',
    high: 'bg-orange-500/20 text-orange-400 border border-orange-500/30',
    urgent: 'bg-red-500/20 text-red-400 border border-red-500/30',
  };

  const priorityLabels = {
    low: 'Niski',
    medium: 'Średni',
    high: 'Wysoki',
    urgent: 'Pilne',
  };

  useEffect(() => {
    // ✅ pokaż SSR tasks od razu, a fetch zrób w tle
    if (tasksState?.length) {
      setTasks(tasksState);
    }

    fetchTasks(); // odświeżenie w tle
    checkActiveTimer();

    const tasksChannel = supabase
      .channel(`private_tasks_${employeeId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tasks' },
        async (payload) => {
          const updatedTask = payload.new as Task;

          const { data: assignees } = await supabase
            .from('task_assignees')
            .select('employee_id')
            .eq('task_id', updatedTask.id);

          const assigneesWithEmployees = await Promise.all(
            (assignees || []).map(async (assignee) => {
              const { data: employee } = await supabase
                .from('employees')
                .select('name, surname, avatar_url, avatar_metadata')
                .eq('id', assignee.employee_id)
                .maybeSingle();

              return {
                employee_id: assignee.employee_id,
                employees: employee || {
                  name: '',
                  surname: '',
                  avatar_url: null,
                  avatar_metadata: null,
                },
              };
            }),
          );

          let currently_working_employee = null;
          if (updatedTask.currently_working_by) {
            const { data: workingEmployee } = await supabase
              .from('employees')
              .select('name, surname, avatar_url, avatar_metadata')
              .eq('id', updatedTask.currently_working_by)
              .maybeSingle();

            currently_working_employee = workingEmployee;
          }

          setTasks((prevTasks) => {
            const taskExists = prevTasks.some((t) => t.id === updatedTask.id);

            if (taskExists) {
              return prevTasks.map((task) =>
                task.id === updatedTask.id
                  ? {
                      ...task,
                      ...updatedTask,
                      task_assignees: assigneesWithEmployees,
                      currently_working_employee,
                    }
                  : task,
              );
            }

            return prevTasks;
          });
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'tasks' },
        async (payload) => {
          const newTask = payload.new as Task;

          const { data: assignees } = await supabase
            .from('task_assignees')
            .select('employee_id')
            .eq('task_id', newTask.id);

          const assigneesWithEmployees = await Promise.all(
            (assignees || []).map(async (assignee) => {
              const { data: employee } = await supabase
                .from('employees')
                .select('name, surname, avatar_url, avatar_metadata')
                .eq('id', assignee.employee_id)
                .maybeSingle();

              return {
                employee_id: assignee.employee_id,
                employees: employee || {
                  name: '',
                  surname: '',
                  avatar_url: null,
                  avatar_metadata: null,
                },
              };
            }),
          );

          let currently_working_employee = null;
          if (newTask.currently_working_by) {
            const { data: workingEmployee } = await supabase
              .from('employees')
              .select('name, surname, avatar_url, avatar_metadata')
              .eq('id', newTask.currently_working_by)
              .maybeSingle();

            currently_working_employee = workingEmployee;
          }

          const isRelevant =
            !(newTask as Task & { is_inquiry?: boolean | null }).is_inquiry && (
              (newTask.is_private && newTask.owner_id === employeeId) ||
              // Przypisane — także prywatne zadanie innej osoby, która dodała tego pracownika (jak na pulpicie).
              assignees?.some((a) => a.employee_id === employeeId));

          if (isRelevant) {
            setTasks((prevTasks) => [
              ...prevTasks.filter((task) => task.id !== newTask.id),
              {
                ...newTask,
                task_assignees: assigneesWithEmployees,
                currently_working_employee,
              },
            ]);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'tasks' },
        (payload) => {
          const deletedTaskId = payload.old.id;
          setTasks((prevTasks) => prevTasks.filter((t) => t.id !== deletedTaskId));
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'task_assignees' },
        async (payload) => {
          const newAssignee = payload.new as any;
          // An assignment can arrive after the task INSERT event. Load it for its new owner.
          if (newAssignee.employee_id === employeeId) { void fetchTasks(); return; }

          const { data: employee } = await supabase
            .from('employees')
            .select('name, surname, avatar_url, avatar_metadata')
            .eq('id', newAssignee.employee_id)
            .maybeSingle();

          if (employee) {
            setTasks((prevTasks) =>
              prevTasks.map((task) =>
                task.id === newAssignee.task_id
                  ? {
                      ...task,
                      task_assignees: [
                        ...(task.task_assignees || []).filter((item) => item.employee_id !== newAssignee.employee_id),
                        { employee_id: newAssignee.employee_id, employees: employee },
                      ],
                    }
                  : task,
              ),
            );
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'task_assignees' },
        (payload) => {
          const deletedAssignee = payload.old as any;
          if (!deletedAssignee.employee_id || deletedAssignee.employee_id === employeeId) { void fetchTasks(); return; }

          setTasks((prevTasks) =>
            prevTasks.map((task) =>
              task.id === deletedAssignee.task_id
                ? {
                    ...task,
                    task_assignees: (task.task_assignees || []).filter(
                      (a) => a.employee_id !== deletedAssignee.employee_id,
                    ),
                  }
                : task,
            ),
          );
        },
      )
      .subscribe((status) => { if (status === 'SUBSCRIBED') void fetchTasks(); });

    const refreshOnFocus = () => { void fetchTasks(); };
    window.addEventListener('focus', refreshOnFocus);
    return () => {
      window.removeEventListener('focus', refreshOnFocus);
      supabase.removeChannel(tasksChannel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);

  const fetchTasks = async () => {
    try {
      // ✅ NIE blokuj UI jeśli masz już SSR tasks
      setLoading(tasks.length === 0);

      const { data: privateTasks, error: privateError } = await supabase
        .from('tasks')
        .select('*')
        .eq('is_private', true)
        .eq('owner_id', employeeId);

      if (privateError) throw privateError;

      const { data: assignedTasks, error: assignedError } = await supabase
        .from('tasks')
        .select(
          `
          *,
          task_assignees!inner(employee_id)
        `,
        )
        .eq('task_assignees.employee_id', employeeId)
        // Wszystkie zadania, do których pracownik jest przypisany — także prywatne zadanie innej osoby, która go dodała
        // (pulpit „Moje zadania do wykonania” pokazuje je tak samo; RLS: przypisany widzi i zmienia zadanie).
        // Zapytania są w lejku sprzedaży, nie na tablicy zadań (także te z dawnym przypisaniem).
        .eq('is_inquiry', false);

      if (assignedError) throw assignedError;

      // Własne prywatne zadanie z przypisaniem tego samego pracownika przychodzi z obu zapytań — raz na tablicy.
      const uniqueTasks = new Map<string, Task>();
      for (const task of [...(privateTasks || []), ...(assignedTasks || [])] as Task[]) uniqueTasks.set(task.id, task);
      const allTasksBase = Array.from(uniqueTasks.values());

      const tasksWithAssignees = await Promise.all(
        allTasksBase.map(async (task) => {
          const { data: assignees } = await supabase
            .from('task_assignees')
            .select('employee_id')
            .eq('task_id', task.id);

          const assigneesWithEmployees = await Promise.all(
            (assignees || []).map(async (assignee) => {
              const { data: employee } = await supabase
                .from('employees')
                .select('name, surname, avatar_url, avatar_metadata')
                .eq('id', assignee.employee_id)
                .maybeSingle();

              return {
                employee_id: assignee.employee_id,
                employees: employee || {
                  name: '',
                  surname: '',
                  avatar_url: null,
                  avatar_metadata: null,
                },
              };
            }),
          );

          let currently_working_employee = null;
          if ((task as any).currently_working_by) {
            const { data: workingEmployee } = await supabase
              .from('employees')
              .select('name, surname, avatar_url, avatar_metadata')
              .eq('id', (task as any).currently_working_by)
              .maybeSingle();

            currently_working_employee = workingEmployee;
          }

          return {
            ...task,
            task_assignees: assigneesWithEmployees,
            currently_working_employee,
          };
        }),
      );

      const priorityOrder = { urgent: 4, high: 3, medium: 2, low: 1 };

      const sortedTasks = tasksWithAssignees.sort((a, b) => {
        const priorityDiff = priorityOrder[b.priority] - priorityOrder[a.priority];
        if (priorityDiff !== 0) return priorityDiff;

        if (a.due_date && b.due_date) {
          return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
        }
        if (a.due_date) return -1;
        if (b.due_date) return 1;

        return a.order_index - b.order_index;
      });

      setTasks(sortedTasks);
    } catch (error) {
      console.error('Error fetching assigned tasks:', error);
      showSnackbar('Błąd podczas ładowania zadań', 'error');
    } finally {
      setLoading(false);
    }
  };

  const checkActiveTimer = async () => {
    try {
      const { data, error } = await supabase
        .from('time_entries')
        .select('*, tasks(title)')
        .eq('employee_id', employeeId)
        .is('end_time', null)
        .maybeSingle();

      if (error) throw error;
      setActiveTimer(data);
    } catch (error) {
      console.error('Error checking active timer:', error);
    }
  };

  const handleStartTimer = async (task: Task) => {
    if (activeTimer) {
      setTaskToStart(task);
      setShowTimerModal(true);
    } else {
      await startTimer(task);
    }
  };

  const startTimer = async (task: Task) => {
    try {
      const { error } = await supabase.from('time_entries').insert({
        employee_id: employeeId,
        task_id: task.id,
        event_id: null,
        title: null,
        description: null,
        start_time: new Date().toISOString(),
        end_time: null,
        is_billable: false,
        tags: [],
      });

      if (error) throw error;
      showSnackbar(`Timer rozpoczęty dla: ${task.title}`, 'success');
      checkActiveTimer();
    } catch (error) {
      console.error('Error starting timer:', error);
      showSnackbar('Błąd podczas uruchamiania timera', 'error');
    }
  };

  const stopCurrentTimerAndStartNew = async () => {
    if (!activeTimer || !taskToStart) return;

    try {
      const { error: stopError } = await supabase
        .from('time_entries')
        .update({ end_time: new Date().toISOString() })
        .eq('id', activeTimer.id);

      if (stopError) throw stopError;

      await startTimer(taskToStart);
      setShowTimerModal(false);
      setTaskToStart(null);
    } catch (error) {
      console.error('Error switching timers:', error);
      showSnackbar('Błąd podczas przełączania timerów', 'error');
    }
  };

  const handleAutoScroll = (e: React.DragEvent) => {
    if (!scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const rect = container.getBoundingClientRect();
    const threshold = 100;
    const scrollSpeed = 10;
    const mouseX = e.clientX;

    if (autoScrollIntervalRef.current) {
      clearInterval(autoScrollIntervalRef.current);
      autoScrollIntervalRef.current = null;
    }

    if (mouseX < rect.left + threshold) {
      autoScrollIntervalRef.current = setInterval(() => {
        container.scrollLeft -= scrollSpeed;
      }, 16);
    } else if (mouseX > rect.right - threshold) {
      autoScrollIntervalRef.current = setInterval(() => {
        container.scrollLeft += scrollSpeed;
      }, 16);
    }
  };

  const stopAutoScroll = () => {
    if (autoScrollIntervalRef.current) {
      clearInterval(autoScrollIntervalRef.current);
      autoScrollIntervalRef.current = null;
    }
  };

  const handleDragStart = (task: Task) => {
    setDraggedTask(task);
  };

  const handleDragOver = (e: React.DragEvent, columnId: string) => {
    e.preventDefault();
    setDragOverColumn(columnId);
    handleAutoScroll(e);
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = async (columnId: string) => {
    if (!draggedTask || draggedTask.board_column === columnId) {
      setDraggedTask(null);
      setDragOverColumn(null);
      stopAutoScroll();
      return;
    }

    const oldColumn = draggedTask.board_column;
    const taskId = draggedTask.id;

    let automateTimer = true;
    if (columnId === 'in_progress' || oldColumn === 'in_progress') {
      try {
        automateTimer = await shouldAutomateTaskTimer(currentEmployee?.id, isAdmin);
      } catch (error) {
        console.error('Error reading task timer preference:', error);
        setDraggedTask(null);
        setDragOverColumn(null);
        stopAutoScroll();
        showSnackbar('Nie udało się wczytać ustawień czasu pracy. Spróbuj ponownie.', 'error');
        return;
      }
    }

    if (automateTimer && columnId === 'in_progress' && oldColumn !== 'in_progress') {
      if (activeTimer && activeTimer.task_id !== taskId) {
        setDraggedTask(null);
        setDragOverColumn(null);
        stopAutoScroll();
        showSnackbar(
          'Zakończ poprzednie zadanie aby rozpocząć kolejne lub przenieś je do zrobienia',
          'warning',
        );
        return;
      }

      if (!activeTimer) {
        setTasks((prevTasks) =>
          prevTasks.map((task) =>
            task.id === taskId ? { ...task, board_column: columnId } : task,
          ),
        );
        setDraggedTask(null);
        setDragOverColumn(null);
        stopAutoScroll();

        try {
          const { error } = await supabase
            .from('tasks')
            .update({
              board_column: columnId,
              currently_working_by: employeeId,
            })
            .eq('id', taskId);

          if (error) throw error;

          await startTimer(draggedTask);
        } catch (error) {
          console.error('Error moving task:', error);
          showSnackbar('Błąd podczas przenoszenia zadania', 'error');

          setTasks((prevTasks) =>
            prevTasks.map((task) =>
              task.id === taskId ? { ...task, board_column: oldColumn } : task,
            ),
          );
        }
        return;
      }
    }

    if (automateTimer && (columnId === 'review' || columnId === 'completed') && oldColumn === 'in_progress') {
      if (activeTimer && activeTimer.task_id === taskId) {
        const shouldStopTimer = await showConfirm(
          'Zatrzymać czas pracy?',
          'Zadanie jest przenoszone do kolejnego etapu. Czy chcesz zatrzymać licznik czasu?',
        );

        if (shouldStopTimer) {
          try {
            await supabase
              .from('time_entries')
              .update({ end_time: new Date().toISOString() })
              .eq('id', activeTimer.id);

            await checkActiveTimer();
          } catch (error) {
            console.error('Error stopping timer:', error);
          }
        }
      }
    }

    setTasks((prevTasks) =>
      prevTasks.map((task) => (task.id === taskId ? { ...task, board_column: columnId } : task)),
    );
    setDraggedTask(null);
    setDragOverColumn(null);
    stopAutoScroll();

    try {
      const updateData: any = { board_column: columnId };

      if (columnId !== 'in_progress') {
        updateData.currently_working_by = null;
      }

      const { error } = await supabase.from('tasks').update(updateData).eq('id', taskId);

      if (error) throw error;
    } catch (error) {
      console.error('Error moving task:', error);
      showSnackbar('Błąd podczas przenoszenia zadania', 'error');

      setTasks((prevTasks) =>
        prevTasks.map((task) => (task.id === taskId ? { ...task, board_column: oldColumn } : task)),
      );
    }
  };

  const handleOpenModal = (task?: Task, defaultColumn?: string) => {
    if (savingRef.current || !isOwnProfile) return;
    newTaskIdRef.current = task ? null : crypto.randomUUID();
    if (task) {
      setEditingTask(task);
      setFormData({
        title: task.title,
        description: task.description || '',
        priority: task.priority,
        board_column: task.board_column,
        due_date: taskDueParts(task.due_date)?.day ?? '',
        due_time: taskDueParts(task.due_date)?.time ?? '',
      });
    } else {
      setEditingTask(null);
      setFormData({
        title: '',
        description: '',
        priority: 'medium',
        board_column: defaultColumn || 'todo',
        due_date: '',
        due_time: '',
      });
    }
    setDueValid(true);
    setAttachmentFiles([]);
    setShowModal(true);
  };

  const handleCloseModal = () => {
    if (savingRef.current) return;
    newTaskIdRef.current = null;
    setShowModal(false);
    setEditingTask(null);
    setAttachmentFiles([]);
  };

  const addAttachmentFiles = (selected: File[]) => {
    setAttachmentFiles((previous) => [...previous, ...selected.filter((file) =>
      !previous.some((existing) => existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified),
    )]);
  };

  /** Wklejenie obrazu (np. zrzutu ekranu) w formularzu dodaje go do załączników; zwykły tekst wkleja się jak dotąd. */
  const handleAttachmentPaste = (e: React.ClipboardEvent) => {
    if (saving) return;
    const pasted = Array.from(e.clipboardData?.files || []);
    if (!pasted.length) return;
    if (!e.clipboardData.getData('text/plain')) e.preventDefault();
    addAttachmentFiles(pasted.map(namePastedFile));
  };

  const uploadTaskAttachments = async (taskId: string) => {
    const uploader = currentEmployee?.id || employeeId;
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
        uploaded_by: uploader,
      });
      if (error) {
        await supabase.storage.from('event-files').remove([filePath]);
        throw new Error(`Nie udało się zapisać załącznika „${file.name}”.`);
      }
      // Wysłane pliki znikają z listy — ponowny zapis prześle tylko pozostałe.
      setAttachmentFiles((previous) => previous.filter((pending) => pending !== file));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current || !isOwnProfile) return;

    if (!formData.title.trim()) {
      showSnackbar('Tytuł zadania jest wymagany', 'warning');
      return;
    }
    if (!dueValid) {
      showSnackbar('Podaj poprawną datę w formacie DD.MM.RRRR.', 'warning');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let taskSaved = false;
    let uploading = false;
    try {
      let savedId: string;
      if (editingTask) {
        const { error } = await supabase
          .from('tasks')
          .update({
            title: formData.title.trim(),
            description: formData.description || null,
            priority: formData.priority,
            board_column: formData.board_column,
            due_date: formData.due_date ? taskDueIso(formData.due_date, formData.due_time || null) : null,
          })
          .eq('id', editingTask.id);

        if (error) throw error;
        savedId = editingTask.id;
      } else {
        const taskId = newTaskIdRef.current ?? crypto.randomUUID();
        newTaskIdRef.current = taskId;
        const { error: saveError } = await supabase
          .from('tasks')
          .upsert({
            id: taskId,
            title: formData.title.trim(),
            description: formData.description || null,
            priority: formData.priority,
            board_column: formData.board_column,
            due_date: formData.due_date ? taskDueIso(formData.due_date, formData.due_time || null) : null,
            status: formData.board_column === 'review' ? 'in_progress' : formData.board_column,
            is_private: true,
            owner_id: employeeId,
            created_by: employeeId,
          }, { onConflict: 'id' });

        if (saveError) throw saveError;
        taskSaved = true;

        // auto_assign_task_creator may have already inserted this assignment.
        const { error: assignError } = await supabase.from('task_assignees').upsert({
          task_id: taskId,
          employee_id: employeeId,
          assigned_by: currentEmployee?.id || employeeId,
        }, { onConflict: 'task_id,employee_id', ignoreDuplicates: true });

        if (assignError) throw assignError;
        savedId = taskId;
      }

      await checklist.persist(savedId);
      uploading = true;
      await uploadTaskAttachments(savedId);
      showSnackbar(editingTask ? 'Zadanie zostało zaktualizowane' : 'Zadanie zostało utworzone', 'success');
      savingRef.current = false;
      handleCloseModal();
      void fetchTasks();
    } catch (error) {
      console.error('Error saving private task:', error);
      showSnackbar(
        uploading
          ? `Zadanie jest zapisane. ${error instanceof Error ? error.message : 'Nie udało się przesłać załączników.'} Ponów zapis, aby przesłać pozostałe pliki — nie powstanie drugie zadanie.`
          : taskSaved
            ? 'Zadanie jest zapisane, ale nie udało się dokończyć przypisania. Ponów zapis — nie powstanie drugie zadanie.'
            : 'Nie udało się potwierdzić zapisu zadania. Możesz ponowić zapis bez tworzenia duplikatu.',
        'error',
      );
      if (uploading) void fetchTasks();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    const confirmed = await showConfirm(
      'Czy na pewno chcesz usunąć to zadanie? Usunięte zostaną również wszystkie powiązane wpisy czasu pracy. Ta operacja jest nieodwracalna.',
      'Usuń zadanie',
    );

    if (!confirmed) return;

    try {
      // RLS nie zgłasza błędu, gdy wiersza nie wolno usunąć — po prostu go nie usuwa (np. prywatne zadanie innej osoby,
      // do którego pracownik jest tylko przypisany). Bez usuniętego wiersza — komunikat zamiast fałszywego sukcesu.
      const { data: deleted, error } = await supabase.from('tasks').delete().eq('id', taskId).select('id');

      if (error) throw error;
      if (!deleted?.length) {
        showSnackbar('Nie możesz usunąć tego zadania — usuwa je autor albo osoba zarządzająca zadaniami.', 'warning');
        return;
      }

      showSnackbar('Zadanie zostało usunięte', 'success');
    } catch (error: any) {
      console.error('Error deleting task:', error);
      showSnackbar(error.message || 'Błąd podczas usuwania zadania', 'error');
    }
  };

  const getTasksByColumn = (columnId: string) => {
    return filteredTasks.filter((task) => task.board_column === columnId);
  };

  const minSwipeDistance = 50;

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;

    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe && activeColumnIndex < columns.length - 1) {
      setActiveColumnIndex((prev) => prev + 1);
    }

    if (isRightSwipe && activeColumnIndex > 0) {
      setActiveColumnIndex((prev) => prev - 1);
    }
  };

  // ✅ loader tylko jeśli nie mamy nic do pokazania
  if (loading && tasks.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="text-[#e5e4e2]/60">Ładowanie zadań...</div>
      </div>
    );
  }

  if (!isOwnProfile) {
    return (
      <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
        <p className="text-center text-[#e5e4e2]/60">
          Tablica prywatnych zadań jest widoczna tylko dla właściciela.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col ">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-2">
        <h3 className="text-lg font-light text-[#e5e4e2]">Moja tablica zadań</h3>

        {isMobile && (
          <div className="order-3 flex w-full items-center gap-2 lg:order-none lg:w-auto">
            <select
              value={columns[activeColumnIndex].id}
              onChange={(e) => {
                const index = columns.findIndex((col) => col.id === e.target.value);
                if (index !== -1) setActiveColumnIndex(index);
              }}
              className="flex-1 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
            >
              {columns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.label} ({getTasksByColumn(col.id).length})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex items-center gap-3">
          {/* opcjonalnie mały wskaźnik odświeżania, ale nie blokuje UI */}
          {loading && tasks.length > 0 && (
            <span className="text-xs text-[#e5e4e2]/40">Odświeżanie…</span>
          )}

          <button
            onClick={() => handleOpenModal()}
            className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
          >
            <Plus className="h-4 w-4" />
            Nowe zadanie
          </button>
        </div>
      </div>

      <TaskSearchInput value={searchQuery} onChange={setSearchQuery} resultCount={filteredTasks.length} totalCount={tasks.length} />
      <div
        ref={scrollContainerRef}
        className="w-full flex-1 overflow-x-auto pb-4"
        onTouchStart={isMobile ? handleTouchStart : undefined}
        onTouchMove={isMobile ? handleTouchMove : undefined}
        onTouchEnd={isMobile ? handleTouchEnd : undefined}
      >
        <div
          className={`flex gap-4 px-2 transition-transform duration-300 ${isMobile ? 'transform' : ''}`}
          style={{
            minWidth: 'min-content',
            transform: isMobile ? `translateX(-${activeColumnIndex * 100}%)` : undefined,
          }}
        >
          {(isMobile ? [columns[activeColumnIndex]] : columns).map((column) => (
            <div
              key={column.id}
              onDragOver={(e) => handleDragOver(e, column.id)}
              onDragLeave={handleDragLeave}
              onDrop={() => handleDrop(column.id)}
              className={`flex flex-shrink-0 flex-col rounded-xl border-2 bg-[#1c1f33] p-4 transition-all ${
                dragOverColumn === column.id ? 'border-[#d3bb73] bg-[#d3bb73]/5' : column.color
              }`}
              style={{
                width: isMobile ? '100%' : '320px',
                minHeight: '500px',
                maxHeight: 'calc(100vh - 350px)',
              }}
            >
              <div className="mb-4 flex flex-shrink-0 items-center justify-between">
                <h3 className="font-medium text-[#e5e4e2]">{column.label}</h3>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-[#e5e4e2]/60">
                    {getTasksByColumn(column.id).length}
                  </span>
                  <button
                    onClick={() => handleOpenModal(undefined, column.id)}
                    className="rounded p-1 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10"
                    title="Dodaj zadanie"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="-mr-2 flex-1 space-y-3 overflow-y-auto pr-2">
                {getTasksByColumn(column.id).map((task) => (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={() => handleDragStart(task)}
                    onDragEnd={() => {
                      setDraggedTask(null);
                      stopAutoScroll();
                    }}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (!target.closest('button')) {
                        router.push(`/crm/tasks/${task.id}`);
                      }
                    }}
                    className={`group cursor-pointer rounded-lg border bg-[#0f1119] p-4 transition-all ${
                      draggedTask?.id === task.id
                        ? 'border-[#d3bb73]/50 opacity-50'
                        : 'border-[#d3bb73]/10 hover:border-[#d3bb73]/30'
                    }`}
                  >
                    <div className="mb-2 flex items-start justify-between">
                      <div className="flex flex-1 items-start gap-2">
                        <GripVertical className="mt-1 h-4 w-4 flex-shrink-0 cursor-move text-[#e5e4e2]/40" />
                        <h4 className="flex-1 text-sm font-medium text-[#e5e4e2]">{task.title}</h4>
                      </div>
                      <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenModal(task);
                          }}
                          className="rounded p-1 text-[#d3bb73] hover:bg-[#d3bb73]/10"
                        >
                          <Edit className="h-3 w-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteTask(task.id);
                          }}
                          className="rounded p-1 text-red-400 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {task.description && (
                      <p className="mb-2 line-clamp-2 text-xs text-[#e5e4e2]/60">
                        {task.description}
                      </p>
                    )}

                    <div className="mb-2 flex items-center gap-2">
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] ${
                          priorityColors[task.priority]
                        }`}
                      >
                        {priorityLabels[task.priority]}
                      </span>
                      {task.due_date && (
                        <div className="flex items-center gap-1 text-[10px] text-[#e5e4e2]/40">
                          <Calendar className="h-3 w-3" />
                          {taskDueLabel(task.due_date, { weekday: false })}
                        </div>
                      )}
                    </div>

                    {task.task_assignees && task.task_assignees.length > 0 && (
                      <div className="mb-2">
                        <TaskAssigneeAvatars assignees={task.task_assignees as Assignee[]} />
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between border-t border-[#d3bb73]/5 pt-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartTimer(task);
                        }}
                        disabled={activeTimer?.task_id === task.id}
                        className={`flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors ${
                          activeTimer?.task_id === task.id
                            ? 'cursor-default bg-green-500/20 text-green-400'
                            : 'bg-[#d3bb73]/10 text-[#d3bb73] hover:bg-[#d3bb73]/20'
                        }`}
                        title={
                          activeTimer?.task_id === task.id ? 'Timer aktywny' : 'Rozpocznij zadanie'
                        }
                      >
                        {activeTimer?.task_id === task.id ? (
                          <>
                            <Clock className="h-3 w-3 animate-pulse" />
                            <span>Aktywny</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" />
                            <span>Rozpocznij</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {isMobile && (
        <div className="flex justify-center gap-2 py-4">
          {columns.map((_, index) => (
            <button
              key={index}
              onClick={() => setActiveColumnIndex(index)}
              className={`h-2 w-2 rounded-full transition-all ${
                index === activeColumnIndex ? 'w-8 bg-[#d3bb73]' : 'bg-[#e5e4e2]/20'
              }`}
              aria-label={`Przejdź do sekcji ${index + 1}`}
            />
          ))}
        </div>
      )}

      {/* reszta Twoich modali 1:1 (showModal, showTimerModal) zostaje bez zmian */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
            <div className="border-b border-[#d3bb73]/10 p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-light text-[#e5e4e2]">
                  {editingTask ? 'Edytuj zadanie' : 'Nowe zadanie'}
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
              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/80">Tytuł</label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/80">Opis</label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="min-h-[100px] w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/80">Do odhaczenia</label>
                <ChecklistDraftEditor value={checklist.rows} onChange={checklist.setRows} loaded={checklist.loaded} disabled={saving} />
              </div>

              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/80">Załączniki</label>
                <TaskAttachmentDropzone disabled={saving} onFiles={addAttachmentFiles} />
                <div className="mt-3 space-y-2">
                  {attachmentFiles.map((file, index) => (
                    <div key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center gap-3 rounded-lg bg-[#e5e4e2]/5 p-2">
                      <TaskAttachmentPreview file={file} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-[#e5e4e2]" title={file.name}>{file.name}</p>
                        <p className="text-xs text-[#e5e4e2]/60">{(file.size / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} KB</p>
                      </div>
                      <button type="button" disabled={saving} onClick={() => setAttachmentFiles((previous) => previous.filter((_, i) => i !== index))} aria-label={`Usuń załącznik ${file.name}`} className="rounded p-2 text-red-400 hover:bg-red-500/10 disabled:opacity-50">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm text-[#e5e4e2]/80">Priorytet</label>
                  <select
                    value={formData.priority}
                    onChange={(e) => setFormData({ ...formData, priority: e.target.value as any })}
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                  >
                    <option value="low">Niski</option>
                    <option value="medium">Średni</option>
                    <option value="high">Wysoki</option>
                    <option value="urgent">Pilne</option>
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-sm text-[#e5e4e2]/80">Kolumna</label>
                  <select
                    value={formData.board_column}
                    onChange={(e) => setFormData({ ...formData, board_column: e.target.value })}
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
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
                  label="Termin"
                  day={formData.due_date}
                  time={formData.due_time}
                  onChange={(due_date, due_time) => setFormData({ ...formData, due_date, due_time })}
                  onValidityChange={setDueValid}
                />
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="flex-1 rounded-lg bg-[#e5e4e2]/10 px-4 py-2 text-[#e5e4e2] transition-colors hover:bg-[#e5e4e2]/20"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:cursor-wait disabled:opacity-50"
                >
                  {saving ? 'Zapisywanie…' : editingTask ? 'Zapisz' : 'Utwórz'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showTimerModal && activeTimer && taskToStart && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#d3bb73]/20 bg-[#0f1119] p-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="rounded-lg bg-yellow-500/20 p-3">
                <Clock className="h-6 w-6 text-yellow-400" />
              </div>
              <div>
                <h2 className="text-xl font-light text-[#e5e4e2]">Timer już aktywny</h2>
                <p className="text-sm text-[#e5e4e2]/60">Masz włączony timer dla innego zadania</p>
              </div>
            </div>

            <div className="mb-4 rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="mb-2 text-sm text-[#e5e4e2]/60">Aktualnie pracujesz nad:</div>
              <div className="mb-1 font-medium text-[#e5e4e2]">
                {activeTimer.tasks?.title || activeTimer.title || 'Bez nazwy'}
              </div>
              <div className="text-xs text-[#e5e4e2]/40">
                Rozpoczęty:{' '}
                {new Date(activeTimer.start_time).toLocaleTimeString('pl-PL', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>

            <div className="mb-6 rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="mb-2 text-sm text-[#e5e4e2]/60">Chcesz rozpocząć:</div>
              <div className="font-medium text-[#e5e4e2]">{taskToStart.title}</div>
            </div>

            <div className="space-y-3">
              <button
                onClick={stopCurrentTimerAndStartNew}
                className="w-full rounded-lg bg-[#d3bb73] px-4 py-3 font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
              >
                Zatrzymaj poprzedni i rozpocznij nowy
              </button>
              <button
                onClick={() => {
                  setShowTimerModal(false);
                  setTaskToStart(null);
                }}
                className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-3 text-[#e5e4e2] transition-colors hover:bg-[#1c1f33]/80"
              >
                Anuluj
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}