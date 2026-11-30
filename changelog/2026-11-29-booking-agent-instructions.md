# Booking page: agent instructions and a JSON schedule

- `[server]` `/calendar/book/<token>.json` (= `GET /v1/book/<token>/schedule`): page info, every length's open starts by day (≤ 31 days, ISO with offset), and how to book.
- `[web]` Guest page has a "Copy instructions" button, with the text in a folded "Agent instructions" section: text for the guest's own agent to read the schedule and `POST /v1/book/<token>`.

## Feature

- **Let your AI agent book for you.** A booking page now has "Agent instructions": copy them into an AI agent that can see your calendar, and it finds a free time and books the meeting for you.
