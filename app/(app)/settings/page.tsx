import { Shell } from '@/components/Shell';
import { ImportButton } from '@/components/ImportButton';
import { loadPlanner } from '@/lib/data';
import { hasDatabase } from '@/lib/db';
import { addDays, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings · Studio Planner' };

export default async function SettingsPage() {
  const today = todayKey();
  const data = await loadPlanner(today, addDays(today, 1));
  const db = hasDatabase();
  const hasToken = !!process.env.TODOIST_TOKEN;
  const calendars = (process.env.GCAL_ICS_URLS || '').split(',').filter((s) => s.trim()).length;

  return (
    <Shell data={data} active="settings" refreshHref="/settings">
      <div className="settings">
        <header className="page-head">
          <div>
            <h1>Settings</h1>
          </div>
        </header>

        <section className="set-card">
          <h2>Where your tasks live</h2>
          <ul className="status-list">
            <li className={data.source === 'app' ? 'ok' : ''}>
              {data.source === 'app'
                ? 'In this app. Add, edit and complete tasks here.'
                : data.source === 'live'
                  ? 'Read from Todoist. Copy them into the app below to start editing here.'
                  : 'Sample data. Add your Todoist token in Vercel to see your own tasks.'}
            </li>
            <li className={db ? 'ok' : 'todo'}>{db ? 'Database connected' : 'No database connected yet'}</li>
            <li className={hasToken ? 'ok' : 'todo'}>{hasToken ? 'Todoist token set' : 'No Todoist token'}</li>
            <li className={calendars ? 'ok' : 'todo'}>
              {calendars ? `${calendars} Google Calendar${calendars > 1 ? 's' : ''} connected (read only)` : 'No calendar connected'}
            </li>
          </ul>
        </section>

        <section className="set-card">
          <h2>Copy from Todoist</h2>
          <p>
            Copies your clients, projects, To do and Waiting sections, open tasks, subtasks, priorities, dates, repeat rules,
            descriptions and comments. Running it again updates what was copied before and never deletes anything. Changes you
            make in this app are not sent back to Todoist.
          </p>
          {db && hasToken ? (
            <ImportButton again={data.source === 'app'} />
          ) : (
            <p className="muted">Needs a connected database and a Todoist token first.</p>
          )}
        </section>

        {data.source === 'app' && (
          <section className="set-card">
            <h2>Backup</h2>
            <p>Download everything in the app as one file. Keep a copy before you cancel Todoist.</p>
            <a className="btn" href="/api/export" download>
              Download backup (.json)
            </a>
          </section>
        )}

        <section className="set-card">
          <h2>Quick add</h2>
          <p>
            Press <kbd>Q</kbd> anywhere. Type naturally:{' '}
            <code>Cover sketch tomorrow 2pm p1 #Hopewell for 2h</code>, <code>Send update to Scott every other day 9am</code>,{' '}
            <code>Map notes dec 22 waiting #&quot;Immortal City&quot;</code>.
          </p>
        </section>
      </div>
    </Shell>
  );
}
