# Mail: autosave to Drafts, Leave/Delete on close, minimizable composer

- `[web]` The composer saves to Drafts 1.5 s after the last change, and each save replaces the copy before it (`lib/draftSlot.ts`). Send replaces the saved copy too.
- `[web]` X, the bin and Esc ask "Leave in Drafts" or "Delete message". A composer replaced by another one leaves what changed in Drafts.
- `[web]` Minimize docks the compose window as a title bar at the bottom. Clicking a draft in Drafts opens it in the composer.

## Feature

- **Drafts save themselves.** What you write in Mail is saved to Drafts as you type, and sending it removes the draft. Closing a message asks whether to leave it in Drafts or delete it, and clicking a draft in Drafts opens it so you can finish it.
- **Minimize a message you're writing.** The – button docks the compose window as a small bar at the bottom of Mail, so you can read other mail and open the message again when you're ready.
