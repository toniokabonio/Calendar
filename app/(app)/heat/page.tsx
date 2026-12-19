import { Shell } from '@/components/Shell';
import { HeatView, type HeatRange } from '@/components/HeatView';
import { loadPlanner } from '@/lib/data';
import { buildHeat } from '@/lib/heat';
import { heatEvents } from '@/lib/store';
import { addDays, isValidKey, startOfWeek, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Heatmap · Studio Planner' };

export default async function HeatPage({ searchParams }: { searchParams: Promise<{ range?: string; start?: string }> }) {
  const params = await searchParams;
  const range: HeatRange = params.range === 'month' ? 'month' : 'week';
  const anchor = isValidKey(params.start) ? params.start : todayKey();
  const from = range === 'week' ? startOfWeek(anchor) : `${anchor.slice(0, 8)}01`;
  const to = range === 'week' ? addDays(from, 6) : addDays(`${addDays(from, 32).slice(0, 8)}01`, -1);
  const data = await loadPlanner(todayKey(), todayKey());
  const heat = data.source === 'app' ? buildHeat(await heatEvents(), from, to) : new Map();
  return (
    <Shell data={data} active="heat" refreshHref={`/heat?range=${range}&start=${from}`}>
      <HeatView data={data} heat={heat} range={range} from={from} to={to} />
    </Shell>
  );
}
