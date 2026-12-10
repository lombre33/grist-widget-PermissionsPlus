// « Tout donner » / « tout retirer » un droit à un public sur tout le document (js/acl/rules/document-rights.js, document-reach.js, js/app/rights/document-rights-actions.js) :
// la règle du document entier, la remise à zéro des règles du public, les règles en tête des tables et colonnes qui décidaient avant le document, et la vérification.
// Sans navigateur ; le même cas, mesuré dans un vrai Grist, est dans test/reel/droits-document.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { misplacedDefaults } from '../js/acl/rules/model.js';
import { Ruler } from '../js/acl/simulate/ruler.js';
import { documentState, resetPlan, stripped } from '../js/acl/rules/document-rights.js';
import { diffActions } from '../js/acl/rules/diff.js';

const PEOPLE_LINK = JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' });
const STAG = 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes';
const GROUP = { kind: 'group', value: 'Stagiaires', role: 'editors' };

// Un document à plusieurs niveaux de règles : une colonne et des lignes que les stagiaires ne voient pas, une table dont les éditeurs ne lisent rien, une table qui a sa propre règle
// « tous les autres » (comme celles que l'éditeur de Grist écrit), et la table des personnes.
const RESOURCES = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: 'Salaire' },
  { id: 3, tableId: 'Projets', colIds: '*' },
  { id: 4, tableId: 'Budget', colIds: '*' },
];
const RULES = [
  { id: 20, resource: 1, rulePos: 1, userAttributes: PEOPLE_LINK },
  { id: 21, resource: 1, rulePos: 2, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
  { id: 10, resource: 2, rulePos: 3, aclFormula: STAG, permissionsText: '-RU', memo: 'Permissions+ : Masquer la colonne « Salaire »' },
  {
    id: 11,
    resource: 3,
    rulePos: 4,
    aclFormula: `(${STAG}) and ($Statut == "Secret")`,
    permissionsText: '-CRUD',
    memo: 'Permissions+ : lignes secrètes',
  },
  { id: 13, resource: 3, rulePos: 5, aclFormula: '', permissionsText: '+CRUD', memo: '' },
  { id: 12, resource: 4, rulePos: 6, aclFormula: 'user.Access == EDITOR', permissionsText: '-R', memo: '' },
];

function portWith(rules = RULES) {
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Projets' },
      { id: 2, tableId: 'Budget' },
      { id: 3, tableId: 'Personnes' },
    ],
    _grist_Tables_column: [
      { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
      { id: 3, parentId: 1, colId: 'Statut', type: 'Text', parentPos: 3 },
      { id: 4, parentId: 2, colId: 'Montant', type: 'Numeric', parentPos: 1 },
      { id: 5, parentId: 3, colId: 'Email', type: 'Text', parentPos: 1 },
      {
        id: 6,
        parentId: 3,
        colId: 'Groupes',
        type: 'ChoiceList',
        parentPos: 2,
        widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }),
      },
    ],
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: RESOURCES,
    _grist_ACLRules: rules,
    Projets: [
      { id: 1, Nom: 'a', Salaire: 1, Statut: 'Ok' },
      { id: 2, Nom: 'b', Salaire: 2, Statut: 'Secret' },
    ],
    Budget: [{ id: 1, Montant: 5 }],
    Personnes: [
      { id: 1, Email: 'a@x.fr', Groupes: ['L', 'Stagiaires'] },
      { id: 2, Email: 'b@x.fr', Groupes: ['L', 'RH'] },
    ],
    PermissionsPlus: [],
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

async function storeFor(rules, persona = GROUP) {
  const store = createStore(portWith(rules));
  await store.load();
  store.set({ persona: { ...persona } });
  return store;
}

// Ce que les règles voulues (document + brouillon) donnent à une personne : { table: { hidden, create, update, delete }, colonnes cachées }.
function seen(store, persona = GROUP) {
  const ruler = new Ruler(store.effectiveModel());
  const user = store.userOf({ ...persona });
  const out = {};
  for (const [tableId, table] of store.state.schema.tables) {
    const rows = ruler.rowsAccess(tableId, { user });
    out[tableId] = {
      read: rows.read,
      create: rows.create,
      update: rows.update,
      delete: rows.delete,
      hiddenColumns: table.columns.filter(c => ruler.columnAccess(tableId, c.colId, { user }).read === 'deny').map(c => c.colId),
    };
  }
  return out;
}
const rh = { kind: 'group', value: 'RH', role: 'editors' };

test('« tout retirer » sur la lecture : règle du document entier, règles du groupe retirées, tables à règles propres reprises, rien ne reste lisible', async () => {
  const store = await storeFor(RULES);
  const before = seen(store);
  assert.equal(before.Projets.read, 'mixed', 'avant : des lignes de Projets sont cachées aux stagiaires, pas toutes');
  assert.deepEqual(before.Projets.hiddenColumns, ['Salaire']);
  const result = store.setDocumentRight('read', 'take');
  assert.equal(result.status, 'done');
  assert.deepEqual(result.unmet, [], 'la vérification ne trouve rien qui échappe au geste');
  assert.deepEqual(
    store.state.draft.removed.sort(),
    [10, 11],
    'les deux règles du groupe sur la lecture sont retirées : « repartir de zéro »',
  );
  const after = seen(store);
  for (const table of ['Projets', 'Budget', 'Personnes'])
    assert.deepEqual([table, after[table].read], [table, 'deny'], `${table} : plus rien à lire`);
  assert.deepEqual(
    [after.Projets.create, after.Projets.update, after.Projets.delete],
    ['deny', 'deny', 'deny'],
    'sans lecture, plus rien non plus',
  );
  // Les autres types ne bougent pas : un éditeur d'un autre groupe garde ce qu'il avait (Projets lisible, Budget fermé aux éditeurs).
  const other = seen(store, rh);
  assert.deepEqual([other.Projets.read, other.Budget.read, other.Personnes.read], ['allow', 'deny', 'allow']);
  // La table à sa propre règle « tous les autres » : la règle du geste est en tête, avant elle (Grist refuse une règle après le défaut).
  const model = store.effectiveModel();
  assert.deepEqual(misplacedDefaults(model), []);
  const projets = model.resources.find(r => r.tableId === 'Projets' && r.colIds === '*');
  assert.equal(projets.rules[0].permissionsText, '-CRUD');
  assert.equal(projets.rules[projets.rules.length - 1].aclFormula, '', 'le « tous les autres » reste le dernier');
  assert.ok(diffActions(store.state.rules, model).length > 0);
});

test('« tout donner » sur la modification : les règles du groupe qui la retiraient sont amputées de ce droit seulement', async () => {
  const store = await storeFor(RULES);
  const result = store.setDocumentRight('update', 'give');
  assert.equal(result.status, 'done');
  assert.deepEqual(result.unmet, []);
  assert.deepEqual(
    store.state.draft.edits,
    { 10: '-R', 11: '-CRD' },
    'la lecture et le reste restent retirés, seule la modification revient',
  );
  const after = seen(store);
  assert.deepEqual(after.Projets.hiddenColumns, ['Salaire'], 'la colonne reste cachée : on ne parlait que de la modification');
  assert.equal(
    after.Projets.update,
    'allow',
    'la modification est donnée sur toute la table ; les lignes secrètes restent cachées (leur lecture reste retirée)',
  );
  assert.equal(after.Projets.read, 'mixed', 'les lignes secrètes sont toujours cachées');
  const doc = documentState(store.effectiveModel(), { kind: 'group', value: 'Stagiaires' }, store.people());
  assert.equal(doc.update, 'give');
  assert.equal(doc.read, null);
});

test('« tout donner » sur la lecture : une règle qui cache des lignes ou une colonne au groupe disparaît, une règle plus large (les éditeurs) reste', async () => {
  const store = await storeFor(RULES);
  const result = store.setDocumentRight('read', 'give');
  assert.equal(result.status, 'done');
  assert.deepEqual(
    store.state.draft.removed.sort(),
    [10, 11],
    'la colonne cachée et les lignes cachées aux stagiaires : plus de règle de ce groupe',
  );
  const after = seen(store);
  assert.deepEqual(after.Projets.hiddenColumns, []);
  assert.equal(after.Projets.read, 'allow');
  // Budget : « les éditeurs ne lisent pas » vise aussi les stagiaires ; le groupe passe en tête de la table, comme voulu (le geste est pour le groupe).
  assert.equal(after.Budget.read, 'allow');
  assert.equal(
    seen(store, { kind: 'role', value: 'editors', role: 'editors' }).Budget.read,
    'deny',
    'les autres éditeurs ne lisent toujours pas Budget',
  );
  assert.ok(
    result.reach.some(r => r.tableId === 'Budget'),
    'la règle du groupe est posée en tête de Budget',
  );
});

test("un geste répété ne change rien, « comme avant » retire le réglage, annuler défait tout d'un coup", async () => {
  const store = await storeFor(RULES);
  assert.equal(store.setDocumentRight('read', 'take').status, 'done');
  const draftAfter = JSON.stringify(store.state.draft);
  const again = store.setDocumentRight('read', 'take');
  assert.equal(again.status, 'same');
  assert.equal(JSON.stringify(store.state.draft), draftAfter, 'rien de plus au brouillon');
  assert.match(store.state.notice.text, /déjà retiré/);
  // Donner la lecture après l'avoir retirée : tout revient, la règle « tout retirer » (qui retirait aussi le reste) disparaît.
  assert.equal(store.setDocumentRight('read', 'give').status, 'done');
  assert.equal(store.state.draft.rules.filter(r => r.tableId === '*').length, 1);
  assert.equal(store.state.draft.rules.find(r => r.tableId === '*').permissionsText, '+R');
  assert.equal(seen(store).Projets.create, 'allow', 'ajouter, modifier, supprimer reviennent avec la lecture');
  assert.equal(store.setDocumentRight('read', 'clear').status, 'done');
  assert.equal(store.state.draft.rules.length, 0, 'plus aucun réglage de tout le document');
  assert.equal(store.undo(), true);
  assert.equal(store.undo(), true);
  assert.equal(store.undo(), true);
  assert.equal(store.isDirty(), false, 'trois annulations : le brouillon est revenu à rien');
});

test('deux gestes sur deux droits : le second ampute le premier de son droit, les deux tiennent', async () => {
  const store = await storeFor(RULES);
  store.setDocumentRight('read', 'take');
  store.setDocumentRight('update', 'give');
  const after = seen(store);
  assert.equal(after.Budget.read, 'deny');
  assert.equal(after.Budget.update, 'allow', 'modifier est donné malgré la lecture retirée : le dernier geste décide pour son droit');
  const doc = store.state.draft.rules.filter(r => r.tableId === '*');
  assert.deepEqual(doc.map(r => r.permissionsText).sort(), ['+U', '-CRD']);
});

test('un lecteur ne reçoit jamais ajouter, modifier, supprimer : le geste le dit, et ne pose rien pour ces droits', async () => {
  const viewers = { kind: 'role', value: 'viewers', role: 'viewers' };
  const store = await storeFor(RULES, viewers);
  const result = store.setDocumentRight('update', 'give');
  assert.equal(result.status, 'same');
  assert.match(store.state.notice.text, /lecteur n'ajoute, ne modifie et ne supprime jamais/);
  assert.equal(store.state.draft.rules.length, 0);
  assert.equal(store.isDirty(), false);
  const read = store.setDocumentRight('read', 'take');
  assert.equal(read.status, 'done', 'retirer la lecture à des lecteurs se pose');
});

test('un propriétaire ne reçoit rien ; sans choix de qui regarder, on le dit', async () => {
  const store = await storeFor(RULES, { kind: 'owner', role: 'owners' });
  assert.equal(store.setDocumentRight('read', 'take').status, 'blocked');
  assert.match(store.state.notice.text, /propriétaires gardent tous les droits/);
});

test('amputer un droit : une règle « masquer » part en entier, les autres perdent seulement ce droit', () => {
  const hide = { permissionsText: '-CRUD' };
  assert.deepEqual(stripped(hide, '*', ['read']), { text: '', whole: true }, 'masquer une table : lire revient, le reste revient avec');
  assert.deepEqual(stripped(hide, '*', ['update']), { text: '-CRD', whole: false });
  assert.deepEqual(stripped({ permissionsText: '-RU' }, ['Salaire'], ['read']), { text: '', whole: true }, 'masquer une colonne');
  assert.deepEqual(
    stripped({ permissionsText: '-RU' }, '*', ['read']),
    { text: '-U', whole: false },
    "sur une table, -RU est un « rien d'autre », pas un masquage",
  );
  assert.equal(stripped({ permissionsText: '+R' }, '*', ['update']), null, 'une règle qui ne dit pas ce droit ne bouge pas');
  assert.equal(stripped({ permissionsText: 'all' }, '*', ['update']).text, '+CRDS');
});

test('la remise à zéro ne touche que les règles du public : ni les éditeurs, ni un autre groupe', async () => {
  const store = await storeFor(RULES);
  const plan = resetPlan(store.effectiveModel(), { audience: { kind: 'group', value: 'RH' }, people: store.people(), bits: ['read'] });
  assert.deepEqual([plan.removed, plan.touched.length], [[], 0], 'aucune règle ne vise RH seul');
  const editors = resetPlan(store.effectiveModel(), {
    audience: { kind: 'role', value: 'editors' },
    people: store.people(),
    bits: ['read'],
  });
  assert.deepEqual(editors.edits, {});
  assert.deepEqual(editors.removed, [12], 'seule la règle des éditeurs vise les éditeurs seuls');
});

// ---- Rouvrir une table après « tout retirer » (exception par table, sans retirer la règle du document entier) ----

test("après « tout retirer » : chaque table fermée a sa pastille « Rétablir » ; rouvrir une table ne rouvre qu'elle et garde les règles propres de la table", async () => {
  const store = await storeFor(RULES);
  store.setDocumentRight('read', 'take');
  const sim = store.simulate();
  for (const table of ['Projets', 'Budget', 'Personnes']) {
    const flags = (sim.applied.get(table) || { flags: [] }).flags.filter(f => f.effect === 'hide');
    assert.ok(flags.length, `${table} : une pastille dit pourquoi la table est fermée (et permet de la rouvrir)`);
  }
  const doc = sim.applied.get('Personnes').flags.find(f => f.docWide);
  assert.ok(
    doc && doc.grant === 'CRUD' && doc.aclFormula === STAG,
    'la table sans règle de tête est fermée par la seule règle du document entier',
  );
  const before = store.state.draft.rules.length;
  store.restoreItems(sim.applied.get('Personnes').flags.filter(f => f.effect === 'hide'));
  const after = seen(store);
  assert.equal(after.Personnes.read, 'allow', 'Personnes reprend ses droits');
  assert.equal(after.Projets.read, 'deny', 'Projets reste fermée');
  assert.equal(after.Budget.read, 'deny', 'Budget reste fermée');
  const rules = store.state.draft.rules;
  assert.equal(rules.length, before + 1, 'une seule règle de plus : la règle de queue de la table rouverte');
  assert.equal(rules[0].tail, true);
  assert.equal(rules[0].tableId, 'Personnes');
  assert.equal(rules[0].permissionsText, '+CRUD');
  assert.deepEqual(misplacedDefaults(store.effectiveModel()), []);
});

test('rouvrir une table dont une règle de tête du geste décidait avant le document, ou que sa propre règle fermait déjà : un seul geste, sans impasse', async () => {
  const store = await storeFor(RULES);
  store.setDocumentRight('read', 'take');
  const sim = store.simulate();
  store.restoreItems((sim.applied.get('Projets') || { flags: [] }).flags.filter(f => f.effect === 'hide'));
  const after = seen(store);
  assert.notEqual(after.Projets.read, 'deny', 'Projets est rouverte');
  assert.deepEqual(
    store.state.draft.rules.filter(r => r.gesture && r.tableId === 'Projets'),
    [],
    'plus aucune règle de tête du geste sur Projets (table ou colonne)',
  );
  // Budget : une règle propre (éditeurs : pas de lecture) ferme déjà la table ; la pastille du document entier s'ajoute, et rouvrir lève les deux d'un geste (comme « Rétablir » le fait pour
  // toute règle du document : la règle des éditeurs part à « Valider »).
  const budget = store
    .simulate()
    .applied.get('Budget')
    .flags.filter(f => f.effect === 'hide');
  assert.ok(
    budget.some(f => f.ruleId === 12) && budget.some(f => f.docWide),
    'deux pastilles : la règle des éditeurs et la règle du document entier',
  );
  store.restoreItems(budget);
  assert.equal(seen(store).Budget.read, 'allow', 'Budget est rouverte pour ce groupe (aucun aller-retour)');
  assert.deepEqual(
    store.state.draft.removed.filter(id => id === 12),
    [12],
  );
});

test("rouvrir deux fois la même table ne pose pas deux règles ; refaire « tout retirer » efface l'exception", async () => {
  const store = await storeFor(RULES);
  store.setDocumentRight('read', 'take');
  const flags = () => (store.simulate().applied.get('Personnes') || { flags: [] }).flags.filter(f => f.effect === 'hide');
  store.restoreItems(flags());
  const once = JSON.stringify(store.state.draft.rules.map(({ rawId, ...r }) => r));
  assert.equal(flags().length, 0, 'plus de pastille : la table est rouverte');
  store.setDocumentRight('read', 'take');
  assert.equal(seen(store).Personnes.read, 'deny', "tout retirer referme aussi la table qu'on avait rouverte");
  assert.equal(store.state.draft.rules.filter(r => r.tail).length, 0, "l'exception de queue est remise à zéro avec le reste");
  assert.ok(once.includes('"tail":true'));
});
