'use client';

import { useState } from 'react';
import { noteAddAction, noteRemoveAction, noteUpdateAction } from '@/app/actions';

const PLACEHOLDER = '- A bullet\n  - A sub-bullet (two spaces in)\n# A heading';

function NoteForm({
  title: startTitle,
  text: startText,
  date: startDate,
  submitLabel,
  onSave,
  onCancel,
}: {
  title: string;
  text: string;
  date?: string;
  submitLabel: string;
  onSave: (title: string, text: string, date?: string) => Promise<{ ok: boolean; error?: string }>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(startTitle);
  const [text, setText] = useState(startText);
  const [date, setDate] = useState(startDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    const res = await onSave(title, text, date);
    setBusy(false);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
  };

  return (
    <form
      className="note-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="note-form-row">
        <input className="note-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Meeting notes" maxLength={200} autoFocus disabled={busy} />
        {date !== undefined && <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={busy} aria-label="Day" />}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={PLACEHOLDER} rows={Math.min(18, Math.max(5, text.split('\n').length + 1))} disabled={busy} />
      {error && <p className="editor-error">{error}</p>}
      <div className="note-form-foot">
        <span className="kbd-hint">⌘↩ to save · Esc to cancel</span>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy || !text.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

/** "New notes" button and form, for today unless you pick another day. */
export function NewNote({ today }: { today: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn note-new" onClick={() => setOpen(true)}>
        ＋ New notes
      </button>
    );
  }
  return (
    <div className="note-card editing">
      <NoteForm
        title=""
        text=""
        date={today}
        submitLabel="Save notes"
        onCancel={() => setOpen(false)}
        onSave={async (title, text, date) => {
          const res = await noteAddAction(title, text, date);
          if (res.ok) setOpen(false);
          return res;
        }}
      />
    </div>
  );
}

/** One set of notes: shown as drawn on the server, or as a form while you edit. */
export function NoteCard({ id, title, text, editable, children }: { id: string; title: string; text: string; editable: boolean; children: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  if (editing) {
    return (
      <article className="note-card editing">
        <NoteForm
          title={title}
          text={text}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSave={async (t, x) => {
            const res = await noteUpdateAction(id, t, x);
            if (res.ok) setEditing(false);
            return res;
          }}
        />
      </article>
    );
  }
  return (
    <article className="note-card">
      <header className="note-head">
        <h3>{title}</h3>
        {editable && (
          <span className="note-actions">
            {confirming ? (
              <>
                <span>Delete these notes?</span>
                <button
                  type="button"
                  className="btn small danger confirm"
                  onClick={async () => {
                    const res = await noteRemoveAction(id);
                    if (!res.ok) setError(res.error);
                    setConfirming(false);
                  }}
                >
                  Delete
                </button>
                <button type="button" className="btn small ghost" onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <>
                <button type="button" title="Edit" aria-label="Edit notes" onClick={() => setEditing(true)}>
                  ✎
                </button>
                <button type="button" title="Delete" aria-label="Delete notes" onClick={() => setConfirming(true)}>
                  ×
                </button>
              </>
            )}
          </span>
        )}
      </header>
      {error && <p className="editor-error">{error}</p>}
      {children}
    </article>
  );
}
