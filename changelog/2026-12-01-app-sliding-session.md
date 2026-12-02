# User apps: the screen session renews while it is in use

- `[server]` A hosted app's (and draft preview's) screen session cookie is renewed on any request once it has used
  half of its 8 hours, so a tab left open no longer gets 401 on every request after 8 hours.

## Feature

- **Apps stay live in a tab left open.** An app such as the Taskboard keeps updating when its tab stays open all day,
  without a reload.
