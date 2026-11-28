# MCP Docs desktop: any number of tabs on a folder

- `[desktop]` A window's live updates (file revisions, folder changes, the agent's tool calls) go over one WebSocket (`/api/live`) instead of an event stream each. The streams used up Chromium's 6 connections per address, so a fourth tab on a folder stayed blank and saves could wait.

## Feature

- **Open as many tabs as you like in MCP Docs.** A new file in Downloads, or a fourth tab on the same folder, could open as a blank page. Now every tab loads.
