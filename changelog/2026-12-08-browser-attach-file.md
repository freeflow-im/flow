# Browser extension: attach a Docs file to a page's upload field

- `[web]` New `browser_attach` tool: the page fetches the Docs file (or exports a document) and hands the bytes to the extension, which fills the `<input type=file>` or drops the file on a drop area.
- `[web]` The page reader lists file uploads, hidden ones too; `browser_type` on one points to `browser_attach`. FreeFlow Browser 0.3.0.

## Feature

- **Your assistant can upload files for you.** With FreeFlow Browser, ask the assistant to attach a file from Docs to a form on a web page (a CV to a job application, say), and it fills in the upload field. It never submits the form unless you ask.
