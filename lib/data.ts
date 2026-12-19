import 'server-only';
import type { PlannerData } from './model';
import { loadTodoist } from './todoist';
import { loadCalendars } from './calendar';
import { demoData } from './demo';

export function isDemo(): boolean {
  return process.env.DEMO === '1' || !process.env.TODOIST_TOKEN;
}

/** Loads tasks from Todoist and events between two local dates from Google Calendar. */
export async function loadPlanner(fromKey: string, toKey: string): Promise<PlannerData> {
  if (isDemo()) return demoData();

  const warnings: string[] = [];
  const urls = (process.env.GCAL_ICS_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const [todo, cal] = await Promise.all([
    loadTodoist(process.env.TODOIST_TOKEN!).catch((err: Error) => {
      warnings.push(`Couldn't read Todoist: ${err.message}`);
      return { clients: [], projects: [], tasks: [] };
    }),
    urls.length ? loadCalendars(urls, fromKey, toKey) : Promise.resolve({ events: [], warnings: [] }),
  ]);
  warnings.push(...cal.warnings);
  return { ...todo, events: cal.events, source: 'live', warnings, loadedAt: new Date().toISOString() };
}
