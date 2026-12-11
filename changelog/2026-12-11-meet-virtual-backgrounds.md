# Meet: virtual backgrounds (blur and pictures)

- `[web]` `[desktop]` Background picker on the check screen and in Audio and video settings: none, slight blur, blur,
  five built-in pictures, or an uploaded one. Uses `@cloudflare/realtimekit-virtual-background` (pinned 0.0.3), loaded
  only when an effect is on; hidden where it cannot run (no WebGL, iOS, Safari before 17).
- `[web]` The choice and the uploaded picture are kept in this browser and applied at join, huddles included.

## Feature

- **Blur or replace your background in meetings.** Before joining, or from Audio and video settings during a call,
  blur what is behind you or put a picture there: pick one of ours or upload your own. Your choice is remembered next
  time.
