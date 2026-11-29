# People: a free-text source and a settable created date

- `[server]` `source` is free text (up to 60 characters) that the API, import and tools can set; left out, it is still
  filled in (`manual`, `import`, `agent`, `app:<name>`). `createdAt` can be set from a date or ISO time (not in the
  future); `updatedAt` stays automatic.
- `[server]` Import guesses Source and Created columns (`userCreated`, `joined`, `date added`…); the export gives Source,
  Created and Updated as full times.
- `[bridge]` The People tools take `source` and `created_at`, and return `source`, `created_at` and `updated_at`.
- `[web]` The person panel edits the source and the created date, and shows when they last changed.

## Feature

- **Record where each person came from.** Give people a source such as "website" or "conference", by hand or from a
  column in your spreadsheet.
- **Keep the original sign-up date when you import.** A "created" or "joined" column in your file becomes the person's
  created date, instead of the day you imported them.
