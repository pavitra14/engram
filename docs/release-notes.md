**New in 0.17**

- **A widget for one note.** Keep a shopping list, or a notebook's latest notes, on your home screen. Add it from Settings, Capture, or from your launcher's widget list, then choose what it shows. Boxes show whether they are ticked; tap the widget to open the note. With app lock on, it shows no words.
- **Today tells you when a backup has stopped.** If the weekly backup can't be written, or your notes outgrow the copy in your Google account, a card says so and helps you put it right.
- **Report a problem, rate Engram.** Both are under Help in Settings. A report is an email you see in full before it goes, with your Engram and Android versions filled in.
- **Open source licenses.** Settings, Help and about lists the libraries Engram is built with, and their licenses.

**Fixed**

- A picture placed in a note with only plain words is no longer lost when the note is saved. If an edit dropped a picture from an older note, look for it in the note's version history.
- Sharing many photos at once no longer fills the phone's memory. Engram reads the words in them one photo at a time.
- Engram lets go of its language model and picture cache when you leave it, and loads them again when you return.
- Restoring a backup, and bringing in notes with pictures, now waits for each file to be written before encrypting it. Before, a restored picture could come back empty.
- Pictures placed inside a note before 0.16 are now encrypted too, the first time you open this version.
- A GIF inside a note moves.
- The new-version notice no longer offers test builds.
- "Try encrypting again" in Settings no longer comes back after you tap it.

**Install**

Get Engram from Google Play, or download the APK below on an Android phone (Android 7 or newer, 64-bit) and open it. The APK installs over 0.16. The Play and GitHub copies are signed differently, so a phone can't move from one to the other without reinstalling (make a backup first).

**Known limits**

- Once this version has run, going back to 0.15 or earlier would show pictures inside older notes as broken.
- The Google backup carries words, not photos or recordings, and holds up to 24 MB.
