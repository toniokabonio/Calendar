import { Shell } from '@/components/Shell';
import { WeekView } from '@/components/WeekView';
import { loadPlanner } from '@/lib/data';
import { addDays, isValidKey, startOfWeek, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Week · Studio Planner' };

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const { start } = await searchParams;
  const weekStart = startOfWeek(isValidKey(start) ? start : todayKey());
  const data = await loadPlanner(weekStart, addDays(weekStart, 6));
  return (
    <Shell data={data} active="week" refreshHref={`/week?start=${weekStart}`}>
      <WeekView data={data} weekStart={weekStart} />
    </Shell>
  );
}
