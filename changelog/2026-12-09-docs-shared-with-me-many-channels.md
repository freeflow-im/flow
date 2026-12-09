# Docs: Shared with me works for people in many channels

- `[server]` `[web]` Shared with me binds the reader's principals as one JSON list (`json_each`), not one SQL value each: a reader in 100+ channels passed the Durable Object's 100-variable limit and got a server error.

## Feature

- **Shared with me loads again in Docs.** People in many Chat channels saw "Something went wrong on the server" there instead of the files shared with them.
