# Google Calendar: every calendar, with the full scope

- [server] Google Calendar can use its own OAuth client (`GOOGLE_CALENDAR_CLIENT_ID`/`_SECRET`) and ask for the full `calendar` scope (`GOOGLE_CALENDAR_SCOPE=full`); such accounts list the whole Google calendar list. Off until Google verifies the scope.
- [web] A Google account with the full scope says it shows every calendar; the connect page no longer says "main calendar" only.
- [web] Home setup offers Google Calendar whenever Calendar has a Google client (`/v1/config` `googleCalendar`), not only when Google sign-in is set up.
