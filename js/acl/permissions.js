// Ensembles de droits, comme Grist (app/common/ACLPermissions.ts) : chaque droit vaut 'allow', 'deny',
// '' (pas dit), ou pendant l'évaluation sans ligne 'allowSome', 'denySome', 'mixed'.

export const BITS = { R: 'read', C: 'create', U: 'update', D: 'delete', S: 'schemaEdit' };
export const PROPS = ['read', 'create', 'update', 'delete', 'schemaEdit'];
const ALIASES = { all: '+CRUDS', none: '-CRUDS' };

export const emptySet = () => ({ read: '', create: '', update: '', delete: '', schemaEdit: '' });

export function parsePermissions(text) {
  const src = ALIASES[text] || String(text || '');
  const set = emptySet();
  let value = '';
  for (const ch of src) {
    if (ch === '+') value = 'allow';
    else if (ch === '-') value = 'deny';
    else if (!BITS[ch] || !value) throw new Error(`Invalid permissions specification ${JSON.stringify(text)}`);
    else set[BITS[ch]] = value;
  }
  return set;
}

// Des droits mal écrits (Grist les refuse, mais un document ancien peut les garder) valent « rien dit » : les relectures ne s'arrêtent pas pour eux.
export function lenientPermissions(text) {
  try {
    return parsePermissions(text);
  } catch (e) {
    return emptySet();
  }
}

export function permissionsToText(set) {
  let add = '';
  let remove = '';
  for (const ch of 'CRUDS') {
    if (set[BITS[ch]] === 'allow') add += ch;
    else if (set[BITS[ch]] === 'deny') remove += ch;
  }
  const text = (add ? `+${add}` : '') + (remove ? `-${remove}` : '');
  return text === '+CRUDS' ? 'all' : text === '-CRUDS' ? 'none' : text;
}

export const makePartial = set => map(set, v => (v === 'allow' ? 'allowSome' : v === 'deny' ? 'denySome' : v));

export function combine(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a === 'allowSome') return b === 'allowSome' || b === 'allow' ? b : 'mixed';
  if (a === 'denySome') return b === 'denySome' || b === 'deny' ? b : 'mixed';
  return a;
}

export function map(set, fn) {
  const out = {};
  for (const p of PROPS) out[p] = fn(set[p], p);
  return out;
}

export function mergeSets(sets, fn) {
  const out = {};
  for (const p of PROPS) out[p] = fn(sets.map(s => s[p]));
  return out;
}

export const mergePartial = (a, b) => mergeSets([a, b], ([x, y]) => combine(x, y));
export const toMixed = set => map(set, v => (v === 'allow' || v === 'mixed' ? v : 'deny'));
