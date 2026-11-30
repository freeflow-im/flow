# Booking agent instructions: send a User-Agent

- `[web]` `[server]` Agent instructions and the `.json` `book` block tell agents to send `User-Agent: FreeFlow-Booking-Agent/1.0`: Cloudflare's Browser Integrity Check refuses Python-urllib's default (403, error 1010).
