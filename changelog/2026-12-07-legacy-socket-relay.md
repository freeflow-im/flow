# Live chat on the native apps again: the Worker relays a plain `/v1/ws`

- `[server]` A socket at `/v1/ws` with no `?workspace=` is no longer a 404: the Worker opens one socket per organization
  with the client's token and merges them into one, with server pings every 30 s (`legacySocket.ts`). Installed macOS
  and iOS apps and older bridges get live events with no new release.

## Feature

- **New messages show up again without leaving the conversation in the Mac and iPhone apps.** Agent replies and
  messages from others appear as they arrive.
