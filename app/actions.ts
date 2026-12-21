'use server';

import { revalidatePath } from 'next/cache';
import type { Priority, SectionKind } from '@/lib/model';
import * as store from '@/lib/store';
import { currentMode } from '@/lib/data';
import { importFromTodoist, type ImportSummary } from '@/lib/importTodoist';
import { hasStorage } from '@/lib/docstore';
import { parseCalendarUrls, settingsEditable, todoistToken, writeLocalSettings, type AssistantMode, type AssistantModel } from '@/lib/localsettings';
import { answerRequest, AssistantSetupError, undoRequest, type AssistantResult } from '@/lib/assistant';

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

export async function noteAddAction(title: string, text: string, date?: string) {
  return guard(() => store.addNote({ title, text, date }));
}

export async function noteUpdateAction(id: string, title: string, text: string) {
  return guard(() => store.updateNote(id, { title, text }));
}

export async function noteRemoveAction(id: string) {
  return guard(() => store.removeNote(id));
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

// ---------- Ask Claude (the Q box) ----------

export async function askClaudeAction(
  text: string,
  history: { role: 'user' | 'assistant'; text: string }[],
): Promise<{ ok: true; value: AssistantResult } | { ok: false; error: string; setup?: boolean }> {
  try {
    if ((await currentMode()) !== 'app') return { ok: false, error: 'Import your Todoist data first (Settings).' };
    const value = await answerRequest(String(text ?? ''), Array.isArray(history) ? history.filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string') : []);
    // Only redraw the page when something changed.
    if (value.done.length) revalidatePath('/', 'layout');
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: (err as Error).message, setup: err instanceof AssistantSetupError };
  }
}

export async function undoAskAction(id: string) {
  return guard(() => undoRequest(String(id)));
}

export async function saveAssistantSettingsAction(fields: { apiKey?: string; model?: AssistantModel; mode?: AssistantMode }): Promise<Result> {
  try {
    if (!settingsEditable()) return { ok: false, error: 'The online copy takes these from Vercel.' };
    const patch: { anthropicKey?: string; assistantModel?: AssistantModel; assistantMode?: AssistantMode } = {};
    if (fields.apiKey !== undefined) {
      const key = fields.apiKey.trim();
      if (key && !/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) return { ok: false, error: 'That doesn\'t look like an Anthropic API key (it starts with sk-ant-).' };
      patch.anthropicKey = key || undefined;
      // Saving a key turns Claude on; removing it goes back to the free commands.
      patch.assistantMode = key ? 'claude' : 'commands';
    }
    if (fields.mode === 'commands' || fields.mode === 'claude') patch.assistantMode = fields.mode;
    if (fields.model === 'opus' || fields.model === 'haiku') patch.assistantModel = fields.model;
    await writeLocalSettings(patch);
    revalidatePath('/settings');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
