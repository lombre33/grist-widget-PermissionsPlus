// Les sauvegardes décrites et relues : la description écrite à la validation (comme le message d'un commit), les changements gardés avec la sauvegarde et relus sous elle
// (retrouvés en comparant les règles quand la sauvegarde est plus ancienne), et « Simuler » une sauvegarde sans rien appliquer. Le parcours dans un vrai Grist est dans
// test/reel/sauvegardes.test.mjs et test/reel/sauvegardes-ui.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { readModel } from '../js/acl/rules/model.js';
import { createActions } from '../js/app/actions/actions.js';
import { snapshot, validate } from '../js/app/actions/apply.js';
import { changeList } from '../js/app/actions/changes.js';
import { STORAGE_MEMO, STORAGE_TABLE } from '../js/app/actions/storage.js';
import {
  NOTE_MAX,
  NO_DESCRIPTION,
  backupContent,
  backupsOf,
  cleanNote,
  keptChanges,
  noteTitle,
  recordedChanges,
  recordedCount,
} from '../js/app/actions/backups.js';

const resources = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: 'Salaire' },
  { id: 3, tableId: 'PermissionsPlus', colIds: '*' },
];
const rules = [
  { id: 10, resource: 2, rulePos: 2, aclFormula: 'user.Access == EDITOR', permissionsText: '-RU', memo: '' },
  { id: 11, resource: 3, rulePos: 3, aclFormula: 'user.Access != OWNER', permissionsText: '-CRUDS', memo: STORAGE_MEMO },
  { id: 12, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
];
const meta = {
  _grist_Tables: [
    { id: 1, tableId: 'Projets' },
    { id: 2, tableId: 'PermissionsPlus' },
  ],
  _grist_Tables_column: [
    { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
    { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
    { id: 3, parentId: 2, colId: 'Type', type: 'Text', parentPos: 1 },
  ],
  _grist_Views: [],
  _grist_Views_section: [],
  _grist_Pages: [],
  _grist_Views_section_field: [],
  _grist_ACLResources: resources,
  _grist_ACLRules: rules,
  Projets: [{ id: 1, Nom: 'a', Salaire: 1 }],
  PermissionsPlus: [],
};
const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };

function fakePort(applied = []) {
  return {
    applied,
    async fetchRows(t) {
      return meta[t] || [];
    },
    async apply(actions) {
      applied.push(actions);
    },
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}
const savedRecord = batch => batch.find(a => a[0] === 'AddRecord' && a[1] === STORAGE_TABLE)[3];

async function loadedStore(port = fakePort()) {
  const store = createStore(port);
  await store.load();
  store.set({ persona: { ...EDITORS } });
  return store;
}

test("la description d'une sauvegarde : une ligne, sans caractères cachés ni sens d'écriture, au plus 140 caractères", () => {
  assert.equal(cleanNote('  Cacher le budget\n aux   stagiaires  '), 'Cacher le budget aux stagiaires');
  assert.equal(cleanNote(`facture${String.fromCharCode(0x202e)}fdp`), 'facture fdp', 'un sens d’écriture inversé devient une espace');
  assert.equal(cleanNote(`a${String.fromCharCode(0x200b, 0, 7, 0xfeff)}b`), 'a b');
  assert.equal(cleanNote('x'.repeat(500)).length, NOTE_MAX);
  assert.equal(cleanNote(null), '');
  assert.equal(cleanNote(undefined), '');
  assert.equal(noteTitle('   '), NO_DESCRIPTION, 'sans rien écrire : « Sans description »');
  assert.equal(
    noteTitle('<b>gras</b> & « guillemets »'),
    '<b>gras</b> & « guillemets »',
    'du texte, gardé tel quel (il est affiché comme du texte)',
  );
});

test("les changements gardés avec une sauvegarde : cent au plus, le reste compté ; une sauvegarde plus ancienne n'en a pas", () => {
  const list = Array.from({ length: 103 }, (_, i) => ({ kind: 'new', text: `Changement ${i + 1}` }));
  const kept = keptChanges(list);
  assert.equal(kept.length, 101);
  assert.deepEqual(kept.at(-1), { kind: 'more', text: '… et 3 autres' });
  assert.deepEqual(keptChanges([{ kind: 'del', text: 'x'.repeat(500) }])[0].text.length, 300, 'un texte trop long est coupé');
  assert.deepEqual(keptChanges(undefined), []);
  const content = backupContent({ resources, rules }, list);
  assert.equal(content.changeCount, 103);
  assert.equal(content.resources, resources, 'les règles gardées sont celles de snapshot, intactes');
  assert.equal(recordedCount(content), 103, 'le nombre vrai, pas celui de la liste coupée');
  assert.equal(recordedChanges({ resources, rules }), null, 'avant cette version : aucun changement gardé');
  assert.equal(recordedCount({ resources, rules }), null);
  assert.equal(recordedChanges(null), null);
  assert.equal(recordedChanges({ changes: 'oups' }), null, 'un contenu venu du document : on ne se fie à rien');
  assert.deepEqual(
    recordedChanges({ changes: [{ kind: 'new', text: 'a' }, { kind: 'pirate', text: 'b' }, { kind: 'mod', text: 7 }, null, 'x'] }),
    [{ kind: 'new', text: 'a' }],
    'les entrées mal formées sont ignorées',
  );
  assert.equal(recordedCount({ changes: [{ kind: 'new', text: 'a' }], changeCount: -4 }), 1, 'un nombre absurde : on compte la liste');
});

test('les sauvegardes, la plus récente en premier ; les modèles ne sont pas des sauvegardes', () => {
  const items = [
    { id: 1, type: 'sauvegarde', date: '2026-12-01T10:00:00Z' },
    { id: 2, type: 'modele', date: '2026-12-04T10:00:00Z' },
    { id: 3, type: 'sauvegarde', date: '2026-12-03T10:00:00Z' },
  ];
  assert.deepEqual(
    backupsOf(items).map(i => i.id),
    [3, 1],
  );
});

test('« Valider » garde la description comme nom de la sauvegarde et les changements avec ses règles', async () => {
  const port = fakePort();
  const store = await loadedStore(port);
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' });
  const list = changeList(store);
  assert.equal(list.length, 1);
  const result = await validate(store, port, { backup: true, label: noteTitle('  Cacher le nom aux éditeurs '), changes: list });
  assert.equal(result.ok, true, result.error);
  const record = savedRecord(port.applied[0]);
  assert.equal(record.Type, 'sauvegarde');
  assert.equal(record.Nom, 'Cacher le nom aux éditeurs');
  const content = JSON.parse(record.Contenu);
  assert.deepEqual(content.changes, list, 'les phrases du brouillon, gardées avec la sauvegarde');
  assert.equal(content.changeCount, 1);
  assert.deepEqual(
    { resources: content.resources, rules: content.rules },
    JSON.parse(JSON.stringify(snapshot(store.state))),
    "les règles d'avant, comme avant : « Revenir » les lit toujours",
  );
  const bare = await validate(store, port, { backup: true });
  assert.equal(bare.ok, true, bare.error);
  assert.equal(savedRecord(port.applied[1]).Nom, NO_DESCRIPTION, 'sans description : « Sans description »');
  const without = await validate(store, port, { backup: false });
  assert.equal(without.ok, true, without.error);
  assert.equal(
    port.applied[2].some(a => a[1] === STORAGE_TABLE && a[0] === 'AddRecord'),
    false,
    'sans sauvegarde, aucune description gardée',
  );
});

test('« Appliquer » dans le volet : la description tapée devient le nom, puis le champ est vidé', async () => {
  const port = fakePort();
  const store = await loadedStore(port);
  const { actions } = createActions({ store, port, windows: { confirm: async () => true, prompt: async () => null } });
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' });
  store.state.saveNote = '  Les éditeurs ne voient plus le nom\n';
  await actions.apply(true);
  assert.equal(savedRecord(port.applied[0]).Nom, 'Les éditeurs ne voient plus le nom');
  assert.equal(
    JSON.parse(savedRecord(port.applied[0]).Contenu).changes[0].text,
    'Masquer la colonne « Nom » de « Projets » pour les éditeurs',
  );
  assert.equal(store.state.saveNote, '', 'la description ne passe pas à la sauvegarde suivante');
});

test("annuler le brouillon efface aussi la description qu'on avait commencé à écrire", async () => {
  const store = await loadedStore();
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' });
  store.state.saveNote = 'Un début';
  store.discard();
  assert.equal(store.state.saveNote, '');
});

test('relire une sauvegarde plus ancienne : ses changements sont retrouvés en comparant les règles', async () => {
  const store = await loadedStore();
  // Le document a la règle 10 (Salaire fermé aux éditeurs) ; une sauvegarde plus ancienne ne l'avait pas, une plus récente l'a.
  const without = { resources, rules: rules.filter(r => r.id !== 10) };
  const withRule = { resources, rules };
  const added = store.changesBetween(without, withRule);
  assert.equal(added.length, 1);
  assert.equal(added[0].kind, 'new');
  assert.match(added[0].text, /^Ajouter une règle \(Table Projets · colonne Salaire\)/);
  assert.deepEqual(store.changesBetween(without, null), added, 'sans sauvegarde plus récente : jusqu’aux règles du document');
  const removed = store.changesBetween(withRule, without);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].kind, 'del');
  assert.match(removed[0].text, /^Retirer une règle \(Table Projets · colonne Salaire\)/);
  assert.deepEqual(store.changesBetween(withRule, withRule), [], 'deux jeux identiques : rien à dire');
  assert.deepEqual(store.changesBetween(withRule, null), [], 'les règles techniques du widget ne comptent pas');
});

test('« Simuler » une sauvegarde : ses règles sont dans le brouillon, rien n’est appliqué ; un brouillon en cours ne part pas sans demander', async () => {
  const port = fakePort();
  const store = await loadedStore(port);
  const asked = [];
  let answer = true;
  const windows = {
    confirm: async options => {
      asked.push(options);
      return answer;
    },
    prompt: async () => null,
  };
  const { actions } = createActions({ store, port, windows });
  const save = {
    id: 5,
    type: 'sauvegarde',
    name: 'Cacher le nom',
    date: '2026-12-03T18:39:00.000Z',
    content: { resources, rules: rules.filter(r => r.id !== 10) },
  };

  // Brouillon vide : aucune question, la sauvegarde est dans le brouillon.
  await actions.simulateBackup(save);
  assert.equal(asked.length, 0);
  assert.equal(store.state.draft.restore.name, 'Cacher le nom');
  assert.equal(store.state.draft.restore.date, save.date);
  assert.equal(store.isDirty(), true);
  assert.deepEqual([store.state.panelTab, store.state.rulesOpen], ['rules', true]);
  assert.equal(port.applied.length, 0, 'simuler n’écrit rien dans Grist');
  const view = store.rulesView();
  assert.equal(view.counts.del, 1, 'la règle 10 du document est « Supprimée » dans la simulation');
  assert.equal(changeList(store)[0].text, 'Revenir aux règles de la sauvegarde « Cacher le nom »');

  // Simuler une autre sauvegarde remplace la première sans question (ce n'est pas un brouillon à soi).
  await actions.simulateBackup({ ...save, id: 6, name: 'Autre' });
  assert.equal(asked.length, 0);
  assert.equal(store.state.draft.restore.name, 'Autre');

  // Un brouillon à soi : la question, et « Annuler » le garde.
  store.discard();
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' });
  answer = false;
  await actions.simulateBackup(save);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].title, 'Remplacer le brouillon ?');
  assert.equal(store.state.draft.restore, null, 'refusé : le brouillon reste');
  assert.equal(store.state.draft.choices.length, 1);
  answer = true;
  await actions.simulateBackup(save);
  assert.equal(asked.length, 2);
  assert.equal(store.state.draft.restore.name, 'Cacher le nom');
  assert.equal(store.state.draft.choices.length, 0, 'accepté : le brouillon est remplacé par la simulation');
  assert.equal(store.undo(), true, '« Annuler le dernier » rend le brouillon');
  assert.equal(store.state.draft.restore, null);
  assert.equal(store.state.draft.choices.length, 1);
  assert.equal(port.applied.length, 0);
});

test("simuler la toute première sauvegarde (faite avant la table des sauvegardes) garde la table réservée aux propriétaires : l'impact n'annonce aucune ouverture", async () => {
  const port = fakePort();
  const store = await loadedStore(port);
  const { actions } = createActions({ store, port, windows: { confirm: async () => true, prompt: async () => null } });
  const first = {
    id: 1,
    type: 'sauvegarde',
    name: 'Première',
    date: '2026-12-03T10:00:00.000Z',
    content: { resources: resources.filter(r => r.id !== 3), rules: rules.filter(r => r.id !== 11) },
  };
  await actions.simulateBackup(first);
  const protectedBy = model => model.resources.some(r => r.tableId === STORAGE_TABLE && r.rules.some(x => x.memo === STORAGE_MEMO));
  assert.equal(protectedBy(store.effectiveModel()), true, 'la réserve est remise dans le modèle simulé');
  assert.equal(store.simulate().tables.get(STORAGE_TABLE).hidden, true, 'les éditeurs ne lisent toujours pas la table des sauvegardes');
  const result = await validate(store, port, { backup: true, label: 'Retour', changes: changeList(store) });
  assert.equal(result.ok, true, result.error);
  const sent = JSON.stringify(port.applied[0]);
  assert.ok(sent.includes(STORAGE_MEMO), "l'application pose la réserve");
  // Sans la table : rien à protéger, le modèle de la sauvegarde est pris tel quel.
  const empty = readModel([], []);
  assert.ok(protectedBy(store.storage.protectRestored(empty)), 'avec la table : la réserve est ajoutée');
  store.storage.exists = false;
  assert.equal(store.storage.protectRestored(empty), empty, 'sans la table : le modèle est rendu tel quel');
});
