'use client';

import { supabase } from '@/lib/supabase/browser';

/**
 * Wywołanie API zadań (`/bridge/native/v1/tasks`) z przeglądarki — to samo co aplikacje (przypisania, powiadomienia,
 * zespół eventu). Używają: zadanie z karteczki tablicy, kroki celów w weekly.
 */
export async function tasksBridge<T>(method: 'GET' | 'POST', query: string, body?: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const response = await fetch(`/bridge/native/v1/tasks${query}`, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja na zadaniu nie powiodła się.');
  return payload as T;
}

/** Nowe zadanie firmowe (albo zadania eventu z `eventId`) — zwraca identyfikator. */
export async function createCrmTask(input: {
  title: string; description?: string; dueDate?: string | null; assignees?: string[]; eventId?: string | null; priority?: 'low' | 'medium' | 'high' | 'urgent';
}): Promise<string> {
  const result = await tasksBridge<{ id: string }>('POST', '', {
    op: 'save',
    board: input.eventId ? 'event' : 'company',
    ...(input.eventId ? { eventId: input.eventId } : {}),
    data: { title: input.title, description: input.description || '', dueDate: input.dueDate || null, boardColumn: 'todo', priority: input.priority || 'medium' },
    assignees: input.assignees || [],
  });
  return result.id;
}
