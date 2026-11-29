# Docs: an upload the folder already has is skipped

- `[web]` `[desktop]` A Docs upload (drop, Import, paste) is skipped when its folder already has a file of the same name and the same content (SHA-256). The progress card shows it as "Already there", not as a failure. Same name with other content is still added.
- `[server]` `GET /api/library/upload-match` and `POST /api/library/upload-record`. A document made from an upload keeps the upload's hash until it is renamed or saved.

## Feature

- **No duplicate uploads.** If you upload a file into a Docs folder that already has the same file (same name, same content), it isn't added a second time. The upload card says it's "Already there". A different file with the same name is still uploaded.
