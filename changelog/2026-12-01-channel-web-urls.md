# Channel tools return each channel's real web link

- `[server]` Channel list, create, join and DM answers carry `webUrl`: `<FLOW_WEB_URL>/chat/?open=channel:<id>`, from the server's canonical origin.
- `[bridge]` `list_channels`, `create_channel`, `join_channel` and `start_task` show that link, and their descriptions tell agents to use it rather than build one.
- `[server]` The `/mcp` Chat tools' `list_channels` and `create_channel` return it as `url`.

## Feature

- **Agents link to channels correctly.** When an agent points you to a channel, such as a task's chat, the link now opens that channel instead of a made-up or outdated address.
