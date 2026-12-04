// Aucun blocage silencieux : un refus de Grist, un nom pris, une adresse en double, un modèle sans nom ou une page ouverte hors de Grist se disent, avec le geste qui en sort, et un message
// de réussite ne recouvre jamais un refus. Sans navigateur ; les parcours dans un vrai Grist sont dans test/reel/blocages.test.mjs et test/reel/blocages-balayage.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { createActions } from '../js/app/actions/actions.js';
import { createPeopleActions, freeTableId } from '../js/app/actions/people-setup.js';
import { OUTSIDE_GRIST, SLOW_LOAD, SLOW_LOAD_MS, bootErrorText, worthReporting } from '../js/app/boot/boot-errors.js';

const meta = {
  _grist_Tables: [{ id: 1, tableId: 'Projets' }],
  _grist_Tables_column: [{ id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 }],
  _grist_Views: [],
  _grist_Views_section: [],
  _grist_Pages: [],
  _grist_Views_section_field: [],
  _grist_ACLResources: [{ id: 1, tableId: '*', colIds: '*' }],
  _grist_ACLRules: [{ id: 1, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' }],
  Projets: [{ id: 1, Nom: 'a' }],
};

// Un Grist de poche : `refuse` (un texte) fait refuser toute écriture comme le ferait Grist pour un lecteur.
function fakePort({ refuse = null, document = meta } = {}) {
  return {
    applied: [],
    async fetchRows(t) {
      return document[t] || [];
    },
    async apply(actions) {
      if (refuse) throw new Error(refuse);
      this.applied.push(actions);
    },
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}

async function setup({ refuse = null, prompt = async () => 'Mon modèle' } = {}) {
  const port = fakePort({ refuse });
  const store = createStore(port);
  await store.load();
  const made = createActions({ store, port, windows: { confirm: async () => true, prompt } });
  return { port, store, ...made };
}

test('un nom de table pris est remplacé par le suivant libre, sans tenir compte de la casse', () => {
  assert.equal(freeTableId('Personnes', ['Projets']), 'Personnes');
  assert.equal(freeTableId('Personnes', ['Personnes']), 'Personnes2');
  assert.equal(freeTableId('Personnes', ['personnes', 'PERSONNES2']), 'Personnes3', 'Grist compare les noms sans la casse');
  assert.equal(freeTableId('Groupes', ['Groupes', 'Groupes2', 'Groupes3']), 'Groupes4');
  assert.equal(freeTableId('Personnes', []), 'Personnes');
});

test("créer les tables sous d'autres noms : les groupes visent la nouvelle table des groupes, jamais l'ancienne", () => {
  const list = createPeopleActions({ mode: 'reflist', names: ['RH'], tableId: 'Personnes2', groupsTable: 'Groupes2' });
  const tables = list.filter(a => a[0] === 'AddTable').map(a => a[1]);
  assert.deepEqual(tables, ['Groupes2', 'Personnes2']);
  const columns = list.find(a => a[0] === 'AddTable' && a[1] === 'Personnes2')[2];
  assert.equal(columns.find(c => c.id === 'Groupes').type, 'RefList:Groupes2');
  assert.deepEqual(createPeopleActions({}).find(a => a[0] === 'AddTable')[1], 'Personnes', 'sans nom donné : les noms habituels');
});

test("une page ouverte hors de Grist le dit, avec ce qu'il faut faire, au lieu de proposer un réglage d'accès sans rapport", () => {
  assert.equal(bootErrorText('Unknown forward destination: grist'), OUTSIDE_GRIST);
  assert.equal(bootErrorText('whatever', { framed: false }), OUTSIDE_GRIST, 'ni cadre ni Grist : on le dit sans lire le message');
  assert.match(OUTSIDE_GRIST, /widget « Personnalisé »/);
  assert.match(bootErrorText('Access not granted'), /Accès complet au document/, 'dans Grist, un accès insuffisant garde son conseil');
  assert.match(bootErrorText('boum'), /Impossible de lire le document \(boum\)/);
  assert.equal(SLOW_LOAD_MS, 20000);
  assert.match(SLOW_LOAD, /rechargez la page/);
});

test('les erreurs du navigateur sans conséquence ne sont pas dites ; les autres le sont', () => {
  assert.equal(worthReporting({ message: 'ResizeObserver loop completed with undelivered notifications.', error: null }), false);
  assert.equal(worthReporting({ message: 'Script error.', error: null }), false, 'rien de lisible : rien à dire');
  assert.equal(worthReporting({ message: 'boum', error: new Error('boum') }), true);
  assert.equal(worthReporting(undefined), false);
});

test("« data » : un refus de Grist reste à l'écran avec ce qui n'a pas été fait, et rend faux", async () => {
  const { actions, store } = await setup({ refuse: 'No write access' });
  const done = await actions.data([['AddTable', 'Personnes', []]], { failed: "La table n'a pas été créée." });
  assert.equal(done, false, "l'appelant sait que rien n'a été fait : il ne dit pas « réussi »");
  assert.equal(store.state.notice.kind, 'warn');
  assert.match(store.state.notice.text, /^La table n'a pas été créée\. Grist a refusé : Vous n'avez qu'un accès en lecture seule/);
});

test('« data » : un succès rend vrai et ne laisse aucun message de refus', async () => {
  const { actions, store, port } = await setup();
  assert.equal(await actions.data([['AddTable', 'Personnes', []]]), true);
  assert.equal(store.state.notice, null);
  assert.equal(port.applied.length, 1);
});

test('un modèle sans nom ou un enregistrement refusé le disent ; annuler la fenêtre ne dit rien', async () => {
  const empty = await setup({ prompt: async () => '   ' });
  await empty.actions.saveModel();
  assert.equal(empty.store.state.notice.kind, 'warn');
  assert.match(empty.store.state.notice.text, /n'a pas de nom : rien n'a été enregistré/);
  assert.equal(empty.port.applied.length, 0);

  const cancelled = await setup({ prompt: async () => null });
  await cancelled.actions.saveModel();
  assert.equal(cancelled.store.state.notice, null, 'annuler est un choix, pas un échec');

  const refused = await setup({ refuse: 'No write access' });
  await refused.actions.saveModel();
  assert.equal(refused.store.state.notice.kind, 'warn');
  assert.match(refused.store.state.notice.text, /Grist a refusé : Vous n'avez qu'un accès en lecture seule/);
});

test('une erreur imprévue est dite une fois, pas à chaque répétition', async () => {
  const { report, store } = await setup();
  report(new Error('boum'));
  const first = store.state.notice;
  assert.match(first.text, /^Quelque chose n'a pas fonctionné : boum/);
  report(new Error('boum'));
  assert.equal(store.state.notice, first, "le même message n'est pas redit tant qu'il est à l'écran");
});

test('des lignes de sauvegarde au contenu abîmé ne se lisent pas : elles sont comptées, la liste ne dit pas « aucune » à tort', async () => {
  const withStorage = {
    ...meta,
    _grist_Tables: [...meta._grist_Tables, { id: 2, tableId: 'PermissionsPlus' }],
    _grist_Tables_column: [...meta._grist_Tables_column, { id: 2, parentId: 2, colId: 'Type', type: 'Text', parentPos: 1 }],
    PermissionsPlus: [
      { id: 1, Type: 'modele', Nom: 'bon', Date: 'x', Contenu: '{"choices":[]}' },
      { id: 2, Type: 'modele', Nom: 'abîmé', Date: 'x', Contenu: '{"choices":' },
      { id: 3, Type: 'sauvegarde', Nom: 'vide', Date: 'x', Contenu: '' },
    ],
  };
  const store = createStore(fakePort({ document: withStorage }));
  await store.load();
  assert.equal(store.storage.items.length, 1, 'la ligne lisible reste');
  assert.equal(store.storage.unreadable, 2, 'les deux autres sont comptées');
  const clean = createStore(fakePort());
  await clean.load();
  assert.equal(clean.storage.unreadable, 0);
});
