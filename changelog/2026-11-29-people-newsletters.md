# People newsletters: email a list, with opt-out and unsubscribe (Taskboard task 62)

- `[server]` An opt-out flag on each person (off by default; when and how). Any member turns it on, only admins turn it
  off; adds and imports never turn it off. Import, export and the tools carry it.
- `[server]` Owners and admins email a People list through Cloudflare Email Service: preview, test to me, then batches
  of 25 from the People object's alarm. Opted-out people are skipped; hard bounces opt the person out; a rate or daily
  limit pauses the send for 15 minutes; a send can be stopped.
- `[server]` Signed unsubscribe links in every footer and as `List-Unsubscribe` + `List-Unsubscribe-Post` (one-click);
  `/v1/unsubscribe/…` asks before it opts out. Pasted images live in R2 at `/v1/newsletter-images/…`.
- `[web]` People: Email this list (Chat's old composer, with image paste), Emails sent with live counts, an opt-out switch
  in the person panel and an "opted out" badge in the table.

## Feature

- **Email a list of people.** Owners and admins can write an email to a People list, see exactly how it will look, send
  themselves a test, and send it. You can watch how many have gone out and stop it part way.
- **People can unsubscribe.** Every email has an unsubscribe link, and mail apps show their own Unsubscribe button.
  Anyone who unsubscribes, or whose address bounces, is marked "opted out" and is never emailed from a list again.
- **Mark someone as opted out yourself** from their panel, when they ask you by other means.
