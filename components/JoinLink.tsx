import type { CalEvent } from '@/lib/model';

/** Opens the event's video call (Google Meet, Zoom, …) in a new tab. */
export function JoinLink({ meeting, compact = false, big = false }: { meeting?: CalEvent['meeting']; compact?: boolean; big?: boolean }) {
  if (!meeting) return null;
  return (
    <a
      className={`join-btn ${compact ? 'compact' : ''} ${big ? 'big' : ''}`}
      href={meeting.url}
      target="_blank"
      rel="noreferrer"
      data-external=""
      draggable={false}
      title={`Join ${meeting.label}`}
    >
      {compact ? '▶' : big ? `▶ Join ${meeting.label}` : '▶ Join'}
    </a>
  );
}
