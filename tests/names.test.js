import test from 'node:test';
import assert from 'node:assert/strict';
import { NAME_SUGGESTIONS, suggestNames } from '../names.js';

test('the agreed catalog includes specific services and excludes variable expense placeholders', () => {
  for (const name of ['Pay', 'Netflix', 'Prime', 'Apple TV', 'HBO', 'PlayStation', 'Kindle', 'Paramount', 'NowTV', 'Microsoft', 'Medical']) assert.ok(NAME_SUGGESTIONS.includes(name));
  for (const name of ['Groceries', 'Fuel', 'Subscriptions']) assert.equal(NAME_SUGGESTIONS.includes(name), false);
});
test('empty fields do not open a long list, and results are capped at five', () => {
  assert.deepEqual(suggestNames(''), []);
  assert.deepEqual(suggestNames('   '), []);
  assert.ok(suggestNames('i').length <= 5);
});
test('exact and prefix matches take priority over internal matches', () => {
  assert.equal(suggestNames('pay')[0], 'Pay');
  assert.equal(suggestNames('net')[0], 'Netflix');
  assert.equal(suggestNames('flix')[0], 'Netflix');
  assert.ok(suggestNames('insurance').includes('Home insurance'));
});
test('service names match case, spacing, punctuation, and word boundaries', () => {
  assert.equal(suggestNames('NETFLIX')[0], 'Netflix');
  assert.equal(suggestNames('now tv')[0], 'NowTV');
  assert.equal(suggestNames('tv').includes('NowTV'), true);
  assert.equal(suggestNames('disney')[0], 'Disney+');
  assert.equal(suggestNames('icloud')[0], 'iCloud');
  assert.equal(suggestNames('medical')[0], 'Medical');
});
test('longer queries tolerate one typo or adjacent letter swap', () => {
  for (const query of ['netlfix', 'netfix', 'netfflix', 'metflix']) assert.ok(suggestNames(query).includes('Netflix'), query);
  assert.ok(suggestNames('morgage').includes('Mortgage'));
  assert.ok(suggestNames('medcal').includes('Medical'));
});
test('short and unrelated queries do not produce speculative fuzzy matches', () => {
  assert.deepEqual(suggestNames('xyz'), []);
  assert.deepEqual(suggestNames('nftlx'), []);
  assert.deepEqual(suggestNames('zebra'), []);
  assert.deepEqual(suggestNames('gy'), ['Gym']);
  assert.equal(suggestNames('nex').includes('Netflix'), false);
});
test('saved custom names are suggested, deduplicated and retain their spelling', () => {
  const existing = ['NETFLIX', 'netflix', 'Window cleaning', 'Medical'];
  assert.deepEqual(suggestNames('net', existing), ['NETFLIX']);
  assert.equal(suggestNames('window', existing)[0], 'Window cleaning');
  assert.equal(suggestNames('cleaning', existing)[0], 'Window cleaning');
  assert.equal(suggestNames('med', existing).filter(name => name === 'Medical').length, 1);
});
