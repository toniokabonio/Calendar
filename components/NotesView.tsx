import type { MeetingNote, PlannerData, Task } from '@/lib/model';
import { dayLabel, formatMinutes, shortDate } from '@/lib/time';
import { isPriority, urgencyClass } from '@/lib/urgency';
import { NewNote, NoteCard } from './NoteEditor';

const longDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
};

/** Meeting notes by the day they were added. Bullets that became to-dos show as task chips. */
export function NotesView({ data, notes, today }: { data: PlannerData; notes: MeetingNote[]; today: string }) {
  const editable = data.source === 'app';
  const clientById = new Map(data.clients.map((c) => [c.id, c]));
  const projectById = new Map(data.projects.map((p) => [p.id, p]));
  const taskById = new Map(data.tasks.map((t) => [t.id, t]));
  const days = [...new Set(notes.map((n) => n.date))];

  const chip = (t: Task) => {
    const client = clientById.get(t.clientId);
    const where = projectById.get(t.projectId)?.name ?? client?.name;
    const when = t.dueDate ? `${shortDate(t.dueDate)}${t.dueMinutes != null ? `, ${formatMinutes(t.dueMinutes)}` : ''}` : '';
    return (
      <div
        className={`task-chip editable note-chip ${t.section === 'waiting' ? 'waiting' : ''} ${urgencyClass(t, today)}`}
        style={{ '--c': client?.color ?? '#888' } as React.CSSProperties}
        title={`${t.title}${where ? ` · ${where}` : ''}`}
        data-task-id={t.id}
        draggable="true"
      >
        <button className="check" data-complete={t.id} aria-label="Complete task" />
        <div className="chip-body">
          <span className="chip-title">
            {isPriority(t, today) && <span className="pri-mark" aria-label="Priority">⚑ </span>}
            {t.title}
          </span>
          <span className="chip-meta">{[when, where].filter(Boolean).join(' · ') || 'No date'}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="notes">
      <header className="page-head">
        <div>
          <h1>Meeting notes</h1>
          <p className="notes-sub">Kept on the day you add them. Bullets with a date also show on the calendar.</p>
        </div>
      </header>

      {editable && <NewNote today={today} />}

      {notes.length === 0 && <p className="notes-empty">No meeting notes yet.</p>}

      {days.map((day) => (
        <section key={day} className="notes-day" id={`d-${day}`}>
          <h2>
            {longDay(day)}
            {day === today && <span className="notes-today">Today</span>}
            <span className="notes-day-short">{dayLabel(day).month} {dayLabel(day).day}</span>
          </h2>
          {notes
            .filter((n) => n.date === day)
            .map((n) => (
              <NoteCard key={n.id} id={n.id} title={n.title} text={n.text} editable={editable}>
                <ul className="note-lines">
                  {n.items.map((it, i) => {
                    if (it.heading) {
                      const project = it.projectId ? projectById.get(it.projectId) : undefined;
                      const client = project ? clientById.get(project.clientId) : it.projectId ? clientById.get(it.projectId) : undefined;
                      return (
                        <li key={i} className="note-heading" style={{ '--c': client?.color ?? 'transparent' } as React.CSSProperties}>
                          {it.text}
                        </li>
                      );
                    }
                    const open = it.taskId ? taskById.get(it.taskId) : undefined;
                    return (
                      <li key={i} className={`note-line ${it.level % 2 ? 'odd' : ''} ${it.taskDone ? 'done' : ''}`} style={{ '--lvl': it.level } as React.CSSProperties}>
                        <span className="note-text">
                          {it.taskDone && <span className="note-done" aria-label="Done">✓ </span>}
                          {it.text}
                        </span>
                        {open && chip(open)}
                      </li>
                    );
                  })}
                </ul>
              </NoteCard>
            ))}
        </section>
      ))}
    </div>
  );
}
