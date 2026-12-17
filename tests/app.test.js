import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
import * as budget from '../budget.js';
import { mountCoin, euro, flickVelocity, advanceSpin, cruiseAxis } from '../coin.js';
import * as names from '../names.js';
import { Element, createDocument } from './dom-fixture.js';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = (await readFile(new URL('../app.js', import.meta.url), 'utf8')).replace(/^import[^\n]*\n/gm, '');
const original = () => ({version:2,payDay:25,entries:{25:[{id:'salary',name:'Salary',cents:300000}],1:[{id:'bill',name:'Mortgage',cents:-100025}]}});
function app(initial = original(), raw = false, initialLegacy = null, runtime = {}) {
  const values = new Map(initial === null ? [] : [[budget.DATA_KEY, raw ? initial : JSON.stringify(initial)]]);
  if (initialLegacy !== null) values.set(budget.LEGACY_KEY, JSON.stringify(initialLegacy));
  if (runtime.savedAppearance) values.set('budgetAppearance', runtime.savedAppearance);
  const storage = { removeItem: key => values.delete(key), getItem: key => values.get(key) ?? null, setItem: (key,value) => { values.set(key,value); } };
  const document = createDocument(html);
  const window = new Element('window');
  const context = { mountCoin, euro, ...budget, ...names, document, window, localStorage: storage, navigator: {}, crypto: {randomUUID}, Intl, JSON, Date, Blob, URL, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: callback => callback(), matchMedia: () => ({matches:true}), ...runtime };
  vm.runInNewContext(script, context);
  return {document, storage, window, $:id=>document.getElementById(id), saved:()=>JSON.parse(storage.getItem(budget.DATA_KEY))};
}
const submit = node => node.fire('submit');

test('install icon uses the same vector euro as the rotating coin', async () => {
  const icon = await readFile(new URL('../icons/icon.svg', import.meta.url), 'utf8');
  const source = await readFile(new URL('../coin.js', import.meta.url), 'utf8');
  const outline = icon.match(/<path id="euro" d="([^"]+)"/)[1];
  assert.ok(source.includes(outline));
});

test('coin flicks follow swipe speed and direction, with roll from off-centre strikes', () => {
  assert.deepEqual(flickVelocity(5, 5, 10, 0, 0), [0,0,0]);
  const slow = flickVelocity(60,0,150,0,-.5);
  const fast = flickVelocity(60,0,125,0,-.5);
  assert.ok(fast[1] > slow[1] && slow[1] > 0);
  assert.equal(fast[2], -flickVelocity(60,0,125,0,.5)[2]);
  assert.ok(flickVelocity(-80,0,120,0,0)[1] < 0);
  assert.ok(flickVelocity(0,80,120,0,0)[0] < 0);
});

test('coin drag integrates to the same arbitrary angle at 30, 60 and 120 fps', () => {
  const turn = hz => {
    const velocity = flickVelocity(80,0,120,0,0);
    let angle = 0;
    for (let i=0; i<5*hz; i++) angle += advanceSpin(velocity, 1/hz);
    assert.equal(velocity[1], 0);
    return angle;
  };
  const total = turn(60);
  assert.ok(total > 260 && total < 270);
  assert.ok(Math.abs(total - turn(30)) < .01);
  assert.ok(Math.abs(total - turn(120)) < .01);
});

test('Clear day in the row actions clears every item, keeps payday and supports Undo', async () => {
  const plan = original();
  plan.entries[25].push({ id: 'rail', name: 'Train', cents: -10000 });
  const a = app(plan);
  assert.equal(a.$('day-2').querySelector('.row-actions'), null);
  const actions = a.$('day-25').querySelector('.row-actions');
  assert.deepEqual(actions.children.map(button => button.textContent), ['Move', 'Add', 'Clear day']);
  const clear = actions.querySelector('.action-trash');
  assert.equal(clear.attributes['aria-label'], 'Clear day, 25th');
  await clear.click();
  assert.deepEqual(a.saved(), { ...plan, entries: { 1: plan.entries[1] } });
  assert.equal(a.$('day-25').querySelector('.row-actions'), null);
  assert.equal(a.$('day-25').querySelector('.day-row').focused, true);
  assert.equal(a.$('editor-dialog').open, false);
  assert.equal(a.$('undo-button').hidden, false);
  await a.$('undo-button').click();
  assert.deepEqual(a.saved(), plan);
});

test('row Clear day protects unfinished edits and leaves the plan alone on write failure', async () => {
  const a = app();
  await a.$('day-1').querySelector('.day-row').click();
  a.$('entry-fields').querySelector('.entry-name').value = 'New name';
  await swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130);
  await a.$('day-1').querySelector('.action-trash').click();
  assert.match(a.$('toast-message').textContent, /1st/);
  assert.deepEqual(a.saved(), original());
  a.storage.setItem = () => { throw new Error('Storage full'); };
  await a.$('day-25').querySelector('.action-trash').click();
  assert.match(a.$('toast-message').textContent, /Storage full/);
  assert.deepEqual(a.saved(), original());
  await a.$('day-1').querySelector('.day-row').click();
  assert.equal(a.$('entry-fields').querySelector('.entry-name').value, 'New name');
});

test('opening Add and dismissing a blank field leaves row actions available', async () => {
  const a = app();
  await a.$('day-1').querySelector('.action-add').click();
  assert.equal(a.$('entry-fields').children.length, 2);
  await swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130);
  assert.equal(a.storage.getItem('budgetDraftV2:1'), null);
  await a.$('day-1').querySelector('.action-trash').click();
  assert.equal(a.saved().entries[1], undefined);
});

test('moving an item appends to the destination and Undo restores both days', async () => {
  const a = app();
  await a.$('day-1').querySelector('.row-actions').children[0].click();
  await a.$('item-choices').querySelector('.move-grid').children[24].click();
  assert.equal(a.saved().entries[1], undefined);
  assert.deepEqual(a.saved().entries[25], [...original().entries[25], ...original().entries[1]]);
  await a.$('undo-button').click();
  assert.deepEqual(a.saved(), original());
});

test('Move merges whole days by default, keeps item order and allows a single item instead', async () => {
  const plan = original();
  plan.entries[1].push({ id: 'rail', name: 'Train', cents: -10000 });
  plan.entries[25].push({ id: 'rent', name: 'Rent', cents: -80000 });
  const a = app(plan);
  const openMove = () => a.$('day-1').querySelector('.action-arrow').click();
  const toPayday = () => a.$('item-choices').querySelector('.move-grid').children[24].click();
  await openMove();
  assert.equal(a.$('move-items').value, '');
  assert.equal(a.$('move-items').children[0].textContent, 'All items (2)');
  await toPayday();
  assert.equal(a.$('item-dialog').open, false);
  assert.deepEqual(a.saved(), { ...plan, entries: { 25: [...plan.entries[25], ...plan.entries[1]] } });
  await a.$('undo-button').click();
  assert.deepEqual(a.saved(), plan);
  await openMove();
  a.$('move-items').value = 'rail';
  await toPayday();
  assert.deepEqual(a.saved().entries[1], [plan.entries[1][0]]);
  assert.deepEqual(a.saved().entries[25], [...plan.entries[25], plan.entries[1][1]]);
});

test('a destination draft survives relaunch and includes incoming items without saving draft edits', async () => {
  const first = app();
  await first.$('day-1').querySelector('button').click();
  first.$('entry-fields').querySelector('.entry-name').value = 'New name';
  await first.$('entry-fields').fire('input');
  const a = app(original(), false, null, {localStorage:first.storage});
  await a.$('day-25').querySelector('.row-actions').children[0].click();
  await a.$('item-choices').querySelector('.move-grid').children[0].click();
  assert.deepEqual(first.saved().entries[1], [...original().entries[1], ...original().entries[25]]);
  const reopened = app(first.saved(), false, null, {localStorage:first.storage});
  await reopened.$('day-1').querySelector('button').click();
  assert.deepEqual(reopened.$('entry-fields').querySelectorAll('.entry-name').map(field => field.value), ['New name', 'Salary']);
  await submit(reopened.$('editor-form'));
  assert.equal(first.saved().entries[1][0].name, 'New name');
  assert.deepEqual(first.saved().entries[1][1], original().entries[25][0]);
  assert.equal(first.storage.getItem('budgetDraftV2:1'), null);
});

test('unfinished source edits stay on their day and an undone merge restores the destination draft', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  a.$('entry-fields').querySelector('.entry-name').value = 'Unsaved name';
  const dismiss = () => swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130);
  await dismiss();
  const move = async (from, to) => {
    await a.$('day-' + from).querySelector('.action-arrow').click();
    await a.$('item-choices').querySelector('.move-grid').children[to - 1].click();
  };
  await move(1, 25);
  assert.deepEqual(a.saved(), original());
  await move(25, 1);
  assert.equal(a.saved().entries[1].length, 2);
  await a.$('day-1').querySelector('.day-row').click();
  await dismiss();
  await a.$('undo-button').click();
  assert.deepEqual(a.saved(), original());
  await a.$('day-1').querySelector('.day-row').click();
  assert.deepEqual(a.$('entry-fields').querySelectorAll('.entry-name').map(field => field.value), ['Unsaved name']);
});

test('Undo protects edits started after a merge', async () => {
  const a = app();
  await a.$('day-1').querySelector('.action-arrow').click();
  await a.$('item-choices').querySelector('.move-grid').children[24].click();
  await a.$('day-25').querySelector('.day-row').click();
  a.$('entry-fields').querySelector('.entry-name').value = 'New name';
  await swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130);
  await a.$('undo-button').click();
  assert.match(a.$('toast-message').textContent, /25th/);
  assert.equal(a.saved().entries[25].length, 2);
  await a.$('day-25').querySelector('.day-row').click();
  assert.equal(a.$('entry-fields').querySelector('.entry-name').value, 'New name');
});

test('a reset backup survives reopening after Undo expires', async () => {
  const first = app();
  await first.$('reset-button').click();
  await submit(first.$('confirm-form'));
  first.$('payday-amount').value = '1200';
  await submit(first.$('payday-form'));
  const a = app(first.saved(), false, null, {localStorage:first.storage});
  await a.$('settings-button').click();
  assert.equal(a.$('restore-button').hidden, false);
  await a.$('restore-button').click();
  await submit(a.$('confirm-form'));
  assert.deepEqual(first.saved(), original());
});

test('existing plan opens directly, with all days and decimal amounts', () => {
  const a = app();
  assert.equal(a.$('payday-dialog').open, false);
  assert.equal(a.$('day-list').children.length, 31);
  assert.match(a.$('final-balance').textContent, /1,999\.75/);
  assert.match(a.$('day-1').textContent, /1,000\.25/);
  assert.equal(a.$('day-25').querySelector('button').style.getPropertyValue('--balance-strength'), '1');
  assert.equal(Number(a.$('day-1').querySelector('button').style.getPropertyValue('--balance-strength')), 199975 / 300000);
});
test('first use creates a persistent plan from setup', async () => {
  const a = app(null);
  assert.equal(a.$('payday-dialog').open, true);
  assert.equal(a.$('payday-cancel').hidden, true);
  assert.equal(a.$('payday-value').value, '25');
  assert.equal(a.$('payday-amount').required, true);
  a.$('payday-name').value = 'My income';
  a.$('payday-amount').value = '1234.56';
  a.$('payday-value').value = 27;
  await submit(a.$('payday-form'));
  assert.equal(a.$('payday-dialog').open, false);
  assert.equal(a.saved().entries[27][0].name, 'My income');
  assert.equal(a.saved().entries[27][0].cents, 123456);
  assert.equal(a.storage.getItem(budget.RECOVERY_KEY), null);
});
test('recovery uses the same payday form and backs up unreadable data only on save', async () => {
  const a = app('{bad data', true);
  await a.$('recovery-reset').click();
  await submit(a.$('confirm-form'));
  assert.equal(a.$('payday-dialog').open, true);
  assert.equal(a.storage.getItem(budget.DATA_KEY), '{bad data');
  a.$('payday-value').value = '31';
  a.$('payday-amount').value = '950.01';
  await submit(a.$('payday-form'));
  assert.equal(a.$('recovery-dialog').open, false);
  assert.equal(a.saved().payDay, 31);
  assert.equal(a.saved().entries[31][0].cents, 95001);
  assert.equal(JSON.parse(a.storage.getItem(budget.RECOVERY_KEY)).current, '{bad data');
});
test('editing pre-fills the correct sign and cents and saves separate items', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const card = a.$('entry-fields').children[0];
  assert.equal(card.querySelector('.entry-amount').value, '1000.25');
  assert.equal(card.querySelector('input:checked').value, 'outgoing');
  card.querySelector('.entry-amount').value = '999.99';
  await a.$('another-item').click();
  const second = a.$('entry-fields').children[1];
  second.querySelector('.entry-name').value = 'Second bill';
  second.querySelector('.entry-amount').value = '25,50';
  await submit(a.$('editor-form'));
  assert.equal(a.$('editor-dialog').open, false);
  assert.equal(a.saved().entries[1].length, 2);
  assert.equal(a.saved().entries[1][0].cents, -99999);
  assert.equal(a.saved().entries[1][1].cents, -2550);
});
test('adding an item inside a day keeps its prior entries', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  await a.$('another-item').click();
  const card = a.$('entry-fields').children[1];
  card.querySelector('.entry-name').value = 'Insurance';
  card.querySelector('.entry-amount').value = '50.10';
  await submit(a.$('editor-form'));
  assert.equal(a.saved().entries[1].length, 2);
  assert.equal(a.saved().entries[1][0].name, 'Mortgage');
});
test('name suggestions update while typing and selecting one does not save the form', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const input = a.$('entry-fields').querySelector('.entry-name');
  const popup = input.parentElement.querySelector('.name-suggestions');
  input.value = 'netlfix';
  await input.fire('input');
  assert.equal(input.attributes.role, 'combobox');
  assert.equal(input.attributes['aria-expanded'], 'true');
  assert.equal(popup.hidden, false);
  assert.equal(popup.children[0].textContent, 'Netflix');
  await popup.children[0].click();
  assert.equal(input.value, 'Netflix');
  assert.equal(popup.hidden, true);
  assert.equal(a.$('editor-dialog').open, true);
  assert.deepEqual(a.saved(), original());
});
test('a touch selects a suggestion before any synthetic click, in setup and in the editor', async () => {
  for (const setup of [true, false]) {
    const a = app(setup ? null : original());
    if (!setup) await a.$('day-1').querySelector('button').click();
    const input = setup ? a.$('payday-name') : a.$('entry-fields').querySelector('.entry-name');
    input.value = setup ? 'Sal' : 'Net';
    await input.fire('input');
    const popup = input.parentElement.querySelector('.name-suggestions');
    const target = popup.children[0].querySelector('mark');
    const start = { identifier: 1, clientX: 100, clientY: 100 };
    const end = { ...start, clientY: 106 };
    let prevented = false;
    await popup.fire('touchstart', { target, touches: [start] });
    await popup.fire('touchmove', { target, touches: [end] });
    await popup.fire('touchend', {
      target, touches: [], changedTouches: [end], cancelable: true,
      preventDefault: () => { prevented = true; }
    });
    assert.equal(prevented, true);
    assert.equal(input.value, setup ? 'Salary' : 'Netflix');
    assert.equal(popup.hidden, true);
    assert.equal(a.$(setup ? 'payday-dialog' : 'editor-dialog').open, true);
    assert.deepEqual(a.saved(), setup ? null : original());
  }
});

test('scrolling or cancelling a touch over suggestions does not choose one', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const input = a.$('entry-fields').querySelector('.entry-name');
  input.value = 'Net';
  await input.fire('input');
  const popup = input.parentElement.querySelector('.name-suggestions');
  const target = popup.children[0];
  const start = { identifier: 1, clientX: 100, clientY: 100 };
  for (const cancelWith of ['touchmove', 'scroll', 'touchcancel']) {
    let prevented = false;
    const preventDefault = () => { prevented = true; };
    await popup.fire('touchstart', { target, touches: [start], preventDefault });
    await popup.fire(cancelWith, { target, touches: [{ ...start, clientY: 145 }], preventDefault });
    await popup.fire('touchend', { target, touches: [], changedTouches: [start], cancelable: true, preventDefault });
    assert.equal(prevented, false);
    assert.equal(input.value, 'Net');
    assert.equal(popup.hidden, false);
  }
});
test('keyboard selection supports arrows, Enter, and Escape without submitting or closing the sheet', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const input = a.$('entry-fields').querySelector('.entry-name');
  const popup = input.parentElement.querySelector('.name-suggestions');
  input.value = 'pay';
  await input.fire('input');
  await input.fire('keydown', {key:'ArrowDown'});
  assert.equal(input.attributes['aria-activedescendant'], popup.children[0].id);
  let prevented = false;
  await input.fire('keydown', {key:'Enter', preventDefault:()=>{prevented=true;}});
  assert.equal(prevented, true);
  assert.equal(input.value, 'Pay');
  assert.equal(popup.hidden, true);
  input.value = 'net';
  await input.fire('input');
  await input.fire('keydown', {key:'Escape'});
  assert.equal(popup.hidden, true);
  assert.equal(input.value, 'net');
  assert.equal(a.$('editor-dialog').open, true);
  assert.deepEqual(a.saved(), original());
});
test('unmatched custom names remain editable and save normally', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const input = a.$('entry-fields').querySelector('.entry-name');
  input.value = 'Window cleaning';
  await input.fire('input');
  assert.equal(input.parentElement.querySelector('.name-suggestions').hidden, true);
  await submit(a.$('editor-form'));
  assert.equal(a.saved().entries[1][0].name, 'Window cleaning');
  await a.$('day-16').querySelector('button').click();
  const next = a.$('entry-fields').querySelector('.entry-name');
  next.value = 'clean';
  await next.fire('input');
  assert.equal(next.parentElement.querySelector('.name-suggestions').children[0].textContent, 'Window cleaning');
});
test('setup suggests income names and each additional item gets its own autocomplete', async () => {
  const a = app(null);
  a.$('payday-name').value = 'pa';
  await a.$('payday-name').fire('input');
  assert.equal(a.$('payday-name').parentElement.querySelector('.name-suggestions').children[0].textContent, 'Pay');
  a.$('payday-name').value = 'medical';
  await a.$('payday-name').fire('input');
  assert.equal(a.$('payday-name').parentElement.querySelector('.name-suggestions').hidden, true);
  const b = app();
  await b.$('day-1').querySelector('button').click();
  await b.$('another-item').click();
  const input = b.$('entry-fields').children[1].querySelector('.entry-name');
  input.value = 'medical';
  await input.fire('input');
  await input.parentElement.querySelector('.name-suggestions').children[0].click();
  assert.equal(input.value, 'Medical');
  assert.equal(b.$('entry-fields').children[0].querySelector('.entry-name').value, 'Mortgage');
});
test('a failed save leaves the editor and draft intact', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  a.$('entry-fields').children[0].querySelector('.entry-amount').value = '100.00';
  a.storage.setItem = () => { throw new Error('Storage full'); };
  await submit(a.$('editor-form'));
  assert.equal(a.$('editor-dialog').open, true);
  assert.match(a.$('editor-error').textContent, /Storage full/);
  assert.equal(a.saved().entries[1][0].cents, -100025);
});
test('incomplete additional items prevent partial writes', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  await a.$('another-item').click();
  a.$('entry-fields').children[1].querySelector('.entry-name').value = 'Missing amount';
  await submit(a.$('editor-form'));
  assert.equal(a.$('editor-dialog').open, true);
  assert.match(a.$('editor-error').textContent, /Enter an amount/);
  assert.deepEqual(a.saved(), original());
});
test('closing a dirty editor asks before discarding and keeps the saved plan unchanged', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  a.$('entry-fields').children[0].querySelector('.entry-name').value = 'Unsaved name';
  await a.$('editor-close').click();
  assert.equal(a.$('editor-dialog').open, true);
  assert.equal(a.$('discard-prompt').hidden, false);
  await a.$('discard-changes').click();
  assert.equal(a.$('editor-dialog').open, false);
  assert.deepEqual(a.saved(), original());
});
async function swipe(surface, distance, duration = 300, extra = {}) {
  const receiver = surface.closest('dialog') || surface;
  const pointer = { target: surface, pointerId: 1, button: 0, isPrimary: true, clientX: 100, clientY: 100, timeStamp: 0, ...extra };
  await receiver.fire('pointerdown', pointer);
  await receiver.fire('pointermove', { ...pointer, clientY: 100 + distance, timeStamp: duration });
  await receiver.fire('pointerup', { ...pointer, clientY: 100 + distance, timeStamp: duration + 10 });
}
test('a downward drag dismisses a clean editor without changing its saved plan', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  await swipe(a.$('editor-dialog').querySelector('.sheet-handle'), 130);
  assert.equal(a.$('editor-dialog').open, false);
  assert.deepEqual(a.saved(), original());
});
test('a short drag snaps back; a deliberate quick flick dismisses', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const handle = a.$('editor-dialog').querySelector('.sheet-handle');
  await swipe(handle, 45, 300);
  assert.equal(a.$('editor-dialog').open, true);
  await swipe(handle, 50, 50);
  assert.equal(a.$('editor-dialog').open, false);
});
test('swiping away an incomplete edit keeps the draft and validates only on Save', async () => {
  const a = app();
  const openDay = () => a.$('day-1').querySelector('button').click();
  await openDay();
  a.$('entry-fields').querySelector('.entry-name').value = 'Unsaved name';
  a.$('entry-fields').querySelector('.entry-amount').value = '';
  await swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130);
  assert.equal(a.$('editor-dialog').open, false);
  assert.equal(a.$('discard-prompt').hidden, true);
  assert.deepEqual(a.saved(), original());
  await openDay();
  assert.equal(a.$('entry-fields').querySelector('.entry-name').value, 'Unsaved name');
  assert.equal(a.$('entry-fields').querySelector('.entry-amount').value, '');
  await submit(a.$('editor-form'));
  assert.equal(a.$('editor-dialog').open, true);
  assert.match(a.$('editor-error').textContent, /Enter an amount/);
  await a.$('editor-close').click();
  await a.$('discard-changes').click();
  await openDay();
  assert.equal(a.$('entry-fields').querySelector('.entry-name').value, 'Mortgage');
});
test('upward drags and cancelled gestures leave the editor open', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  const handle = a.$('editor-dialog').querySelector('.sheet-handle');
  await swipe(handle, -130);
  assert.equal(a.$('editor-dialog').open, true);
  const sheet = a.$('editor-dialog');
  await sheet.fire('pointerdown', {target:handle,pointerId:1,button:0,clientX:100,clientY:100,timeStamp:0});
  await sheet.fire('pointermove', {target:handle,pointerId:1,clientX:100,clientY:250,timeStamp:300});
  await sheet.fire('pointercancel');
  await sheet.fire('pointerup', {target:handle,pointerId:1,clientX:100,clientY:250,timeStamp:310});
  assert.equal(a.$('editor-dialog').open, true);
});
test('a gesture starting on the close button is not treated as a sheet drag', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  await swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130, 300, {target:a.$('editor-close')});
  assert.equal(a.$('editor-dialog').open, true);
});
test('clear day and Undo restore the exact previous plan', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  await a.$('clear-day').click();
  assert.equal(a.saved().entries[1], undefined);
  await a.$('undo-button').click();
  assert.deepEqual(a.saved(), original());
});
test('unreadable saved data opens recovery and is left untouched', () => {
  const a = app('{bad data', true);
  assert.equal(a.$('recovery-dialog').open, true);
  assert.equal(a.storage.getItem(budget.DATA_KEY), '{bad data');
});
test('cross-window updates preserve drafts and prevent stale edits from overwriting data', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  a.$('entry-fields').children[0].querySelector('.entry-name').value = 'Unsaved draft';
  const external = original();
  external.entries[1][0].cents = -50000;
  a.storage.setItem(budget.DATA_KEY, JSON.stringify(external));
  await a.window.fire('storage', {key:budget.DATA_KEY});
  assert.equal(a.$('editor-dialog').open, true);
  assert.equal(a.$('entry-fields').children[0].querySelector('.entry-name').value, 'Unsaved draft');
  await submit(a.$('editor-form'));
  assert.match(a.$('editor-error').textContent, /another Budget window/);
  assert.deepEqual(a.saved(), external);
});
test('existing v1 users migrate directly into the new view without setup', () => {
  const legacy = {payDay:25,entries:{25:{name:'Salary',type:'+',amount:3000},1:{name:'Mortgage',type:'',amount:-1000}}};
  const a = app(null, false, legacy);
  assert.equal(a.$('payday-dialog').open, false);
  assert.equal(a.saved().entries[1][0].cents, -100000);
  assert.deepEqual(JSON.parse(a.storage.getItem(budget.LEGACY_KEY)), legacy);
});
test('negative balances remain signed in both the list and overview', () => {
  const plan = original();
  plan.entries[1][0].cents = -400000;
  const a = app(plan);
  assert.match(a.$('final-balance').textContent, /-.*1,000\.00/);
  assert.match(a.$('day-1').querySelector('.day-balance').textContent, /-.*1,000\.00/);
  assert.equal(a.$('final-balance').classList.contains('negative'), true);
});
test('cancelling payday after confirming reset leaves the original budget and drafts intact', async () => {
  const a = app();
  await a.$('day-1').querySelector('.day-row').click();
  a.$('entry-fields').querySelector('.entry-name').value = 'Unfinished';
  await a.$('entry-fields').fire('input');
  await swipe(a.$('editor-dialog').querySelector('.sheet-header'), 130);
  await a.$('reset-button').click();
  assert.deepEqual(a.saved(), original());
  await submit(a.$('confirm-form'));
  assert.deepEqual(a.saved(), original());
  assert.equal(a.$('confirm-dialog').open, false);
  assert.equal(a.$('payday-dialog').open, true);
  assert.equal(a.$('payday-value').value, '25');
  assert.equal(a.$('payday-cancel').hidden, false);
  a.$('payday-name').value = 'New salary';
  a.$('payday-amount').value = '100';
  await a.$('payday-cancel').click();
  assert.deepEqual(a.saved(), original());
  assert.equal(a.storage.getItem(budget.RECOVERY_KEY), null);
  assert.match(a.storage.getItem('budgetDraftV2:1'), /Unfinished/);
  await a.$('reset-button').click();
  await submit(a.$('confirm-form'));
  assert.equal(a.$('payday-name').value, '');
  assert.equal(a.$('payday-amount').value, '');
  await submit(a.$('payday-form'));
  assert.deepEqual(a.saved().entries, {});
  assert.equal(a.storage.getItem('budgetDraftV2:1'), null);
});
test('saved item names and IDs cannot inject markup into the editor', async () => {
  const plan = original();
  plan.entries[1][0].id = '\"><img src=x onerror=alert(1)>';
  plan.entries[1][0].name = '<script>alert(1)</script>';
  const a = app(plan);
  await a.$('day-1').querySelector('button').click();
  assert.equal(a.$('entry-fields').querySelector('img'), null);
  assert.equal(a.$('entry-fields').querySelector('.entry-name').value, '<script>alert(1)</script>');
});

test('local previews skip offline caching so new features load directly', () => {
  const registrations = [];
  app(original(), false, null, {navigator:{serviceWorker:{register:async url => registrations.push(url)}},location:{hostname:'127.0.0.1'}});
  assert.deepEqual(registrations, []);
});
test('deployed installs still register the offline service worker', () => {
  const registrations = [];
  app(original(), false, null, {navigator:{serviceWorker:{register:async url => registrations.push(url)}},location:{hostname:'budget.example'}});
  assert.deepEqual(registrations, ['./sw.js']);
});

test('an installed update waits for the editor and an active Undo before reloading', async () => {
  const events = {};
  const timers = [];
  let reloads = 0;
  let activations = 0;
  const reg = { addEventListener() {}, update: async () => {} };
  const worker = { controller: {}, register: async () => reg,
    addEventListener: (name, fn) => { events[name] = fn; } };
  const window = new Element('window');
  window.setInterval = () => {};
  const a = app(original(), false, null, {
    navigator: { serviceWorker: worker }, window,
    location: { hostname: 'example.test', reload: () => reloads++ },
    MutationObserver: class { observe() {} },
    setTimeout: fn => timers.push(fn)
  });
  await new Promise(resolve => setImmediate(resolve));
  await a.$('day-1').querySelector('button').click();
  reg.waiting = { postMessage: message => { if (message === 'ACTIVATE') activations++; } };
  await window.fire('online');
  assert.equal(activations, 0);
  await a.$('editor-close').click();
  assert.equal(activations, 1);
  await a.$('day-1').querySelector('button').click();
  await a.$('clear-day').click();
  events.controllerchange();
  assert.equal(reloads, 0);
  timers.at(-1)();
  await window.fire('online');
  assert.equal(reloads, 1);
});

test('the footer settings menu opens and dismisses, and Today is a separate button', async () => {
  const a = app();
  const cog = a.$('settings-button');
  const menu = a.$('settings-menu');
  const todayButton = a.$('today-button');
  const footerButtons = a.$('footer-tools').children.filter(child => child.tagName === 'button');
  assert.deepEqual(footerButtons.map(button => button.id), ['today-button', 'settings-button']);
  assert.equal(menu.querySelector('#today-button'), null);
  assert.equal(menu.hidden, true);
  await cog.click();
  assert.equal(menu.hidden, false);
  assert.equal(cog.attributes['aria-expanded'], 'true');
  await a.document.fire('keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(cog.focused, true);
  await cog.click();
  await a.document.fire('click', { target: a.$('main') });
  assert.equal(menu.hidden, true);
  await cog.click();
  const today = a.$(`day-${new Date().getDate()}`);
  let scrolled = false;
  today.scrollIntoView = () => { scrolled = true; };
  await todayButton.click();
  assert.equal(menu.hidden, true);
  assert.equal(cog.attributes['aria-expanded'], 'false');
  assert.equal(scrolled, true);
  assert.equal(today.querySelector('button').focused, true);
});

test('appearance choices apply immediately, persist and leave the plan unchanged', async () => {
  const a = app();
  await a.$('settings-button').click();
  await a.$('appearance-button').click();
  assert.equal(a.$('settings-menu').hidden, true);
  assert.equal(a.$('appearance-dialog').open, true);
  await a.$('appearance-dark').click();
  assert.equal(a.document.documentElement.dataset.theme, 'dark');
  assert.equal(a.storage.getItem('budgetAppearance'), 'dark');
  assert.equal(a.$('appearance-dialog').open, false);
  assert.deepEqual(a.saved(), original());
  await a.$('appearance-button').click();
  await a.$('appearance-light').click();
  assert.equal(a.document.documentElement.dataset.theme, 'light');
  const reloaded = app(original(), false, null, {savedAppearance:'light'});
  assert.equal(reloaded.document.documentElement.dataset.theme, 'light');
});
test('System follows device changes while an explicit appearance remains fixed', async () => {
  let changed;
  const system = {matches:false,addEventListener:(name, callback)=>{changed=callback;}};
  const a = app(original(), false, null, {matchMedia:()=>system});
  assert.equal(a.document.documentElement.dataset.theme, 'light');
  system.matches = true;
  changed();
  assert.equal(a.document.documentElement.dataset.theme, 'dark');
  await a.$('appearance-light').click();
  changed();
  assert.equal(a.document.documentElement.dataset.theme, 'light');
  await a.$('appearance-system').click();
  assert.equal(a.document.documentElement.dataset.theme, 'dark');
  assert.equal(a.storage.getItem('budgetAppearance'), 'system');
});
test('the editor carries its day balance and previews draft amounts without saving', async () => {
  const a = app();
  await a.$('day-1').querySelector('button').click();
  assert.match(a.$('editor-context').textContent, /3,000.00.*1,999.75/);
  a.$('entry-fields').querySelector('.entry-amount').value = '500';
  await a.$('entry-fields').fire('input');
  assert.match(a.$('editor-context').textContent, /3,000.00.*2,500.00/);
  assert.deepEqual(a.saved(), original());
});

async function touchSwipe(surface, distance, { across = 0, cancel = false, cancelable = true } = {}) {
  const sheet = surface.closest('dialog');
  const point = { identifier: 1, clientX: 100, clientY: 100 };
  let prevented = false;
  const event = {target:surface, cancelable, preventDefault:()=>{prevented=true;}};
  await sheet.fire('touchstart', {...event,touches:[point],timeStamp:0});
  const moved = {...point,clientX:100+across,clientY:100+distance};
  await sheet.fire('touchmove', {...event,touches:[moved],timeStamp:300});
  if (cancel) await sheet.fire('touchcancel');
  await sheet.fire('touchend', {...event,touches:[],changedTouches:[moved],timeStamp:310});
  return prevented;
}
test('pulls from the middle and bottom of the sheet dismiss without changing the plan',async()=>{
  for(const area of ['entry-fields','editor-form']) {
    const a=app();
    await a.$('day-1').querySelector('button').click();
    assert.equal(await touchSwipe(a.$(area),130),true);
    assert.equal(a.$('editor-dialog').open,false);
    assert.deepEqual(a.saved(),original());
  }
});
test('touch swipes may start over text fields or action buttons while ordinary taps stay native',async()=>{
  for(const target of ['field','save','toggle']) {
    const a=app();
    await a.$('day-1').querySelector('button').click();
    const surface=target==='field'?a.$('entry-fields').querySelector('.entry-name'):target==='save'?a.$('editor-form').querySelector('button[type="submit"]'):a.$('entry-fields').querySelector('.type-toggle');
    assert.equal(await touchSwipe(surface,0),false);
    assert.equal(a.$('editor-dialog').open,true);
    await touchSwipe(surface,130);
    assert.equal(a.$('editor-dialog').open,false);
    assert.deepEqual(a.saved(),original());
  }
});
test('scrolling a long sheet takes priority, and a fresh pull at its top dismisses',async()=>{
  const a=app();
  await a.$('day-1').querySelector('button').click();
  const sheet=a.$('editor-dialog');
  sheet.scrollTop=80;
  assert.equal(await touchSwipe(a.$('entry-fields'),130),false);
  assert.equal(sheet.open,true);
  sheet.scrollTop=0;
  await touchSwipe(a.$('entry-fields'),130);
  assert.equal(sheet.open,false);
});
test('scrollable autocomplete, upward and horizontal swipes, pinches, and cancelled touches do not dismiss',async()=>{
  const a=app();
  await a.$('day-1').querySelector('button').click();
  const sheet=a.$('editor-dialog'),field=a.$('entry-fields');
  const popup=field.querySelector('.name-suggestions');
  popup.scrollHeight=400; popup.clientHeight=100; popup.scrollTop=50;
  assert.equal(await touchSwipe(popup,130),false);
  assert.equal(await touchSwipe(field,-130),false);
  assert.equal(await touchSwipe(field,20,{across:150}),false);
  await touchSwipe(field,130,{cancel:true});
  assert.equal(sheet.open,true);
  await sheet.fire('touchstart',{target:field,touches:[{identifier:1,clientX:100,clientY:100}],timeStamp:0});
  await sheet.fire('touchmove',{target:field,touches:[{identifier:1,clientX:100,clientY:250},{identifier:2,clientX:150,clientY:250}],timeStamp:300});
  await sheet.fire('touchend',{target:field,touches:[],changedTouches:[{identifier:1}],timeStamp:310});
  assert.equal(sheet.open,true);
  assert.equal(sheet.style.getPropertyValue('--sheet-drag-y'),'0px');
});
test('swiping over a completed field keeps the draft on that day until Save',async()=>{
  const a=app();
  const openDraftDay=()=>a.$('day-16').querySelector('button').click();
  await openDraftDay();
  const field=a.$('entry-fields').querySelector('.entry-name');
  field.value='Draft';
  a.$('entry-fields').querySelector('.entry-amount').value='12.34';
  await touchSwipe(field,130);
  assert.equal(a.$('editor-dialog').open,false);
  assert.deepEqual(a.saved(),original());
  await openDraftDay();
  assert.equal(a.$('entry-fields').querySelector('.entry-amount').value,'12.34');
  await submit(a.$('editor-form'));
  assert.equal(a.saved().entries[16][0].name,'Draft');
  assert.equal(a.saved().entries[16][0].cents,-1234);
  await a.$('day-17').querySelector('button').click();
  assert.equal(a.$('entry-fields').querySelector('.entry-name').value,'');
});
test('a swipe suppresses its accidental click while the next deliberate tap is allowed',async()=>{
  const a=app();
  await a.$('day-1').querySelector('button').click();
  const sheet=a.$('editor-dialog'),field=a.$('entry-fields').querySelector('.entry-name');
  field.value='Draft';
  await touchSwipe(field,130);
  let blocked=false;
  await sheet.fire('click',{target:field,detail:1,timeStamp:320,preventDefault:()=>{blocked=true;},stopImmediatePropagation:()=>{}});
  assert.equal(blocked,true);
  blocked=false;
  await a.$('day-1').querySelector('button').click();
  await touchSwipe(a.$('editor-close'),0);
  await sheet.fire('click',{target:a.$('editor-close'),detail:1,timeStamp:330,preventDefault:()=>{blocked=true;},stopImmediatePropagation:()=>{}});
  assert.equal(blocked,false);
});

test('a small finger movement on a suggestion does not become a sheet drag or swallow its selection',async()=>{
  const a=app();
  await a.$('day-1').querySelector('button').click();
  const sheet=a.$('editor-dialog'),input=a.$('entry-fields').querySelector('.entry-name');
  input.value='Net'; await input.fire('input');
  const popup=a.$('entry-fields').querySelector('.name-suggestions'),option=popup.children[0];
  assert.equal(option.textContent,'Netflix');
  assert.equal(await touchSwipe(option,10),false);
  assert.equal(popup.hidden,false);
  assert.equal(sheet.classList.contains('is-dragging'),false);
  let swallowed=false;
  await sheet.fire('click',{target:option,detail:1,timeStamp:320,preventDefault:()=>{swallowed=true;},stopImmediatePropagation:()=>{}});
  assert.equal(swallowed,false);
  await option.click();
  assert.equal(input.value,'Netflix');
  assert.equal(popup.hidden,true);
  assert.equal(sheet.open,true);
  assert.deepEqual(a.saved(),original());
});
test('the suggestion list owns downward gestures even when scrolled to its top',async()=>{
  const a=app();
  await a.$('day-1').querySelector('button').click();
  const input=a.$('entry-fields').querySelector('.entry-name');
  input.value='a'; await input.fire('input');
  const popup=a.$('entry-fields').querySelector('.name-suggestions');
  popup.scrollTop=0; popup.scrollHeight=300; popup.clientHeight=100;
  assert.equal(await touchSwipe(popup.children[0],130),false);
  assert.equal(a.$('editor-dialog').open,true);
  assert.equal(a.$('discard-prompt').hidden,true);
  assert.equal(popup.hidden,false);
  assert.equal(input.value,'a');
  await swipe(popup.children[0],20);
  assert.equal(popup.hidden,false);
  assert.equal(a.$('editor-dialog').classList.contains('is-dragging'),false);
});

test('cancelling reset leaves the plan intact and does not ask for payday',async()=>{
  const a=app();
  await a.$('settings-button').click();
  await a.$('reset-button').click();
  assert.equal(a.$('settings-menu').hidden,true);
  await a.$('confirm-cancel').click();
  assert.equal(a.$('confirm-dialog').open,false);
  assert.equal(a.$('payday-dialog').open,false);
  assert.deepEqual(a.saved(),original());
});
test('the payday prompt after reset saves the chosen day on the empty plan',async()=>{
  const a=app();
  await a.$('reset-button').click();
  await submit(a.$('confirm-form'));
  a.$('payday-value').value=15;
  await submit(a.$('payday-form'));
  assert.equal(a.$('payday-dialog').open,false);
  assert.equal(a.saved().payDay,15);
  assert.deepEqual(a.saved().entries,{});
  assert.equal(a.$('day-list').children[0].id,'day-15');
});

test('payday saves optional positive income on the chosen day and Undo restores the original plan', async () => {
  for (const day of [15, 25]) {
    const a = app();
    await a.$('reset-button').click();
    await submit(a.$('confirm-form'));
    a.$('payday-value').value = day;
    a.$('payday-amount').value = '0';
    await submit(a.$('payday-form'));
    assert.equal(a.$('payday-dialog').open, true);
    assert.match(a.$('payday-error').textContent, /greater than zero/);
    assert.deepEqual(a.saved(), original());
    assert.equal(a.storage.getItem(budget.RECOVERY_KEY), null);

    a.$('payday-amount').value = '1234,56';
    await submit(a.$('payday-form'));
    assert.equal(a.$('payday-dialog').open, false);
    assert.equal(a.saved().payDay, day);
    assert.equal(a.saved().entries[day][0].name, 'Pay');
    assert.equal(a.saved().entries[day][0].cents, 123456);
    assert.equal(a.$('day-list').children[0].id, 'day-' + day);
    assert.equal(a.$('income-total').textContent, '€1,234.56');
    assert.equal(a.$('footer-balance').textContent, '€1,234.56');
    await a.$('undo-button').click();
    assert.deepEqual(a.saved(), original());
  }
});

test('a failed reset can be retried without losing the plan, name or amount', async () => {
  const a = app();
  await a.$('reset-button').click();
  await submit(a.$('confirm-form'));
  a.$('payday-value').value = 7;
  a.$('payday-name').value = '  Wages  ';
  await submit(a.$('payday-form'));
  assert.match(a.$('payday-error').textContent, /amount/);
  assert.deepEqual(a.saved(), original());
  a.$('payday-amount').value = '789,05';
  const setItem = a.storage.setItem;
  a.storage.setItem = (key, value) => {
    if (key === budget.DATA_KEY) throw new Error('Storage full');
    setItem(key, value);
  };
  await submit(a.$('payday-form'));
  assert.equal(a.$('payday-dialog').open, true);
  assert.match(a.$('payday-error').textContent, /Storage full/);
  assert.deepEqual(a.saved(), original());
  a.storage.setItem = setItem;
  await submit(a.$('payday-form'));
  const reopened = app(a.saved());
  assert.deepEqual(Object.keys(reopened.saved().entries), ['7']);
  assert.equal(reopened.$('day-7').querySelector('.day-name').textContent, 'Wages');
  assert.equal(reopened.$('final-balance').textContent, '€789.05');
});

test('a newer plan from another window supersedes an open payday form', async () => {
  for (const initial of [null, original()]) {
    const a = app(initial);
    if (initial) {
      await a.$('reset-button').click();
      await submit(a.$('confirm-form'));
    }
    a.$('payday-amount').value = '1250';
    const external = { ...original(), payDay: 4 };
    a.storage.setItem(budget.DATA_KEY, JSON.stringify(external));
    await a.window.fire('storage', { key: budget.DATA_KEY });
    assert.equal(a.$('payday-dialog').open, false);
    await submit(a.$('payday-form'));
    assert.deepEqual(a.saved(), external);
    assert.equal(a.$('day-list').children[0].id, 'day-4');
  }
});

test('mixed days show both flows and preserve all names and their order', async () => {
  const plan = original();
  plan.entries[1].unshift({id:'refund', name:'Refund', cents:100025});
  const a = app(plan);
  const day = a.$('day-1');
  assert.equal(day.querySelector('.day-name').textContent, 'Refund, Mortgage');
  assert.equal(day.querySelector('.item-count').classList.contains('is-clipped'), false);
  const amounts = day.querySelectorAll('.day-net');
  assert.equal(amounts.length, 2);
  assert.match(amounts[0].textContent, /^\+.*1,000\.25/);
  assert.match(amounts[1].textContent, /1,000\.25/);
  await day.querySelector('button').click();
  const [first, second] = a.$('entry-fields').children;
  assert.equal(first.querySelector('.entry-name').value, 'Refund');
  assert.equal(second.querySelector('.entry-name').value, 'Mortgage');
  first.querySelector('.entry-amount').value = '';
  await submit(a.$('editor-form'));
  assert.deepEqual(a.saved(), plan);
  await first.querySelector('.remove-item').click();
  assert.equal(a.$('entry-fields').children.length, 1);
});

test('same-direction payments keep the combined amount and monthly surplus is labelled', () => {
  const plan = original();
  plan.entries[1].push({id:'gym', name:'Gym', cents:-4500});
  const a = app(plan);
  assert.equal(a.$('balance-label').textContent, 'Monthly surplus');
  assert.equal(a.$('footer-label').textContent, 'Monthly surplus');
  assert.match(a.$('day-1').querySelector('.day-net').textContent, /1,045\.25/);
});

test('idle spin follows the last flick after momentum and roll decay', () => {
  let axis = null;
  for (const [dx, dy] of [[80,0],[-80,0],[0,80],[0,-80],[60,-80]]) {
    const velocity = flickVelocity(dx, dy, 100, .4, -.6);
    axis = cruiseAxis(velocity, axis);
    for (let i = 0; i < 360; i++) advanceSpin(velocity, 1/60);
    assert.equal(Math.hypot(...velocity), 0);
    const length = Math.hypot(dx, dy);
    assert.ok(Math.abs(axis[1] - dx / length) < 1e-10);
    assert.ok(Math.abs(axis[0] + dy / length) < 1e-10);
    assert.equal(cruiseAxis(flickVelocity(2, 1, 50, 0, 0), axis), axis);
  }
});
