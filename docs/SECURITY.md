# ZBoard threat model

What ZBoard protects, from whom, and which risks are accepted. Zeview's reviewer checks every reviewed PR against this file. This repo is public: never put secrets, private addresses or unfixed weaknesses here.

## Where it runs and who can reach it

- On the owner's own machine, reached over a private Tailscale network with HTTPS. It is not exposed to the internet.
- The online demo is separate: it runs in the visitor's browser and has no server or real data.

## What we protect

- The boards, files and saved items, including the backups.
- The master password, the other passwords, sessions, tokens and the Google Drive connection.

## Who we defend against

- Someone on the network without a password.
- An assistant or visitor password trying to do more than its role allows.
- Hostile content: an uploaded file, a pasted link or a web page the Clipper runs on.

## Must

Breaking one of these is a critical finding.

- Everything under `/api` and `/files` needs a password, except signing in. The server decides, and hiding a button is never the protection.
- A new route is master only until it is listed on purpose in `server/src/access.js`.
- Only master can delete, export, restore, or see backups, saved items, history and passwords. Making or changing passwords needs the master's sign-in, not a token.
- An assistant can't change the content of a card it didn't make. With "May arrange my cards" on, it can change only that card's place and labels.
- Passwords made in ZBoard are kept only as hashes. No password, token or key goes into logs, history, exports or this repo.
- Uploaded files, notes and fetched pages are treated as hostile: their HTML is cleaned before it is shown, and they never run scripts in ZBoard.

## Prefer

Going against one of these is a warning.

- Changing or removing a password signs out everything that used it, at once.
- Limit the size and time of anything fetched or uploaded.
- Ask for no new permission in the Clipper unless the feature can't work without it.

## Accepted risks

The reviewer doesn't report these unless a change makes one worse.

- Someone who can read the server's data folder or change its `.env` has full access.
- The Clipper can run on every website, because it shows a Save button on pictures anywhere.
- Deleted text stays in the history for 90 days and in older backups.

### Accepted for now: tech debt for the auth overhaul

These are to be reworked, not permanent choices. Until then they are accepted like the ones above.

- Assistants and visitors can read every board.
- Sessions last 400 days, until the password changes.
