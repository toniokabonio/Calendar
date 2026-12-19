import { Shell } from '@/components/Shell';
import { BoardView } from '@/components/BoardView';
import { loadPlanner } from '@/lib/data';
import { addDays, todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients · Studio Planner' };

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const today = todayKey();
  const data = await loadPlanner(today, addDays(today, 6));
  return (
    <Shell data={data} active="board" refreshHref={client ? `/board?client=${client}` : '/board'}>
      <BoardView data={data} focus={client} />
    </Shell>
  );
}
