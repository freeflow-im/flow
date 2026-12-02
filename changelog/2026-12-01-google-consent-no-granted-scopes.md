# Google Calendar sign-in no longer asks again for earlier grants

- `[server]` The Google consent drops `include_granted_scopes`, so an account that granted the full `calendar` scope before
  is not asked for it again (it brought back the "unverified app" warning).

## Feature

- **Connecting Google Calendar no longer shows the "unverified app" warning**, even if you connected it before.
