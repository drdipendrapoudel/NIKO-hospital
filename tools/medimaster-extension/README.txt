NIKO lab — MediMaster live sync (Chrome extension)

What it does: in Chrome's background, whatever page is open (it reads through a MediMaster tab and opens a small pinned one if none is open), it looks at MediMaster's newest lab bills and sends each bill (pending, completed or
dispatched) to the NIKO website, where it shows in Lab portal → Investigation and Old reports, in the patient record (and, every hour, MediMaster's doctors and newest registered patients, shown in Lab portal → MediMaster data) and in
the doctor's clinic site. It only READS MediMaster. Nothing there is changed.

Install on the lab computer (once):
1. Copy the folder "medimaster-extension" from the pendrive to the computer, for example to Documents.
2. In Chrome open  chrome://extensions , switch on "Developer mode" (top right).
3. Click "Load unpacked" and choose the copied "medimaster-extension" folder.
4. Click the puzzle icon → pin "NIKO Lab — MediMaster live sync". Click it.
5. On the NIKO website: Lab portal → Old reports → "Make the sync key". Paste the key in the extension, Save.
6. Keep MediMaster signed in on this Chrome (at medimastererp.com; the old app.medimastererp.com also works). The extension shows a red "!" if something needs attention
   (for example, MediMaster signed out). Click it to see what.

Chrome must be open for the sync to run. Making a new sync key on NIKO stops the old one: paste the new key here.

Changing it later, without visiting the lab computer:
- On/off, how often it checks, how many days back it re-checks for edits, and a message for the lab staff:
  NIKO Lab portal → Old reports → "Lab PC sync". The extension picks it up within a minute.
- What it reads from MediMaster and how reports are stored is done on the NIKO server, so a fix there needs no
  reinstall. The same card shows when the lab computer last synced and with which version.
- Only a change to the extension itself needs new files: copy them over this folder and press reload on
  chrome://extensions. The key and settings stay. The extension shows "NEW" when a newer version exists.
