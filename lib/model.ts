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
  /** Your order on the Clients board */
  sort?: number;
  /** Tagged Priority */
  flagged?: boolean;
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
  /** Tagged Priority by you (it also counts as Priority when due within a day) */
  flagged?: boolean;
  /** Local date YYYY-MM-DD in the app's time zone */
  dueDate?: string;
  /** Minutes after local midnight when the task has a time */
  dueMinutes?: number;
  durationMinutes?: number;
  recurring: boolean;
  /** Repeat rule as written, e.g. "every other day" */
  recurrence?: string;
  parentId?: string;
  notes?: string;
  commentCount?: number;
  /** Local date the task went into Waiting, when known */
  waitingSince?: string;
  /** Link to the task in Todoist (read-only mode only) */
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
  description?: string;
  /** Video call link found in the event (Google Meet, Zoom, Teams, Webex) */
  meeting?: { url: string; label: string };
  /** Real start and end of the whole event (an event split across days keeps these) */
  startsAt?: string;
  endsAt?: string;
  /** Same for every day of one occurrence; your notes are saved under it */
  noteKey: string;
  /** Your own notes on this event, kept in the app (never written to Google) */
  note?: string;
}

/** One line in a project's work log: what you did, and when. */
export interface WorkLogEntry {
  id: string;
  /** The project (or, for a client's own tasks, the client) */
  projectId: string;
  /** When it happened (ISO time) */
  at: string;
  text: string;
}

/** Meeting notes for the Meeting notes tab. */
export interface MeetingNote {
  id: string;
  /** The day they belong to (YYYY-MM-DD) */
  date: string;
  title: string;
  createdAt: string;
  /** As text, for editing */
  text: string;
  items: {
    text: string;
    level: number;
    heading: boolean;
    projectId?: string;
    /** The to-do made from this line, while it exists */
    taskId?: string;
    taskDone?: boolean;
  }[];
}

export interface PlannerData {
  clients: Client[];
  projects: SubProject[];
  tasks: Task[];
  /** Work log entries, newest first (only when tasks live in the app) */
  worklog?: WorkLogEntry[];
  /** Days that have meeting notes */
  noteDays?: string[];
  events: CalEvent[];
  /** 'app' = the app's own storage (editable); 'live' = read from Todoist; 'demo' = sample data */
  source: 'app' | 'live' | 'demo';
  warnings: string[];
  loadedAt: string;
}
