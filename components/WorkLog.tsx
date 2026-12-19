'use client';

import { useState } from 'react';
import type { WorkLogEntry } from '@/lib/model';
import { worklogAddAction, worklogRemoveAction, worklogUpdateAction } from '@/app/actions';

/** A project's work log: what you did and when, newest first. */
export function WorkLog({
  projectId,
  entries,
  timeZone,
  limit,
  editable,
}: {
  projectId: string;
  entries: WorkLogEntry[];
  timeZone: string;
  /** Show only this many, with a "show all" toggle */
  limit?: number;
  editable: boolean;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [all, setAll] = useState(false);

  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const shown = limit && !all ? entries.slice(0, limit) : entries;

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    setError('');
    const res = await fn();
    setBusy(false);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
    return res.ok;
  };

  const add = async () => {
    if (!text.trim()) return;
    if (await run(() => worklogAddAction(projectId, text))) setText('');
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (await run(() => worklogUpdateAction(editing.id, editing.text))) setEditing(null);
  };

  return (
    <div className="wlog">
      {editable && (
        <form
          className="wlog-add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you do?" maxLength={1000} disabled={busy} />
          <button className="btn small" disabled={busy || !text.trim()}>
            Log
          </button>
        </form>
      )}
      {error && <p className="editor-error">{error}</p>}
      {entries.length === 0 && <p className="wlog-empty">No entries yet.</p>}
      <ol className="wlog-list">
        {shown.map((e) => (
          <li key={e.id}>
            <time dateTime={e.at}>{fmt.format(new Date(e.at))}</time>
            {editing?.id === e.id ? (
              <form
                className="wlog-edit"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  saveEdit();
                }}
              >
                <input
                  autoFocus
                  value={editing.text}
                  onChange={(ev) => setEditing({ id: e.id, text: ev.target.value })}
                  onKeyDown={(ev) => ev.key === 'Escape' && setEditing(null)}
                  maxLength={1000}
                  disabled={busy}
                />
              </form>
            ) : (
              <span className="wlog-text">{e.text}</span>
            )}
            {editable && editing?.id !== e.id && (
              <span className="wlog-actions">
                <button type="button" title="Edit" aria-label="Edit entry" onClick={() => setEditing({ id: e.id, text: e.text })}>
                  ✎
                </button>
                <button type="button" title="Delete" aria-label="Delete entry" onClick={() => run(() => worklogRemoveAction(e.id))} disabled={busy}>
                  ×
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
      {limit && entries.length > limit && (
        <button type="button" className="linkish wlog-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${entries.length}`}
        </button>
      )}
    </div>
  );
}
