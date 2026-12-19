# Studio Planner

A private website that shows your Todoist projects and Google Calendar together, designed for the Mac first.

- **Week**: tasks and calendar events on one timeline. Tasks are coloured by client, P1/P2 flagged, recurring tasks marked ↻, Waiting tasks striped. Overdue tasks sit in a strip above the week.
- **Clients**: one column per client, one card per sub-project with To do / Waiting counts, next due date and P1 count.

This is phase 1 of the plan: it reads your data and doesn't change anything in Todoist or Google Calendar.

## Try it on your computer

Needs Node.js 20 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000. With no settings it shows sample data.

## Connect your accounts

Copy `.env.example` to `.env.local` and fill it in:

| Setting | Where to find it |
| --- | --- |
| `APP_PASSWORD` | Any password you choose. Required once the site is online. |
| `SESSION_SECRET` | Any long random string. |
| `TODOIST_TOKEN` | Todoist → Settings → Integrations → Developer → API token |
| `GCAL_ICS_URLS` | Google Calendar (web) → Settings → your calendar → Integrate calendar → *Secret address in iCal format*. Separate several with commas. |
| `APP_TIMEZONE` | Defaults to `America/New_York`. |

Keep the token and the secret iCal address private: anyone with them can read your tasks or calendar.

## Put it online (Vercel)

1. Push this folder to a private GitHub repository.
2. In Vercel, *Add New → Project*, pick the repository, and add the settings above as Environment Variables.
3. Deploy. On the Mac, open the site in Safari and choose *File → Add to Dock*.

## Layout

- `lib/todoist.ts`: reads projects, sections and tasks (Todoist API v1). Top-level projects are clients; sections named "Waiting…" count as Waiting.
- `lib/calendar.ts`: reads the iCal feeds and expands recurring events.
- `lib/demo.ts`: sample data used when no Todoist token is set (or `DEMO=1`).
- `components/WeekView.tsx`, `components/BoardView.tsx`: the two views.
- `lib/colors.ts`: client colours.
- `proxy.ts`: password gate.
