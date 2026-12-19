import type { CalEvent, Client, PlannerData, SubProject, Task } from './model';
import { clientColor } from './colors';
import { addDays, startOfWeek, todayKey } from './time';

// Sample data shaped like a real studio setup, so the views can be tried without any accounts.
const STRUCTURE: Record<string, string[]> = {
  'Stillfleet Studio': ['Book of Capers', 'Immortal City', 'Eclipse', 'Eclipse › SWOMP', 'Blister Critters', 'Stillfleet', 'Ulradelve', 'ReBoot TTRPG'],
  'The MAD Network': ['Fold-A-Freak 2', 'Fold-A-Freak 3', 'MAD3d8'],
  'Eerie Games': ['Hopewell'],
  'Twice Rolled Tales': ['Punderworld'],
  '3D Mini Magazine': ['Frogs with Shotguns v.3'],
  Life: [],
};

type Seed = [project: string, title: string, dayOffset: number | null, time?: string, minutes?: number, priority?: 1 | 2 | 4, waiting?: boolean, recurring?: boolean];

const SEEDS: Seed[] = [
  ['Hopewell', 'Send Hopewell update to Scott', 0, '09:00', 15, 2, false, true],
  ['Hopewell', 'Illustrations: character lineup sketches', 1, '10:00', 180, 1],
  ['Hopewell', 'Cover thumbnail feedback', null, undefined, undefined, 4, true],
  ['Punderworld', 'Send updates to Linnie', 1, '09:00', 15, 2, false, true],
  ['Punderworld', 'Illustrations: chapter 3 spot art', 2, undefined, undefined, 1],
  ['Punderworld', 'Final colour pass approval', null, undefined, undefined, 4, true],
  ['Eclipse', 'Layout pass on chapter 2', 0, '13:00', 120, 2],
  ['Eclipse › SWOMP', 'SWOMP creature concepts', 3, undefined, undefined, 2],
  ['Eclipse › SWOMP', 'Writer notes on SWOMP map', null, undefined, undefined, 4, true],
  ['Immortal City', 'Map revisions for Wythe', -1, undefined, undefined, 1],
  ['Immortal City', 'Feedback from Kae', null, undefined, undefined, 4, true],
  ['Book of Capers', 'Heist floorplan illustration', 4, undefined, undefined, 4],
  ['Blister Critters', 'Critter token set', 5, undefined, undefined, 4],
  ['Stillfleet', 'Playtest notes cleanup', 2, '15:00', 60, 4],
  ['Ulradelve', 'Dungeon tile set', 7, undefined, undefined, 4],
  ['ReBoot TTRPG', 'Post progress in Discord', 1, undefined, undefined, 2],
  ['Fold-A-Freak 2', 'Print file check', 2, '11:00', 60, 2],
  ['Fold-A-Freak 3', 'Freak #7 pencils', 3, undefined, undefined, 1],
  ['Fold-A-Freak 3', 'Approval on freak lineup', null, undefined, undefined, 4, true],
  ['MAD3d8', 'Dice face icons', 4, '14:00', 120, 2],
  ['Frogs with Shotguns v.3', 'Look up the real client name', 1, '09:00', 15, 2],
  ['Frogs with Shotguns v.3', 'HZRD image', 3, undefined, undefined, 1],
  ['Frogs with Shotguns v.3', 'Files from the 3D modeling group', null, undefined, undefined, 4, true],
  ['Life', "Opal's liver medication refill", 0, '09:00', 15, 1],
  ['Life', 'Groceries', 2, undefined, undefined, 4],
];

const EVENTS: [title: string, dayOffset: number, start: string, end: string][] = [
  ['SFS creative charrette', 0, '12:00', '13:00'],
  ['Stillfleet 2.0 playtest', 6, '14:00', '17:00'],
  ['Arkangel Wulf × SFS', 1, '18:30', '19:30'],
  ['Client call: Eerie Games', 3, '11:00', '11:45'],
];

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function demoData(): PlannerData {
  const today = todayKey();
  const monday = startOfWeek(today);
  const clients: Client[] = Object.keys(STRUCTURE).map((name, i) => ({ id: `c${i}`, name, color: clientColor(name, i) }));
  const projects: SubProject[] = [];
  const projectByName = new Map<string, { id: string; clientId: string }>();
  clients.forEach((c) => {
    projectByName.set(c.name, { id: c.id, clientId: c.id });
    STRUCTURE[c.name].forEach((p, j) => {
      const sp = { id: `${c.id}p${j}`, clientId: c.id, name: p };
      projects.push(sp);
      projectByName.set(p, sp);
    });
  });

  const tasks: Task[] = SEEDS.map(([project, title, off, time, minutes, priority = 4, waiting, recurring], i) => {
    const p = projectByName.get(project)!;
    return {
      id: `t${i}`,
      title,
      clientId: p.clientId,
      projectId: p.id,
      section: waiting ? 'waiting' : 'todo',
      priority,
      dueDate: off == null ? undefined : addDays(today, off),
      dueMinutes: time ? toMin(time) : undefined,
      durationMinutes: minutes,
      recurring: !!recurring,
    };
  });

  const events: CalEvent[] = EVENTS.map(([title, off, s, e], i) => ({
    id: `e${i}`,
    noteKey: `e${i}`,
    title,
    date: addDays(monday, off),
    allDay: false,
    startMinutes: toMin(s),
    endMinutes: toMin(e),
    calendar: 'Calendar',
  }));

  return { clients, projects, tasks, events, source: 'demo', warnings: [], loadedAt: new Date().toISOString() };
}
