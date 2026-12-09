# Chat: Docs links — share bar, cards, Docs tab

- `[server]` `GET /v1/references/reach` says which channel members cannot open a linked Docs file; `POST /v1/references/share` shares it with the channel (`channel:<id>` grant), with no extra "shared" line in Chat.
- `[server]` `GET /v1/references/preview` (+ `/image`) gives a small card preview from Docs (`/api/library/card/:id`); `GET /v1/channels/:id/shared` lists Docs files shared with a channel.
- `[web]` Share bar in the message box; Docs links show as cards with a preview; Docs tab in the side panel (drag a file into a message); Files tab lists "Shared from Docs".
- `[macos]` `[ios]` Docs links show as cards with a preview (shared `DocsCardView`).

## Feature

- **Share a Docs file with a channel as you post it.** Paste a link to a Docs file in Chat, and if some people in the channel can't open it, a bar asks to share it with the channel — view or edit — in one click.
- **Docs links show a preview.** A link to a document, spreadsheet, presentation or picture shows as a card with a small preview, its title and an Open button. Also on Mac and iPhone.
- **Docs in Chat's side panel.** The 📄 button in a channel opens your Docs files beside the conversation; drag one into the message box to post it. The channel's Files tab lists the Docs files shared with it.
