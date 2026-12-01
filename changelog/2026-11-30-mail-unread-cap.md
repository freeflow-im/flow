# Mail unread counts stop at 500+

- `[web]` `[desktop]` Mail's folder counts and Home's Mail row and menu show `500+` past 500 (was the full number or `9999+`), through one `countLabel()` in `@flow/suite-bar`; the exact number is on hover.
- `[web]` `[desktop]` The count no longer shrinks, so the freed width goes to the account's address on Home's Mail row (Taskboard task 66).

## Feature

- **Shorter unread counts in Mail.** A busy inbox now reads `500+` instead of a five- or six-digit number, leaving more room for the account's address beside it. Hover the count to see the exact number.
