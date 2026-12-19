import { Shell } from '@/components/Shell';
import { WaitingView } from '@/components/WaitingView';
import { loadPlanner } from '@/lib/data';
import { todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Waiting · Studio Planner' };

export default async function WaitingPage() {
  const today = todayKey();
  const data = await loadPlanner(today, today);
  return (
    <Shell data={data} active="waiting" refreshHref="/waiting">
      <WaitingView data={data} />
    </Shell>
  );
}
