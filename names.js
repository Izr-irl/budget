export const NAME_SUGGESTIONS = Object.freeze([
  'Salary', 'Pay', 'Other income', 'Mortgage', 'Loan repayment', 'Credit card',
  'Car payment', 'Car insurance', 'Home insurance', 'Health insurance',
  'Electricity', 'Broadband', 'Mobile', 'Savings', 'Netflix', 'Prime',
  'Apple TV', 'HBO', 'PlayStation', 'Kindle', 'Paramount', 'NowTV',
  'Disney+', 'Spotify', 'YouTube Premium', 'iCloud', 'ChatGPT',
  'Bin collection', 'Mortgage protection', 'Life insurance', 'Pet insurance',
  'Gym', 'Microsoft', 'Medical'
]);

const normalize = value => value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

// A single insertion, deletion, substitution, or adjacent letter swap.
function oneTypo(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const differences = [];
    for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) differences.push(index);
    return differences.length <= 1 || (differences.length === 2 && differences[1] === differences[0] + 1 && a[differences[0]] === b[differences[1]] && a[differences[1]] === b[differences[0]]);
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let first = 0;
  while (first < short.length && short[first] === long[first]) first++;
  return short.slice(first) === long.slice(first + 1);
}

function score(query, name) {
  const compact = name.replaceAll(' ', '');
  if (name === query || compact === query) return 0;
  if (name.startsWith(query) || compact.startsWith(query)) return 1;
  const words = name.split(' ');
  if (words.some(word => word.startsWith(query))) return 2;
  if (query.length >= 3 && (name.includes(query) || compact.includes(query))) return 3;
  if (query.length < 4) return Infinity;
  for (const word of [name, compact, ...words]) {
    for (const length of [query.length, query.length - 1, query.length + 1]) {
      if (length <= word.length && oneTypo(query, word.slice(0, length))) return 4;
    }
  }
  return Infinity;
}

export function suggestNames(value, existing = [], catalog = NAME_SUGGESTIONS) {
  const query = normalize(String(value));
  if (!query) return [];
  const candidates = new Map();
  for (const name of [...existing, ...catalog]) {
    if (typeof name !== 'string' || !name.trim()) continue;
    const normalized = normalize(name);
    const key = normalized.replaceAll(' ', '');
    if (!candidates.has(key)) candidates.set(key, { name: name.trim(), normalized, order: candidates.size });
  }
  return [...candidates.values()].map(item => ({ ...item, rank: score(query, item.normalized) }))
    .filter(item => Number.isFinite(item.rank))
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, 5).map(item => item.name);
}
