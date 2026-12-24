import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react';
import { supabase } from '@/lib/supabase/browser';
import { sendTaskAssignmentPush } from '@/lib/CRM/tasks/sendTaskAssignmentPush';
import { watchTaskChanges } from '@/lib/CRM/tasks/watchTaskChanges';
import { checklistCounts } from '@/lib/CRM/tasks/taskChecklist';

export interface TaskListItem {
  id: string;
  title: string;
  description: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: string;
  board_column: string;
  order_index: number;
  due_date: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  thumbnail_url: string | null;
  currently_working_by: string | null;
  currently_working_employee?: {
    name: string;
    surname: string;
    avatar_url: string | null;
    avatar_metadata?: any;
  } | null;
  task_assignees: {
    employee_id: string;
    employees: {
      name: string;
      surname: string;
      avatar_url: string | null;
      avatar_metadata?: any;
    };
  }[];
  comments_count?: number;
  checklist_done?: number;
  checklist_total?: number;
  inquiry_id?: string | null;
  event_id?: string | null;
}

export interface TaskDetail extends TaskListItem {
  event_id: string | null;
  inquiry_id: string | null;
  is_private: boolean;
  creator?: {
    name: string;
    surname: string;
    avatar_url: string | null;
    avatar_metadata?: any;
  };
  comments: {
    id: string;
    task_id: string;
    employee_id: string;
    content: string;
    created_at: string;
    employees: {
      name: string;
      surname: string;
      avatar_url: string | null;
      avatar_metadata?: any;
    };
  }[];
  attachments: {
    id: string;
    task_id: string;
    event_file_id: string | null;
    is_linked: boolean;
    file_name: string;
    file_url: string | null;
    file_type: string;
    file_size: number;
    uploaded_by: string;
    created_at: string;
    employees: {
      name: string;
      surname: string;
      avatar_url: string | null;
      avatar_metadata?: any;
    };
  }[];
}

export const tasksApi = createApi({
  reducerPath: 'tasksApi',
  baseQuery: fakeBaseQuery(),
  tagTypes: ['TasksList', 'TaskDetail', 'TaskComments', 'TaskAttachments'],
  keepUnusedDataFor: 300,
  endpoints: (builder) => ({
    getTasksList: builder.query<TaskListItem[], { inquiryId?: string; employeeId?: string } | undefined>({
      async queryFn(scope) {
        try {
          let query = supabase
            .from('tasks')
            .select(
              `
              id,
              title,
              description,
              priority,
              status,
              board_column,
              order_index,
              due_date,
              created_by,
              created_at,
              updated_at,
              thumbnail_url,
              currently_working_by,
              inquiry_id,
              event_id,
              assigned_filter:task_assignees(employee_id)
            `,
            );

          if (scope?.employeeId) {
            // Embedded non-null filter keeps unrelated tasks out without a large ID list.
            // Zapytania (wiersze `is_inquiry`) są w lejku sprzedaży, nie na liście zadań pracownika.
            query = query.eq('assigned_filter.employee_id', scope.employeeId)
              .not('assigned_filter', 'is', null)
              .eq('is_inquiry', false);
          } else {
            query = query.eq('is_private', false).eq('is_inquiry', false);
            query = scope?.inquiryId ? query.eq('inquiry_id', scope.inquiryId) : query.is('event_id', null);
          }
          const { data: tasks, error } = await query;

          if (error) return { error: error as any };

          const tasksWithDetails = await Promise.all(
            (tasks || []).map(async (task) => {
              const [assigneesResult, workingEmployeeResult, commentsCountResult] =
                await Promise.all([
                  supabase
                    .from('task_assignees')
                    .select(
                      `
                    employee_id,
                    employees:employees!task_assignees_employee_id_fkey(
                      name,
                      surname,
                      avatar_url,
                      avatar_metadata
                    )
                  `,
                    )
                    .eq('task_id', task.id),

                  task.currently_working_by
                    ? supabase
                        .from('employees')
                        .select('name, surname, avatar_url, avatar_metadata')
                        .eq('id', task.currently_working_by)
                        .maybeSingle()
                    : Promise.resolve({ data: null }),

                  supabase
                    .from('task_comments')
                    .select('*', { count: 'exact', head: true })
                    .eq('task_id', task.id),
                ]);

              return {
                ...task,
                task_assignees: assigneesResult.data || [],
                currently_working_employee: workingEmployeeResult.data,
                comments_count: commentsCountResult.count || 0,
              };
            }),
          );
          // Lista do odhaczenia (u536): postęp „3/5” na kartach — jedno zbiorcze zapytanie.
          const checklists = await checklistCounts(supabase as any, tasksWithDetails.map((task) => String(task.id)));
          tasksWithDetails.forEach((task: any) => {
            task.checklist_done = checklists.get(String(task.id))?.done ?? 0;
            task.checklist_total = checklists.get(String(task.id))?.total ?? 0;
          });

          const priorityOrder = { urgent: 4, high: 3, medium: 2, low: 1 };
          const sortedTasks = tasksWithDetails.sort((a, b) => {
            const priorityDiff = priorityOrder[b.priority] - priorityOrder[a.priority];
            if (priorityDiff !== 0) return priorityDiff;

            if (a.due_date && b.due_date) {
              return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
            }
            if (a.due_date) return -1;
            if (b.due_date) return 1;

            return a.order_index - b.order_index;
          });

          return { data: sortedTasks as unknown as TaskListItem[] };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      async onCacheEntryAdded(scope, { cacheDataLoaded, cacheEntryRemoved, dispatch }) {
        let stop: (() => void) | undefined;
        try {
          await cacheDataLoaded;
          stop = watchTaskChanges(`list:${scope?.employeeId ? `employee:${scope.employeeId}` : scope?.inquiryId || 'all'}`, () => {
            return dispatch(tasksApi.endpoints.getTasksList.initiate(scope, { subscribe: false, forceRefetch: true })).unwrap();
          });
          await cacheEntryRemoved;
        } catch {
          // The cache entry can be removed before the initial request completes.
        } finally { stop?.(); }
      },
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ id }) => ({ type: 'TasksList' as const, id })),
              { type: 'TasksList', id: 'LIST' },
            ]
          : [{ type: 'TasksList', id: 'LIST' }],
    }),

    getTaskById: builder.query<TaskDetail, string>({
      async queryFn(taskId) {
        try {
          const { data: task, error } = await supabase
            .from('tasks')
            .select('*')
            .eq('id', taskId)
            .maybeSingle();

          if (error) return { error: error as any };
          if (!task) return { error: { status: 404, data: 'Task not found' } };

          const [
            assigneesResult,
            creatorResult,
            commentsResult,
            attachmentsResult,
            workingEmployeeResult,
          ] = await Promise.all([
            supabase
              .from('task_assignees')
              .select(
                `
                employee_id,
                employees:employees!task_assignees_employee_id_fkey(
                  name,
                  surname,
                  avatar_url,
                  avatar_metadata
                )
              `,
              )
              .eq('task_id', taskId),

            task.created_by
              ? supabase
                  .from('employees')
                  .select('name, surname, avatar_url, avatar_metadata')
                  .eq('id', task.created_by)
                  .maybeSingle()
              : Promise.resolve({ data: null }),

            supabase
              .from('task_comments')
              .select(
                `
                id,
                task_id,
                employee_id,
                content,
                created_at,
                employees:employees(
                  name,
                  surname,
                  avatar_url,
                  avatar_metadata
                )
              `,
              )
              .eq('task_id', taskId)
              .order('created_at', { ascending: true }),

            supabase
              .from('task_attachments')
              .select(
                `
                id,
                task_id,
                event_file_id,
                is_linked,
                file_name,
                file_url,
                file_type,
                file_size,
                uploaded_by,
                created_at,
                employees:employees(
                  name,
                  surname,
                  avatar_url,
                  avatar_metadata
                )
              `,
              )
              .eq('task_id', taskId)
              .order('created_at', { ascending: false }),

            task.currently_working_by
              ? supabase
                  .from('employees')
                  .select('name, surname, avatar_url, avatar_metadata')
                  .eq('id', task.currently_working_by)
                  .maybeSingle()
              : Promise.resolve({ data: null }),
          ]);

          const taskDetail: TaskDetail = {
            ...task,
            task_assignees: assigneesResult.data || [],
            creator: creatorResult.data,
            comments: commentsResult.data || [],
            attachments: attachmentsResult.data || [],
            currently_working_employee: workingEmployeeResult.data,
            comments_count: commentsResult.data?.length || 0,
          };

          return { data: taskDetail };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      async onCacheEntryAdded(id, { cacheDataLoaded, cacheEntryRemoved, dispatch }) {
        let stop: (() => void) | undefined;
        try {
          await cacheDataLoaded;
          stop = watchTaskChanges(`detail:${id}`, () => {
            return dispatch(tasksApi.endpoints.getTaskById.initiate(id, { subscribe: false, forceRefetch: true })).unwrap();
          }, id);
          await cacheEntryRemoved;
        } catch {
          // The cache entry can be removed before the initial request completes.
        } finally { stop?.(); }
      },
      providesTags: (result, error, id) => [{ type: 'TaskDetail', id }],
    }),

    createTask: builder.mutation<
      TaskListItem,
      {
        title: string;
        description?: string | null;
        priority: 'low' | 'medium' | 'high' | 'urgent';
        board_column: string;
        due_date?: string | null;
        is_private: boolean;
        owner_id: string | null;
        assigned_employees: string[];
        created_by?: string;
        inquiry_id?: string;
      }
    >({
      async queryFn(taskData) {
        try {
          const { data: task, error } = await supabase
          .from('tasks')
          .insert({
            title: taskData.title,
            description: taskData.description || null,
            priority: taskData.priority,
            board_column: taskData.board_column,
            due_date: taskData.due_date || null,
            status: taskData.board_column === 'review' ? 'in_progress' : taskData.board_column,
            is_private: taskData.is_private ?? false,
            event_id: null,
            inquiry_id: taskData.inquiry_id ?? null,
            is_inquiry: false,
            owner_id: taskData.owner_id ?? taskData.created_by ?? null,
            created_by: taskData.created_by ?? null,
          })
          .select()
          .single();

          if (error) return { error: error as any };

          if (taskData.assigned_employees.length > 0) {
            const assignees = [...new Set(taskData.assigned_employees)].map((employee_id) => ({
              task_id: task.id,
              employee_id,
              assigned_by: taskData.created_by,
            }));

            const { data: insertedAssignments, error: assignError } = await supabase
              .from('task_assignees')
              .upsert(assignees, { onConflict: 'task_id,employee_id', ignoreDuplicates: true })
              .select('id');

            if (assignError) return { error: assignError as any };

            await sendTaskAssignmentPush((insertedAssignments || []).map((assignment) => assignment.id));
          }

          return { data: { ...task, task_assignees: [], comments_count: 0 } };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: [{ type: 'TasksList', id: 'LIST' }],
    }),

    updateTask: builder.mutation<
      void,
      {
        id: string;
        title?: string;
        description?: string | null;
        priority?: 'low' | 'medium' | 'high' | 'urgent';
        board_column?: string;
        status?: string;
        due_date?: string | null;
        currently_working_by?: string | null;
        assigned_employees?: string[];
        assigned_by?: string;
      }
    >({
      async queryFn({ id, assigned_employees, assigned_by, ...updates }) {
        try {
          if (updates.board_column !== undefined) updates.status = updates.board_column === 'review' ? 'in_progress' : updates.board_column;
          else if (updates.status !== undefined) updates.board_column = updates.status;
          if (updates.board_column && updates.board_column !== 'in_progress') updates.currently_working_by = null;
          if (Object.keys(updates).length > 0) {
            const { error } = await supabase.from('tasks').update(updates).eq('id', id).select('id').single();

            if (error) return { error: error as any };
          }

          if (assigned_employees !== undefined) {
            const { data: currentAssignments, error: currentAssignmentsError } = await supabase
              .from('task_assignees')
              .select('employee_id')
              .eq('task_id', id);

            if (currentAssignmentsError) return { error: currentAssignmentsError as any };

            const currentEmployeeIds = new Set(
              (currentAssignments || []).map((assignment) => assignment.employee_id),
            );
            const nextEmployeeIds = new Set(assigned_employees);
            const employeeIdsToRemove = [...currentEmployeeIds].filter(
              (employeeId) => !nextEmployeeIds.has(employeeId),
            );
            const employeeIdsToAdd = [...nextEmployeeIds].filter(
              (employeeId) => !currentEmployeeIds.has(employeeId),
            );

            if (employeeIdsToRemove.length > 0) {
              const { error: removeError } = await supabase
                .from('task_assignees')
                .delete()
                .eq('task_id', id)
                .in('employee_id', employeeIdsToRemove);

              if (removeError) return { error: removeError as any };
            }

            if (employeeIdsToAdd.length > 0) {
              const assignees = employeeIdsToAdd.map((employee_id) => ({
                task_id: id,
                employee_id,
                assigned_by,
              }));

              const { data: insertedAssignments, error: assignError } = await supabase
                .from('task_assignees')
                .upsert(assignees, { onConflict: 'task_id,employee_id', ignoreDuplicates: true })
                .select('id');

              if (assignError) return { error: assignError as any };

              await sendTaskAssignmentPush(
                (insertedAssignments || []).map((assignment) => assignment.id),
              );
            }
          }

          return { data: undefined };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      async onQueryStarted({ id, ...updates }, { dispatch, getState, queryFulfilled }) {
        const column = updates.board_column ?? updates.status;
        const workingBy = column && column !== 'in_progress' ? null : updates.currently_working_by;
        const patches = tasksApi.util.selectCachedArgsForQuery(getState(), 'getTasksList').map((scope) =>
          dispatch(tasksApi.util.updateQueryData('getTasksList', scope, (draft) => {
            const task = draft.find((item) => item.id === id);
            if (!task) return;
            if (column) { task.board_column = column; task.status = column === 'review' ? 'in_progress' : column; }
            if (workingBy !== undefined) task.currently_working_by = workingBy;
          })),
        );
        patches.push(dispatch(tasksApi.util.updateQueryData('getTaskById', id, (task) => {
          if (column) { task.board_column = column; task.status = column === 'review' ? 'in_progress' : column; }
          if (workingBy !== undefined) task.currently_working_by = workingBy;
        })));
        try { await queryFulfilled; }
        catch { patches.forEach((patch) => patch.undo()); }
      },
      invalidatesTags: (result, error, { id }) => [
        { type: 'TasksList', id: 'LIST' },
        { type: 'TaskDetail', id },
      ],
    }),

    deleteTask: builder.mutation<void, string>({
      async queryFn(taskId) {
        try {
          const { error } = await supabase.from('tasks').delete().eq('id', taskId);

          if (error) return { error: error as any };

          return { data: undefined };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: (result, error, id) => [
        { type: 'TasksList', id: 'LIST' },
        { type: 'TaskDetail', id },
      ],
    }),

    addComment: builder.mutation<void, { task_id: string; employee_id: string; content: string }>({
      async queryFn(commentData) {
        try {
          const { error } = await supabase.from('task_comments').insert(commentData);

          if (error) return { error: error as any };

          return { data: undefined };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: (result, error, { task_id }) => [
        { type: 'TaskDetail', id: task_id },
        { type: 'TaskComments', id: task_id },
      ],
    }),

    deleteComment: builder.mutation<void, { commentId: string; taskId: string }>({
      async queryFn({ commentId }) {
        try {
          const { error } = await supabase.from('task_comments').delete().eq('id', commentId);

          if (error) return { error: error as any };

          return { data: undefined };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: (result, error, { taskId }) => [
        { type: 'TaskDetail', id: taskId },
        { type: 'TaskComments', id: taskId },
      ],
    }),

    deleteAttachment: builder.mutation<
      void,
      { attachmentId: string; taskId: string; fileUrl: string | null; isLinked: boolean }
    >({
      async queryFn({ attachmentId, fileUrl, isLinked }) {
        try {
          if (!isLinked && fileUrl) {
            const filePath = fileUrl.split('/event-files/')[1];
            if (filePath) {
              await supabase.storage.from('event-files').remove([filePath]);
            }
          }

          const { error } = await supabase.from('task_attachments').delete().eq('id', attachmentId);

          if (error) return { error: error as any };

          return { data: undefined };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: (result, error, { taskId }) => [
        { type: 'TaskDetail', id: taskId },
        { type: 'TaskAttachments', id: taskId },
      ],
    }),
  }),
});

export const {
  useGetTasksListQuery,
  useGetTaskByIdQuery,
  useCreateTaskMutation,
  useUpdateTaskMutation,
  useDeleteTaskMutation,
  useAddCommentMutation,
  useDeleteCommentMutation,
  useDeleteAttachmentMutation,
} = tasksApi;
