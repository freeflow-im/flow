# Docs: rename a folder

- `[server]` `[web]` Rename in a Docs folder's menu (`POST /api/folders/rename`): subfolders, files, grants and favorites follow the new path; needs an editor in an organization.
- `[desktop]` The MCP Docs app renames the directory on disk; its documents and files keep their ids.
- `[server]` Assistant tool `rename_folder` (in-process and in the Worker).

## Feature

- **Rename folders in Docs.** Open a folder's menu and choose Rename. Everything inside it stays with it, and people it was shared with keep access. The assistant can rename folders too.
