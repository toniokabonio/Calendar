import { NavLink as Link } from './NavLink';
import type { PlannerData } from '@/lib/model';
import { authEnabled } from '@/lib/session';
import { todayKey } from '@/lib/time';
import { PlannerUI } from './PlannerUI';
import { AskClaude } from './AskClaude';
import { assistantSettings } from '@/lib/localsettings';

export async function Shell({
  data,
  active,
  refreshHref,
  children,
}: {
  data: PlannerData;
  active: 'week' | 'plan' | 'board' | 'waiting' | 'notes' | 'load' | 'heat' | 'settings';
  refreshHref: string;
  children: React.ReactNode;
}) {
  const today = todayKey();
  const ask = data.source === 'app';
  const askMode = ask ? (await assistantSettings()).mode : 'commands';
  const waitingCount = data.tasks.filter((t) => t.section === 'waiting' && !t.parentId).length;
  const loaded = new Date(data.loadedAt).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: process.env.APP_TIMEZONE || 'America/New_York',
  });

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden />
          <span>Studio Planner</span>
        </div>
        {data.source === 'app' && (
          <div className="sidebar-actions">
            <button className="new-task" data-new-task="">
              <span aria-hidden>＋</span> New task <kbd>{ask ? 'N' : 'Q'}</kbd>
            </button>
            {ask && (
              <button className="ask-claude" data-ask-claude="">
                <span aria-hidden>{askMode === 'claude' ? '✦' : '›'}</span> {askMode === 'claude' ? 'Ask Claude' : 'Quick command'} <kbd>Q</kbd>
              </button>
            )}
          </div>
        )}
        <nav className="nav">
          <Link href="/week" className={active === 'week' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>▦</span> Week
          </Link>
          <Link href="/plan" className={active === 'plan' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>◷</span> Hourly builder
          </Link>
          <Link href="/board" className={active === 'board' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>▥</span> Clients
          </Link>
          <Link href="/waiting" className={active === 'waiting' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>⏳︎</span> Waiting
            {waitingCount > 0 && <span className="nav-count">{waitingCount}</span>}
          </Link>
          {data.source === 'app' && (
            <Link href="/notes" className={active === 'notes' ? 'on' : ''}>
              <span className="nav-ico" aria-hidden>✎</span> Meeting notes
            </Link>
          )}
          <Link href="/load" className={active === 'load' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>▤</span> Workload
          </Link>
          <Link href="/heat" className={active === 'heat' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>▩</span> Heatmap
          </Link>
          <Link href="/settings" className={active === 'settings' ? 'on' : ''}>
            <span className="nav-ico" aria-hidden>⚙︎</span> Settings
          </Link>
        </nav>

        <div className="legend">
          <div className="legend-title">Clients</div>
          {data.clients.map((c) => {
            const open = data.tasks.filter((t) => t.clientId === c.id && !t.parentId);
            const due = open.filter((t) => t.section === 'todo' && t.dueDate && t.dueDate <= today).length;
            return (
              <Link key={c.id} href={`/board#client-${c.id}`} className="legend-row">
                <span className="swatch" style={{ background: c.color }} />
                <span className="legend-name">{c.name}</span>
                {due > 0 && <span className="legend-due" title="Due today or overdue">{due}</span>}
                <span className="legend-count">{open.length}</span>
              </Link>
            );
          })}
        </div>

        <div className="sidebar-foot">
          <div className={`source ${data.source}`}>{data.source === 'demo' ? 'Sample data' : data.source === 'app' ? 'Your tasks + Calendar' : 'Live from Todoist and Calendar'}</div>
          <div className="foot-row">
            <span>Updated {loaded}</span>
            <Link href={refreshHref} prefetch={false}>Refresh</Link>
          </div>
          {authEnabled() && (
            <form method="post" action="/api/logout">
              <button className="linkish" type="submit">Sign out</button>
            </form>
          )}
        </div>
      </aside>
      <main className="content">
        {data.warnings.length > 0 && (
          <div className="warnings">
            {data.warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
        )}
        {children}
      </main>
      <PlannerUI editable={data.source === 'app'} events={data.events} clients={data.clients} projects={data.projects} today={today} askOffered={ask} />
      {ask && <AskClaude mode={askMode} />}
    </div>
  );
}
