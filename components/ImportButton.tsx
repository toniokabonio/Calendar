'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { importTodoistAction } from '@/app/actions';
import type { ImportSummary } from '@/lib/importTodoist';

export function ImportButton({ again }: { again: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState('');

  const run = async () => {
    setState('running');
    const res = await importTodoistAction();
    if (!res.ok) {
      setError(res.error);
      setState('error');
      return;
    }
    setSummary(res.value ?? null);
    setState('done');
    router.refresh();
  };

  return (
    <div className="import">
      <button className="btn primary" onClick={run} disabled={state === 'running'}>
        {state === 'running' ? 'Copying from Todoist…' : again ? 'Copy from Todoist again' : 'Copy everything from Todoist'}
      </button>
      {state === 'error' && <p className="editor-error">{error}</p>}
      {state === 'done' && summary && (
        <div className="import-result">
          <p>
            Copied <b>{summary.clients}</b> clients, <b>{summary.projects}</b> projects, <b>{summary.tasks}</b> tasks and{' '}
            <b>{summary.comments}</b> comments.
          </p>
          {summary.unreadRepeats.length > 0 && (
            <div className="warnings">
              These repeating tasks use a rule the app can't read yet, so they won't repeat until you edit the rule:
              <ul>
                {summary.unreadRepeats.map((r) => (
                  <li key={r.title}>
                    {r.title} <i>({r.rule})</i>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
