# Budget v2

One repeating monthly plan, from payday to payday. The full 31-day list stays visible, with OKLCH teal fading towards neutral grey as the planned running balance decreases. There are no separate monthly budgets, accounts, transaction feeds, or history screens.

## Run locally

Node 22 or later, with no dependencies to install:

```powershell
npm start
```

Open the address printed by `npm start` and append `/_preview/` to bypass older offline asset caches. The preview skips service worker registration. Serve the app over HTTP for development and HTTPS for deployment.

On an iPhone, open the deployed app in Safari and choose Add to Home Screen. After the first successful online load, the app works offline. Each origin has its own saved budget.

## What changed

- An unboxed balance overview and a continuous fading month, with larger item names, quieter empty days, and a precise marker for today.
- Complete light/dark palettes that follow the device setting, with contrast checked along the full Display P3 list ramp and clipped sRGB fallback.
- A fading loop mark and matching home-screen icon.
- Simplified bottom-sheet forms with prominent amounts, restrained transitions, swipe dismissal from anywhere in the sheet (after scrolling to its top), decimal keyboards and safe-area spacing.
- A translucent footer with native CSS background blur, a rounded capsule, and restrained edge highlights. Reduced transparency and increased contrast use an opaque footer.
- Multiple income/outgoing items remain individually editable on each day.
- Name autocomplete suggests the agreed recurring items and names already saved in the plan, with restrained typo matching and keyboard support.
- Accurate cents, signed negative balances, and correct editing of migrated outgoing amounts.
- A footer settings menu for Go to Today, Appearance, and Reset plan. Reset asks for confirmation, opens the payday picker, and supports Undo.
- Undo after changes, day clearing, and reset; dirty editors ask before discarding changes.
- A completely local app shell, including icons; no external fonts, icon libraries, accounts or third-party requests.
- Folder-relative offline caching and scoped cache cleanup.

## Existing iPhone budgets

Deploy to the **same origin** used by the existing installed app to access its saved budget. v1's `budgetAppData` is migrated to `budgetAppDataV2`; both the original key and an exact `budgetAppDataV1Backup` copy are retained. The v1 app will not see later v2 edits if you roll back.

The original app merged multiple same-day items into a name and net amount, and truncated cents. Those already-lost details cannot be reconstructed; migration preserves the saved combined entry exactly. New entries remain separate and keep their cents.

Days 29–31 always remain in the repeating template, including shorter months. The app deliberately keeps day-number planning rather than introducing calendar-specific history or rolling bills into another date.

Safari website data is device-local. There is no import/export interface.

## Deploy the files

Copy these runtime files together, preserving the `icons` folder:

```text
index.html
app.css
app.js
budget.js
names.js
colors.js
sw.js
manifest.json
icons/icon.svg
icons/icon-192x192.png
icons/icon-512x512.png
icons/apple-touch-icon.png
```

Or run the included installer from this folder, specifying the destination explicitly. It backs up any replaced runtime files, preserves `.git`, and leaves other destination files alone:

```powershell
.\scripts\install-v2.ps1 -Destination '<deployment-folder>'
```

The first v2 deployment replaces v1's service worker. If the installed app still shows v1, close every Budget window and reopen it while online. Updates apply after closing all Budget windows and reopening the app. Increment the revision in `sw.js` whenever publishing changed runtime assets.

## Validation

```powershell
npm test
npm run check
```

The tests cover money, repeating order, fading, migration, storage failures, editing, multiple items, Undo, reset, cross-window conflicts and service-worker behavior. Interaction tests use a small DOM fixture; they do not prove browser layout or iOS behavior.

Before publishing, check setup, long names and large amounts, keyboard and sheet scrolling, safe areas, Home Screen installation, resuming after midnight, reset and Undo, and offline reopening on an iPhone.

`3.html` is the unchanged historical prototype and is not part of v2 or its offline cache.
