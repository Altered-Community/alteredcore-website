import type { ReminderMode } from '../../shared/domain/card-catalog.service';

export const REMINDER_STORAGE_KEY = 'acCardReminders';
export const REMINDER_MODES: readonly ReminderMode[] = ['printed', 'beginner', 'expert'];

export function parseReminderMode(raw: string | null | undefined): ReminderMode | null {
  const norm = (raw ?? '').trim().toLowerCase();
  return REMINDER_MODES.includes(norm as ReminderMode) ? (norm as ReminderMode) : null;
}

export function readStoredReminderMode(storage: Storage | undefined): ReminderMode {
  try {
    return parseReminderMode(storage?.getItem(REMINDER_STORAGE_KEY)) ?? 'printed';
  } catch {
    return 'printed';
  }
}

export function writeStoredReminderMode(storage: Storage | undefined, mode: ReminderMode): void {
  try {
    storage?.setItem(REMINDER_STORAGE_KEY, mode);
  } catch {
    /* ignore private-mode or quota errors */
  }
}
