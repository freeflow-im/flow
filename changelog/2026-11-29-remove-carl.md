# Admin tools move from Carl to your own agent

- `[server]` `[web]` Carl, the admin agent, is retired; existing ones are removed at each org's next start.
- `[server]` `[web]` On the Admin page an owner's or admin's own assistant gets the `admin_*` tools (server-checked), acting as them via the assistant.
- `[server]` New `admin:tools` OAuth scope, off by default, granted only by owners/admins to a personal connection; /mcp serves the admin tools for it.
- `[server]` The OAuth consent page lists scopes as a wide table, one line per scope, description truncated with "more".

## Feature

- **Your assistant can manage the organization.** Owners and admins can ask their own assistant on the Admin page to handle members, invitations, domains, agents, automations and settings. It acts as you and asks before removing anything. Carl, the separate admin agent, is gone.
- **Admin tools for your connected agents.** When an owner or admin connects an external agent, they can tick "Admin tools" so the agent can manage the organization as them.
- **Easier-to-read connect page.** What an agent may use is now a wide, compact table, one line per item, with a "more" link for the full description.
