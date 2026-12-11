# Google Calendar: full scope for chosen accounts; privacy policy sharing

- [server] `GOOGLE_CALENDAR_USERS` limits Calendar's own Google client and full scope to listed sign-in addresses, so Google's reviewers can test it in production while everyone else stays on the current client.
- [server] Each Google account remembers which OAuth client issued its tokens and refreshes with it, so switching clients no longer forces existing accounts to reconnect.
- [web] Privacy policy: who Google Calendar data is shared with (the assistant's AI provider, hosting), AI training, retention; hosting list now Cloudflare and AWS.
