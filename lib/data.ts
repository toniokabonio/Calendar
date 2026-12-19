import 'server-only';
import type { PlannerData } from './model';
import { loadTodoist } from './todoist';
import { loadCalendars } from './calendar';
import { demoData } from './demo';
import { hasStorage } from './docstore';
import { loadStore, storeHasData } from './store';
import { calendarUrls, todoistToken } from './localsettings';

export type Mode = 'app' | 'live' | 'demo';

/** Where tasks come from: the app's own storage once something is in it, else Todoist, else sample data. */
export async function currentMode(): Promise<Mode> {
  if (process.env.DEMO === '1') return 'demo';
  if (hasStorage() && (await storeHasData())) return 'app';
  if (await todoistToken()) return 'live';
  return 'demo';
}

export async function loadPlanner(fromKey: string, toKey: string): Promise<PlannerData> {
  const warnings: string[] = [];
  let mode: Mode;
  try {
    mode = await currentMode();
  } catch (err) {
    warnings.push(`Couldn't reach storage: ${(err as Error).message}`);
    mode = (await todoistToken()) ? 'live' : 'demo';
  }
  if (mode === 'demo') return { ...demoData(), warnings };

  const urls = await calendarUrls();
  const tasksPromise =
    mode === 'app'
      ? loadStore().catch((err: Error) => {
          warnings.push(`Couldn't read your tasks: ${err.message}`);
          return { clients: [], projects: [], tasks: [], worklog: [], eventNotes: {} };
        })
      : loadTodoist((await todoistToken())!).catch((err: Error) => {
          warnings.push(`Couldn't read Todoist: ${err.message}`);
          return { clients: [], projects: [], tasks: [] };
        });
  const [loaded, cal] = await Promise.all([
    tasksPromise,
    urls.length ? loadCalendars(urls, fromKey, toKey) : Promise.resolve({ events: [], warnings: [] }),
  ]);
  warnings.push(...cal.warnings);
  const { eventNotes, movedAt, ...tasks } = { eventNotes: {} as Record<string, { text: string }>, movedAt: undefined as string | undefined, ...loaded };
  if (movedAt) {
    const when = new Date(movedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: process.env.APP_TIMEZONE || 'America/New_York' });
    warnings.unshift(`This online copy moved to your Mac on ${when}. Use Studio Planner on your Mac: changes made here won't reach it.`);
  }
  const events = cal.events.map((e) => (eventNotes[e.noteKey] ? { ...e, note: eventNotes[e.noteKey].text } : e));
  return { ...tasks, events, source: mode, warnings, loadedAt: new Date().toISOString() };
}
