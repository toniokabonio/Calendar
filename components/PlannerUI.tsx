'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Client, Priority, SectionKind, SubProject } from '@/lib/model';
import {
  addCommentAction,
  completeTaskAction,
  createTaskAction,
  deleteTaskAction,
  getTaskAction,
  reopenTaskAction,
  updateTaskAction,
} from '@/app/actions';
import { matchProject, parseQuickAdd } from '@/lib/quickadd';
import { parseRule } from '@/lib/recurrence';
import { formatMinutes, shortDate } from '@/lib/time';

const HOUR_PX = 48;

interface Option {
  id: string;
  name: string;
  clientName: string;
  color: string;
}

interface Draft {
  id?: string;
  title: string;
  projectId: string;
  section: SectionKind;
  priority: Priority;
  dueDate: string;
  dueTime: string;
  durationMinutes: string;
  recurrence: string;
  notes: string;
  parentId?: string;
  comments?: { id: string; body: string; postedAt: string }[];
}

interface Toast {
  text: string;
  undoId?: string;
}

const toTime = (m?: number | null) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const fromTime = (s: string) => {
  if (!s) return null;
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};

export function PlannerUI({
  editable,
  clients,
  projects,
  today,
}: {
  editable: boolean;
  clients: Client[];
  projects: SubProject[];
  today: string;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [comment, setComment] = useState('');
  const [, startTransition] = useTransition();

  const options: Option[] = useMemo(() => {
    const out: Option[] = [];
    for (const c of clients) {
      out.push({ id: c.id, name: c.name, clientName: c.name, color: c.color });
      for (const p of projects.filter((p) => p.clientId === c.id)) {
        out.push({ id: p.id, name: p.name, clientName: c.name, color: c.color });
      }
    }
    return out;
  }, [clients, projects]);
  const defaultProject = options.find((o) => o.clientName === 'Inbox')?.id ?? options[0]?.id ?? '';

  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);

  const showToast = useCallback((t: Toast) => {
    setToast(t);
    window.setTimeout(() => setToast((cur) => (cur === t ? null : cur)), 6000);
  }, []);

  const openNew = useCallback(
    (defaults: Partial<Draft> = {}) => {
      setError(null);
      setConfirmDelete(false);
      setDraft({
        title: '',
        projectId: defaults.projectId || defaultProject,
        section: defaults.section ?? 'todo',
        priority: 4,
        dueDate: defaults.dueDate ?? '',
        dueTime: defaults.dueTime ?? '',
        durationMinutes: '',
        recurrence: '',
        notes: '',
        parentId: defaults.parentId,
      });
      dialogRef.current?.showModal();
    },
    [defaultProject],
  );

  const openEdit = useCallback(async (id: string) => {
    setError(null);
    setConfirmDelete(false);
    setComment('');
    const res = await getTaskAction(id);
    if (!res.ok || !res.value) {
      setError(res.ok ? 'Task not found' : res.error);
      return;
    }
    const t = res.value;
    setDraft({
      id: t.id,
      title: t.title,
      projectId: t.projectId,
      section: t.section,
      priority: t.priority,
      dueDate: t.dueDate ?? '',
      dueTime: toTime(t.dueMinutes),
      durationMinutes: t.durationMinutes ? String(t.durationMinutes) : '',
      recurrence: t.recurrence ?? '',
      notes: t.notes ?? '',
      parentId: t.parentId,
      comments: t.comments,
    });
    dialogRef.current?.showModal();
  }, []);

  const complete = useCallback(
    async (id: string, el?: Element | null) => {
      el?.classList.add('is-done');
      const res = await completeTaskAction(id);
      if (!res.ok) {
        el?.classList.remove('is-done');
        showToast({ text: res.error });
        return;
      }
      const next = res.value?.nextDate;
      if (next) el?.classList.remove('is-done');
      showToast(next ? { text: `Repeats · next ${shortDate(next)}` } : { text: 'Task completed', undoId: id });
      refresh();
    },
    [refresh, showToast],
  );

  // Clicks, keyboard and drag-and-drop on the server-rendered views.
  useEffect(() => {
    if (!editable) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element;
      const done = target.closest('[data-complete]');
      if (done) {
        e.preventDefault();
        e.stopPropagation();
        complete(done.getAttribute('data-complete')!, done.closest('[data-task-id]'));
        return;
      }
      const add = target.closest('[data-new-task]');
      if (add) {
        e.preventDefault();
        openNew({
          projectId: add.getAttribute('data-project') ?? undefined,
          section: (add.getAttribute('data-section') as SectionKind) ?? undefined,
          dueDate: add.getAttribute('data-date') ?? undefined,
        });
        return;
      }
      const task = target.closest('[data-task-id]');
      if (task && !target.closest('a[data-external]')) {
        e.preventDefault();
        openEdit(task.getAttribute('data-task-id')!);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (dialogRef.current?.open) return;
      if (e.key === 'q' || e.key === 'n') {
        e.preventDefault();
        openNew();
      }
    };

    let dragId: string | null = null;
    const zoneOf = (el: Element | null) => el?.closest('[data-drop-date], [data-drop-project]') as HTMLElement | null;
    const onDragStart = (e: DragEvent) => {
      const t = (e.target as Element).closest('[data-task-id][draggable="true"]');
      if (!t) return;
      dragId = t.getAttribute('data-task-id');
      e.dataTransfer?.setData('text/plain', dragId ?? '');
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      document.body.classList.add('dragging');
    };
    const onDragOver = (e: DragEvent) => {
      if (!dragId) return;
      const zone = zoneOf(e.target as Element);
      if (!zone) return;
      e.preventDefault();
      document.querySelectorAll('.drop-hover').forEach((n) => n !== zone && n.classList.remove('drop-hover'));
      zone.classList.add('drop-hover');
    };
    const onDragEnd = () => {
      dragId = null;
      document.body.classList.remove('dragging');
      document.querySelectorAll('.drop-hover').forEach((n) => n.classList.remove('drop-hover'));
    };
    const onDrop = async (e: DragEvent) => {
      const id = dragId;
      const zone = zoneOf(e.target as Element);
      onDragEnd();
      if (!id || !zone) return;
      e.preventDefault();
      let fields: Parameters<typeof updateTaskAction>[1];
      if (zone.dataset.dropProject) {
        fields = { projectId: zone.dataset.dropProject, ...(zone.dataset.dropSection ? { section: zone.dataset.dropSection as SectionKind } : {}) };
      } else if (zone.dataset.dropTimed) {
        const rect = zone.getBoundingClientRect();
        const startHour = Number(zone.dataset.startHour);
        const raw = startHour * 60 + ((e.clientY - rect.top) / HOUR_PX) * 60;
        const minutes = Math.max(0, Math.min(1425, Math.round(raw / 15) * 15));
        fields = { dueDate: zone.dataset.dropDate, dueMinutes: minutes };
      } else {
        fields = { dueDate: zone.dataset.dropDate, dueMinutes: null };
      }
      const res = await updateTaskAction(id, fields);
      if (!res.ok) showToast({ text: res.error });
      else {
        showToast({
          text: fields.dueDate
            ? `Moved to ${shortDate(fields.dueDate)}${fields.dueMinutes != null ? `, ${formatMinutes(fields.dueMinutes)}` : ''}`
            : 'Moved',
        });
        refresh();
      }
    };

    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragend', onDragEnd);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('dragstart', onDragStart);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragend', onDragEnd);
      document.removeEventListener('drop', onDrop);
    };
  }, [editable, complete, openEdit, openNew, refresh, showToast]);

  const close = () => {
    dialogRef.current?.close();
    setDraft(null);
  };

  const parsed = draft && !draft.id ? parseQuickAdd(draft.title, today) : null;
  const parsedProject = parsed?.projectQuery ? matchProject(parsed.projectQuery, options) : undefined;
  const ruleOk = !draft?.recurrence || !!parseRule(draft.recurrence);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    let title = draft.title;
    const fields = {
      projectId: draft.projectId,
      section: draft.section,
      priority: draft.priority,
      dueDate: draft.dueDate || null,
      dueMinutes: fromTime(draft.dueTime),
      durationMinutes: draft.durationMinutes ? Number(draft.durationMinutes) : null,
      recurrence: draft.recurrence || null,
      notes: draft.notes || null,
    };
    if (parsed) {
      title = parsed.title;
      if (parsedProject) fields.projectId = parsedProject.id;
      if (parsed.priority) fields.priority = parsed.priority;
      if (parsed.waiting) fields.section = 'waiting';
      if (parsed.dueDate) fields.dueDate = parsed.dueDate;
      if (parsed.dueMinutes != null) fields.dueMinutes = parsed.dueMinutes;
      if (parsed.durationMinutes) fields.durationMinutes = parsed.durationMinutes;
      if (parsed.recurrence) fields.recurrence = parsed.recurrence;
    }
    const res = draft.id
      ? await updateTaskAction(draft.id, { title, ...fields })
      : await createTaskAction({ title, ...fields, parentId: draft.parentId ?? null });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    close();
    showToast({ text: draft.id ? 'Saved' : 'Task added' });
    refresh();
  };

  const remove = async () => {
    if (!draft?.id) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    const res = await deleteTaskAction(draft.id);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    close();
    showToast({ text: 'Task deleted' });
    refresh();
  };

  const postComment = async () => {
    if (!draft?.id || !comment.trim()) return;
    const res = await addCommentAction(draft.id, comment);
    if (!res.ok) return setError(res.error);
    setDraft({ ...draft, comments: [...(draft.comments ?? []), { id: String(Date.now()), body: comment.trim(), postedAt: new Date().toISOString() }] });
    setComment('');
    refresh();
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => draft && setDraft({ ...draft, [k]: v });
  // While typing a new task, what the text says wins and shows in the fields below.
  const shown = draft && {
    projectId: parsedProject?.id ?? draft.projectId,
    section: parsed?.waiting ? ('waiting' as const) : draft.section,
    priority: parsed?.priority ?? draft.priority,
    dueDate: parsed?.dueDate ?? draft.dueDate,
    dueTime: parsed?.dueMinutes != null ? toTime(parsed.dueMinutes) : draft.dueTime,
    durationMinutes: parsed?.durationMinutes ? String(parsed.durationMinutes) : draft.durationMinutes,
    recurrence: parsed?.recurrence ?? draft.recurrence,
  };
  const color = options.find((o) => o.id === (parsedProject?.id ?? draft?.projectId))?.color ?? '#888';

  return (
    <>
      <dialog
        ref={dialogRef}
        className="editor"
        onClose={() => setDraft(null)}
        onClick={(e) => e.target === dialogRef.current && close()}
        style={{ '--c': color } as React.CSSProperties}
      >
        {draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                save();
              }
            }}
          >
            <header className="editor-head">
              <span className="editor-kind">{draft.id ? 'Task' : draft.parentId ? 'New subtask' : 'New task'}</span>
              <button type="button" className="icon-btn" onClick={close} aria-label="Close">×</button>
            </header>

            <input
              className="editor-title"
              autoFocus
              value={draft.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder={draft.id ? 'Task name' : 'e.g. Cover sketch tomorrow 2pm p1 #Hopewell'}
            />
            {parsed && (parsedProject || parsed.dueDate || parsed.priority || parsed.recurrence || parsed.durationMinutes || parsed.waiting) && (
              <div className="parsed">
                {parsedProject && <span className="pchip proj">{parsedProject.name}</span>}
                {parsed.dueDate && (
                  <span className="pchip">
                    {shortDate(parsed.dueDate)}
                    {parsed.dueMinutes != null && `, ${formatMinutes(parsed.dueMinutes)}`}
                  </span>
                )}
                {parsed.priority && <span className="pchip">P{parsed.priority}</span>}
                {parsed.recurrence && <span className="pchip">↻ {parsed.recurrence}</span>}
                {parsed.durationMinutes && <span className="pchip">{parsed.durationMinutes} min</span>}
                {parsed.waiting && <span className="pchip">Waiting</span>}
                {parsed.projectQuery && !parsedProject && <span className="pchip warn">No project “{parsed.projectQuery}”</span>}
              </div>
            )}

            <div className="editor-grid">
              <label>
                Project
                <select value={shown!.projectId} onChange={(e) => set('projectId', e.target.value)}>
                  {clients.map((c) => (
                    <optgroup key={c.id} label={c.name}>
                      <option value={c.id}>{c.name} (general)</option>
                      {projects
                        .filter((p) => p.clientId === c.id)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className="field">
                <span>Section</span>
                <div className="seg">
                  {(['todo', 'waiting'] as const).map((s) => (
                    <button key={s} type="button" className={shown!.section === s ? 'on' : ''} onClick={() => set('section', s)}>
                      {s === 'todo' ? 'To do' : 'Waiting'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <span>Priority</span>
                <div className="seg prio">
                  {([1, 2, 3, 4] as const).map((p) => (
                    <button key={p} type="button" className={`${shown!.priority === p ? 'on' : ''} p${p}`} onClick={() => set('priority', p)}>
                      P{p}
                    </button>
                  ))}
                </div>
              </div>
              <label>
                Date
                <input type="date" value={shown!.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
              </label>
              <label>
                Time
                <input type="time" step={900} value={shown!.dueTime} onChange={(e) => set('dueTime', e.target.value)} />
              </label>
              <label>
                Length
                <select value={shown!.durationMinutes} onChange={(e) => set('durationMinutes', e.target.value)}>
                  <option value="">None</option>
                  {[15, 30, 45, 60, 90, 120, 180, 240, 360].map((m) => (
                    <option key={m} value={m}>
                      {m < 60 ? `${m} min` : `${m / 60} h`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wide">
                Repeat
                <input
                  value={shown!.recurrence}
                  onChange={(e) => set('recurrence', e.target.value)}
                  placeholder="e.g. every other day, every monday, every 2 weeks"
                  className={ruleOk ? '' : 'bad'}
                />
                {!ruleOk && <small className="hint bad">I can't read that repeat yet. Try “every 2 days” or “every monday”.</small>}
              </label>
              <label className="wide">
                Notes
                <textarea rows={3} value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
              </label>
            </div>

            {draft.id && (
              <section className="comments">
                <div className="comments-title">Comments{draft.comments?.length ? ` · ${draft.comments.length}` : ''}</div>
                {draft.comments?.map((c) => (
                  <div key={c.id} className="comment">
                    <span className="comment-date">{new Date(c.postedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                    <span className="comment-body">{c.body}</span>
                  </div>
                ))}
                <div className="comment-add">
                  <input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Add a comment"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        postComment();
                      }
                    }}
                  />
                </div>
              </section>
            )}

            {error && <p className="editor-error">{error}</p>}

            <footer className="editor-foot">
              {draft.id && (
                <>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={async () => {
                      const id = draft.id!;
                      close();
                      await complete(id);
                    }}
                  >
                    ✓ Complete
                  </button>
                  <button type="button" className="btn ghost" onClick={() => openNew({ projectId: draft.projectId, parentId: draft.id })}>
                    + Subtask
                  </button>
                  <button type="button" className={`btn ghost danger ${confirmDelete ? 'confirm' : ''}`} onClick={remove}>
                    {confirmDelete ? 'Click again to delete' : 'Delete'}
                  </button>
                </>
              )}
              <span className="spacer" />
              <span className="kbd-hint">⌘↵</span>
              <button type="submit" className="btn primary" disabled={busy || !draft.title.trim()}>
                {draft.id ? 'Save' : 'Add task'}
              </button>
            </footer>
          </form>
        )}
      </dialog>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undoId && (
            <button
              onClick={async () => {
                const id = toast.undoId!;
                setToast(null);
                await reopenTaskAction(id);
                refresh();
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
      {error && !draft && <div className="toast">{error}</div>}
    </>
  );
}
