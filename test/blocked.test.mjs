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
function documentWith({ resources = [], rules = [], blank = false, extraColumns = [], peopleTable = false } = {}) {
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Projets' },
      ...(blank ? [{ id: 2, tableId: '' }] : []),
      ...(peopleTable ? [{ id: 3, tableId: 'Personnes' }] : []),
    ],
    _grist_Tables_column: [
      { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
      ...extraColumns,
      ...(peopleTable ? [{ id: 9, parentId: 3, colId: 'Groupes', type: 'ChoiceList', parentPos: 1 }] : []),
    ],
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: [OWNERS, ...resources],
    _grist_ACLRules: [OWNERS_RULE, ...rules],
    Projets: [{ id: 1, Nom: 'a', Salaire: 1 }],
    ...(peopleTable ? { Personnes: [{ id: 1, Groupes: ['Stagiaires'] }] } : {}),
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
  assert.match(check.repairs[0], /La table des sauvegardes a été supprimée du document : sa règle est retirée en même temps/);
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
  assert.match(said, /vise une table qui n'existe plus : Grist refuse[\s\S]*Table disparue : PermissionsPlus\./);
  assert.match(said, /« Réparer les règles cassées »/);
});

// Le lien vers la table des personnes (« propriété d'utilisateur ») que Grist garde comme une règle sans ressource.
const LINK = {
  id: 3,
  resource: 1,
  rulePos: 3,
  aclFormula: '',
  permissionsText: '',
  memo: '',
  userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' }),
};

test('le lien vers une table de personnes disparue : dit, « Réparer » le retire, relier une autre table le règle aussi', async () => {
  const [store, check] = await withCheck({ rules: [LINK] });
  assert.equal(store.state.problems[0].kind, 'attribute');
  const why = blockedBy(store, check);
  assert.equal(why.code, 'stale-link');
  assert.equal(why.fix, 'repair');
  assert.match(
    why.text,
    /Le lien « Personne » vers la table des personnes vise la table « Personnes », qui n'existe plus : Grist refuserait tout changement de règles\. Cliquez sur « Réparer »\.\sCe lien sera retiré en même temps que vos changements/,
  );
  assert.match(why.short, /^le lien « Personne » vers la table des personnes vise la table « Personnes », qui n'existe plus$/);
  store.repairBroken();
  assert.deepEqual(store.state.draft.removed, [3]);
  assert.equal(blockedBy(store, checkBeforeApply(store)), null);
  assert.equal(store.pending().next.userAttributes.length, 0);
  assert.ok(
    store.pending().actions.some(a => a[0] === 'BulkRemoveRecord'),
    'le lot retire le lien',
  );
  store.undo();
  assert.equal(blockedBy(store, checkBeforeApply(store)).code, 'stale-link');
  // Relier une autre table (« Types d'utilisateurs ») remplace le lien du même nom : plus d'obstacle.
  store.state.draft.link = { attrName: 'Personne', tableId: 'Projets', lookupColId: 'Nom', charId: 'Nom' };
  assert.equal(blockedBy(store, checkBeforeApply(store)), null);
});

test("un lien posé au brouillon vers une table ou une colonne disparue est dit d'avance, avec le geste « Ne pas relier »", async () => {
  const store = await storeWithOneChange();
  store.state.draft.link = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
  const why = blockedBy(store, checkBeforeApply(store));
  assert.equal(why.code, 'stale-link');
  assert.equal(why.fix, 'unlink');
  assert.match(why.text, /Le lien « Personne » que vous avez posé vise la table « Personnes », qui n'existe plus.*« Ne pas relier »/);
  store.state.draft.link = { attrName: 'Personne', tableId: 'Projets', lookupColId: 'Email', charId: 'Email' };
  const column = blockedBy(store, checkBeforeApply(store));
  assert.equal(column.fix, 'unlink');
  assert.match(column.text, /vise la colonne « Email » de « Projets », qui n'existe plus/);
  store.state.draft.link = null;
  assert.equal(blockedBy(store, checkBeforeApply(store)), null, 'sans lien, plus rien ne bloque');
});

test("une sauvegarde rétablie qui parle d'une table ou d'une colonne disparue : ces règles sont laissées de côté, et dit", async () => {
  const store = await storeWithOneChange();
  const resources = [
    { id: 1, tableId: '*', colIds: '*' },
    { id: 2, tableId: 'Taches', colIds: '*' },
    { id: 3, tableId: 'Projets', colIds: 'Salaire,Fantome' },
  ];
  const rules = [
    { id: 1, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
    { id: 2, resource: 2, rulePos: 2, aclFormula: '', permissionsText: '-R', memo: '' },
    { id: 3, resource: 3, rulePos: 3, aclFormula: 'user.Access == EDITOR', permissionsText: '-RU', memo: '' },
  ];
  store.setRestore({ name: 'avant', date: '', resources, rules });
  const check = checkBeforeApply(store);
  assert.deepEqual(check.issues, [], "rien ne bloque : Grist n'aurait rien à refuser");
  assert.equal(check.repairs.length, 2);
  assert.match(
    check.repairs[0],
    /La sauvegarde « avant » parle de la table « Taches », qui n'existe plus : ses règles sont laissées de côté/,
  );
  assert.match(check.repairs[1], /la colonne « Fantome » de la table « Projets »/);
  const next = store.pending().next;
  assert.equal(
    next.resources.some(r => r.tableId === 'Taches' && r.rules.length),
    false,
    'la table disparue ne reçoit rien',
  );
  assert.deepEqual(next.resources.find(r => r.tableId === 'Projets').colIds, ['Salaire'], 'la colonne disparue est retirée de la liste');
  assert.ok(store.pending().actions.length > 0);
});

test('la colonne de recherche du lien disparue : dit avec le nom de la colonne', async () => {
  const [store, check] = await withCheck({ rules: [LINK], peopleTable: true });
  assert.equal(store.state.problems[0].kind, 'attribute-column');
  const why = blockedBy(store, check);
  assert.equal(why.code, 'stale-link');
  assert.match(why.short, /vise la colonne « Email » de « Personnes »/);
  store.repairBroken();
  assert.equal(blockedBy(store, checkBeforeApply(store)), null);
});

test('le refus « Invalid columns in User Attribute rules » de Grist est dit en français, avec le geste', () => {
  const said = friendlyGristError('{"error":"Invalid columns in User Attribute rules: Personnes.Email"}');
  assert.match(
    said,
    /Le lien vers la table des personnes vise une table ou une colonne qui n'existe plus[\s\S]*Disparue : Personnes\.Email\./,
  );
  assert.match(said, /« Réparer les règles cassées »/);
});
