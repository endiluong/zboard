# ZBoard product principles

What ZBoard is for and how it should behave. Zeview's reviewer checks every reviewed PR against this file.

## Who it's for and what they need

- One owner who collects pictures, notes, links, PDFs and videos and arranges them freely on boards, from a PC, a phone and a tablet.
- Bots and guests the owner lets in with their own password: an assistant adds cards, a visitor only looks.

## Must

Breaking one of these is a critical finding.

- The owner's work is never lost. Deleting, moving or editing cards on a board can be undone.
- Anything that can't be undone (clean up unused files, restore from a backup, clear the history) asks first and says exactly what will go.
- Clicking, tapping or selecting a card never changes its layer. Layers change only with Bring to front, Send to back and a drag.
- An update keeps existing boards, files and backups working without manual repair.

## Prefer

Going against one of these is a warning.

- Every feature works on the PC, the phone and the tablet, with mouse and with touch.
- Boards stay smooth at 60 Hz, also with more than 1,000 cards.
- Big files load in parts: a PDF page by page, a video while it plays.
- Changes show on the owner's other open devices without a reload.
- When something fails, say so. Never show a failure as an empty result.

## Not what we're building

- A cloud service, sign-up, or accounts for the public.
- Anything that needs a paid or outside service to work. Google Drive backup stays optional.
