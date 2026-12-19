'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalEvent, Client, SectionKind, SubProject } from '@/lib/model';
import {
  addCommentAction,
  completeTaskAction,
  createTaskAction,
  deleteTaskAction,
  getTaskAction,
  reopenTaskAction,
  planAddAction,
  planLogAction,
  planMoveAction,
  planRemoveAction,
  reorderProjectsAction,
  setProjectFlagAction,
  saveEventNoteAction,
  updateTaskAction,
} from '@/app/actions';
import { matchProject, parseQuickAdd } from '@/lib/quickadd';
import { parseRule } from '@/lib/recurrence';
import { formatMinutes, shortDate } from '@/lib/time';
import type { TaskDetail } from '@/lib/store';
import { urgency } from '@/lib/urgency';
import { JoinLink } from './JoinLink';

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
  flagged: boolean;
  dueDate: string;
  dueTime: string;
  durationMinutes: string;
  recurrence: string;
  notes: string;
  parentId?: string;
  comments?: { id: string; body: string; postedAt: string }[];
  subtasks?: TaskDetail['subtasks'];
  parent?: TaskDetail['parent'];
}

interface Peek {
  id: string;
  rect: { top: number; left: number; right: number; bottom: number };
  detail: TaskDetail | null;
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

function eventWhen(e: CalEvent): string {
  const tz = process.env.NEXT_PUBLIC_APP_TIMEZONE || 'America/New_York';
  if (e.allDay) return `${shortDate(e.date)} · All day`;
  if (!e.startsAt || !e.endsAt) return `${shortDate(e.date)}, ${formatMinutes(e.startMinutes)}–${formatMinutes(e.endMinutes)}`;
  const s = new Date(e.startsAt);
  const en = new Date(e.endsAt);
  const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz });
  const time = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).replace(':00', '').replace(' ', '').toLowerCase();
  return day(s) === day(en) ? `${day(s)}, ${time(s)}–${time(en)}` : `${day(s)}, ${time(s)} – ${day(en)}, ${time(en)}`;
}

const URL_RE = /(https?:\/\/[^\s<>"]*[^\s<>".,)\]])/g;

/** Text with its web addresses turned into short clickable links. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="ev-link" data-external="" title={part}>
            {(() => {
              const u = new URL(part);
              const short = `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
              return short.length > 40 ? `${short.slice(0, 39)}…` : short;
            })()}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

function EventDetails({
  event,
  editable,
  large,
  onSaved,
}: {
  event: CalEvent;
  editable: boolean;
  large?: boolean;
  onSaved: (text: string) => void;
}) {
  const [text, setText] = useState(event.note ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  useEffect(() => {
    setText(event.note ?? '');
    setState('idle');
    // Only when a different event is shown; saving updates event.note too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.noteKey]);
  const dirty = text.trim() !== (event.note ?? '').trim();
  const save = async () => {
    if (!dirty) return;
    setState('saving');
    const res = await saveEventNoteAction(event.noteKey, text);
    if (!res.ok) return setState('error');
    setState('saved');
    onSaved(text.trim());
  };
  return (
    <>
      <div className="peek-meta">
        <span className="peek-proj"><span className="swatch event-swatch" />{event.calendar}</span>
        <span>{eventWhen(event)}</span>
      </div>
      {event.meeting && (
        <div className="peek-join">
          <JoinLink meeting={event.meeting} big />
          <span className="join-url">{event.meeting.url.replace(/^https:\/\//, '').slice(0, 42)}</span>
        </div>
      )}
      {event.location && event.location !== event.meeting?.url && (
        <div className="peek-meta">
          <span>📍 <Linkified text={event.location} /></span>
        </div>
      )}
      <div className="peek-section">
        <div className="peek-label">From Google Calendar</div>
        {event.description ? (
          <p className={`peek-notes ${large ? 'tall' : ''}`}>
            <Linkified text={event.description} />
          </p>
        ) : (
          <p className="peek-empty">No description</p>
        )}
      </div>
      <div className="peek-section">
        <div className="peek-label">Your notes</div>
        {editable ? (
          <>
            <textarea
              className="ev-notes"
              rows={large ? 8 : 4}
              value={text}
              placeholder="Add notes for this event. They stay in your planner, not in Google Calendar."
              onChange={(e) => {
                setText(e.target.value);
                setState('idle');
              }}
              onBlur={save}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  save();
                }
              }}
            />
            <div className="ev-save">
              <span className="kbd-hint">
                {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? "Couldn't save, try again" : dirty ? 'Unsaved · ⌘↵ to save' : ''}
              </span>
              <button type="button" className="btn small" disabled={!dirty || state === 'saving'} onClick={save}>Save note</button>
            </div>
          </>
        ) : event.note ? (
          <p className="peek-notes">{event.note}</p>
        ) : (
          <p className="peek-empty">Notes can be added once your tasks are in the app.</p>
        )}
      </div>
    </>
  );
}

export function PlannerUI({
  editable,
  events,
  clients,
  projects,
  today,
  askOffered = false,
}: {
  editable: boolean;
  events: CalEvent[];
  clients: Client[];
  projects: SubProject[];
  today: string;
  /** Q opens Ask Claude instead of New task (N still opens New task) */
  askOffered?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [comment, setComment] = useState('');
  const [peek, setPeek] = useState<Peek | null>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const [evPeek, setEvPeek] = useState<{ id: string; rect: Peek['rect'] } | null>(null);
  const [evFull, setEvFull] = useState<string | null>(null);
  const evDialogRef = useRef<HTMLDialogElement>(null);
  /** Notes saved during this visit, shown before the page reloads */
  const [savedNotes, setSavedNotes] = useState<Record<string, string>>({});
  const eventById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const withNote = (e: CalEvent | undefined) => (e && e.noteKey in savedNotes ? { ...e, note: savedNotes[e.noteKey] || undefined } : e);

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

  // Every change goes through a server action that sends the updated page back
  // in the same response, so there's no second reload after it.
  const refresh = useCallback(() => {}, []);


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
        flagged: false,
        dueDate: defaults.dueDate ?? '',
        dueTime: defaults.dueTime ?? '',
        durationMinutes: '',
        recurrence: '',
        notes: '',
        parentId: defaults.parentId,
      });
      if (!dialogRef.current?.open) dialogRef.current?.showModal();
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
      flagged: !!t.flagged,
      dueDate: t.dueDate ?? '',
      dueTime: toTime(t.dueMinutes),
      durationMinutes: t.durationMinutes ? String(t.durationMinutes) : '',
      recurrence: t.recurrence ?? '',
      notes: t.notes ?? '',
      parentId: t.parentId,
      comments: t.comments,
      subtasks: t.subtasks,
      parent: t.parent,
    });
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);

  const autoPriority = (t: TaskDetail) => urgency(t, today) === 'due';

  const loadPeek = useCallback(async (id: string) => {
    const res = await getTaskAction(id);
    setPeek((cur) => (cur && cur.id === id ? { ...cur, detail: res.ok && res.value ? res.value : null } : cur));
    if (!res.ok) setError(res.error);
  }, []);

  const openPeek = useCallback(
    (id: string, el: Element) => {
      document.querySelectorAll('.peeked').forEach((x) => x.classList.remove('peeked'));
      el.classList.add('peeked');
      const r = el.getBoundingClientRect();
      setPeek({ id, rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom }, detail: null });
      loadPeek(id);
    },
    [loadPeek],
  );

  useEffect(() => {
    const d = evDialogRef.current;
    if (evFull && d && !d.open) d.showModal();
    if (!evFull && d?.open) d.close();
  }, [evFull]);

  useEffect(() => {
    if (!peek && !evPeek) document.querySelectorAll('.peeked').forEach((x) => x.classList.remove('peeked'));
  }, [peek, evPeek]);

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
      // Links (meeting Join buttons, links in descriptions) just open.
      if (target.closest('a[data-external]')) return;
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
      const log = target.closest('[data-plan-log]');
      if (log) {
        e.preventDefault();
        e.stopPropagation();
        const on = !log.getAttribute('data-logged');
        log.classList.toggle('on', on);
        planLogAction(log.getAttribute('data-plan-log')!, on).then((res) => {
          showToast({ text: res.ok ? (on ? 'Logged 1 hour in the notes' : 'Removed that hour from the notes') : res.error });
          refresh();
        });
        return;
      }
      const unplan = target.closest('[data-plan-remove]');
      if (unplan) {
        e.preventDefault();
        e.stopPropagation();
        unplan.closest('[data-plan-id]')?.classList.add('is-done');
        planRemoveAction(unplan.getAttribute('data-plan-remove')!).then((res) => {
          if (!res.ok) showToast({ text: res.error });
          refresh();
        });
        return;
      }
      const flag = target.closest('[data-project-flag]');
      if (flag) {
        e.preventDefault();
        e.stopPropagation();
        const on = !flag.getAttribute('data-flagged');
        setProjectFlagAction(flag.getAttribute('data-project-flag')!, on).then((res) => {
          showToast({ text: res.ok ? (on ? 'Project marked Priority' : 'Priority removed') : res.error });
          refresh();
        });
        return;
      }
      const back = target.closest('[data-set-section]');
      if (back) {
        e.preventDefault();
        e.stopPropagation();
        const id = back.getAttribute('data-task')!;
        const section = back.getAttribute('data-set-section') as SectionKind;
        back.closest('[data-task-id]')?.classList.add('is-done');
        updateTaskAction(id, { section }).then((res) => {
          showToast({ text: res.ok ? (section === 'todo' ? 'Moved back to To do' : 'Moved to Waiting') : res.error });
          refresh();
        });
        return;
      }
      if (target.closest('.peek')) return;
      const ev = target.closest('[data-event-id]');
      if (ev) {
        e.preventDefault();
        const id = ev.getAttribute('data-event-id')!;
        setPeek(null);
        if (e.detail >= 2) {
          setEvPeek(null);
          setEvFull(id);
        } else {
          document.querySelectorAll('.peeked').forEach((x) => x.classList.remove('peeked'));
          ev.classList.add('peeked');
          const r = ev.getBoundingClientRect();
          setEvPeek({ id, rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom } });
        }
        return;
      }
      setEvPeek(null);
      const task = target.closest('[data-task-id]');
      if (task && !target.closest('a[data-external]')) {
        e.preventDefault();
        const id = task.getAttribute('data-task-id')!;
        // One click shows notes and subtasks; a double click opens the full view.
        if (e.detail >= 2) {
          setPeek(null);
          openEdit(id);
        } else openPeek(id, task);
        return;
      }
      setPeek(null);
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (dialogRef.current?.open) return;
      if (e.key === 'Escape') {
        setPeek(null);
        setEvPeek(null);
      }
      if (e.key === 'n' || (e.key === 'q' && !askOffered)) {
        e.preventDefault();
        openNew();
      }
    };

    let dragId: string | null = null;
    let planId: string | null = null;
    let dragEl: HTMLElement | null = null;

    /**
     * Shows the dropped item in its new place right away, while the change is
     * saved. The real item replaces it as soon as the updated page arrives.
     */
    const showCopy = (el: HTMLElement | null, zone: HTMLElement) => {
      if (!el) return () => {};
      const undo = showMoved(el, zone);
      el.classList.remove('moved-away');
      return undo;
    };
    const showMoved = (el: HTMLElement | null, zone: HTMLElement, top?: number) => {
      if (!el) return () => {};
      const ghost = el.cloneNode(true) as HTMLElement;
      ['data-task-id', 'data-plan-id', 'draggable', 'data-event-id'].forEach((a) => ghost.removeAttribute(a));
      ghost.querySelectorAll('[data-complete], [data-plan-log], [data-plan-remove], [data-set-section]').forEach((n) => {
        ['data-complete', 'data-plan-log', 'data-plan-remove', 'data-set-section'].forEach((a) => n.removeAttribute(a));
      });
      ghost.classList.add('optimistic');
      ghost.classList.remove('peeked', 'is-done');
      if (top != null) {
        Object.assign(ghost.style, { position: 'absolute', top: `${top}px`, left: '2px', width: 'calc(100% - 4px)' });
      } else {
        Object.assign(ghost.style, { position: '', top: '', left: '', width: '', height: '' });
      }
      const target = (zone.matches('[data-drop-project]') && zone.querySelector('.tlist')) || zone;
      target.appendChild(ghost);
      el.classList.add('moved-away');
      return () => {
        // Wait for the new page to be drawn, then drop the stand-in.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            ghost.remove();
            el.classList.remove('moved-away');
          }),
        );
      };
    };
    const zoneOf = (el: Element | null) =>
      el?.closest('[data-drop-date], [data-drop-project], [data-drop-hour], [data-drop-unplan]') as HTMLElement | null;
    // Reordering projects on the Clients board, by the handle on each card.
    let projDrag: { id: string; client: string } | null = null;
    const clearMarks = () => document.querySelectorAll('.reorder-before, .reorder-after').forEach((n) => n.classList.remove('reorder-before', 'reorder-after'));
    const reorderZone = (e: DragEvent) => {
      const card = (e.target as Element).closest('[data-reorder-id]') as HTMLElement | null;
      if (!card || !projDrag || card.dataset.client !== projDrag.client) return null;
      const r = card.getBoundingClientRect();
      return { card, after: e.clientY > r.top + r.height / 2 };
    };

    const onDragStart = (e: DragEvent) => {
      setPeek(null);
      setEvPeek(null);
      const handle = (e.target as Element).closest('[data-project-drag]');
      if (handle) {
        const card = handle.closest('[data-reorder-id]') as HTMLElement;
        projDrag = { id: handle.getAttribute('data-project-drag')!, client: card.dataset.client! };
        e.dataTransfer?.setData('text/plain', projDrag.id);
        e.dataTransfer?.setDragImage(card, 20, 20);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        card.classList.add('reordering');
        return;
      }
      const t = (e.target as Element).closest('[data-task-id][draggable="true"], [data-plan-id][draggable="true"]');
      if (!t) return;
      planId = t.getAttribute('data-plan-id');
      dragEl = t as HTMLElement;
      // Quick tasks in the Hourly builder have no task behind them.
      dragId = t.getAttribute('data-task-id') ?? `quick:${planId}`;
      e.dataTransfer?.setData('text/plain', dragId ?? '');
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      document.body.classList.add('dragging');
    };
    const onDragOver = (e: DragEvent) => {
      if (projDrag) {
        const z = reorderZone(e);
        clearMarks();
        if (!z || z.card.dataset.reorderId === projDrag.id) return;
        e.preventDefault();
        z.card.classList.add(z.after ? 'reorder-after' : 'reorder-before');
        return;
      }
      if (!dragId) return;
      const zone = zoneOf(e.target as Element);
      if (!zone) return;
      if (zone.dataset.dropUnplan && !planId) return;
      if (dragId.startsWith('quick:') && !zone.dataset.dropHour && !zone.dataset.dropUnplan) return;
      e.preventDefault();
      document.querySelectorAll('.drop-hover').forEach((n) => n !== zone && n.classList.remove('drop-hover'));
      zone.classList.add('drop-hover');
    };
    const onDragEnd = () => {
      dragId = null;
      planId = null;
      dragEl = null;
      projDrag = null;
      clearMarks();
      document.querySelectorAll('.reordering').forEach((n) => n.classList.remove('reordering'));
      document.body.classList.remove('dragging');
      document.querySelectorAll('.drop-hover').forEach((n) => n.classList.remove('drop-hover'));
    };
    const onDrop = async (e: DragEvent) => {
      if (dragId) {
        const zone = zoneOf(e.target as Element);
        if (zone && (zone.dataset.dropHour || zone.dataset.dropUnplan)) {
          const id = dragId;
          const pid = planId;
          const el = dragEl;
          onDragEnd();
          e.preventDefault();
          let res;
          if (zone.dataset.dropUnplan) {
            if (!pid || !el) return;
            el.classList.add('moved-away');
            res = await planRemoveAction(pid);
            if (!res.ok) el.classList.remove('moved-away');
          } else {
            const hour = Number(zone.dataset.dropHour);
            const date = zone.dataset.planDate!;
            // Planning from the list keeps the item in the list; moving a block moves it.
            const done = pid ? showMoved(el, zone) : showCopy(el, zone);
            res = pid ? await planMoveAction(pid, date, hour) : await planAddAction(date, hour, id);
            done();
          }
          if (!res.ok) showToast({ text: res.error });
          return;
        }
      }
      if (projDrag) {
        const moving = projDrag;
        const z = reorderZone(e);
        onDragEnd();
        if (!z || z.card.dataset.reorderId === moving.id) return;
        e.preventDefault();
        const list = z.card.closest('.client-cards')!;
        const ids = [...list.querySelectorAll('[data-reorder-id]')].map((n) => (n as HTMLElement).dataset.reorderId!).filter((x) => x !== moving.id);
        ids.splice(ids.indexOf(z.card.dataset.reorderId!) + (z.after ? 1 : 0), 0, moving.id);
        const res = await reorderProjectsAction(moving.client, ids);
        showToast({ text: res.ok ? 'Order saved' : res.error });
        refresh();
        return;
      }
      const id = dragId;
      const el = dragEl;
      const zone = zoneOf(e.target as Element);
      onDragEnd();
      if (!id || !zone || id.startsWith('quick:')) return;
      e.preventDefault();
      let ghostTop: number | undefined;
      let fields: Parameters<typeof updateTaskAction>[1];
      if (zone.dataset.dropProject) {
        fields = { projectId: zone.dataset.dropProject, ...(zone.dataset.dropSection ? { section: zone.dataset.dropSection as SectionKind } : {}) };
      } else if (zone.dataset.dropTimed) {
        const rect = zone.getBoundingClientRect();
        const startHour = Number(zone.dataset.startHour);
        const raw = startHour * 60 + ((e.clientY - rect.top) / HOUR_PX) * 60;
        const minutes = Math.max(0, Math.min(1425, Math.round(raw / 15) * 15));
        fields = { dueDate: zone.dataset.dropDate, dueMinutes: minutes };
        ghostTop = ((minutes - startHour * 60) / 60) * HOUR_PX;
      } else {
        fields = { dueDate: zone.dataset.dropDate, dueMinutes: null };
      }
      const done = showMoved(el, zone, ghostTop);
      const res = await updateTaskAction(id, fields);
      done();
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

    const onScroll = (e: Event) => {
      // Scrolling fires constantly: only touch state when a card is actually open.
      if (!peekRef.current) return;
      if (e.target instanceof Node && peekRef.current.contains(e.target)) return;
      setPeek(null);
      setEvPeek(null);
    };
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragend', onDragEnd);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('dragstart', onDragStart);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragend', onDragEnd);
      document.removeEventListener('drop', onDrop);
    };
  }, [editable, complete, openEdit, openNew, openPeek, refresh, showToast, askOffered]);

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
      flagged: draft.flagged,
      dueDate: draft.dueDate || null,
      dueMinutes: fromTime(draft.dueTime),
      durationMinutes: draft.durationMinutes ? Number(draft.durationMinutes) : null,
      recurrence: draft.recurrence || null,
      notes: draft.notes || null,
    };
    if (parsed) {
      title = parsed.title;
      if (parsedProject) fields.projectId = parsedProject.id;
      if (parsed.flagged) fields.flagged = true;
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

  const toggleSub = async (subId: string, done: boolean, from: 'peek' | 'editor') => {
    const res = done ? await reopenTaskAction(subId) : await completeTaskAction(subId);
    if (!res.ok) return showToast({ text: res.error });
    if (from === 'peek' && peek) loadPeek(peek.id);
    if (from === 'editor' && draft?.subtasks) {
      setDraft({ ...draft, subtasks: draft.subtasks.map((x) => (x.id === subId ? { ...x, done: !done } : x)) });
    }
    refresh();
  };

  const placeAt = (rect: Peek['rect'] | undefined, color: string) => {
    if (!rect || typeof window === 'undefined') return {};
    const W = 340;
    const roomRight = window.innerWidth - rect.right > W + 16;
    const left = roomRight ? rect.right + 8 : Math.max(8, rect.left - W - 8);
    const top = Math.max(8, Math.min(rect.top, window.innerHeight - 440));
    return { left, top, width: W, '--c': color } as React.CSSProperties;
  };
  const peekStyle = (() => {
    if (!peek || typeof window === 'undefined') return {};
    const W = 340;
    const roomRight = window.innerWidth - peek.rect.right > W + 16;
    const left = roomRight ? peek.rect.right + 8 : Math.max(8, peek.rect.left - W - 8);
    const top = Math.max(8, Math.min(peek.rect.top, window.innerHeight - 440));
    return { left, top, width: W, '--c': peek.detail?.clientColor ?? '#888' } as React.CSSProperties;
  })();

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => draft && setDraft({ ...draft, [k]: v });
  // While typing a new task, what the text says wins and shows in the fields below.
  const shown = draft && {
    projectId: parsedProject?.id ?? draft.projectId,
    section: parsed?.waiting ? ('waiting' as const) : draft.section,
    flagged: parsed?.flagged || draft.flagged,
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
              {draft.parent && (
                <button type="button" className="linkish parent-link" onClick={() => openEdit(draft.parent!.id)}>
                  ↑ {draft.parent.title}
                </button>
              )}
              <button type="button" className="icon-btn" onClick={close} aria-label="Close">×</button>
            </header>

            <input
              className="editor-title"
              autoFocus
              value={draft.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder={draft.id ? 'Task name' : 'e.g. Cover sketch tomorrow 2pm p1 #Hopewell'}
            />
            {parsed && (parsedProject || parsed.dueDate || parsed.flagged || parsed.recurrence || parsed.durationMinutes || parsed.waiting) && (
              <div className="parsed">
                {parsedProject && <span className="pchip proj">{parsedProject.name}</span>}
                {parsed.dueDate && (
                  <span className="pchip">
                    {shortDate(parsed.dueDate)}
                    {parsed.dueMinutes != null && `, ${formatMinutes(parsed.dueMinutes)}`}
                  </span>
                )}
                {parsed.flagged && <span className="pchip pri">⚑ Priority</span>}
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
                <button type="button" className={`pri-toggle ${shown!.flagged ? 'on' : ''}`} onClick={() => set('flagged', !draft.flagged)} aria-pressed={shown!.flagged}>
                  ⚑ {shown!.flagged ? 'Priority' : 'Mark as Priority'}
                </button>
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
              <section className="subtasks">
                <div className="comments-title">
                  Subtasks{draft.subtasks?.length ? ` · ${draft.subtasks.filter((x) => x.done).length}/${draft.subtasks.length} done` : ''}
                </div>
                {draft.subtasks?.map((x) => (
                  <div key={x.id} className={`sub-row ${x.done ? 'done' : ''}`}>
                    <button type="button" className="check round" aria-label={x.done ? 'Reopen' : 'Complete'} onClick={() => toggleSub(x.id, x.done, 'editor')} />
                    <button type="button" className="sub-title" onClick={() => openEdit(x.id)}>{x.title}</button>
                    {x.dueDate && <span className="sub-date">{shortDate(x.dueDate).replace(/^\w+ /, '')}</span>}
                  </div>
                ))}
                <button type="button" className="linkish add-sub" onClick={() => openNew({ projectId: draft.projectId, parentId: draft.id })}>
                  + Add subtask
                </button>
              </section>
            )}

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

      {peek && (
        <div className="peek" ref={peekRef} style={peekStyle} role="dialog" aria-label="Task details">
          {!peek.detail ? (
            <div className="peek-loading">Loading…</div>
          ) : (
            <>
              <div className="peek-head">
                <button
                  type="button"
                  className="check round"
                  aria-label="Complete task"
                  onClick={async () => {
                    const id = peek.id;
                    setPeek(null);
                    await complete(id);
                  }}
                />
                <div className="peek-title">
                  {peek.detail.title}
                </div>
                <button type="button" className="icon-btn" onClick={() => setPeek(null)} aria-label="Close">×</button>
              </div>
              <div className="peek-meta">
                <span className="peek-proj"><span className="swatch" />{peek.detail.projectName}</span>
                {peek.detail.section === 'waiting' && <span className="pchip">Waiting</span>}
                <button
                  type="button"
                  className={`pri-toggle small ${peek.detail.flagged || autoPriority(peek.detail) ? 'on' : ''}`}
                  title={!peek.detail.flagged && autoPriority(peek.detail) ? 'Priority because it is due within a day' : undefined}
                  onClick={async () => {
                    const id = peek.id;
                    const res = await updateTaskAction(id, { flagged: !peek.detail!.flagged });
                    if (!res.ok) return showToast({ text: res.error });
                    loadPeek(id);
                    refresh();
                  }}
                >
                  ⚑ {peek.detail.flagged ? 'Priority' : autoPriority(peek.detail) ? 'Priority (due soon)' : 'Mark Priority'}
                </button>
                {peek.detail.dueDate && (
                  <span>
                    {shortDate(peek.detail.dueDate)}
                    {peek.detail.dueMinutes != null && `, ${formatMinutes(peek.detail.dueMinutes)}`}
                    {peek.detail.durationMinutes ? ` · ${peek.detail.durationMinutes < 60 ? `${peek.detail.durationMinutes} min` : `${peek.detail.durationMinutes / 60} h`}` : ''}
                  </span>
                )}
                {peek.detail.recurrence && <span>↻ {peek.detail.recurrence}</span>}
              </div>
              {peek.detail.parent && (
                <button type="button" className="linkish parent-link" onClick={() => { const id = peek.detail!.parent!.id; setPeek(null); openEdit(id); }}>
                  Subtask of {peek.detail.parent.title}
                </button>
              )}
              <div className="peek-section">
                <div className="peek-label">Notes</div>
                {peek.detail.notes ? <p className="peek-notes">{peek.detail.notes}</p> : <p className="peek-empty">No notes</p>}
              </div>
              <div className="peek-section">
                <div className="peek-label">
                  Subtasks{peek.detail.subtasks.length ? ` · ${peek.detail.subtasks.filter((x) => x.done).length}/${peek.detail.subtasks.length}` : ''}
                </div>
                {peek.detail.subtasks.length === 0 && <p className="peek-empty">No subtasks</p>}
                {peek.detail.subtasks.map((x) => (
                  <div key={x.id} className={`sub-row ${x.done ? 'done' : ''}`}>
                    <button type="button" className="check round" aria-label={x.done ? 'Reopen' : 'Complete'} onClick={() => toggleSub(x.id, x.done, 'peek')} />
                    <span className="sub-title">{x.title}</span>
                    {x.dueDate && <span className="sub-date">{shortDate(x.dueDate).replace(/^\w+ /, '')}</span>}
                  </div>
                ))}
              </div>
              {peek.detail.comments.length > 0 && (
                <div className="peek-section">
                  <div className="peek-label">Latest comment · {peek.detail.comments.length}</div>
                  <p className="peek-notes">{peek.detail.comments[peek.detail.comments.length - 1].body}</p>
                </div>
              )}
              <div className="peek-foot">
                <span className="kbd-hint">Double-click a task to open it</span>
                <button type="button" className="btn small" onClick={() => { const id = peek.id; setPeek(null); openEdit(id); }}>
                  Open
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {evPeek && eventById.get(evPeek.id) && (() => {
        const ev = withNote(eventById.get(evPeek.id))!;
        return (
          <div className="peek event-peek" ref={peekRef} style={placeAt(evPeek.rect, '#2f3646')} role="dialog" aria-label="Event details">
            <div className="peek-head">
              <div className="peek-title">{ev.title}</div>
              <button type="button" className="icon-btn" onClick={() => setEvPeek(null)} aria-label="Close">×</button>
            </div>
            <EventDetails event={ev} editable={editable} onSaved={(t) => setSavedNotes((m) => ({ ...m, [ev.noteKey]: t }))} />
            <div className="peek-foot">
              <span className="kbd-hint">Double-click an event to open it</span>
              <button type="button" className="btn small" onClick={() => { setEvFull(evPeek.id); setEvPeek(null); }}>Open</button>
            </div>
          </div>
        );
      })()}

      <dialog
        ref={evDialogRef}
        className="editor event-full"
        style={{ '--c': '#2f3646' } as React.CSSProperties}
        onClose={() => setEvFull(null)}
        onClick={(e) => e.target === evDialogRef.current && setEvFull(null)}
      >
        {evFull && eventById.get(evFull) && (() => {
          const ev = withNote(eventById.get(evFull))!;
          return (
            <div className="event-full-body">
              <header className="editor-head">
                <span className="editor-kind">Calendar event</span>
                <button type="button" className="icon-btn" onClick={() => setEvFull(null)} aria-label="Close">×</button>
              </header>
              <h2 className="event-full-title">{ev.title}</h2>
              <EventDetails event={ev} editable={editable} large onSaved={(t) => setSavedNotes((m) => ({ ...m, [ev.noteKey]: t }))} />
              <p className="kbd-hint">Times and details come from Google Calendar and change there. Your notes are saved in your planner only.</p>
            </div>
          );
        })()}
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
