# Budget v2.1

One repeating monthly plan, from payday to payday. The full 31-day list stays visible, with OKLCH teal fading towards neutral grey as the planned running balance decreases. There are no separate monthly budgets, accounts, transaction feeds, or history screens.

## Run locally

Node 22 or later, with no dependencies to install:

```powershell
npm start
```

Open the address printed by `npm start` and append `/_preview/` to bypass older offline asset caches. The preview skips service worker registration. Serve the app over HTTP for development and HTTPS for deployment.

On an iPhone, open the deployed app in Safari and choose Add to Home Screen. After the first successful online load, the app works offline. Each origin has its own saved budget.

## Using the app

- Tap a day to edit its items together. For a single payment, tap its signed amount to edit the amount directly.
- Names appear in plan order. A count appears when names exceed two lines. Days with both income and outgoings show the two totals separately.
- The right-hand figure is the running balance. The overview and fixed footer show the surplus or shortfall for the entire plan.
- Hold and drag a day onto another to move all its items. They appear after any items already there. The monthly payday stays fixed.
- Swipe a populated day left for Move, Add or Clear day. Move lets you choose a single item or the whole day. Undo reverses a move or clear.
- Swipe the editor down from the top of its scroll range to keep an unfinished draft locally. Reopen that day to continue. Drafts stay separate from the budget until you tap Save. The keyboard's Done button dismisses the keypad.
- Today jumps to the current date. Settings contains Appearance, Reset and the installed version. Appearance offers five accents and light, dark or system mode. Reduced motion stops the coin and colour animations.
- The accent fades to neutral as the balance falls. Negative balances use a muted red scale.
- Setup, Reset and recovery use the same Payday form. Enter the day and pay amount. The income name defaults to Pay. During Reset you can leave both income fields blank to start with an empty plan.
- Reset replaces the plan and clears unfinished edits only when you save the new payday. Cancel leaves the plan and drafts intact. Reset keeps one local recovery copy. Restore previous plan remains available in Settings after Undo expires. Restore clears unfinished edits. Clearing website data removes local copies.
- Names autocomplete from recurring payments and your saved entries. Amounts are stored in cents.

The euro outline follows the construction diagram in the [ECB's How the euro became our money](https://www.ecb.europa.eu/pub/pdf/other/euro_became_our_moneyen.pdf#page=12). The reverse uses open coastline strokes centred on the euro area.

## Existing iPhone budgets

Deploy to the **same origin** used by the existing installed app to access its saved budget. v1's `budgetAppData` is migrated to `budgetAppDataV2`; both the original key and an exact `budgetAppDataV1Backup` copy are retained. The v1 app will not see later v2 edits if you roll back.

The original app merged multiple same-day items into a name and net amount, and truncated cents. Those already-lost details cannot be reconstructed; migration preserves the saved combined entry exactly. New entries remain separate and keep their cents.

Days 29–31 always remain in the repeating template, including shorter months. The app deliberately keeps day-number planning rather than introducing calendar-specific history or rolling bills into another date.

Safari website data is device-local. There is no import/export interface.

## Deploy the files

Copy these files together, preserving the `icons` and `fonts` folders. DM Sans and Manrope are served locally with their SIL Open Font Licences.

```text
index.html
app.css
app.js
budget.js
coin.js
names.js
fonts/dmsans.woff2
fonts/manrope.woff2
fonts/dmsans-OFL.txt
fonts/manrope-OFL.txt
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

The first v2 deployment replaces v1's service worker. If the installed app still shows v1, close every Budget window and reopen it while online. From v2.1 onward, Budget checks for new versions on resume, reconnect and hourly while visible. Reload waits for open dialogs, the settings menu and the Undo period to finish. Older versions may still require closing all windows once. Increment the revision in `sw.js` whenever publishing changed runtime assets.

## Validation

```powershell
npm test
npm run check
```

The tests cover money, repeating order, fading, migration, storage failures, editing, multiple items, Undo, reset, cross-window conflicts and service-worker behavior. Interaction tests use a small DOM fixture; they do not prove browser layout or iOS behavior.

For the optional browser checks, install Playwright locally, run `npx playwright install webkit`, start the preview and run `node tests/iphone.js` in a second terminal. Set `CHROME_PATH` to a Chromium executable to run that engine instead. These checks use isolated data at four mobile viewport sizes. To regenerate the PNG icons from the SVG, install Sharp locally and run `node scripts/generate-icons.js`. Neither tool ships with the app.

Before publishing, check setup, long names and large amounts, keyboard and sheet scrolling, safe areas, Home Screen installation, resuming after midnight, reset and Undo, and offline reopening on an iPhone.

`3.html` is the unchanged historical prototype and is not part of v2 or its offline cache.
