// La règle « Tous les autres » (sans condition) doit rester la dernière de sa liste : Grist refuse sinon l'application entière (« ACLRule N invalid because listed after default rule »).
// Ces essais (sans navigateur) posent chaque geste du widget sur un document dont les règles écrites à la main finissent par « Tous les autres » (document, table, colonne, colonnes
// groupées), puis relisent les lignes que le lot d'actions laisserait dans le document comme Grist les lit. Le parcours dans un vrai Grist est dans test/reel/regles-defaut.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { checkBeforeApply, snapshot, validate } from '../js/app/actions/apply.js';
import { appendRules, isDefaultRule, misplacedDefaults, readModel } from '../js/acl/rules/model.js';
import { blockedBy, friendlyGristError } from '../js/app/state/role.js';

// Le modèle d'une liste de règles : un groupe de ressources, chacune avec ses règles `[condition, droits]` dans l'ordre.
const PLAN = {
  '*|*': [
    ['user.Access == OWNER', '+CRUDS'],
    ['', '+CRUD-S'],
  ],
  'Projets|Salaire': [
    ['user.Access == OWNER', '+RU'],
    ['', '-U'],
  ],
  'Projets|Nom,Statut': [
    ['user.Access == EDITOR', '-U'],
    ['', '+R'],
  ],
  'Projets|*': [
    ['user.Access == OWNER', '+CRUD'],
    ['', '+R-CUD'],
  ],
};

// Les lignes de _grist_ACLResources et de _grist_ACLRules d'un tel plan, avec des identifiants hauts et épars (un document dont on a déjà beaucoup changé les règles).
function rowsOf(plan) {
  const resources = [];
  const rules = [];
  let pos = 0;
  Object.entries(plan).forEach(([key, list], i) => {
    const [tableId, colIds] = key.split('|');
    resources.push({ id: 10 + i, tableId, colIds });
    list.forEach(([aclFormula, permissionsText]) => {
      pos += 1;
      rules.push({ id: 100 + pos * 3, resource: 10 + i, rulePos: pos, aclFormula, permissionsText, memo: '' });
    });
  });
  return { resources, rules };
}

// Un faux document : ces règles, une table « Projets » de trois colonnes, et un port qui garde ce qu'on lui envoie.
function documentWith(plan) {
  const { resources, rules } = rowsOf(plan);
  const meta = {
    _grist_Tables: [{ id: 1, tableId: 'Projets' }],
    _grist_Tables_column: ['Nom', 'Salaire', 'Statut'].map((colId, i) => ({
      id: i + 1,
      parentId: 1,
      colId,
      type: 'Text',
      parentPos: i + 1,
    })),
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: resources,
    _grist_ACLRules: rules,
    Projets: [{ id: 1, Nom: 'a', Salaire: 1, Statut: 'Ok' }],
  };
  const sent = [];
  return {
    sent,
    async fetchRows(t) {
      if (!(t in meta)) throw new Error('inconnue');
      return meta[t];
    },
    async apply(actions) {
      sent.push(...actions);
    },
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}

// Où Grist range les lignes qu'on insère dans une colonne « PositionNumber » (sandbox/grist/relabeling.py) : la valeur écrite n'est qu'un REPÈRE. Grist cherche entre quelles lignes
// elle tombe (`bisect_left`) et choisit lui-même, entre ces deux voisines, une valeur régulièrement répartie (ou une unité après la dernière) ; plusieurs valeurs qui tombent au même
// endroit sont posées ensemble. `rows` : les lignes déjà là, `hints` : les repères demandés ; rend les positions que Grist donnerait, dans l'ordre des repères.
function placed(rows, hints) {
  const keys = rows.map(r => r.rulePos).sort((a, b) => a - b);
  const groups = new Map();
  hints.forEach((hint, i) => {
    const index = keys.filter(k => k < hint).length;
    groups.set(index, [...(groups.get(index) || []), { hint, i }]);
  });
  const out = [];
  for (const [index, list] of groups) {
    const before = index > 0 ? keys[index - 1] : 0;
    const after = index < keys.length ? keys[index] : before + list.length + 1;
    list
      .sort((a, b) => a.hint - b.hint)
      .forEach((item, k) => {
        out[item.i] = before + ((after - before) * (k + 1)) / (list.length + 1);
      });
  }
  return out;
}

// Ce que Grist garderait après ces actions (UpdateRecord, BulkRemoveRecord, BulkAddRecord sur les règles et les ressources), lu comme lui : les positions rangées comme plus haut,
// les règles de chaque ressource dans l'ordre de rulePos, et le refus d'une règle qui suit une règle sans condition.
function grist(current, actions) {
  const resources = new Map(current.resources.map(r => [r.id, { ...r }]));
  const rules = new Map(current.rules.map(r => [r.id, { ...r }]));
  const newIds = new Map();
  let nextId = 1000;
  const idOf = (table, id) => (id < 0 ? newIds.get(`${table}${id}`) : id);
  for (const [name, table, ids, values] of actions) {
    const rows = table === '_grist_ACLResources' ? resources : table === '_grist_ACLRules' ? rules : null;
    if (!rows) continue;
    if (name === 'BulkRemoveRecord') ids.forEach(id => rows.delete(id));
    if (name === 'UpdateRecord') {
      const change = { ...values };
      if ('rulePos' in change) change.rulePos = placed([...rows.values()], [change.rulePos])[0];
      Object.assign(rows.get(ids), change);
    }
    if (name === 'BulkAddRecord') {
      const positions = values.rulePos ? placed([...rows.values()], values.rulePos) : [];
      ids.forEach((id, i) => {
        const row = { id: nextId++ };
        if (id !== null) newIds.set(`${table}${id}`, row.id);
        for (const [col, list] of Object.entries(values)) row[col] = list[i];
        if (values.rulePos) row.rulePos = positions[i];
        rows.set(row.id, row);
      });
    }
  }
  const resolved = [...rules.values()].map(r => ({ ...r, resource: idOf('_grist_ACLResources', r.resource) }));
  const byResource = new Map();
  for (const rule of resolved.sort((a, b) => a.rulePos - b.rulePos)) {
    if (rule.userAttributes) continue;
    if (!byResource.has(rule.resource)) byResource.set(rule.resource, []);
    const body = byResource.get(rule.resource);
    if (body.length && !body[body.length - 1].aclFormula) throw new Error(`ACLRule ${rule.id} invalid because listed after default rule`);
    body.push(rule);
  }
  return byResource;
}

// Les règles de chaque ressource, dans l'ordre où Grist les lit, comme `formule|droits` : `kept` (voir `grist`) et le modèle voulu doivent dire la même chose, ressource par ressource.
function sameOrder(store, kept) {
  const wanted = store.pending().next;
  const resources = new Map(store.state.rules.resources.map(r => [r.id, r]));
  const byKey = new Map();
  for (const [id, body] of kept) {
    const res = resources.get(id);
    if (res)
      byKey.set(
        `${res.tableId}|${res.colIds}`,
        body.map(r => `${r.aclFormula}|${r.permissionsText}`),
      );
  }
  for (const res of wanted.resources) {
    const key = `${res.tableId}|${res.colIds === '*' ? '*' : res.colIds.join(',')}`;
    if (!byKey.has(key)) continue; // une ressource nouvelle : son identifiant n'est pas celui d'un document encore ici
    assert.deepEqual(
      byKey.get(key),
      res.rules.map(r => `${r.aclFormula}|${r.permissionsText}`),
      `l'ordre des règles de ${key}`,
    );
  }
}

const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };
const col = (effect, colId) => ({ effect, scope: 'column', tableId: 'Projets', colId });
const table = effect => ({ effect, scope: 'table', tableId: 'Projets' });
const rows = (effect, id = 2) => ({
  effect,
  scope: 'rows',
  tableId: 'Projets',
  condition: `$id == ${id}`,
  conditionText: `la ligne n° ${id}`,
  rowId: id,
});

// Chaque geste du widget, posé seul puis plusieurs ensemble ; `Aucun` : ce que le document refuse déjà ne donne pas de choix (on l'accepte).
const GESTURES = [
  ['cacher la table', [table('hide')]],
  ['cacher une colonne', [col('hide', 'Salaire')]],
  ['cacher une colonne groupée', [col('hide', 'Nom')]],
  ['lecture seule de la table', [table('readonly')]],
  ['plus de modification sur une colonne', [col('noupdate', 'Salaire')]],
  ['plus de modification sur une colonne groupée', [col('noupdate', 'Statut')]],
  ['plus d’ajout', [table('nocreate')]],
  ['plus de suppression', [table('nodelete')]],
  ['cacher des lignes', [rows('hide')]],
  ['rien sauf ça : lire une colonne', [col('onlyread', 'Nom')]],
  ['rien sauf ça : modifier une colonne qui a un défaut', [col('onlyupdate', 'Salaire')]],
  ['rien sauf ça : modifier une colonne groupée', [col('onlyupdate', 'Nom')]],
  ['rien sauf ça : supprimer des lignes', [rows('onlydelete')]],
  ['rien sauf ça : des lignes', [rows('onlyread')]],
  ['rien sauf ça : plusieurs colonnes', [col('onlyupdate', 'Salaire'), col('onlyread', 'Nom'), col('hide', 'Statut')]],
];

for (const [name, specs] of GESTURES) {
  test(`règles « Tous les autres » à la main : ${name} ne pose aucune règle après le défaut`, async () => {
    const port = documentWith(PLAN);
    const store = createStore(port);
    await store.load();
    store.set({ persona: { ...EDITORS } });
    for (const spec of specs) store.toggle(spec);
    const next = store.pending().next;
    assert.deepEqual(
      misplacedDefaults(next).map(m => m.rule.aclFormula),
      [],
      'le modèle voulu garde « Tous les autres » en dernier',
    );
    // Les actions, relues comme Grist : pas d'erreur, et chaque défaut du document est toujours là, en dernier.
    const kept = grist(store.state.rules, store.pending().actions);
    sameOrder(store, kept);
    const defaults = [...kept.values()].filter(body => isDefaultRule(body[body.length - 1])).length;
    // (une colonne qui sort d'une ressource groupée en emporte une copie : il peut y en avoir plus, jamais moins)
    assert.ok(
      defaults >= Object.values(PLAN).filter(list => list[list.length - 1][0] === '').length,
      'aucune règle « Tous les autres » perdue',
    );
    assert.deepEqual(
      checkBeforeApply(store).issues.map(i => i.code + ': ' + i.text),
      [],
    );
  });
}

test('rien sauf ça sur une colonne qui a un défaut : la règle de la colonne passe avant « Tous les autres » et après les règles précises', async () => {
  const store = createStore(documentWith(PLAN));
  await store.load();
  store.set({ persona: { ...EDITORS } });
  assert.equal(store.toggle(col('onlyupdate', 'Salaire')), 'added');
  const res = store.pending().next.resources.find(r => r.tableId === 'Projets' && r.colIds.join() === 'Salaire');
  assert.deepEqual(
    res.rules.map(r => [r.aclFormula, r.permissionsText]),
    [
      ['user.Access == OWNER', '+RU'],
      ['user.Access == EDITOR', '+U'],
      ['', '-U'],
    ],
    'les propriétaires d’abord, le choix, puis le défaut du document',
  );
  // Et la simulation le sait : les éditeurs modifient la colonne (le choix passe avant le défaut), pas les autres colonnes (refusées sur la table).
  const view = store.simulate().tables.get('Projets');
  assert.ok(!view.hiddenColumns.includes('Salaire'));
});

test('appendRules : à la fin, ou juste avant la règle « Tous les autres »', () => {
  const rule = formula => ({ aclFormula: formula });
  assert.deepEqual(appendRules([], [rule('a')]), [rule('a')]);
  assert.deepEqual(appendRules([rule('x')], [rule('a'), rule('b')]), [rule('x'), rule('a'), rule('b')]);
  assert.deepEqual(appendRules([rule('x'), rule('')], [rule('a'), rule('b')]), [rule('x'), rule('a'), rule('b'), rule('')]);
  assert.deepEqual(appendRules([rule('')], [rule('a')]), [rule('a'), rule('')]);
  assert.deepEqual(appendRules([rule('x'), rule('')], []), [rule('x'), rule('')], 'rien à ajouter : rien ne bouge');
});

test('misplacedDefaults : nomme les règles qui suivent un défaut', () => {
  const model = readModel(
    [{ id: 1, tableId: 'Projets', colIds: '*' }],
    [
      { id: 1, resource: 1, rulePos: 1, aclFormula: '', permissionsText: '+R' },
      { id: 2, resource: 1, rulePos: 2, aclFormula: 'user.Access == EDITOR', permissionsText: '-U' },
    ],
  );
  assert.deepEqual(
    misplacedDefaults(model).map(m => m.rule.id),
    [2],
  );
  assert.deepEqual(misplacedDefaults({ resources: [{ rules: [{ aclFormula: 'a' }, { aclFormula: '' }] }] }), []);
});

test('le refus de Grist « listed after default rule » est dit en français, avec la règle et le geste', () => {
  const said = friendlyGristError('{"error":"ACLRule 105 invalid because listed after default rule"}');
  assert.doesNotMatch(said, /listed after|invalid because/, 'pas le texte brut de Grist');
  assert.match(said, /la règle n° 105 se trouve après la règle « Tous les autres »/);
  assert.match(said, /Rien n'a été modifié/);
  assert.match(said, /« Règles d'accès »/);
});

test("une sauvegarde qui mettrait une règle après « Tous les autres » : « Valider » le dit d'avance, avec le geste, et n'envoie rien à Grist", async () => {
  const port = documentWith({ 'Projets|*': [['user.Access == OWNER', '+CRUD']] });
  const store = createStore(port);
  await store.load();
  const bad = rowsOf({
    'Projets|*': [
      ['', '+R-CUD'],
      ['user.Access == EDITOR', '-U'],
    ],
  });
  store.setRestore({ ...bad });
  const check = checkBeforeApply(store);
  const why = blockedBy(store, check);
  assert.equal(why.code, 'default-order');
  assert.equal(why.fix, 'undo');
  assert.match(why.text, /Dans les règles de la table « Projets », une règle viendrait après la règle « Tous les autres »/);
  assert.match(why.text, /Annulez le dernier changement/);
  assert.match(why.short, /^dans les règles de la table « Projets », une règle passerait après « Tous les autres »$/);
  const result = await validate(store, port, { backup: false });
  assert.equal(result.ok, false);
  assert.match(result.error, /une règle sans condition doit rester la dernière/);
  assert.deepEqual(port.sent, [], "rien n'est envoyé à Grist");
  assert.equal(snapshot(store.state).rules.length, 1, 'le document reste intact');
});

// Un document que le widget a déjà modifié plusieurs fois : Grist range chaque règle ajoutée entre ses voisines, les positions sont devenues décimales et irrégulières (dans cet
// ordre, avec ces identifiants : le document d'un essai aléatoire où Grist a refusé « ACLRule 13 invalid because listed after default rule »).
const MESSY = {
  resources: [
    { id: 1, tableId: '*', colIds: '*' },
    { id: 2, tableId: 'Projets', colIds: 'Salaire' },
    { id: 3, tableId: 'Projets', colIds: 'Nom' },
    { id: 4, tableId: 'Projets', colIds: '*' },
    { id: 5, tableId: 'Taches', colIds: '*' },
  ],
  rules: [
    [1, 1, 1, '', ''],
    [2, 1, 2, 'user.Access == OWNER', '+CRUDS'],
    [3, 2, 3, 'user.Access == OWNER', '+RU'],
    [13, 2, 3.9404296875, 'user.Access == EDITOR and $id == 1', '+U'],
    [15, 2, 4.84423828125, 'user.Access == EDITOR', '+U'],
    [4, 2, 6.4639892578125, '', '-U'],
    [5, 3, 7.02069091796875, 'user.Access == OWNER', '+RU'],
    [6, 3, 7.514190673828125, '', '+R'],
    [21, 4, 8.626686096191406, 'user.Access == EDITOR', '-D'],
    [17, 4, 9.739181518554688, 'user.Access != OWNER', '-RU'],
    [16, 4, 11.197006225585938, 'user.Access == EDITOR and $id == 3', '-U'],
    [7, 4, 14.140625, 'user.Access == OWNER', '+CRUD'],
    [8, 4, 15.0625, '', '+CRUD'],
    [9, 5, 17.5, 'user.Access == OWNER', '+CRUD'],
    [10, 5, 18.5, '', '+R-CUD'],
  ].map(([id, resource, rulePos, aclFormula, permissionsText]) => ({ id, resource, rulePos, aclFormula, permissionsText, memo: '' })),
};
MESSY.rules[0] = {
  ...MESSY.rules[0],
  userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' }),
};

async function messyStore() {
  const port = documentWith({});
  const meta = { ...MESSY };
  const source = {
    ...port,
    async fetchRows(t) {
      if (t === '_grist_ACLResources') return meta.resources;
      if (t === '_grist_ACLRules') return meta.rules;
      return port.fetchRows(t);
    },
  };
  const store = createStore(source);
  await store.load();
  store.set({ persona: { ...EDITORS } });
  return store;
}

test('positions décimales laissées par des lots précédents : un retrait ne remet aucune règle après « Tous les autres »', async () => {
  const store = await messyStore();
  store.removeExisting(15);
  const actions = store.pending().actions;
  const kept = grist(store.state.rules, actions);
  sameOrder(store, kept);
  assert.deepEqual(
    actions.map(a => a[0]),
    ['BulkRemoveRecord'],
    "les règles qui gardent leur ordre ne sont pas déplacées : rien d'autre qu'un retrait (réécrire leurs positions était ce qui les remettait dans le désordre)",
  );
});

test('positions décimales : une règle ajoutée entre deux autres, et des règles à la fin, gardent les règles voisines en place', async () => {
  const store = await messyStore();
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' });
  store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' });
  store.toggle({ effect: 'nodelete', scope: 'table', tableId: 'Projets' });
  const actions = store.pending().actions;
  const kept = grist(store.state.rules, actions);
  sameOrder(store, kept);
  assert.deepEqual(
    actions.filter(a => a[0] === 'UpdateRecord' && 'rulePos' in a[3]),
    [],
    'aucune règle déjà là ne change de position',
  );
  assert.equal(
    actions.filter(a => a[0] === 'BulkAddRecord' && a[1] === '_grist_ACLRules').length,
    1,
    'les règles nouvelles arrivent en un seul lot',
  );
});

test('un seul lot de règles neuves : leur ordre dans une même ressource est celui voulu, même dans un document où tout est à 0', async () => {
  // Un document écrit par un script sans positions : tout est à 0 ; le widget remet de l'ordre (tout est retiré, puis rajouté dans l'ordre voulu).
  const flat = { resources: MESSY.resources, rules: MESSY.rules.map(r => ({ ...r, rulePos: 0 })) };
  const port = documentWith({});
  const source = {
    ...port,
    async fetchRows(t) {
      if (t === '_grist_ACLResources') return flat.resources;
      if (t === '_grist_ACLRules') return flat.rules;
      return port.fetchRows(t);
    },
  };
  const store = createStore(source);
  await store.load();
  store.set({ persona: { ...EDITORS } });
  store.toggle({ effect: 'nodelete', scope: 'table', tableId: 'Projets' });
  const kept = grist(store.state.rules, store.pending().actions);
  sameOrder(store, kept);
});
