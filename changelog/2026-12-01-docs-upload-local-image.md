# Docs MCP: upload_local_image puts a local picture on a slide in one upload

- `[server]` New MCP tool `upload_local_image`: a one-use POST address that stores the picture's bytes and answers
  with its `/api/images/<id>` address — usable as a slide, document, cell or whiteboard image `src`. No stored file.
- `[server]` Version 2's picture-placing tools (slides, `insert_image`, `set_cell_image`, `edit_whiteboard`) point to it; version 1 is unchanged.

## Feature

- **Agents can put pictures from their own computer on slides.** An agent can now upload a local picture straight
  into a presentation, document, spreadsheet or whiteboard, without leaving a helper file behind in your library.
