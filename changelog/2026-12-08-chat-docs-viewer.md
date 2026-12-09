# Chat: Docs links open inside Chat, with Docs' own thumbnails

- `[web]` A Docs card opens the file in Chat's viewer (its Docs page with `?embed=1`: no suite bar, folders or assistant), with Open in Docs.
- `[web]` The card's picture is Docs' own thumbnail: a second Docs build entry, `/docs/thumb/<id>` (`client/thumb.html`), framed by the card.
- `[server]` Docs' sheet thumbnails show computed values, not formulas; card previews of Markdown files drop the `#` and `**` marks.

## Feature

- **Docs files open right in Chat.** Click a Docs link's card and the file opens over the conversation, where you can read or edit it; Open in Docs takes it to its own tab.
- **Docs links look like they do in Docs.** The card shows the same picture as Docs' file grid: a presentation's first slide, a PDF's first page, a spreadsheet's numbers.
