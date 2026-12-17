// Run against the local, cache-free preview in fresh browser contexts.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { webkit, chromium } = createRequire(import.meta.url)('playwright');
const { BUDGET_PORT = 4174, CHROME_PATH } = process.env;
const browser = CHROME_PATH
  ? await chromium.launch({ executablePath: CHROME_PATH, args: ['--disable-crash-reporter', '--disable-gpu'] })
  : await webkit.launch();
try {
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: true, isMobile: true,
      colorScheme: width >= 390 ? 'dark' : 'light',
      reducedMotion: width === 375 ? 'reduce' : 'no-preference'
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4500);
    const tap = selector => page.locator(selector).tap();
    const fits = async () => assert.equal(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('dialog[open]')].every(d => d.scrollWidth <= d.clientWidth + 1)), true);
    await page.goto('http://127.0.0.1:' + BUDGET_PORT + '/_preview/');
    await fits();
    await page.fill('#payday-name', 'Pay');
    await page.fill('#payday-amount', '3000');
    await tap('#payday-form .primary');
    const controls = () => Promise.all(['#today-button', '#settings-button'].map(id => page.locator(id).boundingBox()));
    const positions = await controls();
    await page.locator('#day-17').evaluate(el => el.scrollIntoView({block:'center', behavior:'instant'}));
    assert.deepEqual(await controls(), positions);
    await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
    await tap('#day-25 .day-net');
    assert.equal(await page.locator('.entry-amount').evaluate(el => el === document.activeElement), true);
    await page.fill('.entry-amount', '3200');
    await page.reload();
    await tap('#day-25 .day-row');
    assert.equal(await page.inputValue('.entry-amount'), '3200');
    await tap('#editor-form .primary');
    await tap('#day-26 .day-row');
    await page.fill('.entry-name', 'Netf');
    await tap('.name-suggestion:first-child');
    assert.equal(await page.inputValue('.entry-name'), 'Netflix');
    await page.fill('.entry-amount', '3300');
    await fits();
    await tap('#editor-form .primary');
    await page.waitForSelector('#editor-dialog', { state: 'hidden' });
    assert.equal(await page.locator('#day-26.below-zero').count(), 1);
    await page.locator('#day-26').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const rect = await page.locator('#day-26').boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 86, y, { steps: 6 });
    await page.mouse.up();
    await tap('#day-26.revealed .row-actions button:first-child');
    await tap('.move-grid button:nth-child(27)');
    assert.match(await page.innerText('#day-27'), /Netflix/);
    await tap('#undo-button');
    assert.match(await page.innerText('#day-26'), /Netflix/);
    if (CHROME_PATH && width === 390) {
      // Only Chromium exposes touch injection through the DevTools protocol.
      const client = await page.context().newCDPSession(page);
      const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
      });
      const source = await page.locator('#day-26').boundingBox();
      const finger = Math.round(source.y + source.height / 2);
      await touch('touchStart', 150, finger);
      await page.waitForSelector('#day-26.moving');
      await touch('touchMove', 150, finger + 75);
      await page.waitForSelector('#day-27.drop-target');
      await touch('touchEnd');
      assert.match(await page.innerText('#day-27'), /Netflix/);
      await tap('#undo-button');
      await touch('touchStart', 150, finger);
      await touch('touchMove', 150, finger - 56);
      await touch('touchEnd');
      assert.match(await page.innerText('#day-26'), /Netflix/);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      await page.reload();
    }
    await tap('#settings-button');
    await tap('#appearance-button');
    await fits();
    await tap('[aria-label="Violet"]');
    await tap('#appearance-done');
    const startReset = async () => {
      await tap('#settings-button');
      await tap('#reset-button');
      await tap('#confirm-proceed');
      await page.waitForSelector('#payday-dialog[open]');
    };
    await startReset();
    await page.selectOption('#payday-value', '14');
    await page.fill('#payday-amount', '999');
    await tap('#payday-cancel');
    await page.reload();
    assert.match(await page.innerText('#day-26'), /Netflix/);

    await startReset();
    assert.equal(await page.inputValue('#payday-value'), '25');
    assert.equal(await page.inputValue('#payday-amount'), '');
    await page.fill('#payday-name', 'Salary');
    await page.fill('#payday-amount', '2500');
    await page.press('#payday-amount', 'Enter');
    await page.waitForSelector('#payday-dialog', { state: 'hidden' });
    assert.equal(await page.textContent('#day-25 .day-name'), 'Salary');
    await tap('#undo-button');
    assert.match(await page.innerText('#day-26'), /Netflix/);

    await startReset();
    await page.selectOption('#payday-value', '18');
    await page.fill('#payday-name', 'Monthly pay');
    // Simulate the smaller visible area with a decimal keypad until reload.
    await page.evaluate(() => {
      Object.defineProperty(window.visualViewport, 'height', {
        configurable: true, get: () => window.innerHeight - 240
      });
    });
    await page.fill('#payday-amount', '0');
    await page.waitForSelector('#payday-dialog.number-entry');
    await fits();
    await tap('#payday-form .primary');
    await page.waitForSelector('#payday-error');
    const error = await page.locator('#payday-error').boundingBox();
    const paydayActions = await page.locator('#payday-form .confirm-actions').boundingBox();
    assert.ok(error.y + error.height <= paydayActions.y && paydayActions.y + paydayActions.height <= height - 240);
    await page.fill('#payday-amount', '2345,67');
    await tap('#payday-form .primary');
    const checkPayday = async () => {
      await page.waitForSelector('#payday-dialog', { state: 'hidden' });
      assert.equal(await page.textContent('#day-list > :first-child.is-payday .day-date'), '18th');
      assert.equal(await page.textContent('#day-18 .day-name'), 'Monthly pay');
      assert.equal(await page.textContent('#income-total'), '€2,345.67');
      assert.equal(await page.textContent('#outgoings-total'), '€0.00');
      assert.equal(await page.getAttribute('#final-balance', 'aria-label'), '€2,345.67');
      assert.equal(await page.getAttribute('#footer-balance', 'aria-label'), '€2,345.67');
    };
    await checkPayday();
    await page.reload();
    await checkPayday();
    await tap('#settings-button');
    await tap('#restore-button');
    await tap('#confirm-proceed');
    assert.match(await page.innerText('#day-26'), /Netflix/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-hue').trim()), '295');
    await fits();
    // Edit all transactions directly and keep the save action reachable.
    await tap('#day-26 .day-row');
    for (const name of ['Mortgage', 'Home insurance and broadband']) {
      await tap('#another-item');
      await page.fill('.entry-card:last-child .entry-name', name);
      await page.fill('.entry-card:last-child .entry-amount', '25.00');
    }
    await tap('#editor-form .primary');
    await page.waitForSelector('#editor-dialog', { state: 'hidden' });
    const names = page.locator('#day-26 .day-name');
    assert.equal(await names.textContent(), 'Netflix, Mortgage, Home insurance and broadband');
    const clipped = await names.evaluate(el => el.scrollHeight > el.clientHeight + 1);
    const count = page.locator('#day-26 .item-count');
    await count.waitFor({state: clipped ? 'visible' : 'hidden'});
    assert.equal(await count.textContent(), '3 items');
    await tap('#day-26 .day-net');
    assert.equal(await page.locator('.entry-name:visible').count(), 3);
    assert.equal(await page.locator('.entry-amount:visible').count(), 3);
    assert.match(await page.innerText('.entry-card:first-child .type-toggle'), /\u2212 Outgoing\s*\+ Income/);
    await page.fill('.entry-card:last-child .entry-amount', '32.00');
    await page.locator('#editor-dialog').evaluate(dialog =>
      Promise.all(dialog.getAnimations().map(animation => animation.finished)));
    const save = await page.locator('#editor-form .primary').boundingBox();
    assert.ok(save.y >= 0 && save.y + save.height <= height);
    await fits();
    assert.deepEqual(errors, []);
    console.log(width + ' x ' + height + ' passed');
    await page.close();
  }
} finally {
  await browser.close();
}
