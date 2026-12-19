import { cookies } from 'next/headers';
import { Shell } from '@/components/Shell';
import { WeekView } from '@/components/WeekView';
import { loadPlanner } from '@/lib/data';
import { addDays, isValidKey, startOfWeek, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Week · Studio Planner' };

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const { start } = await searchParams;
  // "Rolling" keeps today as the second column: yesterday, today, then the next five days.
  const rolling = (await cookies()).get('sp_weekmode')?.value === 'rolling';
  const weekStart = isValidKey(start)
    ? rolling
      ? start
      : startOfWeek(start)
    : rolling
      ? addDays(todayKey(), -1)
      : startOfWeek(todayKey());
  const data = await loadPlanner(weekStart, addDays(weekStart, 6));
  return (
    <Shell data={data} active="week" refreshHref={`/week?start=${weekStart}`}>
      <WeekView data={data} weekStart={weekStart} rolling={rolling} />
    </Shell>
  );
}
