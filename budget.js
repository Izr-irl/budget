export const DATA_KEY = 'budgetAppDataV2';
export const LEGACY_KEY = 'budgetAppData';
export const LEGACY_BACKUP_KEY = 'budgetAppDataV1Backup';
export const RECOVERY_KEY = 'budgetAppRecovery';
const MAX_CENTS = 100_000_000_000;

export function moneyToCents(value) {
  const match = String(value).trim().replace(',', '.').match(/^([+-]?)(\d{1,12})(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error('Enter an amount with up to two decimal places.');
  const cents = (Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'))) * (match[1] === '-' ? -1 : 1);
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_CENTS) throw new Error('That amount is too large.');
  return cents;
}

export function validatePlan(value) {
  if (!value || value.version !== 2 || !Number.isInteger(value.payDay) || value.payDay < 1 || value.payDay > 31 || !value.entries || typeof value.entries !== 'object' || Array.isArray(value.entries)) {
    throw new Error('This is not a valid Budget plan.');
  }
  const entries = {};
  const ids = new Set();
  for (const [day, items] of Object.entries(value.entries)) {
    if (!/^(?:[1-9]|[12]\d|3[01])$/.test(day) || !Array.isArray(items) || items.length > 1000) throw new Error('The plan contains an invalid day.');
    entries[day] = items.map(item => {
      if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 100 || ids.has(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 100 || !Number.isSafeInteger(item.cents) || Math.abs(item.cents) > MAX_CENTS) {
        throw new Error('The plan contains an invalid item.');
      }
      ids.add(item.id);
      return { id: item.id, name: item.name.trim(), cents: item.cents };
    });
    if (!entries[day].length) delete entries[day];
  }
  return { version: 2, payDay: value.payDay, entries };
}

export function migrateLegacy(value) {
  if (!value || !Number.isInteger(value.payDay) || value.payDay < 1 || value.payDay > 31 || !value.entries || typeof value.entries !== 'object' || Array.isArray(value.entries)) throw new Error('The saved v1 plan could not be read.');
  const entries = {};
  for (const [day, entry] of Object.entries(value.entries)) {
    if (!entry || typeof entry.name !== 'string') throw new Error('The saved v1 plan contains an invalid item.');
    let cents = moneyToCents(entry.amount);
    if (entry.type === '-') cents = -Math.abs(cents);
    else if (entry.type === '+') cents = Math.abs(cents);
    else if (entry.type !== '' && entry.type != null) throw new Error('The saved v1 plan contains an invalid item type.');
    entries[day] = [{ id: `v1-${day}`, name: entry.name, cents }];
  }
  return validatePlan({ version: 2, payDay: value.payDay, entries });
}

export function savePlan(storage, value) {
  const plan = validatePlan(value);
  // Persist first: a failed write must never appear to have succeeded in the UI.
  storage.setItem(DATA_KEY, JSON.stringify(plan));
  return plan;
}

export function loadPlan(storage) {
  const current = storage.getItem(DATA_KEY);
  if (current !== null) return { plan: validatePlan(JSON.parse(current)), migrated: false };
  const legacy = storage.getItem(LEGACY_KEY);
  if (legacy === null) return { plan: null, migrated: false };
  const plan = migrateLegacy(JSON.parse(legacy));
  if (storage.getItem(LEGACY_BACKUP_KEY) === null) storage.setItem(LEGACY_BACKUP_KEY, legacy);
  savePlan(storage, plan);
  return { plan, migrated: true };
}

export function summarize(plan) {
  let income = 0;
  let outgoings = 0;
  let balance = 0;
  const rows = [];
  // Keep the 31-day repeating template, including 29–31 in shorter months.
  const payDayIncome = (plan.entries[plan.payDay] || []).reduce((sum, item) => sum + Math.max(0, item.cents), 0);
  const allIncome = Object.values(plan.entries).flat().reduce((sum, item) => sum + Math.max(0, item.cents), 0);
  const reference = payDayIncome || allIncome;
  for (let offset = 0; offset < 31; offset++) {
    const day = ((plan.payDay - 1 + offset) % 31) + 1;
    const items = plan.entries[day] || [];
    const net = items.reduce((sum, item) => sum + item.cents, 0);
    for (const item of items) {
      if (item.cents >= 0) income += item.cents;
      else outgoings -= item.cents;
    }
    balance += net;
    rows.push({ day, items, net, balance, strength: reference ? Math.max(0, Math.min(1, balance / reference)) : 0 });
  }
  return { rows, income, outgoings, balance };
}

export function ordinal(day) {
  if (day % 100 >= 11 && day % 100 <= 13) return `${day}th`;
  return `${day}${({ 1: 'st', 2: 'nd', 3: 'rd' })[day % 10] || 'th'}`;
}

export function updateDay(plan, day, items, append = false) {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error('Choose a day from 1 to 31.');
  const entries = { ...plan.entries };
  const combined = append ? [...(entries[day] || []), ...items] : items;
  if (combined.length) entries[day] = combined;
  else delete entries[day];
  return validatePlan({ ...plan, entries });
}
