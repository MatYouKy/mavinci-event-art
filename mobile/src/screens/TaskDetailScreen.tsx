import React, { useState } from 'react';
import { useForegroundEffect } from '../hooks/useForegroundEffect';
import { createRefreshQueue } from '../lib/refreshQueue';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Image,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Modal,
  Linking,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { colors, spacing, typography, borderRadius } from '../theme';
import EmployeeAvatar from '../components/EmployeeAvatar';
import { SearchableDropdown } from '@/components/SearchableDropdown';
import { sendTaskAssignmentPush } from '../services/taskAssignmentNotifications';
import { TaskFileSources } from '../components/Tasks/TaskFilesField';
import { TaskChecklistCard } from '../components/Tasks/TaskChecklist';
import { DayField, TimeField, useNotice } from '../components/Inquiries/InquiryKit';
import { pickTaskFiles, type TaskFileSource } from '../lib/taskFiles';
import { TASK_ATTACHMENT_MAX_BYTES, addTaskComment, uploadTaskAttachment } from '../lib/tasksBoard';
import { openPdf } from '../lib/driveApi';
import { taskDueIso, taskDueLabel, taskDueOverdue, taskDueParts } from '../lib/taskDue';

interface TaskDetailScreenProps {
  route: {
    params: {
      taskId: string;
    };
  };
  navigation: any;
}

interface Task {
  id: string;
  title: string;
  description: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: string;
  /** Kolumna tablicy (status w bazie nie ma „Do sprawdzenia” — wtedy `in_progress`). */
  board_column?: string | null;
  is_inquiry?: boolean | null;
  is_private?: boolean | null;
  due_date: string | null;
  event_id: string | null;
  created_at: string;
}

interface Comment {
  id: string;
  content: string;
  created_at: string;
  employees: {
    name: string;
    surname: string;
  };
}

interface AvailableEmployee {
  id: string;
  name: string;
  surname: string | null;
  avatar_url: string | null;
  avatar_metadata?: any;
}

interface Attachment {
  id: string;
  file_name: string;
  file_url: string | null;
  file_type: string;
  file_size: number;
  is_linked: boolean;
  created_at: string;
  employees: {
    name: string;
    surname: string;
  };
}

interface Assignee {
  employee_id: string;
  employees: {
    id: string;
    name: string;
    surname: string | null;
    avatar_url: string | null;
    avatar_metadata: any;
  };
}

const priorityColors = {
  low: { bg: colors.background.tertiary, text: colors.text.secondary },
  medium: { bg: '#1e3a8a20', text: '#3b82f6' },
  high: { bg: '#ea580c20', text: '#f97316' },
  urgent: { bg: '#dc262620', text: '#ef4444' },
};

const priorityLabels = {
  low: 'Niski',
  medium: 'Średni',
  high: 'Wysoki',
  urgent: 'Pilne',
};

const PRIORITY_OPTIONS: Task['priority'][] = ['low', 'medium', 'high', 'urgent'];

const STATUS_OPTIONS: { id: string; label: string; color: string }[] = [
  { id: 'todo', label: 'Do zrobienia', color: '#94a3b8' },
  { id: 'in_progress', label: 'W trakcie', color: '#3b82f6' },
  { id: 'review', label: 'Do sprawdzenia', color: '#f59e0b' },
  { id: 'completed', label: 'Zakończone', color: '#10b981' },
];

/** Etap zadania: kolumna tablicy (zapytania — własny status). */
const statusOf = (task: Pick<Task, 'status' | 'board_column' | 'is_inquiry'>) =>
  (task.is_inquiry ? task.status : task.board_column || task.status);
const statusLabel = (task: Pick<Task, 'status' | 'board_column' | 'is_inquiry'>) =>
  STATUS_OPTIONS.find((option) => option.id === statusOf(task))?.label ?? (task.status === 'cancelled' ? 'Anulowane' : task.status);

const isImageAttachment = (attachment: Pick<Attachment, 'file_type' | 'file_name'>) =>
  (attachment.file_type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(attachment.file_name);

export default function TaskDetailScreen({ route, navigation }: TaskDetailScreenProps) {
  const { taskId } = route.params;
  const { employee } = useAuth();
  const notice = useNotice();
  const [task, setTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [activeTab, setActiveTab] = useState<'details' | 'comments' | 'files'>('details');
  const [showEditModal, setShowEditModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState<Task['priority']>('medium');
  const [editStatus, setEditStatus] = useState<string>('todo');
  /** Termin: dzień (`YYYY-MM-DD`) i opcjonalna godzina (`HH:MM`) w czasie polskim; bez godziny — cały dzień. */
  const [editDueDay, setEditDueDay] = useState('');
  const [editDueTime, setEditDueTime] = useState('');
  const [availableEmployees, setAvailableEmployees] = useState<AvailableEmployee[]>([]);
  const [editAssigneeIds, setEditAssigneeIds] = useState<Set<string>>(new Set());
  const [openedDropdown, setOpenedDropdown] = useState<string | null>(null);
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<Attachment | null>(null);

  useForegroundEffect((signal) => {
    void fetchTask();
    void fetchAttachments();
    const comments = createRefreshQueue(signal, () => fetchComments());
    const assignees = createRefreshQueue(signal, () => fetchAssignees());
    void comments.refresh();
    void assignees.refresh();

    // Subscribe to realtime updates
    const commentsChannel = supabase
      .channel(`task_comments_changes_${taskId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_comments',
          filter: `task_id=eq.${taskId}`,
        },
        comments.schedule,
      )
      .subscribe();

    const assigneesChannel = supabase
      .channel(`task_assignees_changes_${taskId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_assignees',
          filter: `task_id=eq.${taskId}`,
        },
        assignees.schedule,
      )
      .subscribe();

    return () => {
      return Promise.all([
        supabase.removeChannel(commentsChannel),
        supabase.removeChannel(assigneesChannel),
      ]);
    };
  }, [taskId]);

  const fetchTask = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase.from('tasks').select('*').eq('id', taskId).single();

      if (error) throw error;
      setTask(data);
    } catch (error) {
      console.error('Error fetching task:', error);
      Alert.alert('Błąd', 'Nie udało się załadować zadania');
    } finally {
      setLoading(false);
    }
  };

  const fetchComments = async () => {
    try {
      const { data: commentsData, error } = await supabase
        .from('task_comments')
        .select(
          `
          id,
          content,
          created_at,
          employees:employee_id (
            name,
            surname
          )
        `,
        )
        .eq('task_id', taskId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      setComments((commentsData as unknown as Comment[]) || []);
    } catch (error) {
      console.error('Error fetching comments:', error);
    }
  };

  const fetchAssignees = async () => {
    try {
      const { data, error } = await supabase
        .from('task_assignees')
        .select(
          `
          employee_id,
          employees:employee_id (
            id,
            name,
            surname,
            avatar_url,
            avatar_metadata
          )
        `,
        )
        .eq('task_id', taskId);

      if (error) throw error;
      setAssignees((data as unknown as Assignee[]) || []);
    } catch (error) {
      console.error('Error fetching assignees:', error);
    }
  };

  const fetchAttachments = async () => {
    try {
      const { data, error } = await supabase
        .from('task_attachments')
        .select(
          `
          id,
          file_name,
          file_url,
          file_type,
          file_size,
          is_linked,
          created_at,
          employees:uploaded_by (
            name,
            surname
          )
        `,
        )
        .eq('task_id', taskId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setAttachments((data as unknown as Attachment[]) || ([] as any));
    } catch (error) {
      console.error('Error fetching attachments:', error);
    }
  };

  /** Załączniki z galerii (także zrzuty ekranu), aparatu, „Plików” albo ze schowka — po kolei na serwer CRM (jak w CRM i na Macu). */
  const handleAddFiles = async (source: TaskFileSource) => {
    if (!task || uploading) return;
    let files;
    try {
      files = await pickTaskFiles(source);
    } catch (error) {
      notice.notify(error instanceof Error ? error.message : 'Nie udało się dodać pliku.', true);
      return;
    }
    if (!files.length) return;
    const ready = files.filter((file) => file.size <= TASK_ATTACHMENT_MAX_BYTES);
    const skipped = files.filter((file) => file.size > TASK_ATTACHMENT_MAX_BYTES);
    setUploading(true);
    let sent = 0;
    try {
      for (const [index, file] of ready.entries()) {
        const done = await notice.run(`Przesyłam załącznik ${index + 1} z ${ready.length}…`, async () => {
          await uploadTaskAttachment(task.id, file);
          return true;
        });
        if (!done) break;
        sent += 1;
      }
    } finally {
      setUploading(false);
      await fetchAttachments();
    }
    if (skipped.length) notice.notify(`Pominięto pliki większe niż 50 MB: ${skipped.map((file) => file.name).join(', ')}.`, true);
    else if (sent === ready.length && sent > 0) notice.notify(sent === 1 ? 'Dodano załącznik.' : `Dodano załączniki (${sent}).`);
  };

  const openAttachment = (attachment: Attachment) => {
    if (!attachment.file_url) {
      notice.notify('Plik z eventu otworzysz w zakładce Pliki eventu.', true);
      return;
    }
    if (isImageAttachment(attachment)) {
      setPreview(attachment);
      return;
    }
    if ((attachment.file_type || '').includes('pdf') || /\.pdf$/i.test(attachment.file_name)) {
      openPdf(navigation, attachment.file_url, attachment.file_name);
      return;
    }
    void Linking.openURL(attachment.file_url).catch(() => notice.notify('Nie udało się otworzyć pliku.', true));
  };

  const handleSendComment = async () => {
    if (!newComment.trim() || !employee) return;

    try {
      // Ten sam zapis co CRM i Mac — tablice zadań od razu widzą nową liczbę komentarzy.
      await addTaskComment(taskId, newComment.trim());

      setNewComment('');
      fetchComments();
    } catch (error) {
      console.error('Error adding comment:', error);
      Alert.alert('Błąd', 'Nie udało się dodać komentarza');
    }
  };

  const openEditModal = () => {
    if (!task) return;
    setEditTitle(task.title);
    setEditDescription(task.description || '');
    setEditPriority(task.priority);
    setEditStatus(statusOf(task));
    const due = taskDueParts(task.due_date);
    setEditDueDay(due?.day ?? '');
    setEditDueTime(due?.time ?? '');
    setEditAssigneeIds(new Set(assignees.map((a) => a.employee_id)));
    setShowEditModal(true);
    (async () => {
      const { data } = await supabase
        .from('employees')
        .select('id, name, surname, avatar_url, avatar_metadata')
        .order('name')
        .limit(200);
      setAvailableEmployees((data as any[]) || []);
    })();
  };

  const toggleEditAssignee = (id: string) => {
    setEditAssigneeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectEmployee = (selectedEmployee: AvailableEmployee) => {
    setEditAssigneeIds((prev) => {
      const next = new Set(prev);
      next.add(selectedEmployee.id);
      return next;
    });

    setEmployeeSearch('');
    setOpenedDropdown(null);
  };

  const handleSaveEdit = async () => {
    if (!task) return;
    const title = editTitle.trim();
    if (!title) {
      Alert.alert('Błąd', 'Tytuł zadania nie może być pusty');
      return;
    }
    try {
      setSaving(true);
      const update: Record<string, unknown> = {
        title,
        description: editDescription.trim() || null,
        priority: editPriority,
      };
      // Termin zapisujemy tylko po zmianie (dzień albo godzina) — bez zmiany zostaje dokładnie ten sam zapis.
      const before = taskDueParts(task.due_date);
      if ((before?.day ?? '') !== editDueDay || (before?.time ?? '') !== (editDueDay ? editDueTime : '')) {
        update.due_date = editDueDay ? taskDueIso(editDueDay, editDueTime || null) : null;
      }
      // Zadanie — kolumna tablicy (baza sama ustawia status, jak w CRM); zapytanie — własny status.
      if (editStatus !== statusOf(task)) {
        if (task.is_inquiry) update.status = editStatus;
        else update.board_column = editStatus;
      }
      const { error } = await supabase.from('tasks').update(update).eq('id', task.id);
      if (error) throw error;

      const currentIds = new Set(assignees.map((a) => a.employee_id));
      const nextIds = editAssigneeIds;
      const toAdd = [...nextIds].filter((id) => !currentIds.has(id));
      const toRemove = [...currentIds].filter((id) => !nextIds.has(id));

      if (toRemove.length > 0) {
        const { error: delError } = await supabase
          .from('task_assignees')
          .delete()
          .eq('task_id', task.id)
          .in('employee_id', toRemove);
        if (delError) throw delError;
      }

      if (toAdd.length > 0) {
        const rows = toAdd.map((employee_id) => ({
          task_id: task.id,
          employee_id,
          assigned_by: employee?.id,
        }));
        const { data: insertedAssignments, error: insError } = await supabase
          .from('task_assignees')
          .insert(rows)
          .select('id');
        if (insError) throw insError;

        await sendTaskAssignmentPush(
          (insertedAssignments || []).map((assignment) => assignment.id),
        );
      }

      setShowEditModal(false);
      await Promise.all([fetchTask(), fetchAssignees()]);
    } catch (error) {
      console.error('Error updating task:', error);
      Alert.alert('Błąd', 'Nie udało się zaktualizować zadania');
    } finally {
      setSaving(false);
    }
  };

  /** „Przypisz się” / „Wypisz się” jak w CRM i na Macu (bez powiadomienia — to własna czynność); zespół zapytania — w zapytaniu. */
  const toggleSelf = (assigned: boolean) => {
    if (!task || !employee?.id) return;
    const apply = async () => {
      const done = await notice.run(assigned ? 'Wypisywanie…' : 'Przypisywanie…', async () => {
        if (assigned) {
          const { data, error } = await supabase.from('task_assignees').delete().eq('task_id', task.id).eq('employee_id', employee.id).select('employee_id');
          if (error) throw error;
          if (!data?.length) throw new Error('Nie udało się wypisać z zadania.');
        } else {
          const { error } = await supabase.from('task_assignees').insert({ task_id: task.id, employee_id: employee.id, assigned_by: employee.id });
          if (error && error.code !== '23505') throw error;
        }
        return true;
      }, assigned ? 'Wypisano z zadania' : 'Przypisano Cię do zadania');
      if (done) await fetchAssignees();
    };
    if (!assigned) { void apply(); return; }
    Alert.alert('Wypisz się', 'Czy na pewno chcesz wypisać się z tego zadania?', [
      { text: 'Anuluj', style: 'cancel' },
      { text: 'Wypisz się', style: 'destructive', onPress: () => void apply() },
    ]);
  };

  const selectableEmployees = availableEmployees.filter((emp) => !editAssigneeIds.has(emp.id));

  const selectedEmployees = availableEmployees.filter((emp) => editAssigneeIds.has(emp.id));

  const handleDeleteTask = () => {
    if (!task) return;
    Alert.alert(
      'Usuń zadanie',
      'Czy na pewno chcesz usunąć to zadanie? Tej operacji nie można cofnąć.',
      [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Usuń',
          style: 'destructive',
          onPress: async () => {
            try {
              setDeleting(true);
              const { error } = await supabase.from('tasks').delete().eq('id', task.id);
              if (error) throw error;
              navigation.goBack();
            } catch (error) {
              console.error('Error deleting task:', error);
              Alert.alert('Błąd', 'Nie udało się usunąć zadania');
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchTask(), fetchComments(), fetchAttachments(), fetchAssignees()]);
    setRefreshing(false);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  if (!task) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.errorText}>Nie znaleziono zadania</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Feather name="arrow-left" size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {task.title}
        </Text>
        <TouchableOpacity onPress={openEditModal} style={styles.headerAction} disabled={deleting}>
          <Feather name="edit-2" size={20} color={colors.primary.gold} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDeleteTask}
          style={styles.headerAction}
          disabled={deleting}
        >
          {deleting ? (
            <ActivityIndicator size="small" color={colors.status.error} />
          ) : (
            <Feather name="trash-2" size={20} color={colors.status.error} />
          )}
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'details' && styles.tabActive]}
          onPress={() => setActiveTab('details')}
        >
          <Feather
            name="info"
            size={16}
            color={activeTab === 'details' ? colors.primary.gold : colors.text.tertiary}
          />
          <Text style={[styles.tabText, activeTab === 'details' && styles.tabTextActive]}>
            Szczegóły
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'comments' && styles.tabActive]}
          onPress={() => setActiveTab('comments')}
        >
          <Feather
            name="message-square"
            size={16}
            color={activeTab === 'comments' ? colors.primary.gold : colors.text.tertiary}
          />
          <Text style={[styles.tabText, activeTab === 'comments' && styles.tabTextActive]}>
            Czat ({comments.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'files' && styles.tabActive]}
          onPress={() => setActiveTab('files')}
        >
          <Feather
            name="file"
            size={16}
            color={activeTab === 'files' ? colors.primary.gold : colors.text.tertiary}
          />
          <Text style={[styles.tabText, activeTab === 'files' && styles.tabTextActive]}>
            Pliki ({attachments.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary.gold}
          />
        }
      >
        {activeTab === 'details' && (
          <View style={styles.detailsContainer}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Informacje podstawowe</Text>

              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Priorytet:</Text>
                <View
                  style={[
                    styles.priorityBadge,
                    { backgroundColor: priorityColors[task.priority].bg },
                  ]}
                >
                  <Text
                    style={[styles.priorityText, { color: priorityColors[task.priority].text }]}
                  >
                    {priorityLabels[task.priority]}
                  </Text>
                </View>
              </View>

              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Status:</Text>
                <Text style={styles.infoValue}>{statusLabel(task)}</Text>
              </View>

              {task.due_date && (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Termin:</Text>
                  <Text style={[styles.infoValue, statusOf(task) !== 'completed' && taskDueOverdue(task.due_date) && { color: colors.status.error }]}>
                    {taskDueLabel(task.due_date)}{taskDueParts(task.due_date)?.time ? '' : ' · cały dzień'}
                  </Text>
                </View>
              )}
              <View style={styles.assigneesSection}>
                <View style={styles.assigneesHeader}>
                  <Text style={styles.infoLabel}>Przypisane osoby:</Text>

                  {assignees.length > 0 && (
                    <Text style={styles.assigneesCount}>{assignees.length}</Text>
                  )}
                </View>

                {assignees.length === 0 ? (
                  <Text style={styles.emptyInline}>Brak przypisanych osób</Text>
                ) : (
                  <View style={styles.avatarStack}>
                    {assignees.slice(0, 5).map((assignee, index) => {
                      const emp = assignee.employees;

                      if (!emp) {
                        return null;
                      }

                      const displayName =
                        [emp.name, emp.surname].filter(Boolean).join(' ') || 'Pracownik';

                      return (
                        <View
                          key={assignee.employee_id}
                          style={[
                            styles.avatarStackItem,
                            index > 0 && styles.avatarStackItemOverlap,
                            {
                              zIndex: assignees.length - index,
                            },
                          ]}
                        >
                          <EmployeeAvatar
                            avatarUrl={emp.avatar_url}
                            avatarMetadata={emp.avatar_metadata}
                            employeeName={displayName}
                            size={38}
                          />
                        </View>
                      );
                    })}

                    {assignees.length > 5 && (
                      <View
                        style={[
                          styles.avatarStackItem,
                          styles.avatarStackItemOverlap,
                          styles.remainingAssignees,
                        ]}
                      >
                        <Text style={styles.remainingAssigneesText}>+{assignees.length - 5}</Text>
                      </View>
                    )}
                  </View>
                )}
                {!task.is_inquiry && !task.is_private && employee?.id ? (() => {
                  const assigned = assignees.some((assignee) => assignee.employee_id === employee.id);
                  return (
                    <TouchableOpacity onPress={() => toggleSelf(assigned)} style={styles.selfAssign} accessibilityRole="button">
                      <Feather name={assigned ? 'user-minus' : 'user-plus'} size={15} color={assigned ? colors.text.secondary : colors.primary.gold} />
                      <Text style={[styles.selfAssignText, assigned && { color: colors.text.secondary }]}>{assigned ? 'Wypisz się' : 'Przypisz się'}</Text>
                    </TouchableOpacity>
                  );
                })() : null}
              </View>
            </View>

            {task.description && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Opis</Text>
                <Text style={styles.description}>{task.description}</Text>
              </View>
            )}

            {/* Lista do odhaczenia (u536) — punkty i podpunkty, odhaczanie od razu na serwerze. */}
            <TaskChecklistCard taskId={task.id} cardStyle={styles.card} titleStyle={styles.cardTitle} />
          </View>
        )}

        {activeTab === 'comments' && (
          <View style={styles.commentsContainer}>
            {comments.length === 0 ? (
              <Text style={styles.emptyText}>Brak komentarzy</Text>
            ) : (
              comments.map((comment) => (
                <View key={comment.id} style={styles.commentCard}>
                  <View style={styles.commentHeader}>
                    <Text style={styles.commentAuthor}>
                      {comment.employees.name} {comment.employees.surname}
                    </Text>
                    <Text style={styles.commentDate}>{formatDate(comment.created_at)}</Text>
                  </View>
                  <Text style={styles.commentText}>{comment.content}</Text>
                </View>
              ))
            )}
          </View>
        )}

        {activeTab === 'files' && (
          <View style={styles.filesContainer}>
            <View style={styles.addFiles}>
              <TaskFileSources onPick={(source) => void handleAddFiles(source)} disabled={uploading} />
              <Text style={styles.addFilesHint}>Zdjęcia i zrzuty ekranu, PDF-y, dokumenty i inne pliki (do 50 MB).</Text>
            </View>

            {attachments.length === 0 ? (
              <Text style={styles.emptyText}>Brak plików</Text>
            ) : (
              attachments.map((attachment) => (
                <TouchableOpacity
                  key={attachment.id}
                  style={styles.fileCard}
                  onPress={() => openAttachment(attachment)}
                  accessibilityRole="button"
                  accessibilityLabel={`Otwórz plik ${attachment.file_name}`}
                >
                  {isImageAttachment(attachment) && attachment.file_url ? (
                    <Image source={{ uri: attachment.file_url }} style={styles.fileThumb} resizeMode="cover" />
                  ) : (
                    <View style={styles.fileIcon}>
                      <Feather name="file" size={24} color={colors.primary.gold} />
                    </View>
                  )}
                  <View style={styles.fileInfo}>
                    <Text style={styles.fileName} numberOfLines={1}>
                      {attachment.file_name}
                    </Text>
                    <View style={styles.fileMetaRow}>
                      <Text style={styles.fileMeta}>{formatFileSize(attachment.file_size)}</Text>
                      {attachment.is_linked && (
                        <View style={styles.linkedBadge}>
                          <Feather name="link" size={10} color={colors.primary.gold} />
                          <Text style={styles.linkedText}>Z eventu</Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.text.tertiary} />
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Comment Input */}
      {activeTab === 'comments' && (
        <View style={styles.commentInputContainer}>
          <TextInput
            style={styles.commentInput}
            value={newComment}
            onChangeText={setNewComment}
            placeholder="Napisz komentarz..."
            placeholderTextColor={colors.text.tertiary}
            multiline
          />
          <TouchableOpacity
            style={[styles.sendButton, !newComment.trim() && styles.sendButtonDisabled]}
            onPress={handleSendComment}
            disabled={!newComment.trim()}
          >
            <Feather name="send" size={20} color={colors.text.primary} />
          </TouchableOpacity>
        </View>
      )}
      {/* Edit Modal */}
      <Modal
        visible={showEditModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edytuj zadanie</Text>
              <TouchableOpacity onPress={() => setShowEditModal(false)} disabled={saving}>
                <Feather name="x" size={24} color={colors.text.primary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.formLabel}>Tytuł</Text>
              <TextInput
                style={styles.formInput}
                value={editTitle}
                onChangeText={setEditTitle}
                placeholder="Tytuł zadania"
                placeholderTextColor={colors.text.tertiary}
              />

              <Text style={styles.formLabel}>Opis</Text>
              <TextInput
                style={[styles.formInput, styles.formInputMultiline]}
                value={editDescription}
                onChangeText={setEditDescription}
                placeholder="Opcjonalny opis"
                placeholderTextColor={colors.text.tertiary}
                multiline
              />

              <Text style={styles.formLabel}>Priorytet</Text>
              <View style={styles.chipRow}>
                {PRIORITY_OPTIONS.map((p) => {
                  const active = editPriority === p;
                  return (
                    <TouchableOpacity
                      key={p}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active
                            ? priorityColors[p].bg
                            : colors.background.primary,
                          borderColor: active ? priorityColors[p].text : colors.border.default,
                        },
                      ]}
                      onPress={() => setEditPriority(p)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          {
                            color: active ? priorityColors[p].text : colors.text.secondary,
                          },
                        ]}
                      >
                        {priorityLabels[p]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.formLabel}>Termin wykonania</Text>
              <DayField value={editDueDay} onChange={setEditDueDay} placeholder="Bez terminu" />
              {editDueDay ? (
                <View style={styles.dueEdit}>
                  <TimeField value={editDueTime} onChange={setEditDueTime} placeholder="Godzina (opcjonalnie)" />
                  <Text style={styles.dueHint}>{editDueTime ? `Termin: do ${editDueTime}.` : 'Bez godziny — termin na cały dzień (do końca dnia).'}</Text>
                  <TouchableOpacity onPress={() => { setEditDueDay(''); setEditDueTime(''); }} accessibilityRole="button">
                    <Text style={styles.dueClear}>Usuń termin</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <Text style={styles.formLabel}>Status</Text>
              <View style={styles.chipRow}>
                {STATUS_OPTIONS.map((s) => {
                  const active = editStatus === s.id;
                  return (
                    <TouchableOpacity
                      key={s.id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? `${s.color}30` : colors.background.primary,
                          borderColor: active ? s.color : colors.border.default,
                        },
                      ]}
                      onPress={() => setEditStatus(s.id)}
                    >
                      <View style={[styles.chipDot, { backgroundColor: s.color }]} />
                      <Text
                        style={[
                          styles.chipText,
                          {
                            color: active ? colors.text.primary : colors.text.secondary,
                          },
                        ]}
                      >
                        {s.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.employeePickerSection}>
                {availableEmployees.length === 0 ? (
                  <View style={styles.employeeEmpty}>
                    <ActivityIndicator size="small" color={colors.primary.gold} />
                  </View>
                ) : (
                  <>
                    <SearchableDropdown<AvailableEmployee>
                      dropdownId="task-assignees"
                      openedDropdown={openedDropdown}
                      setOpenedDropdown={setOpenedDropdown}
                      label={`Przypisani pracownicy (${editAssigneeIds.size})`}
                      placeholder="Wyszukaj pracownika..."
                      items={selectableEmployees}
                      textValue={employeeSearch}
                      onTextChange={setEmployeeSearch}
                      onSelect={handleSelectEmployee}
                      onClear={() => {
                        setEmployeeSearch('');
                      }}
                      renderItem={(emp) => [emp.name, emp.surname].filter(Boolean).join(' ')}
                      getFilterText={(emp) => [emp.name, emp.surname].filter(Boolean).join(' ')}
                      selectedLabel={null}
                      icon="user"
                    />

                    {selectedEmployees.length > 0 && (
                      <View style={styles.selectedEmployeesList}>
                        {selectedEmployees.map((emp) => {
                          const fullName =
                            [emp.name, emp.surname].filter(Boolean).join(' ') || 'Pracownik';

                          return (
                            <View key={emp.id} style={styles.selectedEmployeeRow}>
                              <EmployeeAvatar
                                avatarUrl={emp.avatar_url}
                                avatarMetadata={emp.avatar_metadata}
                                employeeName={fullName}
                                size={34}
                              />

                              <Text style={styles.selectedEmployeeName} numberOfLines={1}>
                                {fullName}
                              </Text>

                              <TouchableOpacity
                                style={styles.removeEmployeeButton}
                                onPress={() => toggleEditAssignee(emp.id)}
                                hitSlop={{
                                  top: 8,
                                  right: 8,
                                  bottom: 8,
                                  left: 8,
                                }}
                              >
                                <Feather name="x" size={17} color={colors.text.tertiary} />
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    {editAssigneeIds.size === 0 && (
                      <Text style={styles.noSelectedEmployees}>
                        Nie przypisano żadnego pracownika
                      </Text>
                    )}
                  </>
                )}
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalButtonSecondary]}
                onPress={() => setShowEditModal(false)}
                disabled={saving}
              >
                <Text style={styles.modalButtonSecondaryText}>Anuluj</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.modalButtonPrimary,
                  (saving || !editTitle.trim()) && styles.modalButtonDisabled,
                ]}
                onPress={handleSaveEdit}
                disabled={saving || !editTitle.trim()}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={colors.text.primary} />
                ) : (
                  <Text style={styles.modalButtonPrimaryText}>Zapisz</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal visible={Boolean(preview)} transparent animationType="fade" onRequestClose={() => setPreview(null)} supportedOrientations={['portrait', 'landscape']}>
        <View style={styles.previewBackdrop}>
          {preview?.file_url ? <Image source={{ uri: preview.file_url }} style={styles.previewImage} resizeMode="contain" /> : null}
          <View style={styles.previewBar}>
            <Text style={styles.previewName} numberOfLines={1}>{preview?.file_name}</Text>
            {preview?.file_url ? (
              <TouchableOpacity
                onPress={() => { const url = preview.file_url as string; void Linking.openURL(url).catch(() => undefined); }}
                style={styles.previewButton}
                accessibilityRole="button"
                accessibilityLabel="Otwórz w przeglądarce"
              >
                <Feather name="external-link" size={20} color={colors.white} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={() => setPreview(null)} style={styles.previewButton} accessibilityRole="button" accessibilityLabel="Zamknij podgląd">
              <Feather name="x" size={24} color={colors.white} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      {notice.overlay}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background.primary,
  },
  errorText: {
    color: colors.status.error,
    fontSize: typography.fontSizes.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.lg,
    paddingTop: spacing.xxl,
    backgroundColor: colors.background.secondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  backButton: {
    marginRight: spacing.md,
  },
  headerTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    flex: 1,
    fontSize: typography.fontSizes.lg,
    fontWeight: '400',
    color: colors.text.primary,
  },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: colors.background.secondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    gap: spacing.xs,
  },
  tabActive: {
    borderBottomWidth: 2,
    borderBottomColor: colors.primary.gold,
  },
  tabText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.tertiary,
  },
  tabTextActive: {
    color: colors.primary.gold,
    fontWeight: typography.fontWeights.semibold,
  },
  content: {
    flex: 1,
  },
  detailsContainer: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.background.secondary,
    borderRadius: borderRadius.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  cardTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.md,
    fontWeight: '400',
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  infoLabel: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.secondary,
  },
  infoValue: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
    fontWeight: typography.fontWeights.medium,
  },
  priorityBadge: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
  },
  priorityText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  description: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
    lineHeight: 20,
  },
  commentsContainer: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  commentCard: {
    backgroundColor: colors.background.secondary,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  commentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  commentAuthor: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text.primary,
  },
  commentDate: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },
  commentText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.secondary,
    lineHeight: 20,
  },
  filesContainer: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background.secondary,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: spacing.md,
  },
  fileThumb: {
    width: 48,
    height: 48,
    borderRadius: borderRadius.md,
    backgroundColor: colors.background.tertiary,
  },
  fileIcon: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.md,
    backgroundColor: colors.background.tertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
    color: colors.text.primary,
    marginBottom: spacing.xs,
  },
  fileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  fileMeta: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },
  linkedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary.gold + '20',
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  linkedText: {
    fontSize: 10,
    color: colors.primary.gold,
  },
  emptyText: {
    textAlign: 'center',
    color: colors.text.tertiary,
    fontSize: typography.fontSizes.sm,
    paddingVertical: spacing.xxl,
  },
  commentInputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: spacing.md,
    backgroundColor: colors.background.secondary,
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
    gap: spacing.sm,
  },
  commentInput: {
    flex: 1,
    backgroundColor: colors.background.primary,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: spacing.md,
    color: colors.text.primary,
    fontSize: typography.fontSizes.sm,
    maxHeight: 100,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },
  emptyInline: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.tertiary,
  },
  assigneesList: {
    gap: spacing.md,
  },
  assigneeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  assigneeName: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
    fontWeight: typography.fontWeights.medium,
  },
  assigneesSection: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
  },

  selfAssign: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    minHeight: 38,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border.hover,
  },
  selfAssignText: {
    color: colors.primary.gold,
    fontSize: typography.fontSizes.sm,
  },
  assigneesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },

  assigneesCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.background.tertiary,
    color: colors.text.secondary,
    fontSize: typography.fontSizes.xs,
    textAlign: 'center',
    lineHeight: 20,
  },

  avatarStack: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
    paddingLeft: 2,
  },

  avatarStackItem: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background.secondary,
    borderWidth: 2,
    borderColor: colors.background.secondary,
  },

  avatarStackItemOverlap: {
    marginLeft: -12,
  },

  remainingAssignees: {
    backgroundColor: colors.background.tertiary,
  },

  remainingAssigneesText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text.primary,
  },
  headerAction: {
    marginLeft: spacing.sm,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.background.secondary,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  modalTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.lg,
    fontWeight: '400',
    color: colors.text.primary,
  },
  modalBody: {
    padding: spacing.lg,
  },
  formLabel: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text.secondary,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  dueEdit: {
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  dueHint: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.tertiary,
  },
  dueClear: {
    fontSize: typography.fontSizes.sm,
    color: colors.status.error,
    paddingVertical: spacing.xs,
  },
  formInput: {
    backgroundColor: colors.background.primary,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: spacing.md,
    color: colors.text.primary,
    fontSize: typography.fontSizes.sm,
  },
  formInputMultiline: {
    minHeight: 90,
    textAlignVertical: 'top',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    gap: spacing.xs,
  },
  chipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  chipText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  modalFooter: {
    flexDirection: 'row',
    padding: spacing.lg,
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
  },
  modalButton: {
    flex: 1,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonSecondary: {
    backgroundColor: colors.background.primary,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  modalButtonSecondaryText: {
    color: colors.text.secondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  modalButtonPrimary: {
    backgroundColor: colors.primary.gold,
  },
  modalButtonPrimaryText: {
    color: colors.text.primary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  modalButtonDisabled: {
    opacity: 0.5,
  },
  employeeList: {
    gap: spacing.xs,
  },
  employeeEmpty: {
    padding: spacing.md,
    alignItems: 'center',
  },
  employeeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.primary,
    gap: spacing.sm,
  },
  employeeRowActive: {
    borderColor: colors.primary.gold,
    backgroundColor: `${colors.primary.gold}15`,
  },
  employeeAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  employeeAvatarPlaceholder: {
    backgroundColor: colors.background.tertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  employeeInitials: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    color: colors.text.primary,
  },
  employeeName: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
    fontWeight: typography.fontWeights.medium,
  },
  employeeCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.border.default,
    alignItems: 'center',
    justifyContent: 'center',
  },
  employeeCheckActive: {
    backgroundColor: colors.primary.gold,
    borderColor: colors.primary.gold,
  },

  employeePickerSection: {
    marginTop: spacing.md,
  },

  selectedEmployeesList: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },

  selectedEmployeeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: borderRadius.md,
    backgroundColor: colors.background.primary,
  },

  selectedEmployeeName: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
    color: colors.text.primary,
  },

  removeEmployeeButton: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.full,
    backgroundColor: colors.background.tertiary,
  },

  noSelectedEmployees: {
    marginTop: spacing.xs,
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },
  addFiles: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  addFilesHint: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    justifyContent: 'center',
  },
  previewImage: {
    flex: 1,
    width: '100%',
  },
  previewBar: {
    position: 'absolute',
    top: spacing.xxl,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  previewName: {
    flex: 1,
    color: colors.white,
    fontSize: typography.fontSizes.sm,
  },
  previewButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
});
