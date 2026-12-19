'use client';

import { useState } from 'react';
import { saveLocalSettingsAction } from '@/app/actions';

/** Mac copy only: calendar links and Todoist token, saved in a private file on the Mac. */
export function LocalSettingsForm({ calendars, hasToken }: { calendars: number; hasToken: boolean }) {
  const [urls, setUrls] = useState('');
  const [token, setToken] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' | 'error'; text?: string }>({ kind: 'idle' });

  const save = async (fields: { calendars?: string; todoistToken?: string }, done: string) => {
    setState({ kind: 'saving' });
    const res = await saveLocalSettingsAction(fields);
    if (!res.ok) return setState({ kind: 'error', text: res.error });
    setUrls('');
    setToken('');
    setState({ kind: 'saved', text: done });
  };

  return (
    <div className="local-settings">
      <label className="field">
        <span>
          Google Calendar addresses{' '}
          <em className="muted">{calendars ? `(${calendars} connected; pasting new ones replaces them)` : '(none yet)'}</em>
        </span>
        <textarea
          rows={3}
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics (one per line)"
          spellCheck={false}
          autoComplete="off"
        />
        <small className="muted">
          In Google Calendar on the web: Settings › click a calendar under &quot;Settings for my calendars&quot; › Integrate calendar ›
          Secret address in iCal format.
        </small>
      </label>
      <button
        className="btn primary"
        disabled={!urls.trim() || state.kind === 'saving'}
        onClick={() => save({ calendars: urls }, 'Calendars saved.')}
      >
        Save calendars
      </button>

      <label className="field">
        <span>
          Todoist token <em className="muted">{hasToken ? '(set)' : '(only needed to copy from Todoist again)'}</em>
        </span>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <div className="row-gap">
        <button className="btn" disabled={!token.trim() || state.kind === 'saving'} onClick={() => save({ todoistToken: token }, 'Token saved.')}>
          Save token
        </button>
        {hasToken && (
          <button className="btn" disabled={state.kind === 'saving'} onClick={() => save({ todoistToken: '' }, 'Token removed.')}>
            Remove token
          </button>
        )}
      </div>
      {state.kind === 'saved' && <p className="ok-text">{state.text}</p>}
      {state.kind === 'error' && <p className="editor-error">{state.text}</p>}
    </div>
  );
}
