# Moving North Gig Tracker

A gig tracker that installs as an app and works offline.

- `index.html` and `app.js` are the tracker: shows, lineups, deposits, guestlists, ticket sales, to-dos and an archive.
- `store.js` saves everything on the phone and syncs it to a private Google Sheet, if one is connected in Settings.
- `shell.js` has the settings, backup and install button.
- `font.js` loads the band name font, which is picked from the phone in Settings and is not part of this repository.
- `.github/notify.js` sends the "You sold +3 tickets yesterday!" notification when `sales.json` changes. It needs the code from the app's Settings, saved as the `MN_PUSH` secret.
- `google-sheet-script.gs` is the script for that sheet. It also takes in the daily ticket sales.

No shows, guestlists or deal terms belong in this repository.
