import 'server-only';
import { promises as fs } from 'node:fs';

/**
 * Settings you enter in the app itself when it runs on your Mac (online they
 * come from Vercel's environment variables instead). Kept in a private file
 * next to your data; the values are never sent back to the browser.
 */
export type AssistantModel = 'opus' | 'haiku';
export type AssistantMode = 'commands' | 'claude';

interface LocalSettings {
  icsUrls?: string[];
  todoistToken?: string;
  /** Anthropic API key for Ask Claude (the Q box) */
  anthropicKey?: string;
  assistantModel?: AssistantModel;
  /** What the Q box uses: free typed commands, or Claude */
  assistantMode?: AssistantMode;
}

const file = () => (process.env.DATA_FILE ? `${process.env.DATA_FILE}.settings.json` : null);

/** True when the app runs on your Mac and its settings can be edited in Settings. */
export const settingsEditable = () => !!file();

async function read(): Promise<LocalSettings> {
  const f = file();
  if (!f) return {};
  try {
    return JSON.parse(await fs.readFile(f, 'utf8')) as LocalSettings;
  } catch {
    return {};
  }
}

export async function writeLocalSettings(patch: LocalSettings): Promise<void> {
  const f = file();
  if (!f) throw new Error('Settings are set in Vercel for the online copy.');
  const next = { ...(await read()), ...patch };
  const tmp = `${f}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await fs.rename(tmp, f);
}

export async function calendarUrls(): Promise<string[]> {
  const fromEnv = (process.env.GCAL_ICS_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return fromEnv.length ? fromEnv : ((await read()).icsUrls ?? []);
}

export async function todoistToken(): Promise<string | undefined> {
  return process.env.TODOIST_TOKEN || (await read()).todoistToken || undefined;
}

/** Accepts addresses separated by commas, spaces or new lines; keeps only http(s) ones. */
export function parseCalendarUrls(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/^webcal:\/\//i, 'https://'))
    .filter((s) => /^https?:\/\/\S+$/i.test(s));
}

/**
 * The Q box: free typed commands unless you switch to Claude (saving a key
 * switches to Claude); the API key if one was saved, and which Claude model.
 */
export async function assistantSettings(): Promise<{ apiKey?: string; model: AssistantModel; keySaved: boolean; mode: AssistantMode }> {
  const saved = await read();
  const apiKey = saved.anthropicKey || undefined;
  const envModel = process.env.ASSISTANT_MODEL === 'haiku' ? 'haiku' : undefined;
  const mode = saved.assistantMode ?? (apiKey || process.env.ANTHROPIC_API_KEY ? 'claude' : 'commands');
  return { apiKey, model: saved.assistantModel ?? envModel ?? 'opus', keySaved: !!apiKey, mode };
}
