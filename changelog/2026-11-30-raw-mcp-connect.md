# Raw MCP connect: static MCP keys for every member

- `[server]` Static MCP keys (`/v1/workspaces/:org/mcp-keys`): any active member makes, lists and deletes their own; owners and admins list (`?all=1`) and delete anyone's. Stored as SHA-256, shown once. `/mcp` takes `Bearer ffk_…`, acting as the key's maker with their permissions; an owner's or admin's key may carry `admin:tools`, honoured only while they still are one.
- `[web]` A Raw MCP connect card (MCP address, Generate key, ready-to-paste Claude Code and Codex CLI commands, an Allow admin tools box for owners and admins, keys with a delete icon) in Connect an agent for everyone, and at the top of Admin › Agents listing every member's keys.

## Feature

- **Connect an MCP client with a key.** Anyone can now generate a personal key under Connect an agent and use it with the MCP address in Claude Code, Codex or any MCP client: no sign-in flow and no agent to register. The key works with your own permissions, is shown once, and can be deleted at any time. Admins can also allow a key the admin tools, and can see and revoke every member's keys in Admin › Agents.
