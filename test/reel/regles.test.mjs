// Essais dans un vrai Grist (GRIST_URL, Grist lancé avec GRIST_TEST_LOGIN=1) : le widget pose des règles avec
// ses propres actions, puis chaque personne lit le document, et ce que Grist rend est comparé à la simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { readModel } from '../../js/acl/rules/model.js';
import { applyDraft } from '../../js/acl/rules/draft.js';
import { diffActions } from '../../js/acl/rules/diff.js';
import { Ruler, viewOfTable } from '../../js/acl/simulate/ruler.js';
import { RowView } from '../../js/acl/formula/formula-eval.js';
import { buildUser } from '../../js/acl/rules/people.js';

const skip = !lab.enabled();
const run = Date.now().toString(36);
const mail = n => `${n}-${run}@example.com`;

async function setup() {
  const owner = await lab.person(mail('owner'));
  const people = { stag: await lab.person(mail('stag')), rh: await lab.person(mail('rh')), dehors: await lab.person(mail('dehors')) };
  const doc = await lab.newDoc(owner, `essai-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList' },
      ],
    ],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
        { id: 'Statut', type: 'Text' },
      ],
    ],
    ['AddTable', 'Interne', [{ id: 'Note', type: 'Text' }]],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null],
      {
        Email: [people.stag.email, people.rh.email],
        Groupes: [
          ['L', 'Stagiaires'],
          ['L', 'RH', 'Stagiaires'],
        ],
      },
    ],
    ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], Salaire: [10, 20, 30], Statut: ['Ok', 'Secret', 'Ok'] }],
    ['AddRecord', 'Interne', null, { Note: 'x' }],
  ]);
  await lab.share(owner, doc, {
    [people.stag.email]: 'editors',
    [people.rh.email]: 'editors',
    [people.dehors.email]: 'editors',
    'everyone@getgrist.com': 'viewers',
  });
  return { owner, people, doc };
}

test("règles posées par le widget : Grist et la simulation sont d'accord", { skip }, async () => {
  const { owner, people, doc } = await setup();
  const attrs = { name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
  const draftPeople = { attrName: 'Personne', lookupColId: 'Email', groupsColId: 'Groupes', groupsType: 'ChoiceList' };
  const draft = {
    removed: [],
    choices: [
      { id: 'c1', effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', audience: { kind: 'group', value: 'Stagiaires' } },
      { id: 'c2', effect: 'hide', scope: 'rows', tableId: 'Projets', condition: '$Statut == "Secret"', audience: { kind: 'anon' } },
      { id: 'c3', effect: 'hide', scope: 'table', tableId: 'Interne', audience: { kind: 'outsider' } },
    ],
  };
  const current = {
    resources: await lab.metaTable(owner, doc, '_grist_ACLResources'),
    rules: await lab.metaTable(owner, doc, '_grist_ACLRules'),
  };
  const model = readModel(current.resources, current.rules);
  model.userAttributes.push({ id: null, ...attrs });
  const next = applyDraft(model, draft, { people: draftPeople, memoOf: c => c.id });
  const actions = diffActions(current, next);
  const res = await lab.apply(owner, doc, actions);
  assert.equal(res.status, 200, res.text);

  // Ce que Grist a rangé : les formules du widget sont lues par Grist (aclFormulaParsed non vide).
  const rules = await lab.metaTable(owner, doc, '_grist_ACLRules');
  assert.ok(
    rules.filter(r => String(r.memo).startsWith('Permissions+')).every(r => r.aclFormulaParsed),
    'Grist doit avoir analysé chaque formule',
  );

  const ruler = new Ruler(readModel(await lab.metaTable(owner, doc, '_grist_ACLResources'), rules));
  const projets = (await lab.records(owner, doc, 'Projets')).json.records;
  const rows = projets.map(r => ({ id: r.id, view: new RowView(r.fields) }));
  const persons = (await lab.records(owner, doc, 'Personnes')).json.records;
  const link = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
  const rowsOf = () => persons.map(p => ({ id: p.id, values: p.fields }));
  const userOf = (access, email, loggedIn = true) => buildUser({ access, email, loggedIn }, link, rowsOf);
  const cols = ['Nom', 'Salaire', 'Statut'];

  const cases = [
    ['stagiaire', people.stag, userOf('editors', people.stag.email)],
    ['rh (aussi stagiaire)', people.rh, userOf('editors', people.rh.email)],
    ['connecté hors table', people.dehors, userOf('editors', people.dehors.email)],
    ['non connecté', lab.anonymous, userOf('viewers', null, false)],
  ];
  for (const [name, who, user] of cases) {
    const sim = viewOfTable(ruler, 'Projets', cols, rows, user);
    const real = await lab.records(who, doc, 'Projets');
    assert.equal(real.status, 200, `${name} : ${real.text}`);
    const realIds = real.json.records.map(r => r.id);
    assert.deepEqual(realIds, sim.visibleRows, `${name} : lignes visibles`);
    const realCols = new Set(real.json.records.flatMap(r => Object.keys(r.fields)));
    for (const c of cols) {
      assert.equal(!realCols.has(c) && realIds.length > 0, sim.hiddenColumns.includes(c), `${name} : colonne ${c}`);
    }
    const interne = sim.hidden ? null : 1;
    const simInterne = viewOfTable(ruler, 'Interne', ['Note'], [{ id: 1, view: new RowView({ Note: 'x' }) }], user);
    const realInterne = await lab.records(who, doc, 'Interne');
    const seesInterne = realInterne.status === 200 && realInterne.json.records.length > 0;
    assert.equal(seesInterne, simInterne.visibleRows.length > 0 && !simInterne.hidden, `${name} : table Interne`);
    void interne;
  }
});
