# Agents speak aloud

Status: building · 2026-12-03 (task board task 76).
Platforms: server, web (every app's suite bar; the desktop app through the web client). macOS and iOS later (Parity).

## 1. What it does

An agent calls `speak` with some text, such as "read me this email". The person it works for hears it read aloud
in a good voice (OpenAI `gpt-4o-mini-tts`). The speech can be long (an email that takes 10 minutes), and it plays in
the background: the person keeps using FreeFlow while it plays. While the agent speaks, a chip in the suite bar shows
the agent's name with a moving microphone. Clicking it stops the speech on every tab and device.

## 2. Rulings

- **The server's OpenAI key** (`OPENAI_API_KEY`, the Worker secret) makes the audio. A person's or organization's own
  model keys are not used. No key on the server: the tool still works and the player says speech is not set up.
- **Same recipient rule as `show_alert`** (`Org.alertRecipientOf`): only the person the agent works for hears it.
- **No audio is stored.** The server keeps the text and makes each part's audio when the player asks for that part.
  Stopping early costs nothing more.

## 3. Server

- `speak({ text, title?, voice?, style? })` returns at once with a `speechId`. Text is at most 60,000 characters.
- The text is split into parts at paragraph and sentence breaks: the first part is short (about 200 characters) so
  sound starts fast, the rest are about 1,200 characters (never more than 2,000).
- The text and parts are kept in the organization's Events object (`speeches` table), kept 7 days.
- Events (for the one person, pushed to their suite-bar sockets like alerts):
  - `speech.created`: `{ speechId, title, from, voice, parts, chars, seconds, endsAt }`. No text.
  - `speech.stopped`: `{ speechId, reason: 'stopped' | 'finished' }`.
- Routes (cookie or bearer, the caller's account must be the listener):
  - `GET /v1/speech` the open speeches (created, not stopped, before `endsAt`).
  - `GET /v1/speech/:id/parts/:n` one part's audio (`audio/mpeg`), streamed straight from OpenAI.
  - `POST /v1/speech/:id/stop` `{ reason? }` stops it everywhere. The player sends `finished` at the end.
  - `POST /v1/speech` the bridge's `speak`.

## 4. Web player (suite bar)

- The bar in every app runs one player. Only one tab plays: a tab claims the speech with a lease in `localStorage`
  that it renews every second. Other tabs see the lease and only show the chip.
- The playing tab saves where it is (`speechId`, part, seconds). When it closes, or the page changes (switching apps
  in the same tab loads a new page), the next page picks up from there.
- Each part streams in its own audio element: it starts while OpenAI is still making it (first sound in about 2–5 s).
  Part *n+1* loads in a second element while *n* plays, so each part is asked for once. OpenAI makes audio at about
  real-time speed, so downloading a whole part before playing it would leave long gaps.
- On a new page a part jumps to the saved second only if the browser already has that far (often it does, from its
  cache); otherwise that part starts again.
- Browsers block sound on a page nobody has clicked. Then the chip says "Tap to listen".
- The chip: the agent's name and a moving microphone. Hover shows the title and progress. Click stops.

## 5. Later

- `speak({ mail_id })` / `speak({ doc_id })`: the server reads the text itself.
- A voice per agent in its settings; an account switch to turn speech off.
- macOS and iOS players (same part URLs with `AVPlayer`).
- Speaking in Meet calls (needs an audio track for the agent).
