# Mail and calendar setup recognize Google Workspace domains

- `[server]` The provider presets (`/v1/mail/providers`, `/v1/calendar/providers`) look up an unknown domain's MX
  records: Google-hosted mail gets the Gmail servers (named "Google Workspace") or Google sign-in for Calendar, and
  Fastmail-hosted mail gets the Fastmail preset.

## Feature

- **Work addresses on Google Workspace are recognized.** Adding a mail account for an address on your company's own
  domain now fills in Google's mail servers and links to making an app password, as it does for Gmail. Adding the
  calendar offers Google sign-in. Fastmail addresses on your own domain work the same way.
