# Chat: Calendar and Docs side panel, as in Mail

- `[web]` Chat shows the suite's side panel (`@flow/suite-bar/side-panel`): the floating Calendar and Docs buttons on the right edge, as in Mail. Chat's manifest gets `sidePanels: ['calendar', 'docs']`.
- `[web]` Replaces the 📄 header button and the Docs tab in Chat's own panel (#1001). Over the page below 900 px, or below 1280 px while a thread or the files are open.

## Feature

- **Calendar and Docs beside your conversations.** The floating buttons on the right edge of Chat open your calendar or your Docs files next to the conversation, as in Mail. Drag a Docs file into the message box to post it.
