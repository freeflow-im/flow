# Add other Google calendars by their Calendar ID

- `[server]` `POST`/`DELETE /v1/calendar/accounts/:id/google-calendars`: a Google account on the Calendar API syncs extra
  calendars by ID (the `calendar.events` scope cannot list them); IDs kept across reconnects.
- `[web]` Google account settings: add a calendar by its ID (or a Google calendar link), see and remove the added ones.

## Feature

- **Add your other Google calendars.** In a Google account's settings, paste a calendar's ID (from Google Calendar's
  Settings and sharing → Integrate calendar) to show a second calendar of yours, one shared with you, or a holiday calendar.
