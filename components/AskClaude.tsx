'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { askClaudeAction, undoAskAction } from '@/app/actions';

type Turn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; done: string[]; failed: string[]; undoId?: string; undone?: boolean; setup?: boolean; error?: boolean };

const EXAMPLES = {
  claude: [
    'Add "Send layout to Wythe" to Book of Capers, due Friday',
    'Log on Hopewell: inked pages 3 and 4',
    'Plan "Layout fancying" for 2pm tomorrow',
    "What's due this week?",
  ],
  commands: ['add Send layout to Wythe to Book of Capers friday', 'log Hopewell: inked pages 3 and 4', 'plan Layout fancying 2pm tomorrow', 'due this week', 'help'],
};

/**
 * The Q box: type a command (free) or, with Claude switched on, a request in
 * plain words; the changes are made right away and each answer can be undone.
 */
export function AskClaude({ mode }: { mode: 'commands' | 'claude' }) {
  const claude = mode === 'claude';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const open = useCallback(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target as HTMLElement).isContentEditable) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        open();
      }
    };
    const onClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('[data-ask-claude]')) {
        e.preventDefault();
        open();
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns, busy]);

  const send = async (request: string) => {
    const q = request.trim();
    if (!q || busy) return;
    const history = turns
      .filter((t) => !(t.role === 'assistant' && (t.error || t.setup)))
      .map((t) => ({
        role: t.role,
        text: t.role === 'assistant' && t.done.length ? `${t.text}\n(Changes made: ${t.done.join('; ')})` : t.text,
      }));
    setTurns((cur) => [...cur, { role: 'user', text: q }]);
    setText('');
    setBusy(true);
    const res = await askClaudeAction(q, history).catch(() => ({ ok: false as const, error: 'The planner didn\'t answer. Is it still running?' }));
    setBusy(false);
    setTurns((cur) => [
      ...cur,
      res.ok
        ? { role: 'assistant', text: res.value.reply, done: res.value.done, failed: res.value.failed, undoId: res.value.undoId }
        : { role: 'assistant', text: res.error, done: [], failed: [], setup: 'setup' in res && res.setup, error: true },
    ]);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const undo = async (i: number, id: string) => {
    setBusy(true);
    const res = await undoAskAction(id);
    setBusy(false);
    setTurns((cur) =>
      cur.map((t, j) =>
        j === i && t.role === 'assistant' ? (res.ok ? { ...t, undone: true } : { ...t, failed: [...t.failed, res.error] }) : t,
      ),
    );
  };

  return (
    <dialog ref={dialogRef} className="ask" onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}>
      <div className="ask-inner">
        <header className="ask-head">
          <h2>
            <span className="ask-mark" aria-hidden>{claude ? '✦' : '›'}</span> {claude ? 'Ask Claude' : 'Quick command'}
          </h2>
          <div className="ask-head-actions">
            {turns.length > 0 && (
              <button type="button" className="linkish" onClick={() => setTurns([])} disabled={busy}>
                {claude ? 'New conversation' : 'Clear'}
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => dialogRef.current?.close()}>
              ×
            </button>
          </div>
        </header>

        <div className="ask-list" ref={listRef}>
          {turns.length === 0 && (
            <div className="ask-empty">
              <p>
                {claude
                  ? 'Tell me what to change in your planner: add or move to-dos, log work, plan hours, tag Priority.'
                  : 'Add, finish or move to-dos, log work and plan hours by typing a short command. Type "help" for the full list.'}
              </p>
              <div className="ask-examples">
                {EXAMPLES[mode].map((ex) => (
                  <button key={ex} type="button" onClick={() => setText(ex)}>
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) =>
            t.role === 'user' ? (
              <div key={i} className="ask-turn you">
                {t.text}
              </div>
            ) : (
              <div key={i} className={`ask-turn claude ${t.error ? 'is-error' : ''} ${t.undone ? 'is-undone' : ''}`}>
                {t.text && <p>{t.text}</p>}
                {t.setup && (
                  <p>
                    <a href="/settings#ask-claude">Open Settings › Ask Claude</a>
                  </p>
                )}
                {t.done.length > 0 && (
                  <ul className="ask-done">
                    {t.done.map((d, j) => (
                      <li key={j}>{d}</li>
                    ))}
                  </ul>
                )}
                {t.failed.length > 0 && (
                  <ul className="ask-failed">
                    {t.failed.map((d, j) => (
                      <li key={j}>{d}</li>
                    ))}
                  </ul>
                )}
                {t.undoId &&
                  (t.undone ? (
                    <span className="ask-undone">Undone</span>
                  ) : (
                    <button type="button" className="btn small" onClick={() => undo(i, t.undoId!)} disabled={busy}>
                      Undo
                    </button>
                  ))}
              </div>
            ),
          )}
          {busy && <div className="ask-turn claude ask-working">Working…</div>}
        </div>

        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <textarea
            ref={inputRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
            placeholder={claude ? 'e.g. Add "Color flats" to Punderworld, due Tuesday' : 'e.g. add Color flats to Punderworld tuesday  ·  "help" lists the commands'}
            maxLength={2000}
            disabled={busy}
          />
          <button className="btn primary" disabled={busy || !text.trim()}>
            Send
          </button>
        </form>
      </div>
    </dialog>
  );
}
