import 'server-only';
import { invalidateInquiries } from '@/lib/native/inquiries';
import { invalidateMeetings } from '@/lib/native/meetings';
import { invalidateTasks } from '@/lib/native/tasks';
import type { VoiceReply } from './voiceCapture.server';

/** Po zapisie wpisu głosem — odświeżenie list w aplikacjach (spotkania, zadania, lejek zapytań). */
export function invalidateVoiceRecord(result: VoiceReply) {
  if (result.status !== 'created') return;
  if (result.kind === 'meeting') invalidateMeetings();
  else if (result.kind === 'inquiry') invalidateInquiries();
  else if (result.kind === 'task') invalidateTasks();
}
