// « Valider » n'est jamais éteint en silence : pour chaque obstacle, la raison est dite en une phrase entière et en une courte, avec le geste qui la lève ; la règle de protection de la table
// des sauvegardes supprimée est retirée par le widget lui-même avec le premier changement (et dite). Sans navigateur ; le parcours dans un vrai Grist est dans test/reel/valider-bloque.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { checkBeforeApply } from '../js/app/actions/apply.js';
import { STORAGE_MEMO } from '../js/app/actions/storage.js';
import { blockedBy, friendlyGristError, shortReason } from '../js/app/state/role.js';

const OWNERS = { id: 1, tableId: '*', colIds: '*' };
const OWNERS_RULE = { id: 1, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' };

// Un document d'une table « Projets » (deux colonnes) avec ces ressources et ces règles en plus ; `blank` : des tables fermées aux propriétaires (leur nom est vide pour eux).
function documentWith({ resources = [], rules = [], blank = false, extraColumns = [] } = {}) {
  const meta = {
    _grist_Tables: [{ id: 1, tableId: 'Projets' }, ...(blank ? [{ id: 2, tableId: '' }] : [])],
    _grist_Tables_column: [
      { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
      ...extraColumns,
    ],
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: [OWNERS, ...resources],
    _grist_ACLRules: [OWNERS_RULE, ...rules],
    Projets: [{ id: 1, Nom: 'a', Salaire: 1 }],
  };
  return {
    async fetchRows(t) {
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

// Un store sur ce document, qui regarde les éditeurs et pose un premier changement (la colonne « Salaire » cachée).
async function storeWithOneChange(options) {
  const store = createStore(documentWith(options));
  await store.load();
  store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
  return store;
}

test('document sain : rien ne bloque « Valider »', async () => {
  const store = await storeWithOneChange();
  const check = checkBeforeApply(store);
  assert.deepEqual([check.issues, check.errors, check.repairs], [[], [], []]);
  assert.equal(blockedBy(store, check), null);
});

test("sans changement, rien à valider : ce n'est pas un obstacle à expliquer", async () => {
  const store = createStore(documentWith());
  await store.load();
  assert.equal(blockedBy(store, { issues: [] }), null);
});

test('la règle de la table des sauvegardes supprimée est retirée avec les changements, et dite', async () => {
  const resources = [{ id: 2, tableId: 'PermissionsPlus', colIds: '*' }];
  const rules = [{ id: 2, resource: 2, rulePos: 2, aclFormula: 'user.Access != OWNER', permissionsText: '-CRUDS', memo: STORAGE_MEMO }];
  const store = await storeWithOneChange({ resources, rules });
  assert.equal(store.state.problems.length, 1, 'le widget voit la règle orpheline');
  const check = checkBeforeApply(store);
  assert.deepEqual(check.issues, [], "ce n'est plus un obstacle");
  assert.equal(check.repairs.length, 1);
  assert.match(check.repairs[0], /« PermissionsPlus » \(supprimée du document\) est retirée en même temps/);
  assert.equal(blockedBy(store, check), null);
  const actions = store.pending().actions.map(a => a[0]);
  assert.ok(actions.includes('BulkRemoveRecord'), 'le lot retire la règle orpheline');
  assert.equal(store.pending().next.resources.find(r => r.tableId === 'PermissionsPlus').rules.length, 0);
  assert.equal(
    store.rulesView().counts.del,
    0,
    "c'est une règle technique du widget : elle n'est pas comptée comme un changement de la personne",
  );
});

test('une règle du document sur une table disparue : le blocage est dit, avec « Réparer » qui le lève en un geste', async () => {
  const resources = [{ id: 2, tableId: 'Vieille', colIds: '*' }];
  const rules = [{ id: 2, resource: 2, rulePos: 2, aclFormula: 'user.Access == EDITOR', permissionsText: '-D', memo: '' }];
  const store = await storeWithOneChange({ resources, rules });
  const check = checkBeforeApply(store);
  assert.equal(check.issues.length, 1);
  const why = blockedBy(store, check);
  assert.equal(why.code, 'stale-table');
  assert.equal(why.fix, 'repair');
  assert.match(
    why.text,
    /Une règle du document vise la table « Vieille », qui n'existe plus : Grist refuserait tout changement de règles\. Cliquez sur « Réparer »/,
  );
  assert.match(shortReason(why), /^une règle du document vise la table « Vieille », qui n'existe plus$/);
  store.repairBroken();
  assert.deepEqual(store.state.draft.removed, [2]);
  assert.equal(blockedBy(store, checkBeforeApply(store)), null, 'après « Réparer », « Valider » est libre');
  assert.equal(store.undo(), true, 'un seul geste à annuler');
  assert.deepEqual(store.state.draft.removed, []);
  assert.equal(blockedBy(store, checkBeforeApply(store)).code, 'stale-table');
});

test('une colonne disparue : même chose, dite avec le nom de la colonne', async () => {
  const resources = [{ id: 2, tableId: 'Projets', colIds: 'Fantome' }];
  const rules = [{ id: 2, resource: 2, rulePos: 2, aclFormula: 'user.Access == EDITOR', permissionsText: '-R', memo: '' }];
  const why = blockedBy(...(await withCheck({ resources, rules })));
  assert.equal(why.code, 'stale-column');
  assert.match(why.short, /la colonne « Fantome » de « Projets »/);
  assert.equal(why.fix, 'repair');
});

async function withCheck(options) {
  const store = await storeWithOneChange(options);
  return [store, checkBeforeApply(store)];
}

test("quand des tables sont fermées aux propriétaires, une table introuvable est dite (elle est peut-être seulement fermée) et « Réparer » n'y touche pas", async () => {
  const resources = [{ id: 2, tableId: 'Secret', colIds: '*' }];
  const rules = [{ id: 2, resource: 2, rulePos: 2, aclFormula: '', permissionsText: '-R', memo: '' }];
  const [store, check] = await withCheck({ resources, rules, blank: true });
  const why = blockedBy(store, check);
  assert.equal(why.code, 'closed-table');
  assert.equal(why.fix, 'lint', 'le geste mène aux points à vérifier, qui disent quelle règle ferme la table');
  assert.match(why.text, /« Secret », que les propriétaires ne peuvent plus lire/);
  store.repairBroken();
  assert.equal(store.pending().next.resources.find(r => r.tableId === 'Secret').rules.length, 1, 'la règle de fermeture reste');
});

test('un rôle qui ne peut pas appliquer : la raison est dite, sans geste', async () => {
  const store = await storeWithOneChange();
  store.state.role = 'viewer';
  const why = blockedBy(store, checkBeforeApply(store));
  assert.equal(why.code, 'role');
  assert.equal(why.fix, null);
  assert.match(why.text, /Seul un propriétaire peut appliquer des règles/);
});

test('une application en cours : dit, sans geste', async () => {
  const store = await storeWithOneChange();
  store.state.busy = true;
  const why = blockedBy(store, checkBeforeApply(store));
  assert.equal(why.code, 'busy');
  assert.match(why.text, /Une application est en cours/);
});

test('le refus « Invalid tables in rules » de Grist est dit en français, avec le geste', () => {
  const said = friendlyGristError('{"error":"Invalid tables in rules: PermissionsPlus"}');
  assert.match(said, /vise une table qui n'existe plus \(PermissionsPlus\)/);
  assert.match(said, /« Réparer les règles cassées »/);
});
