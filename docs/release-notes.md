**New in 0.14** (release candidate: please test before it goes to everyone)

- **Your notes are encrypted on your phone.** The database is encrypted with SQLCipher, and photos, recordings, files and the widgets' data with Tink. The key is kept by Android's secure hardware, with a copy in your Google account's Block Store so a new phone can open your notes. Notes saved before 0.14 are encrypted the first time you open this version; older photos and recordings follow in the background. Settings, Privacy and security, **Encryption** shows how far it has got. Pictures placed inside a note's text stay as they are for now.
- **Get your notes back on a new phone.** Android's own backup now keeps an encrypted copy of your words, tags, links, notebooks and settings in your Google account, but only when that backup is end-to-end encrypted with your screen lock. Install Engram on a new phone signed in to the same account and your notes come back. Photos and recordings stay on the old phone; a full backup carries them, and importing one later puts them back. Turn it off in Settings, Your data, **Back up to your Google account**.
- **Links here.** A note lists the notes that link to it with [[its title]], and the notes that only mention it, with a button to make the mention a link.
- **Link picker.** Type [[ in a note to pick a note to link, or make a new one.
- **Slash menu.** Type / on an empty line for headings, a check list, a table, a picture, a link, a divider and templates (Trip and Recipe are new).
- **Tables and pictures in a note.** Tap a cell to edit it, hold one for rows and columns. Add pictures from the camera or gallery; their words are searchable.
- **Search says where it found the words:** in the title, the text, a table, a picture, a recording or a translation. Saved searches show while you type.
- **Daily note.** Turn it on in Settings, Capture, Today: one note a day from a template you choose, with yesterday's unticked boxes carried over.
- **Version history.** Every save keeps the text it replaced. Open a note's menu, **Version history**, to compare and restore.
- **Move your notes.** One screen for export and import, and Notion exports (Markdown & CSV zip) come in with their pictures.
- **Back on Today asks before leaving Engram.** Turn it off in Settings, Capture, Today.

**Please try these on your phone**

- Install over 0.12 and check every note, photo and recording still opens, and that Settings, Encryption says all are encrypted after a while.
- Share and open a photo and a recording from a note, and export a full backup; the files should be plain in the zip.
- With a screen lock set, run Settings, Google, Backup, Back up now, then reinstall Engram (or set up a second phone) and check your notes come back.
- Type [[ and / in a note, add a table and a picture, and search for a word in each.
- Turn on the daily note, edit a note twice and restore the first version, and bring in a Notion export.

**Install**

Download the APK below on an Android phone (Android 7 or newer, 64-bit) and open it. It installs over 0.12. The first launch takes a little longer while your notes are encrypted.

**Known limits**

- Encryption and the Google backup have been checked in tests and on the emulator, not yet on a real phone.
- The Google backup carries words, not photos or recordings, and holds up to 24 MB.
- Pictures inside a note's text are not encrypted yet.
