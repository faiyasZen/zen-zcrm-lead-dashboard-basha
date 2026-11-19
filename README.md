# ZenCRM Lead Pulse

A **read-only** lead follow-up dashboard for Zoho CRM. It's built in React and runs as a CRM widget.
It reads live data from Zoho CRM through the Zoho widget SDK (`src/services/dataSource.ts`).

## Run

```bash
npm install
npm run dev      # http://localhost:3100
npm run lint     # type-check
npm run build    # dist/ (relative paths, ready to pack into a widget)
```

## What it shows

| Area | What it answers |
|---|---|
| Layout tabs (Prospect, ZenMarketers, Zoho) | How many leads each layout has, and its conversion % |
| Date filter (All / Today / 7 days / 30 days) | Applies to everything (leads by created date, activity by date) |
| Health cards | Total, on track, needs follow-up (with overdue), converted, closed |
| Lead status board | Every status on the layout (up to 40+), with search, A–Z or by count, and hide-empty. Click a count to see the leads |
| Why leads aren't followed up | Overdue, never contacted, gone quiet (7+ days), no next step |
| Why leads didn't convert | Closed reasons, win rate, and the statuses where most open leads sit |
| New leads vs follow-ups | Trend chart for the selected period |
| Tasks & meetings feed | Upcoming and overdue items, or recently completed ones, across **all layouts**, with lead details |
| Lead popup → lead drawer | Lead list with search, sort and filters, then the lead's tasks, meetings and emails |

Nothing in the dashboard creates, edits or deletes records.

## Follow-up rules (`src/lib/metrics.ts`)

These apply to open leads only:

- **Overdue**: an open task or a scheduled meeting is past its time.
- **Never contacted**: nothing completed and nothing scheduled.
- **Gone quiet**: the last touch was more than 7 days ago (`STALE_AFTER_DAYS`) and nothing is scheduled.
- **No next step**: the lead was touched recently, but nothing is scheduled.
- **On track**: a next step is scheduled and nothing is overdue.

A "touch" is a completed task, a completed meeting, or an email that didn't bounce.

## Configuration (`src/config/layouts.ts`)

- The layouts and status picklists (with Zoho colours) are taken from the org's Lead layouts.
- `CONVERTED` and `CLOSED` list which status values end a lead. Every other status counts as open.

## Data source (read-only)

- **Inside Zoho CRM** (widget iframe): live data through the Widget JS SDK, in `src/services/liveSource.ts`.
  - Layouts and status picklists: `META.getLayouts('Leads')` (Standard hidden).
  - Exact totals and status counts per layout: COQL `group by` on the status field.
  - Leads: COQL per layout, newest first, up to 2,000 per layout (`MAX_LEADS_PER_LAYOUT`). Falls back to the search API.
  - Tasks and meetings: COQL on Tasks and Events, `What_Id in (<lead ids>)`, 50 ids per query.
  - Emails: the lead's Emails related list, loaded when the lead is opened.
- **Outside Zoho CRM** (opened directly in a browser): no data; the dashboard asks to be opened inside Zoho CRM.

The app only calls read APIs (plus `UI.Record.open` for "Open in Zoho CRM"). There are no insert, update or delete calls anywhere.

Live-mode notes:
- Zoho has no lost-reason field, so closed leads are grouped by their closing status.
- Zoho Events have no status, so past meetings count as held.
- Task due dates are date-only, so a task becomes overdue after the end of its due day.
- Follow-up health uses tasks and meetings; emails show in the lead panel only.
