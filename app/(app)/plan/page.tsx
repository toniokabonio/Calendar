import { Shell } from '@/components/Shell';
import { PlanView } from '@/components/PlanView';
import { loadPlanner } from '@/lib/data';
import { getPlan } from '@/lib/store';
import { isValidKey, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hourly builder · Studio Planner' };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date: raw } = await searchParams;
  const date = isValidKey(raw) ? raw : todayKey();
  const data = await loadPlanner(date, date);
  const plan = data.source === 'app' ? await getPlan(date).catch(() => ({ blocks: [], loggedByTask: {} })) : { blocks: [], loggedByTask: {} };
  return (
    <Shell data={data} active="plan" refreshHref={`/plan?date=${date}`}>
      <PlanView data={data} date={date} blocks={plan.blocks} loggedByTask={plan.loggedByTask} />
    </Shell>
  );
}
