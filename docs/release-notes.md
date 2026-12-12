**New in 0.15** (release candidate: please test before it goes to everyone)

- **A calm line when you leave.** Back on Today still asks "Leave Engram?", now with a short line under it, and on a day you saved notes it says how many are safe. Settings, Capture, Today still turns the question off.
- **The / menu stays in sight.** Typing / on an empty line no longer closes the keyboard; the menu and the [[ picker fit the room above it.

**Fixed**

- An edited note is saved when you leave the app with it open, not only when you go back.
- Back on a new note with words in it asks before dropping them.
- Delete everything also deletes photos, recordings and files, cancels reminders, and updates the Google backup at once.
- Deleting a note no longer deletes a photo another note still shows, and the trash's 30-day clean-up deletes pictures inside a note too.
- A backup file can only put files in Engram's own folder, and a file name with a % sign in it no longer stops a share or an import.
- Backup and Markdown zips are cleared from the phone's cache an hour after they are shared, since they are not encrypted.
- On a new phone where Google's key store is slow to answer, Engram waits for your old key instead of making a new one, so your Google backup still comes back.

**Please try these on your phone**

- Press back on Today: the line shows under "Leave Engram?", Stay keeps the app open and Leave closes it.
- Edit a note, go to the home screen, swipe Engram away and open it again: the edit is there.
- Type / on an empty line in a note: the menu shows above the keyboard.
- Install over 0.14 and check your notes, photos and recordings still open.

**Install**

Download the APK below on an Android phone (Android 7 or newer, 64-bit) and open it. It installs over 0.14.

**Known limits**

- Encryption and the Google backup have been checked in tests and on the emulator, not yet on a real phone.
- The Google backup carries words, not photos or recordings, and holds up to 24 MB.
- Pictures inside a note's text are not encrypted yet.
