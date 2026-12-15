// Ce que la page ne recalcule pas : la simulation et la relecture sont gardées tant que rien de ce dont elles dépendent ne change (js/app/state/memo.js), et le sont bien quand quelque chose change,
// y compris ce que le widget modifie en place (le brouillon, le type regardé). Un résultat gardé à tort serait pire qu'une page lente : chaque dépendance a son essai. Sans navigateur ni Grist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { idOf, memoized } from '../js/app/state/memo.js';
import { RowView, rowViews } from '../js/acl/formula/formula-eval.js';
import { Ruler } from '../js/acl/simulate/ruler.js';
import { readModel } from '../js/acl/rules/model.js';

test("un calcul gardé : même clé, même résultat sans recalcul ; autre clé, nouveau calcul ; le plus ancien part quand il y en a trop ; un échec n'est pas gardé", () => {
  let calls = 0;
  const twice = memoized(
    n => `k${n}`,
    n => ({ n, call: ++calls }),
    2,
  );
  const a = twice(1);
  assert.equal(twice(1), a, 'la même clé rend le même résultat');
  assert.equal(calls, 1);
  const b = twice(2);
  twice(1); // 1 redevient le plus récent : 2 est le plus ancien
  twice(3); // 2 part
  assert.equal(twice(1), a, 'celui qu’on vient de relire reste');
  assert.notEqual(twice(2), b, 'le plus ancien est parti : il se recalcule');
  let fails = 0;
  const flaky = memoized(
    () => 'k',
    () => {
      if (++fails === 1) throw new Error('boum');
      return fails;
    },
  );
  assert.throws(() => flaky(), /boum/);
  assert.equal(flaky(), 2, "l'échec n'est pas gardé : le calcul suivant repart");
  assert.equal(flaky(), 2, 'et celui qui a réussi, lui, est gardé');
  assert.equal(idOf({}) === idOf({}), false);
  const same = {};
  assert.equal(idOf(same), idOf(same), 'un objet garde son numéro');
  assert.equal(idOf(null), 'null');
});

// Un document de deux tables, des règles sur les lignes et un lien vers la table des personnes ; les lignes se lisent à la demande.
const RESOURCES = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: '*' },
];
const RULES = [
  {
    id: 9,
    resource: 1,
    rulePos: 1,
    aclFormula: '',
    permissionsText: '',
    userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' }),
  },
  { id: 10, resource: 2, rulePos: 2, aclFormula: 'user.Access != OWNER and $Statut == "Secret"', permissionsText: '-R', memo: '' },
];
function fakePort(counter = {}) {
  const column = (id, parentId, colId, type, pos) => ({ id, parentId, colId, type, parentPos: pos });
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Projets' },
      { id: 2, tableId: 'Personnes' },
    ],
    _grist_Tables_column: [
      column(1, 1, 'Nom', 'Text', 1),
      column(2, 1, 'Statut', 'Text', 2),
      column(3, 2, 'Email', 'Text', 1),
      column(4, 2, 'Groupes', 'ChoiceList', 2),
    ],
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: RESOURCES,
    _grist_ACLRules: RULES,
    Projets: [
      { id: 1, Nom: 'a', Statut: 'Ok' },
      { id: 2, Nom: 'b', Statut: 'Secret' },
    ],
    Personnes: [{ id: 1, Email: 'x@exemple.fr', Groupes: ['L', 'RH'] }],
  };
  return {
    async fetchRows(t) {
      counter[t] = (counter[t] || 0) + 1;
      if (!(t in meta)) throw new Error('inconnue');
      return meta[t];
    },
    async apply() {},
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}

const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };
async function loadedStore() {
  const store = createStore(fakePort());
  await store.load();
  store.set({ persona: { ...EDITORS } });
  await store.loadAllRows();
  return store;
}

test('la simulation et la relecture sont gardées tant que rien ne change, redessiner ou ouvrir un panneau ne les recalcule pas', async () => {
  const store = await loadedStore();
  const sim = store.simulate();
  const points = store.lint();
  store.set({ rulesOpen: true });
  store.set({ pin: 't|Projets', navFilter: 'x', detail: 'data' });
  store.emit();
  assert.equal(store.simulate(), sim, 'un panneau ouvert, une pastille épinglée, une recherche : rien à recalculer');
  assert.equal(store.lint(), points);
});

test('le brouillon est modifié en place par les gestes : la simulation et la relecture suivent', async () => {
  const store = await loadedStore();
  const before = { sim: store.simulate(), points: store.lint() };
  assert.equal(store.simulate().tables.get('Projets').hiddenColumns.length, 0);
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
  const after = store.simulate();
  assert.notEqual(after, before.sim, 'un choix posé au brouillon change la simulation');
  assert.deepEqual(after.tables.get('Projets').hiddenColumns, ['Nom']);
  assert.notEqual(store.lint(), before.points, 'et la relecture, qui lit les règles avec le brouillon');
  store.undo();
  assert.deepEqual(store.simulate().tables.get('Projets').hiddenColumns, [], 'annuler rend ce que voyait la page avant');
  // Retirer une règle du document pousse dans une liste du brouillon, sans le remplacer.
  const kept = store.simulate();
  store.removeExisting(10);
  assert.notEqual(store.simulate(), kept);
  assert.equal(store.simulate().tables.get('Projets').removedRows.length, 0, 'la règle retirée ne cache plus la ligne secrète');
  store.undo();
  assert.deepEqual(store.simulate().tables.get('Projets').removedRows, [2]);
});

test('le type regardé change la simulation mais pas la relecture, qui regarde chaque type à son tour', async () => {
  const store = await loadedStore();
  const sim = store.simulate();
  const points = store.lint();
  store.set({ persona: { kind: 'owner', role: 'owners' } });
  assert.notEqual(store.simulate(), sim);
  assert.deepEqual(store.simulate().tables.get('Projets').removedRows, [], 'un propriétaire voit tout');
  assert.equal(store.lint(), points, 'la relecture ne dépend pas du type regardé : pas de recalcul quand on en change');
  store.set({ persona: { ...EDITORS } });
  assert.deepEqual(store.simulate().tables.get('Projets').removedRows, [2]);
});

test('les lignes lues, le partage public, le rôle et un autre brouillon essayé changent la clé', async () => {
  const port = fakePort();
  const store = createStore(port);
  await store.load();
  store.set({ persona: { ...EDITORS } });
  const empty = store.simulate();
  assert.deepEqual(empty.tables.get('Projets').removedRows, [], 'sans lignes lues, rien à retirer');
  await store.loadRows('Projets');
  const read = store.simulate();
  assert.notEqual(read, empty, 'des lignes lues changent ce que voit la personne');
  assert.deepEqual(read.tables.get('Projets').removedRows, [2]);
  const points = store.lint();
  store.setPublicAccess('viewers');
  assert.notEqual(store.lint(), points, 'le document devenu public change la relecture');
  // Un autre brouillon essayé (un geste qui dit ce qu’il changerait avant de le poser) n’écrase pas celui de la personne.
  const mine = store.simulate();
  const tried = store.simulate({
    ...store.state.draft,
    choices: [
      { id: 'z', effect: 'hide', scope: 'table', tableId: 'Projets', audience: { kind: 'role', value: 'editors', role: 'editors' } },
    ],
  });
  assert.notEqual(tried, mine);
  assert.equal(tried.tables.get('Projets').hidden, true, 'le brouillon essayé cache la table');
  assert.equal(store.simulate(), mine, 'celui de la personne est toujours là, gardé');
  assert.equal(mine.tables.get('Projets').hidden, false);
  store.state.role = 'editor';
  assert.deepEqual(store.lint(), [], 'un éditeur ne lit pas les règles : plus de relecture');
});

test("le simulateur garde les droits d'un jeu de règles pour une même entrée (la même personne, la même ligne) et rend les mêmes que sans cette mémoire", () => {
  const model = readModel(RESOURCES, RULES);
  const user = { Access: 'editors', Email: 'x@exemple.fr', IsLoggedIn: true, Personne: new RowView({ id: 1, Email: 'x@exemple.fr' }) };
  const rows = rowViews([
    { id: 1, Statut: 'Ok' },
    { id: 2, Statut: 'Secret' },
  ]);
  const ruler = new Ruler(model);
  const first = ruler.tableAccess('Projets', { user });
  assert.deepEqual(ruler.tableAccess('Projets', { user }), first, 'une entrée sans ligne est gardée pour la personne, même recréée');
  const verdicts = rows.map(row => ruler.tableAccess('Projets', { user, rec: row.view, newRec: row.view }).read);
  assert.deepEqual(verdicts, ['allow', 'deny'], 'une ligne secrète est retirée, les autres restent');
  const again = rows.map(row => new Ruler(model).tableAccess('Projets', { user, rec: row.view, newRec: row.view }).read);
  assert.deepEqual(again, verdicts, 'même réponse avec un simulateur tout neuf : la mémoire ne change rien à ce qu’il dit');
});
