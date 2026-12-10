// Rétablir une page cachée et replier les zones du volet de gauche, sans navigateur : le plan dit d'avance les tables rouvertes et les pages qui reparaissent (sans toucher au brouillon),
// le geste est un seul pas à annuler, ce qui reste fermé par une règle qui n'est pas propre à la table est dit, et le pli des zones se garde dans l'onglet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { persistWork, resume } from '../js/app/state/resume.js';
import { NAV_ZONES, hiddenPages, pageChain, parentPage, visiblePages } from '../js/app/pages/pages-tree.js';
import { reopenPlan } from '../js/app/pages/reopen.js';
import { draftWithRestored, emptyDraft } from '../js/acl/rules/draft.js';

// [nom, retrait, tables]
const PAGES = [
  ['Racine', 0, ['Ouverte']],
  ['ParentFerme', 0, ['Fermee']],
  ['EnfantOuvert', 1, ['Ouverte']],
  ['Autre', 0, ['Ouverte']],
  ['Double', 0, ['Ouverte', 'Brouillon']],
  ['MemeTable', 0, ['Fermee']],
];
const TABLES = ['Ouverte', 'Fermee', 'Brouillon'];

// `extraRules` : des règles de plus (une règle de toutes les tables, par exemple).
function fakePort(extraRules = []) {
  const meta = {
    _grist_Tables: TABLES.map((tableId, i) => ({ id: i + 1, tableId })),
    _grist_Tables_column: TABLES.map((_, i) => ({ id: i + 1, parentId: i + 1, colId: 'Nom', type: 'Text', parentPos: 1 })),
    _grist_Views: PAGES.map(([name], i) => ({ id: i + 1, name })),
    _grist_Views_section: PAGES.flatMap(([, , tables], i) =>
      tables.map((table, j) => ({
        id: (i + 1) * 10 + j,
        parentId: i + 1,
        tableRef: TABLES.indexOf(table) + 1,
        parentKey: 'record',
        rawViewSectionRef: 900 + i,
      })),
    ),
    _grist_Views_section_field: [],
    _grist_Pages: PAGES.map(([, indentation], i) => ({ id: i + 1, viewRef: i + 1, pagePos: i + 1, indentation })),
    _grist_ACLResources: [
      { id: 1, tableId: '*', colIds: '*' },
      { id: 2, tableId: 'Fermee', colIds: '*' },
    ],
    _grist_ACLRules: [
      { id: 10, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
      { id: 20, resource: 2, rulePos: 2, aclFormula: 'user.Access != OWNER', permissionsText: '-R', memo: '' },
      ...extraRules,
    ],
    Ouverte: [],
    Fermee: [],
    Brouillon: [],
    PermissionsPlus: [],
  };
  return {
    fetchRows: async table => {
      if (!(table in meta)) throw new Error('inconnue');
      return meta[table];
    },
    apply: async () => {},
    getOption: async () => undefined,
    setOption: async () => {},
  };
}

const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };
async function loadedStore(extraRules) {
  const store = createStore(fakePort(extraRules));
  await store.load();
  store.set({ persona: EDITORS });
  return store;
}
const names = pages => pages.map(p => p.name);
const entryOf = (store, name) => hiddenPages(store, store.simulate()).find(e => e.page.name === name);

test("l'arbre : la page parente, et la chaîne jusqu'à la racine", async () => {
  const store = await loadedStore();
  const pages = store.state.schema.pages;
  const byName = name => pages.find(p => p.name === name);
  assert.equal(parentPage(pages, byName('EnfantOuvert')), byName('ParentFerme'));
  assert.equal(parentPage(pages, byName('Racine')), null);
  assert.deepEqual(names(pageChain(pages, byName('EnfantOuvert'))), ['EnfantOuvert', 'ParentFerme']);
  assert.deepEqual(names(pageChain(pages, byName('Autre'))), ['Autre']);
});

test('le brouillon rétabli : une copie, le choix ou la règle du document retirés', () => {
  const draft = { ...emptyDraft(), choices: [{ id: 'c1' }, { id: 'c2' }], removed: [5] };
  const after = draftWithRestored(draft, [{ choiceId: 'c1' }, { ruleId: 7 }, { ruleId: 5 }, {}]);
  assert.deepEqual(after.choices, [{ id: 'c2' }]);
  assert.deepEqual(after.removed, [5, 7], 'une règle déjà retirée ne se retire pas deux fois');
  assert.deepEqual(draft.choices.length + draft.removed.length, 3, 'le brouillon donné ne change pas');
});

test('le plan : la table fermée par une règle du document, les pages qui reparaissent, rien de touché au brouillon', async () => {
  const store = await loadedStore();
  const sim = store.simulate();
  assert.deepEqual(names(hiddenPages(store, sim).map(e => e.page)), ['ParentFerme', 'EnfantOuvert', 'MemeTable']);
  const before = JSON.stringify(store.state.draft);
  const plan = reopenPlan(store, sim, entryOf(store, 'ParentFerme'));
  assert.equal(plan.possible, true);
  assert.deepEqual(plan.stuck, []);
  assert.deepEqual(
    plan.reopened.map(t => [t.tableId, t.flags.map(f => f.ruleId)]),
    [['Fermee', [20]]],
  );
  assert.deepEqual(names(plan.appears), ['EnfantOuvert', 'MemeTable'], 'la branche et la page qui montre la même table reparaissent aussi');
  assert.equal(JSON.stringify(store.state.draft), before, 'dire le plan ne change pas le brouillon');
  assert.equal(store.canUndo(), false, "dire le plan n'est pas un geste à annuler");
});

test('une page sous une page cachée : il faut aussi rouvrir la table de sa page parente', async () => {
  const store = await loadedStore();
  const plan = reopenPlan(store, store.simulate(), entryOf(store, 'EnfantOuvert'));
  assert.equal(plan.possible, true);
  assert.deepEqual(
    plan.reopened.map(t => t.tableId),
    ['Fermee'],
  );
  assert.deepEqual(names(plan.appears), ['ParentFerme', 'MemeTable']);
});

test('rétablir : un seul geste, qui rouvre la table et rend les pages ; annuler les referme', async () => {
  const store = await loadedStore();
  const plan = reopenPlan(store, store.simulate(), entryOf(store, 'ParentFerme'));
  store.restoreItems(plan.reopened.flatMap(t => t.flags));
  assert.deepEqual(store.state.draft.removed, [20], 'la règle du document sera retirée à « Valider »');
  const shown = names(visiblePages(store, store.simulate()));
  for (const name of ['ParentFerme', 'EnfantOuvert', 'MemeTable']) assert.ok(shown.includes(name), `${name} est de retour`);
  assert.deepEqual(hiddenPages(store, store.simulate()), [], 'plus aucune page cachée');
  assert.equal(store.undo(), true);
  assert.deepEqual(store.state.draft.removed, []);
  assert.equal(store.canUndo(), false, 'un seul pas à annuler');
  assert.deepEqual(names(hiddenPages(store, store.simulate()).map(e => e.page)), ['ParentFerme', 'EnfantOuvert', 'MemeTable']);
});

test('une table fermée par un choix du brouillon : le plan retire ce choix', async () => {
  const store = await loadedStore();
  assert.equal(store.toggle({ effect: 'hide', scope: 'table', tableId: 'Brouillon' }), 'added');
  const entry = entryOf(store, 'Double');
  assert.deepEqual(entry.tables, ['Brouillon']);
  const plan = reopenPlan(store, store.simulate(), entry);
  assert.equal(plan.possible, true);
  assert.deepEqual(
    plan.reopened.map(t => [t.tableId, t.flags.map(f => Boolean(f.choiceId))]),
    [['Brouillon', [true]]],
  );
  assert.deepEqual(plan.appears, []);
  store.restoreItems(plan.reopened.flatMap(t => t.flags));
  assert.deepEqual(store.state.draft.choices, [], 'le choix du brouillon est retiré, pas une règle du document');
  assert.deepEqual(store.state.draft.removed, []);
});

test('une table fermée par une règle de toutes les tables : le geste pose une exception pour cette table, la règle du document reste', async () => {
  const closedByDefault = [{ id: 30, resource: 1, rulePos: 3, aclFormula: 'user.Access == EDITOR', permissionsText: '-R', memo: '' }];
  const store = await loadedStore(closedByDefault);
  const sim = store.simulate();
  assert.ok(hiddenPages(store, sim).length >= 4, 'toutes les pages sont cachées aux éditeurs');
  const plan = reopenPlan(store, sim, entryOf(store, 'Autre'));
  assert.equal(plan.possible, true, 'la page se rétablit : une exception pour sa table suffit');
  assert.deepEqual(plan.stuck, []);
  assert.deepEqual(
    plan.reopened.map(t => [t.tableId, t.flags.map(f => [f.docWide, f.grant])]),
    [['Ouverte', [[true, 'R']]]],
  );
  store.restoreItems(plan.reopened.flatMap(t => t.flags));
  assert.deepEqual(store.state.draft.removed, [], 'la règle de toutes les tables reste en place : elle vaut pour les autres tables');
  assert.deepEqual(
    store.state.draft.rules.map(r => [r.tableId, r.permissionsText, r.tail, r.aclFormula]),
    [['Ouverte', '+R', true, 'user.Access == EDITOR']],
  );
  assert.equal(store.simulate().tables.get('Ouverte').hidden, false, 'la table est ouverte aux éditeurs');
  assert.equal(store.canUndo(), true);
  store.undo();
  assert.deepEqual(store.state.draft.rules, [], 'un seul pas à annuler');
});

test('les zones du volet : un clic les replie, un autre les déplie, une zone inconnue est refusée au rechargement', async () => {
  const sessions = new Map();
  globalThis.window = {
    sessionStorage: {
      getItem: key => (sessions.has(key) ? sessions.get(key) : null),
      setItem: (key, value) => sessions.set(key, String(value)),
      removeItem: key => sessions.delete(key),
    },
  };
  try {
    const store = await loadedStore();
    assert.deepEqual([...store.state.zonesFolded], [], 'au départ, tout est ouvert');
    let drawn = 0;
    store.subscribe(() => drawn++);
    store.toggleZone('pages');
    store.toggleZone('tables');
    assert.deepEqual([...store.state.zonesFolded], ['pages', 'tables']);
    assert.equal(drawn, 2, 'chaque pli redessine le volet');
    store.toggleZone('tables');
    assert.deepEqual([...store.state.zonesFolded], ['pages']);

    persistWork(store.state);
    const reloaded = await loadedStore();
    await resume(reloaded);
    assert.deepEqual(
      [...reloaded.state.zonesFolded],
      ['pages'],
      'le pli survit au rechargement du widget (Grist le recharge après « Valider »)',
    );

    sessions.set('pp.doc.view', JSON.stringify({ persona: EDITORS, zonesFolded: ['pages', 'inconnue', 42, 'orphans'] }));
    const forged = await loadedStore();
    await resume(forged);
    assert.deepEqual([...forged.state.zonesFolded], ['pages', 'orphans'], 'seules les zones connues sont reprises');
    assert.deepEqual(NAV_ZONES, ['orphans', 'pages', 'tables']);
  } finally {
    delete globalThis.window;
  }
});
