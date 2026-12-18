NIKO lab — MediMaster live sync (Chrome extension), version 1.5

What it does: in Chrome's background, whatever page is open, it reads MediMaster's newest lab bills (through a
MediMaster tab; it opens a small pinned one in the background if none is open) and sends them to the NIKO website
(Lab portal → Investigation, Old reports, Lab Dashboard; every hour also MediMaster's doctors and newest patients).
It only READS MediMaster. Nothing there is changed.

INSTALL (last time by hand on each computer):
1. chrome://extensions → switch on "Developer mode" (top right) → Remove the old "NIKO Lab — MediMaster live sync".
2. Copy this folder "medimaster-extension" to the computer (for example Documents) → "Load unpacked" → pick it.
3. The extension's page opens: type this computer's name (for example "Lab PC"), press Save.
4. Restart Chrome. Sign in to MediMaster (medimastererp.com) in the pinned MediMaster tab if it asks.

From now on, to update just replace the folder (same place, same name): it reloads itself within a few minutes.
No click on chrome://extensions is needed. The key, the name and the settings stay.

Checking it from NIKO (no visit needed): Lab portal → Old reports → "Lab PC sync" lists every computer running it:
its name, version ("update needed" if old), last check-in, MediMaster signed in or not, last copy and last error,
with a "Reload extension" button. The Lab Dashboard shows a warning when no up-to-date computer checked in for
10 minutes, or MediMaster is signed out there.

On the computer: the icon shows a red "!" when something needs attention (for example "MediMaster signed out — sign
in on this computer"). Click it to see what. Chrome must be open for the sync to run.

What NIKO can change without touching the computer (Lab PC sync card / NIKO server settings): on/off, how often,
how far back it re-checks, a message for the lab staff, MediMaster's address, the read paths and their parameters,
rows per check, batch sizes, how often it looks for a new version on disk, and "Reload extension".
Chrome extensions (Manifest V3) may not run code downloaded from a server, so the extension's own code changes only
when its folder is replaced — which then takes effect by itself.

Making a new sync key on NIKO stops the old one: paste the new key here (or ask for a new zip with it preloaded).
