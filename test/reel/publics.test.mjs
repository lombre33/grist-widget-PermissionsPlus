// Tous les publics et tous les types de groupes, dans un vrai Grist : le widget pose ses règles (comme le fait l'interface),
// puis chaque personne lit le document, et Grist est comparé à la simulation du widget.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, world } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';
import { createPeopleActions, groupCell, linkFor } from '../../js/app/people-setup.js';

const skip = !lab.enabled();
const run = newRun();
const TABLES = { Projets: ['Nom', 'Salaire', 'Statut', 'Resp'], Interne: ['Note'] };

async function build(mode, tag) {
  const { owner, who } = await world(`${tag}-${run}`);
  const doc = await lab.newDoc(owner, `pub-${tag}-${run}`);
  const port = await restPort(owner, doc);
  await port.apply(createPeopleActions({ mode, names: ['RH', 'Stagiaires'] }));
  await port.apply([
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
        { id: 'Statut', type: 'Text' },
        { id: 'Resp', type: 'Text' },
      ],
    ],
    ['AddTable', 'Interne', [{ id: 'Note', type: 'Text' }]],
    [
      'BulkAddRecord',
      'Projets',
      [null, null, null],
      { Nom: ['A', 'B', 'C'], Salaire: [1, 2, 3], Statut: ['Ok', 'Secret', 'Ok'], Resp: ['x', 'y', 'z'] },
    ],
    ['AddRecord', 'Interne', null, { Note: 'n' }],
  ]);
  const store = createStore(port);
  await store.load();
  await store.setLink(linkFor());
  const groups = store.people().groups;
  const g = label => groups.find(x => x.label === label).value;
  const column = store.people().column;
  const cell = (...labels) => groupCell(column, labels.map(g));
  await port.apply([
    [
      'BulkAddRecord',
      'Personnes',
      [null, null, null],
      {
        Email: [who.stag.email, who.rh.email, who.viewer.email],
        Groupes: [cell('Stagiaires'), mode === 'choice' ? cell('RH') : cell('RH', 'Stagiaires'), cell('RH')],
      },
    ],
  ]);
  await lab.share(owner, doc, {
    [who.stag.email]: 'editors',
    [who.rh.email]: 'editors',
    [who.viewer.email]: 'viewers',
    [who.dehors.email]: 'editors',
    'everyone@getgrist.com': 'viewers',
  });
  await store.load();
  await store.setLink(linkFor());
  return { owner, who, doc, port, store, g };
}

for (const [mode, label] of [
  ['choice', 'liste de choix'],
  ['reflist', 'références multiples'],
]) {
  test(`tous les publics, groupes en ${label}`, { skip, timeout: 180000 }, async () => {
    const { owner, who, doc, port, store, g } = await build(mode, mode);
    const choices = [
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', audience: { kind: 'group', value: g('Stagiaires') } },
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Statut', audience: { kind: 'notgroup', value: g('RH') } },
      { effect: 'hide', scope: 'table', tableId: 'Interne', audience: { kind: 'outsider' } },
      { effect: 'hide', scope: 'rows', tableId: 'Projets', condition: '$Statut == "Secret"', audience: { kind: 'anon' } },
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Resp', audience: { kind: 'email', value: who.rh.email } },
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom', audience: { kind: 'role', value: 'viewers' } },
    ];
    for (const c of choices) store.addChoice(c);
    await store.loadAllRows();
    const result = await validate(store, port, { backup: true });
    assert.equal(result.ok, true, result.error);
    const sims = {
      stag: { kind: 'person' },
      rh: { kind: 'person' },
      viewer: { kind: 'person', role: 'viewers' },
      dehors: { kind: 'email', email: who.dehors.email, role: 'editors' },
      anon: { kind: 'anon', role: 'viewers' },
    };
    const ppl = store.people();
    for (const k of ['stag', 'rh', 'viewer']) sims[k].personId = ppl.rows.find(r => r.values.Email === who[k].email).id;
    const real = { ...who, anon: lab.anonymous };
    // Les règles du widget, relues telles que Grist les a rangées : on compare à ce que Grist a rangé, pas au brouillon.
    const fresh = createStore(port);
    await fresh.load();
    await fresh.setLink(linkFor());
    await fresh.loadAllRows();
    const problems = [];
    for (const [name, persona] of Object.entries(sims)) {
      fresh.set({ persona });
      const sim = fresh.simulate();
      for (const [tableId, cols] of Object.entries(TABLES)) {
        const view = sim.tables.get(tableId);
        const res = await lab.records(real[name], doc, tableId);
        const realIds = res.status === 200 ? res.json.records.map(r => r.id) : [];
        const simIds = view.hidden ? [] : view.visibleRows;
        const realCols = new Set(res.status === 200 ? res.json.records.flatMap(r => Object.keys(r.fields)) : []);
        const simCols = cols.filter(c => !view.hiddenColumns.includes(c));
        if (JSON.stringify(realIds) !== JSON.stringify(simIds))
          problems.push(`${name}/${tableId} lignes Grist ${realIds} ≠ simulation ${simIds}`);
        else if (realIds.length && JSON.stringify(cols.filter(c => realCols.has(c))) !== JSON.stringify(simCols))
          problems.push(`${name}/${tableId} colonnes Grist ${[...realCols]} ≠ simulation ${simCols}`);
      }
    }
    assert.deepEqual(problems, []);
    // Et les effets attendus, en toutes lettres.
    const stagView = (await lab.records(who.stag, doc, 'Projets')).json.records[0].fields;
    assert.ok(
      !('Salaire' in stagView) && 'Resp' in stagView && !('Statut' in stagView),
      "stagiaire : ni Salaire ni Statut (il n'est pas RH), mais Resp",
    );
    const rhView = (await lab.records(who.rh, doc, 'Projets')).json.records[0].fields;
    assert.equal(
      'Salaire' in rhView,
      mode === 'choice',
      "rh voit Salaire sauf s'il est aussi dans le groupe Stagiaires (références multiples)",
    );
    assert.ok('Statut' in rhView && !('Resp' in rhView), 'rh : Statut, mais pas Resp (son adresse est visée)');
    assert.equal(
      (await lab.records(who.dehors, doc, 'Interne')).status === 200 &&
        (await lab.records(who.dehors, doc, 'Interne')).json.records.length > 0,
      false,
      'Interne caché aux connectés absents de la table',
    );
    assert.deepEqual(
      (await lab.records(lab.anonymous, doc, 'Projets')).json.records.map(r => r.id),
      [1, 3],
      'anonyme : pas la ligne Secret',
    );
    void owner;
  });
}
