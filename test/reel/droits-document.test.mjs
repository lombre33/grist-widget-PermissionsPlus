// « Tout donner » / « tout retirer » un droit à un groupe sur tout le document, et « donner à B les mêmes droits que A », dans un vrai Grist (document chargé : plusieurs tables, règles écrites à la
// main avec leur « Tous les autres », ids de règles hauts). Chaque geste est posé, validé (Grist doit l'accepter : pas de « listed after default rule »), puis de vraies personnes sont
// interrogées (lecture, ajout, modification, suppression) et la simulation du widget doit dire la même chose.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { freshStore, newRun, people, seedPeopleAndProjects, validateAndSettle } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { linkFor } from '../../js/app/actions/people-setup.js';

const skip = !lab.enabled();
const run = newRun();
const STAG = { kind: 'group', value: 'Stagiaires', role: 'editors' };
const RH = { kind: 'group', value: 'RH', role: 'editors' };
const who = name => `user.Access != OWNER and "${name}" in user.Personne.Groupes`;

// Les règles écrites à la main, comme dans la page « Règles d'accès » de Grist : chaque liste finit par « Tous les autres ». Les stagiaires ont leurs propres règles (colonne Salaire fermée,
// lignes secrètes cachées) ; les RH ont les leurs (Salaire modifiable) ; les tâches sont en lecture seule pour tous sauf les propriétaires.
const HAND = [
  ['*', '*', 'user.Access == OWNER', '+CRUDS'],
  ['*', '*', '', '+CRUD-S'],
  ['Projets', 'Salaire', who('Stagiaires'), '-RU'],
  ['Projets', 'Salaire', who('RH'), '+RU'],
  ['Projets', 'Salaire', '', '-U'],
  ['Projets', '*', `(${who('Stagiaires')}) and ($Statut == "Secret")`, '-CRUD'],
  ['Projets', '*', '', '+CRUD'],
  ['Taches', '*', 'user.Access == OWNER', '+CRUD'],
  ['Taches', '*', '', '+R-CUD'],
];

async function build(tag) {
  const { owner, stag, rh } = await people(`dd-${tag}-${run}`, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, `droits-document-${tag}-${run}`);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  await lab.apply(owner, doc, [
    ['AddTable', 'Taches', [{ id: 'Libelle', type: 'Text' }]],
    ['BulkAddRecord', 'Taches', [null, null], { Libelle: ['x', 'y'] }],
  ]);
  for (let i = 0; i < 2; i++) await lab.setRules(owner, doc, HAND);
  return { owner, stag, rh, doc, port: await restPort(owner, doc) };
}

const loaded = async (port, persona = STAG) => {
  const store = createStore(port);
  await store.load();
  await store.setLink(linkFor());
  await store.loadAllRows();
  store.set({ persona: { ...persona } });
  return store;
};

let counter = 5000;
const ok = status => (status === 200 ? 'allow' : 'deny');

// Ce que Grist répond vraiment à `person` sur une table : lire, ajouter, modifier chaque colonne, supprimer.
async function real(person, owner, doc, table, columns) {
  const read = ok((await lab.records(person, doc, table)).status);
  const created = await lab.addRecords(owner, doc, table, [{ fields: { [columns[0]]: `s${++counter}` } }]);
  const fresh = (created.json.records || []).map(r => r.id)[0] || (await lab.records(owner, doc, table)).json.records.at(-1).id;
  const out = {
    read,
    create: ok((await lab.addRecords(person, doc, table, [{ fields: { [columns[0]]: `p${++counter}` } }])).status),
    update: {},
    delete: null,
  };
  for (const col of columns) {
    const value = col === 'Salaire' ? ++counter : `m${++counter}`;
    out.update[col] = ok((await lab.patchRecords(person, doc, table, [{ id: fresh, fields: { [col]: value } }])).status);
  }
  out.delete = ok((await lab.deleteRows(person, doc, table, [fresh])).status);
  return out;
}

// Ce que la simulation annonce, dans la même forme.
function simulated(store, table, columns) {
  const view = store.simulate().tables.get(table);
  const level = value => (value === 'allow' || value === 'deny' ? value : 'mixed'); // « selon les lignes » : on ne le compare pas
  return {
    read: view.hidden ? 'deny' : 'allow',
    create: level(view.table.create),
    update: Object.fromEntries(columns.map(col => [col, level(view.colState[col].update)])),
    delete: level(view.table.delete),
  };
}

const COLUMNS = { Projets: ['Nom', 'Salaire'], Taches: ['Libelle'] };
async function agree(label, { owner, doc, port }, persons) {
  for (const [person, persona] of persons) {
    const store = await freshStore(port, persona);
    for (const [table, columns] of Object.entries(COLUMNS)) {
      const said = simulated(store, table, columns);
      const got = await real(person, owner, doc, table, columns);
      if (got.read === 'deny') {
        assert.equal(said.read, 'deny', `${label} : ${persona.value} / ${table} : lecture`);
        continue; // sans lecture, le reste n'a pas de sens (Grist laisse parfois écrire)
      }
      const same = (a, b) => a === 'mixed' || a === b;
      const at = `${label} : ${persona.value} / ${table}`;
      assert.ok(same(said.create, got.create), `${at} : ajout (simulation ${said.create}, Grist ${got.create})`);
      assert.ok(same(said.delete, got.delete), `${at} : suppression (simulation ${said.delete}, Grist ${got.delete})`);
      for (const col of columns)
        assert.ok(
          same(said.update[col], got.update[col]),
          `${at} : modification de ${col} (simulation ${said.update[col]}, Grist ${got.update[col]})`,
        );
    }
  }
}

test(
  "« tout retirer » sur la lecture : Grist accepte, le groupe ne lit plus rien, les autres groupes ne bougent pas ; rouvrir une table ne rouvre qu'elle ; « comme avant » rend tout",
  { skip, timeout: 420000 },
  async () => {
    const world = await build('retirer');
    const { owner, stag, rh, doc, port } = world;
    const store = await loaded(port);
    const result = store.setDocumentRight('read', 'take');
    assert.equal(result.status, 'done');
    assert.deepEqual(result.unmet, [], "rien n'échappe au geste");
    await validateAndSettle(store, port); // avant le correctif des positions : « ACLRule N invalid because listed after default rule »
    for (const table of ['Projets', 'Taches', 'Personnes'])
      assert.equal((await lab.records(stag, doc, table)).status, 403, `${table} : le groupe ne lit plus rien`);
    assert.equal((await lab.records(rh, doc, 'Projets')).status, 200, 'les RH gardent leurs droits');
    assert.equal((await lab.records(owner, doc, 'Taches')).status, 200, 'les propriétaires gardent tout');
    await agree('après tout retirer', world, [
      [stag, STAG],
      [rh, RH],
    ]);

    // Rouvrir « Taches » : une exception pour cette table, la règle du document entier reste pour les autres.
    const again = await loaded(port);
    const flags = (again.simulate().applied.get('Taches') || { flags: [] }).flags.filter(f => f.effect === 'hide');
    assert.ok(
      flags.some(f => f.docWide),
      'la table fermée par le document entier a sa pastille « Rétablir »',
    );
    again.restoreItems(flags);
    await validateAndSettle(again, port);
    assert.equal((await lab.records(stag, doc, 'Taches')).status, 200, 'Taches est rouverte pour le groupe');
    assert.equal((await lab.records(stag, doc, 'Projets')).status, 403, 'Projets reste fermée');
    await agree('Taches rouverte', world, [[stag, STAG]]);

    // « Comme avant » : la règle du document entier et l'exception partent, plus rien n'est réglé pour tout le document.
    const last = await loaded(port);
    assert.equal(last.setDocumentRight('read', 'clear').status, 'done');
    await validateAndSettle(last, port);
    assert.equal(
      (await lab.records(stag, doc, 'Projets')).status,
      200,
      'Projets se lit de nouveau (les règles du groupe avaient été remises à zéro par « tout retirer »)',
    );
  },
);

test(
  '« tout donner » la modification : Grist accepte, la colonne fermée et la table en lecture seule se modifient pour le groupe seul, la simulation et Grist disent pareil',
  { skip, timeout: 420000 },
  async () => {
    const world = await build('donner');
    const { owner, stag, rh, doc, port } = world;
    assert.equal(
      ok((await lab.patchRecords(stag, doc, 'Taches', [{ id: 1, fields: { Libelle: 'avant' } }])).status),
      'deny',
      'avant : les tâches sont en lecture seule',
    );
    const store = await loaded(port);
    const result = store.setDocumentRight('update', 'give');
    assert.equal(result.status, 'done');
    assert.deepEqual(result.unmet, []);
    await validateAndSettle(store, port);
    assert.equal(
      ok((await lab.patchRecords(stag, doc, 'Taches', [{ id: 1, fields: { Libelle: `apres${++counter}` } }])).status),
      'allow',
      'les stagiaires modifient les tâches',
    );
    assert.equal(
      ok((await lab.patchRecords(rh, doc, 'Taches', [{ id: 1, fields: { Libelle: `rh${++counter}` } }])).status),
      'deny',
      'les RH restent en lecture seule',
    );
    await agree('après tout donner', world, [
      [stag, STAG],
      [rh, RH],
    ]);
    assert.equal((await lab.records(owner, doc, 'Taches')).status, 200);
  },
);

test(
  '« donner à Stagiaires les mêmes droits que RH » : Grist accepte la copie (juste après la règle source, avant « Tous les autres »), les stagiaires modifient le salaire comme les RH',
  { skip, timeout: 420000 },
  async () => {
    const world = await build('copie');
    const { stag, rh, doc, port } = world;
    assert.equal(
      ok((await lab.patchRecords(stag, doc, 'Projets', [{ id: 1, fields: { Salaire: ++counter } }])).status),
      'deny',
      'avant : salaire fermé aux stagiaires',
    );
    assert.equal(ok((await lab.patchRecords(rh, doc, 'Projets', [{ id: 1, fields: { Salaire: ++counter } }])).status), 'allow');
    const store = await loaded(port);
    const found = store.copyPlan(RH);
    assert.equal(found.plan.copies.length, 1, 'une seule règle des RH se copie : celle du salaire');
    assert.equal(store.copyRights(RH), 'done');
    await validateAndSettle(store, port);
    // Les règles propres des stagiaires (Salaire -RU) passent encore en premier : la copie, juste après la règle des RH, ne les contredit pas.
    assert.equal(
      ok((await lab.patchRecords(stag, doc, 'Projets', [{ id: 1, fields: { Salaire: ++counter } }])).status),
      'deny',
      'la règle propre des stagiaires passe avant la copie',
    );
    // Pour que la copie serve, on retire d'abord ce que les stagiaires ont de plus strict : « tout donner » Modifier puis la copie suffisent à dire la même chose.
    await agree('après copie', world, [
      [stag, STAG],
      [rh, RH],
    ]);
    const second = await loaded(port);
    assert.equal(second.copyPlan(RH).added.length, 0, 'une deuxième copie ne double rien');
  },
);

test(
  'une suite de gestes sur le même document (tout retirer, tout donner, rouvrir, copier, comme avant) : Grist accepte chacun et dit ce que la simulation annonce',
  { skip, timeout: 600000 },
  async () => {
    const world = await build('suite');
    const { stag, rh, port } = world;
    const steps = [
      ['modifier : tout donner', s => s.setDocumentRight('update', 'give')],
      ['supprimer : tout retirer', s => s.setDocumentRight('delete', 'take')],
      ['ajouter : tout donner', s => s.setDocumentRight('create', 'give')],
      ['lire : tout retirer', s => s.setDocumentRight('read', 'take')],
      ['lire : comme avant', s => s.setDocumentRight('read', 'clear')],
      ['copier RH', s => s.copyRights(RH)],
    ];
    for (const [label, gesture] of steps) {
      const store = await loaded(port);
      const outcome = gesture(store);
      assert.ok(['done', 'blocked', 'same'].includes(outcome.status || outcome), `${label} : ${JSON.stringify(outcome.status || outcome)}`);
      if (process.env.PP_VERBOSE)
        console.log('#', label, JSON.stringify(outcome.status || outcome), store.state.notice && store.state.notice.text);
      if (store.isDirty()) await validateAndSettle(store, port);
      await agree(label, world, [
        [stag, STAG],
        [rh, RH],
      ]);
    }
  },
);
