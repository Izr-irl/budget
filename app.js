import { DATA_KEY, LEGACY_KEY, RECOVERY_KEY, validatePlan, loadPlan, savePlan, summarize, moneyToCents, ordinal, updateDay } from './budget.js';
import { NAME_SUGGESTIONS, suggestNames } from './names.js';
import { mountCoin, euro } from './coin.js';

const $ = id => document.getElementById(id);

const coinReduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const coin = $('overview-coin');
const renderer = mountCoin(coin, coinReduceMotion);
$('preview-euro').setAttribute('d', euro);

const currency = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const money = cents => currency.format(cents / 100);
const signedMoney = cents => `${cents < 0 ? '−' : '+'}${money(Math.abs(cents))}`;
const clone = value => JSON.parse(JSON.stringify(value));
const newId = () => crypto.randomUUID();
let plan = null;
let lastSaved = null;
let editorSnapshot = '';
let editingDay = null;
let editorBaseEntries = '';
const editorDrafts = new Map();
const draftKey = day => 'budgetDraftV2:' + day;
function loadDraft(day) {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(day)));
    if (draft && typeof draft.baseEntries === 'string' && Array.isArray(draft.cards) &&
        draft.cards.length <= 1000 && draft.cards.every(card => card &&
          typeof card.id === 'string' && typeof card.name === 'string' &&
          typeof card.amount === 'string' && ['income', 'outgoing'].includes(card.type))) {
      editorDrafts.set(day, draft);
    } else editorDrafts.delete(day);
  } catch { /* An unreadable draft must never prevent loading the plan. */ }
}
for (let day = 1; day <= 31; day++) loadDraft(day);

function forgetDraft(day) {
  editorDrafts.delete(day);
  try { localStorage.removeItem?.(draftKey(day)); } catch {}
}
function clearDrafts() {
  for (const day of editorDrafts.keys()) forgetDraft(day);
}
function editorCard({ id, name, cents }) {
  return { id, name, amount: (Math.abs(cents) / 100).toFixed(2), type: cents < 0 ? 'outgoing' : 'income' };
}
function draftCards(day, current = plan) {
  const draft = editorDrafts.get(day);
  if (!draft) return null;
  const items = current.entries[day] || [];
  // Moves append to a day. Keep the saved draft untouched for Undo and only
  // add the incoming cards if every item the draft was based on is unchanged.
  let base;
  try { base = JSON.parse(draft.baseEntries); } catch { return null; }
  if (!Array.isArray(base) || base.length > items.length ||
      draft.baseEntries !== JSON.stringify(items.slice(0, base.length))) return null;
  const saved = items.map(editorCard);
  const merged = [...draft.cards, ...saved.slice(base.length)];
  return editorFingerprint(merged) === editorFingerprint(saved) ? null : merged;
}
function rememberDraft() {
  if (!editingDay || editorStale || $('editor-dialog')._exitAnimation) return;
  const cards = editorValue();
  const fingerprint = editorFingerprint(cards);
  if (fingerprint === editorSnapshot) return forgetDraft(editingDay);
  const previous = draftCards(editingDay);
  if (previous && fingerprint === editorFingerprint(previous)) return;
  const draft = { cards, baseEntries: editorBaseEntries };
  editorDrafts.set(editingDay, draft);
  try { localStorage.setItem(draftKey(editingDay), JSON.stringify(draft)); }
  catch { errorAt('editor-error', 'Draft available in this window only.'); }
}
let editorStale = false;
let undoPlan = null;
let toastTimer;
let confirmationAction;
let lastToday = new Date().getDate();
let activeNameAutocomplete = null;
let editorStartBalance = 0;
let appearanceChoice = 'system';

const settingsButton = $('settings-button');
const settingsMenu = $('settings-menu');

function closeSettings(restoreFocus = false) {
  settingsMenu.hidden = true;
  settingsButton.setAttribute('aria-expanded', 'false');
  if (restoreFocus) settingsButton.focus({ preventScroll: true });
}

settingsButton.addEventListener('click', () => {
  if (!settingsMenu.hidden) { closeSettings(); return; }
  const backup = previousPlan();
  $('restore-button').hidden = !backup || JSON.stringify(backup) === JSON.stringify(plan);
  settingsMenu.hidden = false;
  settingsButton.setAttribute('aria-expanded', 'true');
});
document.addEventListener('click', event => {
  if (!settingsMenu.hidden && !event.target.closest?.('#footer-tools')) closeSettings();
});
$('footer-tools').addEventListener('focusout', event => {
  if (event.relatedTarget && !event.relatedTarget.closest?.('#footer-tools')) closeSettings();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || settingsMenu.hidden) return;
  event.preventDefault();
  closeSettings(true);
});

const systemAppearance = matchMedia('(prefers-color-scheme: dark)');
try {
  const saved = localStorage.getItem('budgetAppearance');
  if (['light', 'dark', 'system'].includes(saved)) appearanceChoice = saved;
} catch {}
function paintAppearance() {
  const dark = appearanceChoice === 'dark' || (appearanceChoice === 'system' && systemAppearance.matches);
  document.documentElement.dataset.appearance = appearanceChoice;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  renderer?.refresh();
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta => meta.setAttribute('content', dark ? '#0e0f10' : '#f6faf8'));
  for (const choice of ['light', 'dark', 'system']) {
    $('appearance-' + choice).setAttribute('aria-pressed', String(choice === appearanceChoice));
    $('appearance-' + choice).classList.toggle('is-selected', choice === appearanceChoice);
  }
  $('appearance-button').setAttribute('aria-label', 'Appearance: ' + appearanceChoice);
}
const palette = { Teal: 189, Blue: 245, Violet: 295, Gold: 85, Green: 150 };
function paintAccent(name) {
  document.documentElement.style.setProperty('--theme-hue', String(palette[name]));
  renderer?.refresh();
  for (const button of $('accents').children) button.setAttribute('aria-pressed', String(button.dataset.name === name));
}
for (const [name, hue] of Object.entries(palette)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.name = name;
  button.setAttribute('aria-label', name);
  button.style.setProperty('--hue', String(hue));
  button.addEventListener('click', () => {
    paintAccent(name);
    try { localStorage.setItem('budgetAccent', name); } catch { toast('Colour could not be saved'); }
  });
  $('accents').append(button);
}
let accent;
try { accent = localStorage.getItem('budgetAccent'); } catch {}
paintAccent(Object.hasOwn(palette, accent) ? accent : 'Teal');
$('appearance-done').addEventListener('click', () => closeSheet('appearance-dialog'));
paintAppearance();
systemAppearance.addEventListener?.('change', () => { if (appearanceChoice === 'system') paintAppearance(); });
$('appearance-button').addEventListener('click', () => {
  closeSettings(true);
  openSheet('appearance-dialog');
});
for (const choice of ['light', 'dark', 'system']) {
  $('appearance-' + choice).addEventListener('click', () => {
    appearanceChoice = choice;
    paintAppearance();
    closeSheet('appearance-dialog');
    try { localStorage.setItem('budgetAppearance', choice); }
    catch { toast('Appearance could not be saved'); }
  });
}

function errorAt(id, message = '') {
  $(id).textContent = message;
  $(id).hidden = !message;
}

function openSheet(id) {
  const sheet = $(id);
  const animate = sheet.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate && id === 'editor-dialog' && !sheet.open) {
    sheet._entryAnimation?.cancel();
    // Apply the first frame before the dialog enters the top layer.
    sheet._entryAnimation = sheet.animate([
      { transform: 'translateY(var(--editor-enter-offset))' },
      { transform: 'translateY(0)' }
    ], { duration: 340, easing: 'cubic-bezier(.18, .92, .28, 1.025)', fill: 'backwards' });
    sheet._entryAnimation.finished.catch(() => {});
  }
  if (!sheet.open) sheet.showModal();
  document.body.classList.add('modal-open');
  sheet.scrollTop = 0;
  if (animate && id !== 'editor-dialog') {
    sheet._entryAnimation?.cancel();
    const start = sheet.classList.contains('sheet') ? 'translateY(32px)' : 'scale(.97)';
    sheet._entryAnimation = sheet.animate([
      { opacity: .5, transform: start },
      { opacity: 1, transform: 'translate(0, 0) scale(1)' }
    ], { duration: 240, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    sheet._entryAnimation.finished.catch(() => {});
  }
}
function closeSheet(id, animateEditor = true) {
  activeNameAutocomplete?.close();
  const sheet = $(id);
  if (sheet._exitAnimation) return;
  const finish = () => {
    sheet.close();
    sheet._exitAnimation?.cancel();
    sheet._exitAnimation = null;
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
    if (id === 'editor-dialog') $('day-' + sheet._originDay)?.querySelector('button')?.focus({ preventScroll: true });
  };
  if (id === 'editor-dialog' && animateEditor && sheet.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const start = getComputedStyle(sheet).transform;
    sheet._entryAnimation?.cancel();
    sheet._exitAnimation = sheet.animate([
      { transform: start },
      { transform: 'translateY(100%)' }
    ], { duration: 180, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'both' });
    sheet._exitAnimation.finished.then(finish, finish);
    return;
  }
  sheet._entryAnimation?.cancel();
  finish();
}

function toast(message, previous = null) {
  clearTimeout(toastTimer);
  undoPlan = previous;
  $('toast-message').textContent = message;
  $('undo-button').hidden = !previous;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; undoPlan = null; }, previous ? 12000 : 4500);
}

function commit(next, { recovery = false } = {}) {
  if (localStorage.getItem(DATA_KEY) !== lastSaved) throw new Error('Plan changed in another Budget window. Close and reopen this editor.');
  if (recovery && (!plan || Object.keys(plan.entries).length || !previousPlan())) {
    localStorage.setItem(RECOVERY_KEY, JSON.stringify({ current: localStorage.getItem(DATA_KEY), legacy: localStorage.getItem(LEGACY_KEY) }));
  }
  const saved = savePlan(localStorage, next);
  plan = saved;
  lastSaved = JSON.stringify(saved);
  render(true);
}

// Measure after layout so short names never give up space to a count.
const nameObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
  for (const { target } of entries) {
    target.nextElementSibling.classList.toggle('is-clipped', target.scrollHeight > target.clientHeight + 1);
  }
});

let previousBalance;
function displayBalance(cents, animate) {
  const hero = $('final-balance');
  const formatted = money(cents);
  const decimal = formatted.lastIndexOf('.');
  const start = formatted.search(/\d/);
  const old = previousBalance == null ? '' : money(previousBalance);
  const roll = animate && old && old !== formatted && !coinReduceMotion.matches;
  const footer = $('footer-balance');
  for (const node of [hero, footer]) {
    node.style.setProperty('--roll', cents > previousBalance ? '100%' : '-100%');
    node.setAttribute('aria-label', formatted);
  }
  const currency = document.createElement('span');
  currency.className = 'hero-currency';
  currency.textContent = formatted.slice(0, start);
  const fraction = document.createElement('span');
  fraction.className = 'hero-fraction';
  hero.replaceChildren(currency);
  footer.replaceChildren(document.createTextNode(formatted.slice(0, start)));
  previousBalance = cents;
  for (let i = start; i < formatted.length; i++) {
    const target = i < decimal ? hero : fraction;
    const was = old[old.length - formatted.length + i];
    const digit = formatted[i];
    if (roll && digit !== was && /\d/.test(was) && /\d/.test(digit)) {
      const reel = document.createElement('span');
      reel.className = 'rolling-digit';
      reel.dataset.was = was;
      const value = document.createElement('span');
      value.textContent = digit;
      reel.append(value);
      target.append(reel);
      footer.append(reel.cloneNode(true));
    } else {
      target.append(document.createTextNode(digit));
      footer.append(document.createTextNode(digit));
    }
  }
  hero.append(fraction);
  hero.style.setProperty('--balance-scale', String(7 / Math.max(7, decimal + 1)));
  footer.style.setProperty('--footer-units', String(formatted.length * .59));
}

function render(animate = false) {
  if (!plan) return;
  const before = new Map();
  if (animate && !coinReduceMotion.matches && typeof getComputedStyle === 'function') {
    for (const li of $('day-list').children) before.set(li.id, getComputedStyle(li.querySelector('.day-row')).backgroundColor);
  }
  closeActions();
  const summary = summarize(plan);
  displayBalance(summary.balance, animate);
  $('final-balance').classList.toggle('negative', summary.balance < 0);
  $('footer-label').textContent = summary.balance < 0 ? 'Monthly shortfall' : 'Monthly surplus';
  $('footer-balance').classList.toggle('negative', summary.balance < 0);
  $('balance-label').textContent = summary.balance < 0 ? 'Monthly shortfall' : 'Monthly surplus';
  $('income-total').textContent = money(summary.income);
  $('outgoings-total').textContent = money(summary.outgoings);
  nameObserver?.disconnect();
  const today = new Date().getDate();
  const fragment = document.createDocumentFragment();
  for (const row of summary.rows) {
    const li = document.createElement('li');
    li.id = `day-${row.day}`;
    li.classList.toggle('today', row.day === today);
    li.classList.toggle('below-zero', row.balance < 0);
    li.classList.toggle('is-empty', !row.items.length);
    li.classList.toggle('is-payday', row.day === plan.payDay);
    const button = document.createElement('button');
    button.className = 'day-row';
    button.type = 'button';
    button.style.setProperty('--balance-strength', String(row.strength));
    if (row.balance < 0) button.style.setProperty('--deficit', String(Math.min(1, -row.balance / (summary.income || summary.outgoings || 1))));
    button.innerHTML = '<span class="day-date"></span><span class="day-description"><span class="day-title"><span class="day-name"></span></span><span class="day-detail"></span></span><span class="day-balance"></span>';
    const date = button.querySelector('.day-date');
    date.append(document.createTextNode(String(row.day)));
    const suffix = document.createElement('sup');
    suffix.textContent = ordinal(row.day).replace(String(row.day), '');
    date.append(suffix);
    const name = button.querySelector('.day-name');
    name.textContent = row.items.map(item => item.name).join(', ');
    if (row.items.length > 1) {
      const count = document.createElement('span');
      count.className = 'item-count';
      count.textContent = row.items.length + ' items';
      button.querySelector('.day-title').append(count);
      nameObserver?.observe(name);
    }
    const detail = button.querySelector('.day-detail');
    // Keep both sides of a mixed day visible even if the net change is zero.
    const income = row.items.reduce((sum, item) => sum + Math.max(0, item.cents), 0);
    const outgoing = row.net - income;
    const mixed = income > 0 && outgoing < 0;
    const amounts = mixed ? [income, outgoing] : [row.net];
    for (const cents of row.items.length ? amounts : []) {
      const value = document.createElement('span');
      value.className = 'day-net';
      value.textContent = signedMoney(cents);
      detail.append(value);
    }
    detail.hidden = !row.items.length;
    if (row.day === today) button.setAttribute('aria-current', 'date');
    const balance = button.querySelector('.day-balance');
    balance.textContent = money(row.balance);
    balance.classList.toggle('negative', row.balance < 0);
    button.setAttribute('aria-label', `${ordinal(row.day)}${row.day === today ? ', today' : ''}${row.day === plan.payDay ? ', payday' : ''}. ${row.items.length ? row.items.map(item => `${item.name}, ${signedMoney(item.cents)}`).join('; ') : 'No items'}. Balance ${money(row.balance)}. Add or edit items.`);
    li.append(button);
    bindRow(li, button, row);
    fragment.append(li);
  }
  $('day-list').replaceChildren(fragment);
  if (before.size) {
    let delay = 0;
    for (const li of $('day-list').children) {
      const row = li.querySelector('.day-row');
      const from = before.get(li.id);
      const to = getComputedStyle(row).backgroundColor;
      if (!from || from === to) continue;
      row.animate?.([{ backgroundColor: from }, { backgroundColor: to }],
        { duration: 360, delay, easing: 'ease-out', fill: 'backwards' });
      delay += 10;
    }
  }
}

for (let day = 1; day <= 31; day++) {
  const option = document.createElement('option');
  option.value = day;
  option.textContent = ordinal(day);
  $('payday-value').append(option);
}

let revealedRow;
function closeActions() {
  revealedRow?.classList.remove('revealed');
  revealedRow = null;
}
document.addEventListener('pointerdown', event => {
  if (revealedRow && event.target.closest?.('li') !== revealedRow) closeActions();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeActions();
});
$('item-cancel').addEventListener('click', () => closeSheet('item-dialog'));

function checkRow(row) {
  if (row.items !== plan.entries[row.day]) throw new Error('Plan changed. Try again.');
  if (draftCards(row.day)) throw new Error('Save or discard edits on the ' + ordinal(row.day) + ' first.');
}

function moveItems(row, day, itemId = '') {
  closeActions();
  try {
    checkRow(row);
    const moving = itemId ? row.items.filter(item => item.id === itemId) : row.items;
    const remaining = itemId ? row.items.filter(item => item.id !== itemId) : [];
    const previous = plan;
    const removed = updateDay(plan, row.day, remaining);
    commit(updateDay(removed, day, moving, true));
    toast('Moved to ' + ordinal(day), previous);
  } catch (error) { toast(error.message); }
}

function chooseDestination(row) {
  closeActions();
  const multiple = row.items.length > 1;
  $('item-title').textContent = multiple ? 'Move from ' + ordinal(row.day) : 'Move ' + row.items[0].name;
  const select = $('move-items');
  select.hidden = !multiple;
  select.replaceChildren();
  if (multiple) {
    for (const item of [null, ...row.items]) {
      const option = document.createElement('option');
      option.value = item?.id ?? '';
      option.textContent = item ? item.name + '  ' + signedMoney(item.cents) : 'All items (' + row.items.length + ')';
      select.append(option);
    }
    select.value = '';
  }
  const grid = $('item-choices').querySelector('.move-grid');
  grid.replaceChildren();
  for (let day = 1; day <= 31; day++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = day === row.day;
    button.textContent = day;
    button.setAttribute('aria-label', 'Move to ' + ordinal(day));
    button.addEventListener('click', () => {
      closeSheet('item-dialog');
      moveItems(row, day, multiple ? select.value : '');
    });
    grid.append(button);
  }
  openSheet('item-dialog');
}

function clearDay(day) {
  const previous = plan;
  commit(updateDay(plan, day, []));
  toast('Day cleared', previous);
}

function clearFromRow(row) {
  closeActions();
  try {
    checkRow(row);
    clearDay(row.day);
  } catch (error) { toast(error.message); }
  $('day-' + row.day)?.querySelector('.day-row').focus({ preventScroll: true });
}

function bindRow(li, button, row) {
  let gesture;
  let suppressUntil = 0;
  button.addEventListener('click', event => {
    if (event.detail && event.timeStamp < suppressUntil) return;
    if (revealedRow) return closeActions();
    const direct = row.items.length === 1 && event.target?.closest?.('.day-net');
    openEditor(row.day, direct ? row.items[0].id : undefined);
  });
  if (!row.items.length) return;
  const actions = document.createElement('div');
  actions.className = 'row-actions';
  const addItem = () => {
    closeActions();
    openEditor(row.day);
    addField(undefined, true);
  };
  for (const [label, name, icon, action] of [
    ['Move', row.items.length > 1 ? 'Move items' : 'Move item', 'arrow', () => chooseDestination(row)],
    ['Add', 'Add item', 'add', addItem],
    ['Clear day', 'Clear day', 'trash', () => clearFromRow(row)]
  ]) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'action-' + icon;
    control.innerHTML = `<svg aria-hidden="true"><use href="#i-${icon}"/></svg>${label}`;
    control.setAttribute('aria-label', name + ', ' + ordinal(row.day));
    control.addEventListener('click', action);
    actions.append(control);
  }
  li.append(actions);
  const targetAt = () => {
    const g = gesture;
    if (!button.isConnected) return;
    const target = document.elementFromPoint(g.x, g.y)?.closest('.day-list li');
    if (target !== g.target) {
      g.target?.classList.remove('drop-target');
      g.target = target === li ? null : target;
      g.target?.classList.add('drop-target');
    }
    // Holding a row already near an edge must not scroll it away.
    const edge = g.y < 60 && g.y < g.startY - 6 ? -7 :
      g.y > window.innerHeight - 125 && g.y > g.startY + 6 ? 7 : 0;
    if (edge) window.scrollBy(0, edge);
    g.frame = requestAnimationFrame(targetAt);
  };
  const drag = () => {
    gesture.dragging = true;
    li.classList.add('moving');
    targetAt();
  };
  const start = (point, touch) => {
    suppressUntil = 0;
    gesture = { x: point.clientX, y: point.clientY, startX: point.clientX, startY: point.clientY, touch };
    if (touch) gesture.timer = setTimeout(drag, 360);
  };
  const finish = (event, cancel = false) => {
    const g = gesture;
    if (!g) return;
    gesture = null;
    clearTimeout(g.timer);
    if (g.frame != null) cancelAnimationFrame(g.frame);
    li.classList.remove('moving');
    g.target?.classList.remove('drop-target');
    if (!g.dragging && !g.swiping) return;
    suppressUntil = event.timeStamp + 500;
    closeActions();
    if (cancel) return;
    if (g.dragging) {
      const target = document.elementFromPoint(g.x, g.y)?.closest('.day-list li');
      if (target && target !== li) moveItems(row, Number(target.id.slice(4)));
    }
    if (g.swiping && g.x - g.startX < -36) {
      revealedRow = li;
      li.classList.add('revealed');
    }
  };
  const track = (point, event) => {
    const g = gesture;
    if (!g) return;
    g.x = point.clientX;
    g.y = point.clientY;
    if (!g.dragging && !g.swiping) {
      const dx = Math.abs(g.x - g.startX);
      const dy = Math.abs(g.y - g.startY);
      if (Math.max(dx, dy) < 8) return;
      clearTimeout(g.timer);
      if (dx > dy) g.swiping = true;
      else if (g.touch) return finish(event, true);
      else drag();
    }
    if (event.cancelable) event.preventDefault();
  };
  button.addEventListener('touchstart', event => {
    finish(event, true);
    if (event.touches.length === 1) start(event.touches[0], true);
  }, { passive: true });
  button.addEventListener('touchmove', event => {
    if (event.touches.length !== 1) return finish(event, true);
    track(event.touches[0], event);
  }, { passive: false });
  button.addEventListener('touchend', event => finish(event));
  button.addEventListener('touchcancel', event => finish(event, true));
  button.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    start(event, false);
    event.target.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') track(event, event);
  });
  button.addEventListener('pointerup', event => {
    if (event.pointerType === 'touch') return;
    finish(event);
  });
  button.addEventListener('lostpointercapture', event => {
    if (event.pointerType !== 'touch') finish(event, true);
  });
}

function attachNameAutocomplete(input, incomeOnly = false) {
  const field = input.parentElement;
  const popup = document.createElement('span');
  popup.id = `names-${newId()}`;
  popup.className = 'name-suggestions';
  popup.setAttribute('role', 'listbox');
  popup.setAttribute('aria-label', 'Name suggestions');
  popup.hidden = true;
  field.classList.add('name-field');
  field.append(popup);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-label', incomeOnly ? 'Income name' : 'Name');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', popup.id);
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('autocorrect', 'off');
  let matches = [];
  let activeIndex = -1;
  let pendingTap = null;
  const close = () => {
    pendingTap = null;
    popup.hidden = true;
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    if (activeNameAutocomplete === api) activeNameAutocomplete = null;
  };
  const position = () => {
    if (popup.hidden || !input.getBoundingClientRect) return;
    const sheetBounds = input.closest('dialog').getBoundingClientRect();
    const fieldBounds = field.getBoundingClientRect();
    const viewport = window.visualViewport;
    const bottom = Math.min(sheetBounds.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight);
    const top = Math.max(sheetBounds.top, viewport?.offsetTop || 0);
    const below = bottom - fieldBounds.bottom - 12;
    const above = fieldBounds.top - top - 12;
    const opensUp = below < 140 && above > below;
    popup.classList.toggle('opens-up', opensUp);
    popup.style.setProperty('--suggestions-height', `${Math.max(44, Math.min(230, opensUp ? above : below))}px`);
  };
  const activate = index => {
    activeIndex = index;
    [...popup.children].forEach((option, optionIndex) => {
      option.classList.toggle('is-active', optionIndex === index);
      option.setAttribute('aria-selected', String(optionIndex === index));
    });
    input.setAttribute('aria-activedescendant', popup.children[index].id);
    popup.children[index].scrollIntoView({ block: 'nearest' });
  };
  const choose = index => {
    if (popup.hidden || index < 0 || index >= matches.length) return;
    input.value = matches[index];
    if (input.closest('.entry-card')) rememberDraft();
    close();
  };

  // Select on touch release before a synthetic click can blur the field.
  // Leave touch movement to the browser so the suggestions can scroll.
  const tapSlop = 12;
  const movedTooFar = (touch, start) => Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > tapSlop;
  const cancelTap = () => { pendingTap = null; };
  popup.addEventListener('touchstart', event => {
    cancelTap();
    if (popup.hidden || event.touches.length !== 1) return;
    const option = event.target.closest('.name-suggestion');
    const index = [...popup.children].indexOf(option);
    if (index < 0) return;
    const touch = event.touches[0];
    pendingTap = { index, id: touch.identifier, x: touch.clientX, y: touch.clientY };
  }, { passive: true });
  popup.addEventListener('touchmove', event => {
    if (!pendingTap) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch.identifier !== pendingTap.id || movedTooFar(touch, pendingTap)) cancelTap();
  }, { passive: true });
  popup.addEventListener('scroll', cancelTap, { passive: true });
  popup.addEventListener('touchcancel', cancelTap, { passive: true });
  popup.addEventListener('touchend', event => {
    const tap = pendingTap;
    cancelTap();
    if (!tap || event.touches.length) return;
    const touch = [...event.changedTouches].find(point => point.identifier === tap.id);
    if (!touch || movedTooFar(touch, tap)) return;
    if (event.cancelable) event.preventDefault();
    choose(tap.index);
  }, { passive: false });

  const refresh = () => {
    activeNameAutocomplete?.close();
    const existing = Object.values(plan?.entries || {}).flat().filter(item => !incomeOnly || item.cents >= 0).map(item => item.name);
    matches = suggestNames(input.value, existing, incomeOnly ? ['Salary', 'Pay', 'Other income'] : NAME_SUGGESTIONS);
    popup.replaceChildren();
    if (!matches.length) { close(); return; }
    matches.forEach((name, index) => {
      const option = document.createElement('span');
      option.id = `${popup.id}-${index}`;
      option.className = 'name-suggestion';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      const query = input.value.trim().toLowerCase();
      const at = name.toLowerCase().indexOf(query);
      if (query && at >= 0) {
        const match = document.createElement('mark');
        match.textContent = name.slice(at, at + query.length);
        option.append(document.createTextNode(name.slice(0, at)), match, document.createTextNode(name.slice(at + query.length)));
      } else option.textContent = name;
      // Keep the text field focused and suppress the surrounding label's default action.
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', event => { event.preventDefault(); choose(index); });
      popup.append(option);
    });
    popup.hidden = false;
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'true');
    activeNameAutocomplete = api;
    position();
  };
  const api = { close, position };
  input.addEventListener('input', event => { if (!event.isComposing) refresh(); });
  input.addEventListener('compositionend', refresh);
  input.addEventListener('focus', refresh);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (popup.hidden) refresh();
      if (!matches.length) return;
      event.preventDefault();
      activate(event.key === 'ArrowDown' ? (activeIndex + 1) % matches.length : (activeIndex <= 0 ? matches.length - 1 : activeIndex - 1));
    } else if (event.key === 'Enter' && !popup.hidden && activeIndex >= 0) {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Escape' && !popup.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') close();
  });
}

attachNameAutocomplete($('payday-name'), true);
window.addEventListener('resize', () => activeNameAutocomplete?.position());
window.visualViewport?.addEventListener('resize', () => activeNameAutocomplete?.position());

function addField({ id, name = '', amount = '', type = 'outgoing' } = {}, focus = false) {
  const controlId = newId();
  const card = document.createElement('div');
  card.className = 'entry-card';
  card.dataset.id = id ?? controlId;
  card.innerHTML = `
    <div class="entry-card-heading">
      <div class="type-toggle" role="group" aria-label="Item type">
        <label><input type="radio" name="type-${controlId}" value="outgoing"><span>\u2212 Outgoing</span></label>
        <label><input type="radio" name="type-${controlId}" value="income"><span>+ Income</span></label>
      </div>
      <button type="button" class="icon-button remove-item" aria-label="Remove item"><svg aria-hidden="true"><use href="#i-trash"/></svg></button>
    </div>
    <label class="field"><span class="visually-hidden">Name</span><input class="entry-name" type="text" placeholder="Name" maxlength="100" autocomplete="off"></label>
    <label class="field amount-field"><span class="visually-hidden">Amount in euro</span><span aria-hidden="true">\u20ac</span><input class="entry-amount" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off"></label>`;
  card.querySelector(`input[value="${type}"]`).checked = true;
  card.querySelector('.entry-name').value = name;
  attachNameAutocomplete(card.querySelector('.entry-name'));
  card.querySelector('.entry-amount').value = amount;
  const remove = card.querySelector('.remove-item');
  remove.addEventListener('click', () => {
    const next = card.nextElementSibling || card.previousElementSibling;
    card.remove();
    (next?.querySelector('.entry-name') || $('another-item')).focus();
    updateEditorPreview();
    rememberDraft();
  });
  $('entry-fields').append(card);
  if (focus) {
    card.querySelector('.entry-name').focus();
    rememberDraft();
  }
}

function editorValue() {
  return [...$('entry-fields').children].map(card => ({
    id: card.dataset.id,
    name: card.querySelector('.entry-name').value,
    amount: card.querySelector('.entry-amount').value,
    type: card.querySelector('input:checked').value
  }));
}

function editorFingerprint(cards) {
  // An untouched Add field is ignored by Save and shouldn't block row actions.
  return JSON.stringify(cards.filter(card => card.name.trim() || card.amount.trim())
    .map(({ name, amount, type }) => ({ name, amount, type })));
}

function updateEditorPreview() {
  let net = 0;
  for (const card of $('entry-fields').children) {
    const value = card.querySelector('.entry-amount').value.trim();
    if (!value) continue;
    try {
      const cents = moneyToCents(value);
      if (cents < 0) throw new Error('Invalid');
      net += card.querySelector('input:checked').value === 'outgoing' ? -cents : cents;
    } catch { $('editor-context').textContent = money(editorStartBalance) + ' → …'; return; }
  }
  $('editor-context').textContent = 'Balance ' + money(editorStartBalance) + (net ? ' → ' + money(editorStartBalance + net) : '');
}
$('entry-fields').addEventListener('input', updateEditorPreview);

$('entry-fields').addEventListener('input', rememberDraft);

function openEditor(day, focusId) {
  if (!plan) return;
  activeNameAutocomplete?.close();
  editingDay = day;
  const items = plan.entries[day] || [];
  editorBaseEntries = JSON.stringify(items);
  const restored = draftCards(day);
  if (!restored && editorDrafts.has(day)) forgetDraft(day);
  const row = summarize(plan).rows.find(value => value.day === day);
  editorStartBalance = row.balance - row.net;
  $('editor-dialog')._originDay = day;
  editorStale = false;
  const suffix = document.createElement('sup');
  suffix.textContent = ordinal(day).slice(String(day).length);
  $('editor-title').replaceChildren(document.createTextNode(String(day)), suffix);
  $('clear-day').hidden = !items.length;
  const cards = items.map(editorCard);
  if (!cards.length) cards.push({ name: '', amount: '', type: 'outgoing' });
  editorSnapshot = editorFingerprint(cards);
  $('entry-fields').replaceChildren();
  for (const card of restored ?? cards) addField(card);
  const focused = focusId && [...$('entry-fields').children].find(card => card.dataset.id === focusId);
  errorAt('editor-error');
  $('discard-prompt').hidden = true;
  updateEditorPreview();
  $(`day-${day}`)?.classList.add('is-editing');
  openSheet('editor-dialog');
  // Keep the keyboard closed until a field is selected on iPhone.
  if (focused) {
    const amount = focused.querySelector('.entry-amount');
    amount.focus();
    amount.select();
    amount.scrollIntoView({ block: 'center' });
  } else $('editor-close').focus({ preventScroll: true });
}

function requestEditorClose() {
  if (editorFingerprint(editorValue()) !== editorSnapshot) {
    $('discard-prompt').hidden = false;
    $('keep-editing').focus();
    $('discard-prompt').scrollIntoView({ block: 'nearest' });
  } else discardEditorDraft();
}

function discardEditorDraft() {
  forgetDraft(editingDay);
  closeSheet('editor-dialog');
}

$('editor-close').addEventListener('click', requestEditorClose);
$('editor-dialog').addEventListener('cancel', event => { event.preventDefault(); requestEditorClose(); });
$('keep-editing').addEventListener('click', () => { $('discard-prompt').hidden = true; ($('entry-fields').querySelector('.entry-name') || $('editor-close')).focus(); });
$('discard-changes').addEventListener('click', discardEditorDraft);

// Pull down anywhere in the sheet. Native scrolling wins until the sheet is at its top.
{
  const sheet = $('editor-dialog');
  let drag = null;
  let dismissAnimation = null;
  const resetDrag = () => {
    drag = null;
    sheet.classList.remove('is-dragging');
    sheet.style.setProperty('--sheet-drag-y', '0px');
  };
  const dismiss = (distance, velocity) => {
    rememberDraft();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !sheet.animate) {
      resetDrag();
      closeSheet('editor-dialog', false);
      return;
    }
    dismissAnimation = sheet.animate([
      { transform: `translateY(${distance}px)` },
      { transform: 'translateY(100vh)' }
    ], { duration: Math.max(105, Math.min(280, (sheet.offsetHeight - distance) / (1.55 + Math.max(0, velocity)))), easing: 'cubic-bezier(.25, .35, .65, 1)', fill: 'forwards' });
    resetDrag();
    dismissAnimation.finished.then(() => closeSheet('editor-dialog', false)).catch(() => {});
  };
  let suppressClickUntil = 0;
  const canPull = target => {
    // Suggestions own their taps and scrolling, including downward movement at
    // the top of the popup. Never turn selecting a name into a sheet gesture.
    if (target.closest?.('.name-suggestions')) return false;
    if ((sheet.scrollTop || 0) > 1) return false;
    for (let node = target; node && node !== sheet; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight && node.scrollTop > 1) return false;
    }
    return true;
  };
  const begin = (point, event, kind) => {
    suppressClickUntil = 0;
    if (!sheet.open || dismissAnimation || sheet._exitAnimation || !canPull(event.target)) return;
    // Ignore the dialog backdrop, whose events also target the dialog element.
    if (event.target === sheet && sheet.getBoundingClientRect) {
      const rect = sheet.getBoundingClientRect();
      if (point.clientX < rect.left || point.clientX > rect.right || point.clientY < rect.top || point.clientY > rect.bottom) return;
    }
    drag = { id: point.identifier ?? point.pointerId, kind, startX: point.clientX,
      startY: point.clientY, lastY: point.clientY, lastTime: event.timeStamp,
      distance: 0, velocity: 0, active: false };
  };
  const move = (point, event) => {
    if (!drag) return;
    const down = point.clientY - drag.startY;
    const across = Math.abs(point.clientX - drag.startX);
    if (!drag.active) {
      if (Math.max(across, Math.abs(down)) < 6) return;
      if (down <= 0 || across > down || !canPull(event.target) || event.cancelable === false) {
        resetDrag(); return;
      }
      drag.active = true;
      sheet._entryAnimation?.cancel();
      activeNameAutocomplete?.close();
      if (document.activeElement?.closest?.('dialog') === sheet) document.activeElement.blur?.();
      if (drag.kind === 'pointer') sheet.setPointerCapture?.(drag.id);
    }
    event.preventDefault();
    drag.velocity = (point.clientY - drag.lastY) / Math.max(1, event.timeStamp - drag.lastTime);
    drag.lastY = point.clientY; drag.lastTime = event.timeStamp;
    drag.distance = Math.max(0, down);
    sheet.classList.add('is-dragging');
    sheet.style.setProperty('--sheet-drag-y', drag.distance + 'px');
  };
  const end = event => {
    if (!drag) return;
    const { distance, active, id, kind } = drag;
    const velocity = event.timeStamp - drag.lastTime <= 100 ? drag.velocity : 0;
    if (active) {
      event.preventDefault();
      // A completed swipe must not become a Save, Clear, or radio-button click.
      // A fresh pointer/touch start clears this, so the next deliberate tap works.
      suppressClickUntil = event.timeStamp + 500;
    }
    if (active && (distance >= 100 || (distance >= 40 && velocity > .65))) dismiss(distance, velocity);
    else resetDrag();
    if (kind === 'pointer') sheet.releasePointerCapture?.(id);
  };
  sheet.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') return;
    suppressClickUntil = 0;
    if (event.isPrimary === false || event.button !== 0 || event.target.closest('button, input, select, textarea, a')) return;
    begin(event, event, 'pointer');
  });
  sheet.addEventListener('pointermove', event => {
    if (drag?.kind === 'pointer' && event.pointerId === drag.id) move(event, event);
  });
  sheet.addEventListener('pointerup', event => {
    if (drag?.kind === 'pointer' && event.pointerId === drag.id) end(event);
  });
  sheet.addEventListener('pointercancel', () => { if (drag?.kind === 'pointer') resetDrag(); });
  sheet.addEventListener('lostpointercapture', () => { if (drag?.kind === 'pointer') resetDrag(); });
  // Non-passive touchmove lets iPhone Safari yield a downward pull to the sheet,
  // while upward gestures, horizontal text selection and ordinary taps stay native.
  sheet.addEventListener('touchstart', event => {
    suppressClickUntil = 0;
    resetDrag();
    if (event.touches.length === 1) begin(event.touches[0], event, 'touch');
  }, { passive: true });
  sheet.addEventListener('touchmove', event => {
    if (drag?.kind !== 'touch') return;
    if (event.touches.length !== 1) { resetDrag(); return; }
    const point = event.touches[0];
    if (point.identifier === drag.id) move(point, event);
  }, { passive: false });
  sheet.addEventListener('touchend', event => {
    if (drag?.kind !== 'touch') return;
    if ([...event.changedTouches].some(point => point.identifier === drag.id)) end(event);
  }, { passive: false });
  sheet.addEventListener('touchcancel', () => { if (drag?.kind === 'touch') resetDrag(); });
  sheet.addEventListener('click', event => {
    if (event.detail !== 0 && event.timeStamp <= suppressClickUntil) {
      suppressClickUntil = 0;
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);
  sheet.addEventListener('close', () => {
    sheet._entryAnimation?.cancel();
    document.querySelectorAll('.is-editing').forEach(row => row.classList.remove('is-editing'));
    dismissAnimation?.cancel();
    dismissAnimation = null;
    resetDrag();
  });
}

$('another-item').addEventListener('click', () => addField(undefined, true));

$('editor-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    if (editorStale) throw new Error('Plan changed in another Budget window. Close and reopen this editor.');
    const day = editingDay;
    const items = [];
    for (const [index, card] of [...$('entry-fields').children].entries()) {
      const name = card.querySelector('.entry-name').value.trim();
      const amount = card.querySelector('.entry-amount').value.trim();
      if (!name && !amount) continue;
      const reveal = selector => card.querySelector(selector).focus();
      if (!name) { reveal('.entry-name'); throw new Error(`Give item ${index + 1} a name.`); }
      if (!amount) { reveal('.entry-amount'); throw new Error(`Enter an amount for ${name}.`); }
      let cents;
      try { cents = moneyToCents(amount); } catch (error) { reveal('.entry-amount'); throw error; }
      if (cents < 0) { reveal('.entry-amount'); throw new Error('Enter a positive amount, then choose Outgoing or Income.'); }
      items.push({ id: card.dataset.id, name, cents: card.querySelector('input:checked').value === 'outgoing' ? -cents : cents });
    }
    const previous = clone(plan);
    const next = updateDay(plan, day, items);
    commit(next);
    discardEditorDraft();
    toast(items.length ? 'Saved' : 'Day cleared', previous);
    $(`day-${day}`).querySelector('button').focus({ preventScroll: true });
  } catch (error) { errorAt('editor-error', error.message); }
});

$('clear-day').addEventListener('click', () => {
  try {
    if (editorStale) throw new Error('Plan changed in another Budget window. Close and reopen this editor.');
    clearDay(editingDay);
    discardEditorDraft();
  } catch (error) { errorAt('editor-error', error.message); }
});

$('undo-button').addEventListener('click', () => {
  if (!undoPlan) return;
  for (const day of editorDrafts.keys()) {
    if (draftCards(day) && !draftCards(day, undoPlan)) {
      return toast('Save or discard edits on the ' + ordinal(day) + ' first.', undoPlan);
    }
  }
  try { commit(undoPlan); toast('Change undone'); }
  catch (error) { toast(error.message); }
});

$('today-button').addEventListener('click', () => {
  const row = $(`day-${new Date().getDate()}`);
  closeSettings();
  if (!row) return;
  row.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  row.querySelector('button').focus({ preventScroll: true });
  row.classList.remove('flash');
  if (coinReduceMotion.matches) return;
  let last = window.scrollY, stable = 0;
  const settle = () => {
    stable = window.scrollY === last ? stable + 1 : 0;
    last = window.scrollY;
    if (stable >= 4) row.classList.add('flash');
    else requestAnimationFrame(settle);
  };
  requestAnimationFrame(settle);
});

function openPayday() {
  const recovering = $('recovery-dialog').open;
  const resetting = plan !== null && !recovering;
  $('payday-value').value = resetting ? plan.payDay : 25;
  $('payday-name').value = '';
  $('payday-amount').value = '';
  $('payday-amount').required = !resetting;
  $('payday-optional').hidden = !resetting;
  $('payday-cancel').hidden = !plan && !recovering;
  errorAt('payday-error');
  openSheet('payday-dialog');
}
$('payday-cancel').addEventListener('click', () => closeSheet('payday-dialog'));
$('payday-dialog').addEventListener('cancel', event => {
  if ($('payday-cancel').hidden) event.preventDefault();
});
// Blurring the amount moves the dialog as the keypad closes. Keep the
// tapped button under the pointer until the browser delivers its click.
$('payday-form').addEventListener('pointerdown', event => {
  if (event.target.closest('button') && document.activeElement === $('payday-amount')) event.preventDefault();
});
$('payday-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!$('payday-dialog').open) return;
  const payDay = Number($('payday-value').value);
  const name = $('payday-name').value.trim();
  const amount = $('payday-amount');
  const rawAmount = amount.value.trim();
  const entries = {};
  try {
    if (rawAmount || name || amount.required) {
      const cents = rawAmount ? moneyToCents(rawAmount) : 0;
      if (cents <= 0) throw new Error('Enter a pay amount greater than zero.');
      entries[payDay] = [{ id: newId(), name: name || 'Pay', cents }];
    }

    // Replace the plan once, only after the complete payday has validated.
    const recovering = $('recovery-dialog').open;
    const previous = recovering ? null : plan;
    commit({ version: 2, payDay, entries }, { recovery: recovering || previous !== null });
    clearDrafts();
    closeSheet('payday-dialog');
    if (recovering) closeSheet('recovery-dialog');
    window.scrollTo?.({ top: 0, behavior: 'instant' });
    toast(previous ? 'Plan reset' : 'Saved', previous);
  } catch (error) {
    errorAt('payday-error', error.message);
    amount.focus();
    $('payday-error').scrollIntoView({ block: 'nearest' });
  }
});
$('recovery-dialog').addEventListener('cancel', event => event.preventDefault());

$('recovery-retry').addEventListener('click', () => location.reload());

function confirmAction(title, description, label, action) {
  $('confirm-title').textContent = title;
  $('confirm-description').textContent = description;
  $('confirm-proceed').textContent = label;
  confirmationAction = action;
  errorAt('confirm-error');
  openSheet('confirm-dialog');
  $('confirm-cancel').focus();
}
$('confirm-cancel').addEventListener('click', () => closeSheet('confirm-dialog'));
$('confirm-form').addEventListener('submit', event => {
  event.preventDefault();
  try { confirmationAction(); closeSheet('confirm-dialog'); }
  catch (error) { errorAt('confirm-error', error.message); }
});

function previousPlan() {
  try {
    const backup = JSON.parse(localStorage.getItem(RECOVERY_KEY));
    return validatePlan(JSON.parse(backup.current));
  } catch { return null; }
}
$('restore-button').addEventListener('click', () => {
  closeSettings(true);
  const backup = previousPlan();
  if (!backup) return toast('No previous plan available');
  confirmAction('Restore previous plan?', 'Replaces this plan and clears unfinished edits.', 'Restore', () => {
    const previous = plan;
    commit(backup);
    clearDrafts();
    toast('Plan restored', previous);
  });
});

$('reset-button').addEventListener('click', () => {
  closeSettings(true);
  if (!plan) return;
  confirmAction('Reset plan?', 'Saving your new payday will clear all current items and unfinished edits.', 'Continue', openPayday);
});
$('recovery-reset').addEventListener('click', () => confirmAction('New plan?', 'Replaces the current plan. Existing data will be kept as a recovery copy.', 'Continue', () => {
  lastSaved = localStorage.getItem(DATA_KEY);
  openPayday();
}));

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('scroll', () => activeNameAutocomplete?.position(), { passive: true });
  dialog.addEventListener('close', () => { if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open'); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) return;
    if (dialog.id === 'editor-dialog') requestEditorClose();
    else if (dialog.id === 'payday-dialog' && !$('payday-cancel').hidden) closeSheet(dialog.id);
    else if (['confirm-dialog', 'appearance-dialog', 'item-dialog'].includes(dialog.id)) closeSheet(dialog.id);
  });
}

window.addEventListener('storage', event => {
  if (event.key?.startsWith('budgetDraftV2:')) {
    const day = Number(event.key.split(':')[1]);
    if (!$('editor-dialog').open || day !== editingDay) loadDraft(day);
    return;
  }
  if (event.key !== DATA_KEY && event.key !== null) return;
  try {
    const loaded = loadPlan(localStorage);
    plan = loaded.plan;
    lastSaved = localStorage.getItem(DATA_KEY);
    render();
    // Keep an unsaved draft visible, but do not let it overwrite the newer plan.
    if ($('editor-dialog').open) {
      editorStale = true;
      errorAt('editor-error', 'Plan changed in another Budget window. Draft retained; close and reopen before saving.');
    }
    if ($('item-dialog').open) closeSheet('item-dialog');
    if ($('confirm-dialog').open) closeSheet('confirm-dialog');
    if ($('payday-dialog').open) closeSheet('payday-dialog');
    if ($('recovery-dialog').open) closeSheet('recovery-dialog');
    if (plan) toast('Updated in another window');
    else openPayday();
  } catch { showRecovery('The saved plan changed and could not be read.'); }
});

function showRecovery(message) {
  errorAt('recovery-error', message);
  openSheet('recovery-dialog');
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && new Date().getDate() !== lastToday) {
    lastToday = new Date().getDate();
    render();
  }
});

// Fit the active dialog into the visible area when a decimal keypad opens.
if (window.visualViewport) {
  const viewport = window.visualViewport;
  let field;
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'keyboard-done';
  done.textContent = 'Done';
  function dismissKeypad() {
    field?.closest('dialog')?.classList.remove('number-entry');
    done.remove();
    field = null;
  }
  function positionKeypad() {
    if (!field) return;
    const dialog = field.closest('dialog');
    if (!dialog?.open) return dismissKeypad();
    const keyboard = window.innerHeight - viewport.height > 100 && viewport.scale === 1;
    dialog.classList.toggle('number-entry', keyboard);
    if (!keyboard) return done.remove();
    dialog.style.setProperty('--visible-height', viewport.height + 'px');
    dialog.style.setProperty('--keyboard-inset', Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + 'px');
    // Payday already has a single Save action. Keep it visible above the keypad.
    const payday = dialog.id === 'payday-dialog';
    if (!payday && !done.isConnected) dialog.append(done);
    const actions = payday ? dialog.querySelector('.confirm-actions') : done;
    const rect = field.getBoundingClientRect();
    if (rect.bottom > actions.getBoundingClientRect().top || rect.top < viewport.offsetTop) {
      field.scrollIntoView({ block: 'center' });
    }
  }
  done.addEventListener('pointerdown', event => event.preventDefault());
  done.addEventListener('click', () => {
    field?.blur();
    dismissKeypad();
  });
  document.addEventListener('keydown', event => {
    if (field && field !== $('payday-amount') && event.target === field && event.key === 'Enter') {
      event.preventDefault();
      field.blur();
    }
  });
  document.addEventListener('focusin', event => {
    if (event.target.inputMode !== 'decimal') return;
    field = event.target;
    field.enterKeyHint = 'done';
    positionKeypad();
  });
  document.addEventListener('focusout', event => {
    if (event.target === field && event.relatedTarget !== done) dismissKeypad();
    if (event.target === done) dismissKeypad();
  });
  viewport.addEventListener('resize', positionKeypad);
  viewport.addEventListener('scroll', positionKeypad);
}

async function prepareOffline() {
  if (!('serviceWorker' in navigator)) return;
  // Local preview always loads current source; deployed iPhone installs stay offline-capable.
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return;
  try {
    const workers = navigator.serviceWorker;
    let controlled = Boolean(workers.controller);
    let reload = false;
    let registration;
    const applyWhenIdle = () => {
      if (document.hidden || document.querySelector('dialog[open]') || undoPlan || !settingsMenu.hidden) return;
      if (reload) {
        reload = false;
        location.reload();
      } else registration?.waiting?.postMessage('ACTIVATE');
    };
    workers.addEventListener?.('controllerchange', () => {
      reload = controlled;
      controlled = true;
      applyWhenIdle();
    });
    registration = await workers.register('./sw.js');
    function watchInstall() {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') applyWhenIdle();
      });
    }
    registration.addEventListener('updatefound', watchInstall);
    watchInstall();
    applyWhenIdle();
    const check = () => {
      if (!document.hidden) registration.update().catch(() => {});
      applyWhenIdle();
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.setInterval(check, 3600000);
    for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', applyWhenIdle);
    new MutationObserver(applyWhenIdle).observe($('toast'), { attributes: true, attributeFilter: ['hidden'] });
    new MutationObserver(applyWhenIdle).observe(settingsMenu, { attributes: true, attributeFilter: ['hidden'] });
  }
  catch { /* Retry offline installation on the next online launch. */ }
}

try {
  const loaded = loadPlan(localStorage);
  plan = loaded.plan;
  lastSaved = localStorage.getItem(DATA_KEY);
  if (plan) render();
  else openPayday();
} catch { showRecovery('Storage unavailable or saved data invalid. Retry or reset.'); }
prepareOffline();
