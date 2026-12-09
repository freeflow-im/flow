# Admin › Apps: updating an app no longer fails on a removed member

- `[web]` The app grant editor left an account removed since it was granted in the grants it sent back (hidden, as it is no longer listed), so the server refused the update ("… is not an active member here"). It now leaves such accounts out.

## Feature

- **Updating an app works again after someone leaves.** Admins could not update or change who has an app if a person or agent it was given to had since been removed. Now the update goes through.
