import { Shell } from '@/components/Shell';
import { NotesView } from '@/components/NotesView';
import { loadPlanner } from '@/lib/data';
import { listNotes } from '@/lib/store';
import { todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Meeting notes · Studio Planner' };

export default async function NotesPage() {
  const today = todayKey();
  const data = await loadPlanner(today, today);
  const notes = data.source === 'app' ? await listNotes() : [];
  return (
    <Shell data={data} active="notes" refreshHref="/notes">
      <NotesView data={data} notes={notes} today={today} />
    </Shell>
  );
}
