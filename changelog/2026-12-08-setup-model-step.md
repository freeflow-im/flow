# Setup: Model step for the workspace's API key

- `[web]` New Model step in `/home/setup` for owners and admins, after Email & calendar: pick Anthropic, OpenAI or OpenRouter, a model and the key; it is checked and saved as the default model.
- `[web]` Fix: the Automations step's "needs a model" check called a route that does not exist, so its warning never showed; it now reads `/assistant/models`.
- `[server]` Setup accepts step 8.

## Feature

- **Choose your AI model during setup.** Workspace owners and admins now add an API key from Anthropic, OpenAI or OpenRouter while setting up, so the Chief of Staff and other agents can answer from the start.
