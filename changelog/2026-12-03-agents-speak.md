# Agents speak aloud

- `[server]` `speak` tool (assistant, `/mcp`): text kept in parts in the Events object; each part's MP3 is made by OpenAI `gpt-4o-mini-tts` with the server's key when played. `speech.created`/`speech.stopped` go to the one listener, as alerts do.
- `[web]` `[desktop]` The suite bar plays speech in one tab (localStorage lease), plays on after an app switch, and shows the agent's name with a moving microphone; click to stop.
- `[bridge]` `speak` tool (0.47.0).

## Feature

- **Your assistant can read to you.** Ask it to "read me this email" and it reads aloud in a natural voice while you keep working, even for long emails. The agent's name shows in the bar with a moving microphone while it speaks; click it to stop.
