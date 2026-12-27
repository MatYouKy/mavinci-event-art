import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import {
  WeeklyError, weeklyDirectionSave, weeklyGoalArchive, weeklyGoalOrder, weeklyGoalSave, weeklyMemberSave, weeklyNotesSave, weeklyOverview, weeklyStepLink,
  weeklyStepUnlink,
} from '@/lib/weekly/weekly.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Weekly i cele firmy (u563): GET op=overview[&week=YYYY-MM-DD] (kierunek, cele z krokami, notatki, przegląd tygodnia);
 * POST op=direction {vision, mission, values} | goalSave {id?, title, description, serves, ownerId, targetDate, status, color} |
 * goalArchive {id} | goalOrder {ids} | stepLink {goalId, taskId} | stepUnlink {goalId, taskId} | notes {week, notes, decisions} | member {employeeId, remove?} (uczestnicy weekly, u567).
 */

const failure = (message: string, status = 400) => nativeJson({ error: message }, status);
const handle = (error: unknown, fallback: string) => {
  if (error instanceof WeeklyError) return failure(error.message, error.status);
  console.error('[native-weekly]', error);
  return failure(fallback, 500);
};

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  try {
    if (params.get('op') === 'overview') return nativeJson(await weeklyOverview(ctx, params));
    return failure('Nieznana operacja.');
  } catch (error) {
    return handle(error, 'Nie udało się pobrać weekly.');
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  let body: Record<string, any>;
  try {
    body = await readJson(request, 200_000);
  } catch {
    return failure('Nieprawidłowe dane.');
  }
  try {
    switch (String(body.op || '')) {
      case 'direction': return nativeJson(await weeklyDirectionSave(ctx, body));
      case 'goalSave': return nativeJson(await weeklyGoalSave(ctx, body));
      case 'goalArchive': return nativeJson(await weeklyGoalArchive(ctx, body));
      case 'goalOrder': return nativeJson(await weeklyGoalOrder(ctx, body));
      case 'stepLink': return nativeJson(await weeklyStepLink(ctx, body));
      case 'stepUnlink': return nativeJson(await weeklyStepUnlink(ctx, body));
      case 'notes': return nativeJson(await weeklyNotesSave(ctx, body));
      case 'member': return nativeJson(await weeklyMemberSave(ctx, body));
      default: return failure('Nieznana operacja.');
    }
  } catch (error) {
    return handle(error, 'Nie udało się zapisać zmian.');
  }
}
