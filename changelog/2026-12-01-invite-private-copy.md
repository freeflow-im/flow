# Mail invitations Google holds go on the calendar as a private copy

- `[server]` When the calendar server refuses an invitation (Google holds one from an unknown sender), answering Yes or
  Maybe writes the event under another UID with no organizer or guests (`privateCopy`); the organizer is still emailed.
  The card, a newer invitation, a cancellation and "No" all find that copy; it is removed once the real event arrives.
- `[web]` The toast after answering says a copy of the event is on the calendar.

## Feature

- **Invitations from new senders reach your Google calendar.** Google holds an invitation from someone you have not
  dealt with before. Answering Yes or Maybe in Mail now puts your own copy of the event on your calendar, and the
  organizer is emailed your answer.
