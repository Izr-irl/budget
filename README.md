# Budget v2

One repeating monthly plan, from payday to payday. The full 31-day list stays visible, with OKLCH teal fading towards neutral grey as the planned running balance decreases. There are no separate monthly budgets, accounts, transaction feeds, or history screens.

## Run locally

Node 22 or later, with no dependencies to install:

```powershell
npm start
```

Open http://127.0.0.1:4174/_preview/ for a preview that bypasses older offline asset caches. The local preview does not register a service worker; deployed iPhone installs still work offline. Use a web server rather than opening index.html directly: the app uses JavaScript modules and a service worker.

On an iPhone, use the existing HTTPS address and Add to Home Screen. After the first successful online load, the app works offline. A different address/port has different local storage, so a separate preview will start with an empty plan.

## What changed

- An unboxed balance overview and a continuous fading month, with larger item names, quieter empty days, and a precise marker for today.
- Complete light/dark palettes that follow the device setting, with contrast checked along the full Display P3 list ramp and clipped sRGB fallback.
- A fading loop mark and matching home-screen icon.
- Simplified bottom-sheet forms with prominent amounts, restrained transitions, swipe dismissal, decimal keyboards and safe-area spacing.
- A liquid-glass footer with a rounded lens, edge refraction, and restrained specular highlights. A hidden, inert copy of the list stays aligned on scroll and is refracted through a regular SVG filter, including the Safari rendering path. Lens maps are generated only on resize; frames are requested only when the scene changes. Reduced transparency and increased contrast use an opaque footer.
- The footer implementation is local and dependency-free. Approach references: [DOM scene refraction](https://github.com/cocolayuan/liquid-glass), [CSS/SVG glass layers](https://github.com/nordify/css-liquid-glass), and [WebKit backdrop filter limitations](https://bugs.webkit.org/show_bug.cgi?id=245510). Actual iPhone Safari appearance and scroll smoothness still need device review.
- Multiple income/outgoing items remain individually editable on each day.
- Name autocomplete suggests the agreed recurring items and names already saved in the plan, with restrained typo matching and keyboard support.
- Accurate cents, signed negative balances, and correct editing of migrated outgoing amounts.
- A direct reset icon with confirmation and Undo.
- Undo after changes, day clearing, and reset; dirty editors ask before discarding changes.
- A completely local app shell, including icons; no external fonts, icon libraries, accounts or third-party requests.
- Folder-relative offline caching and scoped cache cleanup.

## Existing iPhone budgets

Deploy to the **same origin** used by the existing installed app to access its saved budget. v1's `budgetAppData` is migrated to `budgetAppDataV2`; both the original key and an exact `budgetAppDataV1Backup` copy are retained. The v1 app will not see later v2 edits if you roll back.

The original app merged multiple same-day items into a name and net amount, and truncated cents. Those already-lost details cannot be reconstructed; migration preserves the saved combined entry exactly. New entries remain separate and keep their cents.

Days 29–31 always remain in the repeating template, including shorter months. The app deliberately keeps day-number planning rather than introducing calendar-specific history or rolling bills into another date.

Safari website data is device-local. There is no import/export interface.

## Deploy the files

This working copy is on the `v2-refinement` branch. It was created from `I:\My-Sites\Budget`; that original folder has not been changed.

Copy these runtime files together, preserving the `icons` folder:

```text
index.html
app.css
app.js
budget.js
names.js
colors.js
glass.js
sw.js
manifest.json
icons/icon.svg
icons/icon-192x192.png
icons/icon-512x512.png
icons/apple-touch-icon.png
```

Or run the included installer from this folder, specifying the destination explicitly. It backs up any replaced runtime files, preserves `.git`, and leaves other destination files alone:

```powershell
.\scripts\install-v2.ps1 -Destination 'I:\My-Sites\Budget'
```

The first v2 deployment replaces v1's service worker. If the installed app still shows v1, close every Budget window and reopen it while online. Updates apply after closing all Budget windows and reopening the app. Increment the revision in `sw.js` whenever publishing changed runtime assets.

## Validation

```powershell
npm test
npm run check
```

The tests cover money, repeating order, fading, migration, storage failures, editing, multiple items, Undo, reset, cross-window conflicts and service-worker behavior. Interaction tests use a small DOM fixture; they do not prove browser layout or iOS behavior.

On this restricted Windows workspace Node requires `--preserve-symlinks --preserve-symlinks-main` when running files beneath the OneDrive directory. For example:

```powershell
node --preserve-symlinks --preserve-symlinks-main --test tests/*.test.js
```

Before publishing, review on an iPhone: setup, long names and large amounts, the keyboard and bottom-sheet scrolling, safe areas, Add to Home Screen, background/resume across midnight, reset confirmation and Undo, and reopening offline. The browser preview has been checked in light and dark modes, including the phone-size layout and refractive footer alignment while scrolling. Installation, offline reopening, and rendering/performance on an actual iPhone remain unverified.

`3.html` is the unchanged historical prototype and is not part of v2 or its offline cache.
