import { Shell } from '@/components/Shell';
import { ImportButton } from '@/components/ImportButton';
import { loadPlanner } from '@/lib/data';
import { hasStorage } from '@/lib/docstore';
import { addDays, todayKey } from '@/lib/time';
import { assistantSettings, calendarUrls, settingsEditable, todoistToken } from '@/lib/localsettings';
import { AssistantSettingsForm } from '@/components/AssistantSettingsForm';
import { LocalSettingsForm } from '@/components/LocalSettingsForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings · Studio Planner' };

export default async function SettingsPage() {
  const today = todayKey();
  const data = await loadPlanner(today, addDays(today, 1));
  const db = hasStorage();
  const hasToken = !!(await todoistToken());
  const calendars = (await calendarUrls()).length;
  const onMac = settingsEditable();
  const feedKey = (process.env.TIMER_FEED_KEY || '').length >= 24;
  const ask = await assistantSettings();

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
                  : `Sample data. Add your Todoist token ${onMac ? 'below' : 'in Vercel'} to see your own tasks.`}
            </li>
            <li className={db ? 'ok' : 'todo'}>{db ? 'Storage connected' : 'No storage connected yet'}</li>
            <li className={hasToken ? 'ok' : 'todo'}>{hasToken ? 'Todoist token set' : 'No Todoist token'}</li>
            <li className={calendars ? 'ok' : 'todo'}>
              {calendars ? `${calendars} Google Calendar${calendars > 1 ? 's' : ''} connected (read only)` : 'No calendar connected'}
            </li>
          </ul>
        </section>

        {onMac && (
          <section className="set-card">
            <h2>Calendars and Todoist</h2>
            <p>Saved in a private file on this Mac. They&apos;re never shown again here or sent anywhere else.</p>
            <LocalSettingsForm calendars={calendars} hasToken={hasToken} />
          </section>
        )}

        {onMac && (
          <section className="set-card" id="ask-claude">
            <h2>Q box</h2>
            <p>
              Press <kbd>Q</kbd> anywhere to add, finish or move to-dos, log work and plan hours by typing. Every change has an Undo
              button, and <kbd>N</kbd> still opens a blank New task. With Claude switched on, plain requests work too; Claude then
              reads your client and project names and open to-dos to answer (through Anthropic&apos;s API).
            </p>
            <AssistantSettingsForm keySaved={ask.keySaved} model={ask.model} mode={ask.mode} />
          </section>
        )}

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
            <p className="muted">Needs connected storage and a Todoist token first.</p>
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
          <h2>Menu bar timer (Mac)</h2>
          <p>
            Shows the Hourly builder&apos;s countdown in your Mac&apos;s menu bar, with +5 min and Stop. It uses SwiftBar, a free
            menu bar app.
          </p>
          <ul className="status-list">
            <li className={feedKey ? 'ok' : 'todo'}>{feedKey ? 'Private timer link is on' : 'TIMER_FEED_KEY is not set in Vercel yet'}</li>
          </ul>
          <ol className="steps">
            <li>
              Install SwiftBar from{' '}
              <a href="https://github.com/swiftbar/SwiftBar/releases/latest" target="_blank" rel="noreferrer">
                its download page
              </a>{' '}
              (or run <code>brew install --cask swiftbar</code>) and open it.
            </li>
            <li>
              When it asks for a plugin folder, choose <code>Documents/SwiftBar</code> (make the folder if it isn&apos;t there).
            </li>
            <li>
              Download the plugin and move it into that folder.
              {feedKey && (
                <>
                  {' '}
                  <a className="btn" href="/api/menubar-plugin" download>
                    Download plugin
                  </a>
                </>
              )}
            </li>
            <li>
              Let it run: in Terminal, paste <code>chmod +x ~/Documents/SwiftBar/planner-timer.1s.sh</code> and press Return.
              Then choose Refresh All in SwiftBar&apos;s menu.
            </li>
          </ol>
          <p className="muted">
            The plugin holds a private key, so keep it to yourself. Timers you start in the Hourly builder appear within about
            20 seconds.
          </p>
        </section>

        <section className="set-card">
          <h2>Quick add</h2>
          <p>
            Press <kbd>Q</kbd> anywhere. Type naturally:{' '}
            <code>Cover sketch tomorrow 2pm ! #Hopewell for 2h</code>, <code>Send update to Scott every other day 9am</code>,{' '}
            <code>Map notes dec 22 waiting #&quot;Immortal City&quot;</code>.
          </p>
        </section>
      </div>
    </Shell>
  );
}
