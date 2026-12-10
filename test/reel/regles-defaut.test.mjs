// La règle « Tous les autres » écrite à la main (sans condition, dernière de sa liste) dans un vrai Grist, sur un document déjà chargé : plusieurs tables, une soixantaine de lignes, des
// règles posées et reposées plusieurs fois (leurs identifiants sont hauts), des colonnes avec leur propre « Tous les autres » et des colonnes groupées. Bug du 10/12 : « Rien n'a été
// appliqué : ACLRule 105 invalid because listed after default rule » — « rien sauf ça » sur une colonne posait sa règle après le « Tous les autres » de cette colonne, et Grist refuse
// toute règle qui suit une règle sans condition. Chaque geste est posé, validé (Grist doit l'accepter), puis de vraies personnes sont interrogées : Grist doit répondre ce que la simulation annonce.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { freshStore, newRun, people, seedPeopleAndProjects, validateAndSettle } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { linkFor } from '../../js/app/actions/people-setup.js';
import { friendlyGristError } from '../../js/app/state/role.js';

const skip = !lab.enabled();
const run = newRun();
const STAG = { kind: 'group', value: 'Stagiaires', role: 'editors' };
const RH = { kind: 'group', value: 'RH', role: 'editors' };

// Les règles écrites à la main, comme dans la page « Règles d'accès » de Grist : chaque liste finit par « Tous les autres » (condition vide).
const HAND = [
  ['*', '*', 'user.Access == OWNER', '+CRUDS'],
  ['*', '*', '', '+CRUD-S'],
  ['Projets', 'Salaire', 'user.Access == OWNER', '+RU'],
  ['Projets', 'Salaire', '', '-U'],
  ['Projets', 'Nom,Statut', 'user.Access == OWNER', '+RU'],
  ['Projets', 'Nom,Statut', '', '+R'],
  ['Projets', '*', 'user.Access == OWNER', '+CRUD'],
  ['Projets', '*', '', '+CRUD'],
  ['Taches', '*', 'user.Access == OWNER', '+CRUD'],
  ['Taches', '*', '', '+R-CUD'],
];

// Une règle sans effet (les lecteurs lisent déjà) à l'identifiant 100, avant le « Tous les autres » des tâches : les règles que le widget ajoutera ensuite auront des identifiants au-dessus
// de 100, comme celle du refus d'Antoine (« ACLRule 105 »).
async function raiseRuleIds(owner, doc) {
  const resources = await lab.metaTable(owner, doc, '_grist_ACLResources');
  const rules = await lab.metaTable(owner, doc, '_grist_ACLRules');
  const taches = resources.find(r => r.tableId === 'Taches' && r.colIds === '*');
  const mine = rules.filter(r => r.resource === taches.id).sort((a, b) => a.rulePos - b.rulePos);
  const rulePos = (mine[0].rulePos + mine[1].rulePos) / 2;
  const r = await lab.apply(owner, doc, [
    [
      'AddRecord',
      '_grist_ACLRules',
      100,
      { resource: taches.id, rulePos, aclFormula: 'user.Access == VIEWER', permissionsText: '+R', memo: '' },
    ],
  ]);
  assert.equal(r.status, 200, r.text);
}

// Le document chargé : 60 projets, une table de tâches, et les règles posées à trois reprises (chaque pose retire et recrée les règles : les identifiants montent).
async function build(tag) {
  const { owner, stag, rh } = await people(`dflt-${tag}-${run}`, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, `defaut-${tag}-${run}`);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  const n = 58;
  await lab.apply(owner, doc, [
    [
      'BulkAddRecord',
      'Projets',
      Array(n).fill(null),
      {
        Nom: Array.from({ length: n }, (_, i) => `projet ${i}`),
        Salaire: Array.from({ length: n }, (_, i) => 100 + i),
        Statut: Array.from({ length: n }, (_, i) => (i % 5 ? 'Ok' : 'Secret')),
      },
    ],
    ['AddTable', 'Taches', [{ id: 'Libelle', type: 'Text' }]],
    ['BulkAddRecord', 'Taches', [null, null, null], { Libelle: ['x', 'y', 'z'] }],
  ]);
  for (let i = 0; i < 3; i++) await lab.setRules(owner, doc, HAND);
  await raiseRuleIds(owner, doc);
  const port = await restPort(owner, doc);
  return { owner, stag, rh, doc, port };
}

const loaded = async (port, persona = STAG) => {
  const store = createStore(port);
  await store.load();
  await store.setLink(linkFor());
  await store.loadAllRows();
  store.set({ persona: { ...persona } });
  return store;
};
// Une modification qui change vraiment la valeur (Grist ne contrôle pas l'accès d'une écriture qui ne change rien : elle rend 200).
let counter = 1000;
const update = async (who, doc, id, field) =>
  (await lab.patchRecords(who, doc, 'Projets', [{ id, fields: { [field]: field === 'Salaire' ? ++counter : `m${++counter}` } }])).status;
const verdict = status => (status === 200 ? 'allow' : 'deny');
// Ce que la simulation dit de la modification d'une colonne par ce type d'utilisateur, une fois les règles dans le document.
const simulated = async (port, persona, colId) => (await freshStore(port, persona)).simulate().tables.get('Projets').colState[colId].update;

test(
  "rien sauf ça sur une colonne qui a son « Tous les autres » : Grist accepte, le groupe choisi modifie la colonne et rien d'autre, les autres groupes restent sous le défaut",
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, rh, doc, port } = await build('col');
    const rules = (await lab.metaTable(owner, doc, '_grist_ACLRules')).map(r => r.id);
    assert.ok(Math.max(...rules) >= 100, `les identifiants de règles sont hauts (${Math.max(...rules)}) : un document déjà travaillé`);
    // Avant : la colonne est fermée à la modification pour tout le monde sauf les propriétaires (le défaut `-U`).
    assert.equal(await update(stag, doc, 1, 'Salaire'), 403);
    assert.equal(await update(rh, doc, 1, 'Salaire'), 403);
    const store = await loaded(port);
    assert.equal(store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
    const res = store.pending().next.resources.find(r => r.tableId === 'Projets' && r.colIds.join() === 'Salaire');
    assert.equal(res.rules[res.rules.length - 1].aclFormula, '', '« Tous les autres » reste la dernière règle de la colonne');
    await validateAndSettle(store, port); // avant le correctif : « ACLRule N invalid because listed after default rule »

    assert.equal(await update(stag, doc, 1, 'Salaire'), 200, 'le groupe choisi modifie la colonne (la règle passe avant le défaut)');
    assert.equal(await update(stag, doc, 1, 'Nom'), 403, 'rien sauf ça : pas les autres colonnes');
    assert.equal(await update(rh, doc, 1, 'Salaire'), 403, 'un autre groupe reste sous le défaut de la colonne');
    assert.equal(await update(rh, doc, 1, 'Nom'), 200, 'et ne perd rien ailleurs');
    assert.equal(await update(owner, doc, 1, 'Salaire'), 200);
    // La simulation dit la même chose que Grist.
    for (const [who, persona] of [
      [stag, STAG],
      [rh, RH],
    ])
      for (const column of ['Salaire', 'Nom'])
        assert.equal(await simulated(port, persona, column), verdict(await update(who, doc, 2, column)), `${persona.value} / ${column}`);
    // Rétablir : la règle du document part, tout revient comme avant.
    const again = await loaded(port);
    const item = again
      .simulate()
      .applied.get('Projets')
      .items.find(i => i.effect === 'onlyupdate');
    assert.ok(item, 'le widget retrouve le « rien sauf ça » dans le document');
    again.restoreItem(item);
    await validateAndSettle(again, port);
    assert.equal(await update(stag, doc, 1, 'Salaire'), 403, 'rétabli : la colonne est refermée par le défaut');
    assert.equal(await update(stag, doc, 1, 'Nom'), 200, 'et les autres colonnes sont rouvertes');
  },
);

test(
  'colonnes groupées avec un « Tous les autres », plusieurs « rien sauf ça » à la fois, une colonne cachée : Grist accepte le lot, puis un deuxième lot par-dessus',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, rh, doc, port } = await build('lot');
    const store = await loaded(port);
    assert.equal(
      store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }),
      'added',
      'une colonne qui sort du groupe « Nom,Statut »',
    );
    assert.equal(
      store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Statut' }),
      'added',
      "l'autre colonne du groupe : une deuxième colonne gardée",
    );
    assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
    await validateAndSettle(store, port);
    const read = await lab.records(stag, doc, 'Projets');
    assert.equal(read.status, 200);
    assert.deepEqual(Object.keys(read.json.records[0].fields).sort(), ['Nom', 'Statut'], 'Salaire est caché au groupe');
    assert.equal(await update(stag, doc, 1, 'Nom'), 200);
    assert.equal(await update(stag, doc, 1, 'Statut'), 200);
    assert.equal(await update(rh, doc, 1, 'Salaire'), 403, 'le défaut de la colonne tient pour un autre groupe');
    assert.equal(await update(owner, doc, 1, 'Salaire'), 200);

    // Par-dessus ce que le widget vient d'écrire : encore un lot (la table des tâches a son défaut en lecture seule).
    const next = await loaded(port);
    assert.equal(next.toggle({ effect: 'hide', scope: 'table', tableId: 'Taches' }), 'added');
    assert.equal(next.toggle({ effect: 'nodelete', scope: 'table', tableId: 'Projets' }), 'added');
    await validateAndSettle(next, port);
    assert.equal((await lab.deleteRows(stag, doc, 'Projets', [3])).status, 403, 'plus de suppression pour le groupe');
    assert.equal((await lab.deleteRows(rh, doc, 'Projets', [3])).status, 200, 'les autres suppriment encore');
    assert.equal((await lab.records(stag, doc, 'Taches')).status, 403, 'la table des tâches est cachée au groupe');
    assert.equal((await lab.records(rh, doc, 'Taches')).status, 200);
  },
);

test(
  'le refus brut de Grist (une règle après « Tous les autres ») est dit en français avec le numéro de la règle, sans le texte anglais',
  { skip, timeout: 120000 },
  async () => {
    const { owner, doc, port } = await build('brut');
    const rows = await lab.metaTable(owner, doc, '_grist_ACLRules');
    const resources = await lab.metaTable(owner, doc, '_grist_ACLResources');
    const taches = resources.find(r => r.tableId === 'Taches' && r.colIds === '*');
    const last = Math.max(...rows.filter(r => r.resource === taches.id).map(r => r.rulePos));
    const raw = await lab.apply(owner, doc, [
      [
        'AddRecord',
        '_grist_ACLRules',
        null,
        { resource: taches.id, rulePos: last + 1, aclFormula: 'user.Access == EDITOR', permissionsText: '-D', memo: '' },
      ],
    ]);
    assert.notEqual(raw.status, 200, 'Grist refuse une règle placée après « Tous les autres »');
    assert.match(raw.text, /ACLRule \d+ invalid because listed after default rule/, 'le texte de Grist que le widget traduit');
    const number = /ACLRule (\d+)/.exec(raw.text)[1];
    let thrown = '';
    try {
      await port.apply([
        [
          'AddRecord',
          '_grist_ACLRules',
          null,
          { resource: taches.id, rulePos: last + 2, aclFormula: 'user.Access == EDITOR', permissionsText: '-D', memo: '' },
        ],
      ]);
    } catch (e) {
      thrown = String(e.message);
    }
    const said = friendlyGristError(/"error":"([^"]+)"/.exec(thrown)?.[1] || thrown);
    assert.doesNotMatch(said, /listed after|invalid because/);
    assert.match(said, /la règle n° \d+ se trouve après la règle « Tous les autres »/);
    assert.ok(Number(number) > 0);
    assert.match(said, /Rien n'a été modifié/);
  },
);
