# Contacts: a photo per contact, and vCard import

- `[server]` A contact's photo is kept in R2 (resized to 512 px when Images is bound) and served at `/v1/contacts/:id/photo`, including to members a list is shared with. `photoUrl` is on each contact.
- `[server]` `POST /v1/contacts/import` reads a .vcf file (vCard 2.1/3.0/4.0). PHOTO can be inline base64, a `data:` URI or an http(s) URL; a card whose address matches an existing contact updates it.
- `[web]` `[desktop]` Contacts shows avatars (photo or initials). The photo can be added, changed or removed on the card, and the sidebar has an Import vCard button.

## Feature

- **Photos on your contacts.** Each of your contacts can have a picture: click the avatar on their card to add or change it. Contacts without one show their initials.
- **Import contacts from a vCard.** Use the import button beside "Add a contact" to bring in a .vcf file from Apple Contacts, Google or your phone, photos included. Importing someone who's already there updates them instead of making a duplicate.
