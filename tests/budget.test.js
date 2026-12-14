import test from 'node:test';
import assert from 'node:assert/strict';
import { moneyToCents, validatePlan, migrateLegacy, loadPlan, savePlan, summarize, DATA_KEY, LEGACY_KEY, LEGACY_BACKUP_KEY, ordinal, updateDay } from '../budget.js';

const item = (id, name, cents) => ({ id, name, cents });
const example = () => ({ version: 2, payDay: 25, entries: { 25: [item('salary', 'Salary', 300000)], 1: [item('mortgage', 'Mortgage', -100000)], 5: [item('electricity', 'Electricity', -12345), item('refund', 'Refund', 345)] } });
class Storage {
  constructor(values = {}) { this.values = new Map(Object.entries(values)); }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
}

test('money preserves cents exactly, including decimal-comma input', () => {
  for (const [input, cents] of [['0.01',1],['12.34',1234],['12,34',1234],['0.1',10],['−2',null],['-12.34',-1234],['100',10000],['0',0]]) {
    if (cents === null) assert.throws(() => moneyToCents(input));
    else assert.equal(moneyToCents(input), cents);
  }
  assert.equal(moneyToCents('0.10') + moneyToCents('0.20'), 30);
});
test('malformed, overprecise and unsafe amounts are rejected', () => {
  for (const value of ['', ' ', '1.005', '1e3', 'Infinity', 'NaN', '€5', '12abc', '1,234.56', '999999999999']) assert.throws(() => moneyToCents(value));
});
test('31 distinct days wrap from payday, independent of month length', () => {
  for (let day = 1; day <= 31; day++) {
    const { rows } = summarize({ version: 2, payDay: day, entries: {} });
    assert.equal(rows.length, 31);
    assert.equal(new Set(rows.map(row => row.day)).size, 31);
    assert.equal(rows[0].day, day);
    assert.equal(rows.at(-1).day, day === 1 ? 31 : day - 1);
  }
});
test('income, outgoings and balances account for separate mixed items on a day', () => {
  const summary = summarize(example());
  assert.equal(summary.income, 300345);
  assert.equal(summary.outgoings, 112345);
  assert.equal(summary.balance, 188000);
  assert.equal(summary.rows.find(row => row.day === 5).net, -12000);
  assert.equal(summary.rows.find(row => row.day === 5).items.length, 2);
});
test('blank days inherit balance and fade; negative balances stay negative and grey', () => {
  const plan = example();
  plan.entries[6] = [item('large', 'Large bill', -200000)];
  const { rows } = summarize(plan);
  assert.equal(rows[0].strength, 1);
  assert.equal(rows[1].strength, 1);
  assert.equal(rows.find(row => row.day === 2).strength, rows.find(row => row.day === 1).strength);
  assert.equal(rows.find(row => row.day === 6).balance, -12000);
  assert.equal(rows.find(row => row.day === 6).strength, 0);
});
test('changing payday reorders the plan without moving or losing items', () => {
  const original = example();
  const edited = validatePlan({ ...original, payDay: 10 });
  assert.deepEqual(edited.entries, original.entries);
  assert.equal(summarize(edited).balance, summarize(original).balance);
  assert.equal(summarize(edited).rows[0].day, 10);
});
test('v1 migration handles both separate signs and v1 signed-amount saves', () => {
  const plan = migrateLegacy({ payDay: 25, entries: {25:{name:'Salary',type:'+',amount:3000},1:{name:'Mortgage',type:'-',amount:1000},2:{name:'Broadband',type:'',amount:-55},3:{name:'Refund',type:'',amount:12.34}} });
  assert.equal(plan.entries[1][0].cents, -100000);
  assert.equal(plan.entries[2][0].cents, -5500);
  assert.equal(plan.entries[3][0].cents, 1234);
  assert.equal(summarize(plan).balance, 195734);
});
test('loading v1 preserves exact original data and never overwrites it', () => {
  const raw = JSON.stringify({payDay:25,entries:{25:{name:'Salary',type:'+',amount:3000}}});
  const storage = new Storage({[LEGACY_KEY]:raw});
  const loaded = loadPlan(storage);
  assert.equal(loaded.migrated, true);
  assert.equal(storage.getItem(LEGACY_KEY), raw);
  assert.equal(storage.getItem(LEGACY_BACKUP_KEY), raw);
  assert.equal(loadPlan(storage).migrated, false);
});
test('a malformed newer plan never silently falls back or overwrites saved data', () => {
  const storage = new Storage({[DATA_KEY]:'{broken', [LEGACY_KEY]:'{"payDay":1,"entries":{}}'});
  assert.throws(() => loadPlan(storage));
  assert.equal(storage.getItem(DATA_KEY), '{broken');
});
test('failed migration storage writes leave the original intact', () => {
  const raw = '{"payDay":1,"entries":{}}';
  const storage = new Storage({[LEGACY_KEY]:raw});
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => loadPlan(storage), /Quota/);
  assert.equal(storage.getItem(LEGACY_KEY), raw);
  assert.equal(storage.getItem(DATA_KEY), null);
});
test('storage round-trips independent entries, decimals and negative balances', () => {
  const plan = example();
  assert.deepEqual(loadPlan(new Storage({[DATA_KEY]:JSON.stringify(plan)})).plan, plan);
});
test('invalid saved plans are rejected, including bad dates, duplicate IDs and invalid amounts', () => {
  for (const bad of [null, [], {version:2,payDay:32,entries:{}}, {version:2,payDay:1,entries:{'32':[]}}, {version:2,payDay:1,entries:{'01':[]}}, {version:2,payDay:1,entries:{1:[item('x','Test',1),item('x','Duplicate',2)]}}, {version:2,payDay:1,entries:{1:[item('x','Test',1.5)]}}, {version:2,payDay:1,entries:{1:[item('x','',100)]}}]) assert.throws(() => validatePlan(bad));
});
test('save validates before touching storage', () => {
  const storage = new Storage({[DATA_KEY]:'original'});
  assert.throws(() => savePlan(storage, {payDay:1}));
  assert.equal(storage.getItem(DATA_KEY), 'original');
});
test('migration preserves previously merged names and zero net entries as-is', () => {
  const plan = migrateLegacy({payDay:1,entries:{1:{name:'Bill, Refund',type:'',amount:0}}});
  assert.equal(plan.entries[1][0].name, 'Bill, Refund');
  assert.equal(plan.entries[1][0].cents, 0);
});
test('date suffixes include the teens', () => {
  for (const [day, expected] of [[1,'1st'],[2,'2nd'],[3,'3rd'],[11,'11th'],[12,'12th'],[13,'13th'],[21,'21st'],[31,'31st']]) assert.equal(ordinal(day), expected);
});
test('adding to an occupied day appends instead of replacing existing items', () => {
  const original = example();
  const next = updateDay(original, 5, [item('new', 'New bill', -999)], true);
  assert.equal(original.entries[5].length, 2);
  assert.equal(next.entries[5].length, 3);
  assert.equal(summarize(next).balance, summarize(original).balance - 999);
});
test('editing one day leaves other dates untouched, and clearing removes its balance effects', () => {
  const original = example();
  const edited = updateDay(original, 5, [item('replacement', 'Replacement', -5000)]);
  assert.deepEqual(edited.entries[1], original.entries[1]);
  assert.equal(edited.entries[5].length, 1);
  const cleared = updateDay(edited, 5, []);
  assert.equal(cleared.entries[5], undefined);
  assert.equal(summarize(cleared).balance, 200000);
  assert.equal(original.entries[5].length, 2);
});
