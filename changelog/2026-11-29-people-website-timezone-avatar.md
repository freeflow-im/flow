# People: website, timezone and avatar URL fields

- `[server]` People gets three built-in fields: website (a bare domain gets https), timezone (an IANA name, checked)
  and avatar URL (http or https). Older stores get the columns on start; import guesses them, export includes them.
- `[bridge]` The People tools take `website`, `timezone` and `avatar_url`.
- `[web]` The person panel edits them, shows the person's local time and their picture; the table shows the picture.

## Feature

- **People can have a website, a time zone and a picture.** Import them from a spreadsheet or type them in; the person's
  panel shows their picture and what time it is where they are.
