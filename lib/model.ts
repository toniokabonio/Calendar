export type Priority = 1 | 2 | 3 | 4; // 1 = P1 (highest), as shown in the Todoist apps

export interface Client {
  id: string;
  name: string;
  color: string;
}

export interface SubProject {
  id: string;
  clientId: string;
  /** e.g. "Eclipse › SWOMP" for nested projects */
  name: string;
}

export type SectionKind = 'todo' | 'waiting';

export interface Task {
  id: string;
  title: string;
  clientId: string;
  /** Sub-project id, or the client id when the task sits directly in the client */
  projectId: string;
  section: SectionKind;
  priority: Priority;
  /** Local date YYYY-MM-DD in the app's time zone */
  dueDate?: string;
  /** Minutes after local midnight when the task has a time */
  dueMinutes?: number;
  durationMinutes?: number;
  recurring: boolean;
  parentId?: string;
  url?: string;
}

export interface CalEvent {
  id: string;
  title: string;
  /** Local date YYYY-MM-DD */
  date: string;
  allDay: boolean;
  startMinutes: number;
  endMinutes: number;
  calendar: string;
  location?: string;
  url?: string;
}

export interface PlannerData {
  clients: Client[];
  projects: SubProject[];
  tasks: Task[];
  events: CalEvent[];
  source: 'live' | 'demo';
  warnings: string[];
  loadedAt: string;
}
