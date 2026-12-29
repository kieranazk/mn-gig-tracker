# Moving North Gig Tracker

A gig tracker that installs as an app and works offline.

- `index.html` and `app.js` are the tracker: shows, lineups, deposits, guestlists, ticket sales, to-dos and an archive.
- `store.js` saves everything on the phone and syncs it to a private Google Sheet, if one is connected in Settings.
- `shell.js` has the settings, backup and install button.
- `google-sheet-script.gs` is the script for that sheet. It also takes in the Monday ticket sales.

No shows, guestlists or deal terms belong in this repository.
