import 'server-only';
import type { NativeContext } from './auth';
import { registerEventTab } from './eventTabs';
import {
  firstOpenStep,
  parseEventPreparation,
  preparationIssues,
  preparationProgress,
  preparationSteps,
} from '@/lib/CRM/events/eventPreparation';
import { parseScheduleContext } from '@/lib/CRM/events/scheduleContext';

/*
 * Karta eventu na Macu — „Przygotowanie eventu” (zakładka `preparation`): te same kroki, stany, fakty i zakładki co kreator
 * w CRM (`EventPreparationWizard`), policzone tutaj wspólnymi zasadami (`eventPreparation.ts`, kolizje z innymi eventami
 * tego dnia — `scheduleContext.ts`). Dane tokenem pracownika: `get_event_preparation`, `get_event_schedule_context`.
 */
async function preparationTab(ctx: NativeContext, eventId: string) {
  const [prep, day] = await Promise.all([
    ctx.supabase.rpc('get_event_preparation', { p_event_id: eventId }),
    ctx.supabase.rpc('get_event_schedule_context', { p_event_id: eventId }),
  ]);
  if (prep.error) throw prep.error;
  const data = parseEventPreparation(prep.data);
  if (!data) throw new Error('Brak danych przygotowania eventu.');
  const steps = preparationSteps(data, preparationIssues(data, day.error ? null : parseScheduleContext(day.data)));
  return { steps, progress: preparationProgress(steps), current: firstOpenStep(steps) };
}

registerEventTab('preparation', preparationTab);
