**New in 0.16** (release candidate: please test before it goes to everyone)

- **Pictures inside a note are encrypted.** A picture you place in a note's text, from the gallery, the camera, a Notion import or a restored backup, is now stored encrypted like your photos and recordings. A full backup still holds the picture itself, readable.
- **Settings tells you where encryption stands.** It says whether your notes are encrypted, will be on the next start, are waiting for your key, or whether Engram gave up after three tries, and then offers "Try encrypting again". It also counts the pictures placed before 0.16 that are still plain.

**Fixed**

- On a new phone, Engram no longer makes a new key while Google's key store has not yet handed back your old one. It waits for it, so your Google backup still opens.
- Failed tries to encrypt your notes are counted per version, so an update tries again instead of staying plain.

**Please try these on your phone**

- Place a picture inside a note, leave the note and open it again: the picture shows.
- Open Settings and read the encryption line: it should match what you expect on this phone.
- Make a full backup with a picture inside a note, and check the picture is in the zip.
- Install over 0.15 and check your notes, photos and recordings still open.

**Install**

Download the APK below on an Android phone (Android 7 or newer, 64-bit) and open it. It installs over 0.15.

**Known limits**

- Pictures placed inside a note before 0.16 stay plain for now; a later release moves them over.
- Encryption and the Google backup have been checked in tests and on the emulator, not yet on a real phone.
- The Google backup carries words, not photos or recordings, and holds up to 24 MB.
