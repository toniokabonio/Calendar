'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { planQuickAddAction, planQuickUpdateAction } from '@/app/actions';

/** The open space of an hour: click it and type a quick task. */
export function QuickHour({ date, hour, hasItems }: { date: string; hour: number; hasItems: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const value = text.trim();
    if (!value) return setEditing(false);
    const res = await planQuickAddAction(date, hour, value);
    if (!res.ok) return setError(res.error);
    setText('');
    setError(null);
    setEditing(false);
    start(() => router.refresh());
  };

  if (!editing) {
    return (
      <button type="button" className={`plan-quick-area ${hasItems ? 'compact' : ''}`} onClick={() => setEditing(true)}>
        <span>＋ Type a quick task, or drop one here</span>
      </button>
    );
  }
  return (
    <div className="plan-quick-edit">
      <input
        autoFocus
        value={text}
        placeholder="Quick task for this hour (only lives here)"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
          }
          if (e.key === 'Escape') {
            setText('');
            setEditing(false);
          }
        }}
        onBlur={save}
      />
      {error && <small className="hint bad">{error}</small>}
    </div>
  );
}

/** A quick task typed into an hour: tick it off, double-click to edit, × to delete. */
export function QuickBlock({ id, text, done }: { id: string; text: string; done: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text);
  const [isDone, setDone] = useState(done);

  const update = async (change: { text?: string; done?: boolean }) => {
    const res = await planQuickUpdateAction(id, change);
    if (res.ok) start(() => router.refresh());
  };

  return (
    <div className={`plan-block quick ${isDone ? 'done' : ''}`} data-plan-id={id} draggable={editing ? undefined : 'true'}>
      <button
        type="button"
        className="check round"
        aria-label={isDone ? 'Mark not done' : 'Mark done'}
        onClick={(e) => {
          e.stopPropagation();
          setDone(!isDone);
          update({ done: !isDone });
        }}
      />
      {editing ? (
        <input
          className="plan-quick-input"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setValue(text);
              setEditing(false);
            }
          }}
          onBlur={() => {
            setEditing(false);
            if (value.trim() && value.trim() !== text) update({ text: value });
            else setValue(text);
          }}
        />
      ) : (
        <span className="plan-block-main" onDoubleClick={() => setEditing(true)} title="Double-click to edit">
          <span className="plan-block-title">{value}</span>
          <span className="plan-item-meta">Quick task · only in this plan</span>
        </span>
      )}
      <button className="plan-remove" data-plan-remove={id} aria-label="Delete quick task" title="Delete">×</button>
    </div>
  );
}
