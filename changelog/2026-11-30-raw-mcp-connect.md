# Raw MCP connect: static MCP keys in Admin › Agents

- `[server]` Static MCP keys: owners and admins make, list and delete them (`/v1/workspaces/:org/mcp-keys`); stored as SHA-256, shown once. `/mcp` takes `Bearer ffk_…`, acting as the admin who made the key, without the admin tools, and only while they still are one.
- `[web]` Admin › Agents opens with a Raw MCP connect card: the MCP address, Generate key, ready-to-paste Claude Code and Codex CLI commands and the keys, each with a delete icon.

## Feature

- **Connect an MCP client with a key.** Admins can now generate a static key in Admin › Agents and give it, with the MCP address, to any MCP client: no sign-in flow and no agent to register. Each key is shown once and can be deleted at any time.
