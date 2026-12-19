import { Shell } from '@/components/Shell';
import { LOAD_WEEKS, LoadView } from '@/components/LoadView';
import { loadPlanner } from '@/lib/data';
import { addDays, isValidKey, startOfWeek, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Workload · Studio Planner' };

export default async function LoadPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const { start } = await searchParams;
  const from = startOfWeek(isValidKey(start) ? start : todayKey());
  const data = await loadPlanner(from, addDays(from, LOAD_WEEKS * 7 - 1));
  return (
    <Shell data={data} active="load" refreshHref={`/load?start=${from}`}>
      <LoadView data={data} start={from} />
    </Shell>
  );
}
