import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import {
  WeeklyError, weeklyDirectionSave, weeklyGoalArchive, weeklyGoalOrder, weeklyGoalSave, weeklyMemberSave, weeklyNotesSave, weeklyOverview, weeklyStepLink,
  weeklyStepUnlink,
} from '@/lib/weekly/weekly.server';
import { signalWeeklyScreens } from '@/lib/screens/screens.server';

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
    const op = String(body.op || '');
    let result: unknown;
    switch (op) {
      case 'direction': result = await weeklyDirectionSave(ctx, body); break;
      case 'goalSave': result = await weeklyGoalSave(ctx, body); break;
      case 'goalArchive': result = await weeklyGoalArchive(ctx, body); break;
      case 'goalOrder': result = await weeklyGoalOrder(ctx, body); break;
      case 'stepLink': result = await weeklyStepLink(ctx, body); break;
      case 'stepUnlink': result = await weeklyStepUnlink(ctx, body); break;
      case 'notes': result = await weeklyNotesSave(ctx, body); break;
      case 'member': return nativeJson(await weeklyMemberSave(ctx, body));
      default: return failure('Nieznana operacja.');
    }
    // Ekrany TV z weekly odświeżają się od razu — także po zmianie z aplikacji na Maca (u576).
    await signalWeeklyScreens().catch(() => undefined);
    return nativeJson(result);
  } catch (error) {
    return handle(error, 'Nie udało się zapisać zmian.');
  }
}
