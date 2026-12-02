# Google Calendar through the Calendar API (no "unverified app" warning)

- `[server]` New Google REST driver (`drivers/googleRest.ts`) behind the calendar `Driver`; consent asks for `calendar.events`
  (the verified scope) instead of the full `calendar` scope. Primary calendar only.
- `[server]` Existing CalDAV Google accounts keep working; Reconnect moves them to the REST driver.
- `[web]` Google account notes say "your main Google calendar" for REST accounts; the Sync settings note stays for old ones.

## Feature

- **Connecting Google Calendar no longer shows Google's "unverified app" warning.** FreeFlow now shows your main Google
  calendar. If you connected Google Calendar earlier, Reconnect switches it over.
