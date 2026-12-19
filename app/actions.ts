'use server';

import { revalidatePath } from 'next/cache';
import type { Priority, SectionKind } from '@/lib/model';
import * as store from '@/lib/store';
import { currentMode } from '@/lib/data';
import { importFromTodoist, type ImportSummary } from '@/lib/importTodoist';
import { hasStorage } from '@/lib/docstore';
import { parseCalendarUrls, settingsEditable, todoistToken, writeLocalSettings } from '@/lib/localsettings';

type Result<T = undefined> = { ok: true; value?: T } | { ok: false; error: string };

async function guard<T>(fn: () => Promise<T>, { read = false } = {}): Promise<Result<T>> {
  try {
    if ((await currentMode()) !== 'app') return { ok: false, error: 'Import your Todoist data first (Settings).' };
    const value = await fn();
    // A change sends the updated page back with this same response.
    if (!read) revalidatePath('/', 'layout');
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export interface TaskFields {
  title?: string;
  projectId?: string;
  section?: SectionKind;
  priority?: Priority;
  flagged?: boolean;
  dueDate?: string | null;
  dueMinutes?: number | null;
  durationMinutes?: number | null;
  recurrence?: string | null;
  notes?: string | null;
  parentId?: string | null;
}

export async function getTaskAction(id: string) {
  return guard(() => store.getTask(id), { read: true });
}

export async function createTaskAction(fields: TaskFields & { title: string; projectId: string }) {
  return guard(() => store.createTask(fields));
}

export async function updateTaskAction(id: string, fields: TaskFields) {
  return guard(() => store.updateTask(id, fields));
}

export async function completeTaskAction(id: string) {
  return guard(() => store.completeTask(id));
}

export async function reopenTaskAction(id: string) {
  return guard(() => store.reopenTask(id));
}

export async function deleteTaskAction(id: string) {
  return guard(() => store.deleteTask(id));
}

export async function addCommentAction(taskId: string, body: string) {
  return guard(() => store.addComment(taskId, body));
}

export async function setProjectFlagAction(id: string, flagged: boolean) {
  return guard(() => store.setProjectFlag(id, flagged));
}

export async function reorderProjectsAction(clientId: string, ids: string[]) {
  return guard(() => store.reorderProjects(clientId, ids));
}

export async function planAddAction(date: string, hour: number, taskId: string) {
  return guard(() => store.addPlanBlock(date, hour, taskId));
}

export async function planQuickAddAction(date: string, hour: number, text: string) {
  return guard(() => store.addQuickBlock(date, hour, text));
}

export async function planQuickUpdateAction(id: string, change: { text?: string; done?: boolean }) {
  return guard(() => store.updateQuickBlock(id, change));
}

export async function planMoveAction(id: string, date: string, hour: number) {
  return guard(() => store.movePlanBlock(id, date, hour));
}

export async function planRemoveAction(id: string) {
  return guard(() => store.removePlanBlock(id));
}

export async function planLogAction(id: string, logged: boolean) {
  return guard(() => store.logPlanBlock(id, logged));
}

export async function worklogAddAction(projectId: string, text: string) {
  return guard(() => store.addWorkLog(projectId, text));
}

export async function worklogUpdateAction(id: string, text: string) {
  return guard(() => store.updateWorkLog(id, text));
}

export async function worklogRemoveAction(id: string) {
  return guard(() => store.removeWorkLog(id));
}

export async function saveEventNoteAction(key: string, text: string) {
  return guard(() => store.setEventNote(key, text));
}

export async function createProjectAction(clientId: string, name: string) {
  return guard(() => store.createProject(clientId, name));
}

export async function createClientAction(name: string) {
  return guard(() => store.createClient(name));
}

export async function importTodoistAction(): Promise<Result<ImportSummary>> {
  try {
    if (!hasStorage()) return { ok: false, error: 'No storage is connected yet.' };
    const token = await todoistToken();
    if (!token) return { ok: false, error: 'Add your Todoist token in Settings first.' };
    const value = await importFromTodoist(token);
    revalidatePath('/', 'layout');
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Mac copy only: saves the calendar links and/or Todoist token typed into Settings. */
export async function saveLocalSettingsAction(fields: { calendars?: string; todoistToken?: string }): Promise<Result<{ calendars: number }>> {
  try {
    if (!settingsEditable()) return { ok: false, error: 'The online copy takes these from Vercel.' };
    const patch: { icsUrls?: string[]; todoistToken?: string } = {};
    if (fields.calendars !== undefined) {
      const urls = parseCalendarUrls(fields.calendars);
      if (fields.calendars.trim() && !urls.length) return { ok: false, error: 'Those don\'t look like calendar addresses (they start with https://).' };
      patch.icsUrls = urls;
    }
    if (fields.todoistToken !== undefined) patch.todoistToken = fields.todoistToken.trim() || undefined;
    await writeLocalSettings(patch);
    revalidatePath('/', 'layout');
    return { ok: true, value: { calendars: patch.icsUrls?.length ?? 0 } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
