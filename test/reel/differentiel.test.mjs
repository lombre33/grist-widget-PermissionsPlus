// Essai différentiel dans un vrai Grist : des règles écrites à la main (comme le ferait une personne dans la page « Règles
// d'accès » de Grist), plusieurs personnes, et pour chacune ce que Grist rend vraiment comparé à la simulation du widget.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, readings, shareWithEveryone, world } from './aides.mjs';
import { readModel } from '../../js/acl/rules/model.js';
import { Ruler, viewOfTable } from '../../js/acl/simulate/ruler.js';
import { RowView } from '../../js/acl/formula/formula-eval.js';
import { buildUser } from '../../js/acl/rules/people.js';

const skip = !lab.enabled();
const run = newRun();
const ATTR = lab.PEOPLE_LINK;

// Des règles à la main : [tableId, colIds, aclFormula, permissionsText] (dans l'ordre de Grist).
const SCENARIOS = {
  'chacun ses lignes': [
    ['Projets', '*', 'user.Access == OWNER', 'all'],
    ['Projets', '*', 'rec.Resp == user.Email', '+CRUD'],
    ['Projets', '*', '', 'none'],
  ],
  'colonnes pour les lecteurs': [['Projets', 'Salaire,Statut', 'user.Access == VIEWER', '-R']],
  'groupe et lignes secrètes': [
    ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'],
    ['Projets', '*', 'rec.Statut == "Secret"', '-R'],
  ],
  'table cachée aux inconnus': [['Interne', '*', 'user.IsLoggedIn and user.Personne.Email is None', '-R']],
  'insensible à la casse et nom': [['Projets', 'Nom', 'user.Name.upper() == "STAG-X" or rec.Nom.lower() == "alpha"', '-R']],
  'défaut du document': [
    ['*', '*', 'user.Access == VIEWER', '-R'],
    ['Interne', '*', 'user.Access != OWNER', '-R'],
  ],
  'ou, et, non': [['Projets', '*', 'not (rec.Statut == "Ok" or rec.Salaire < 15) and user.Access != OWNER', '-R']],
};

async function newDocWith(owner, who, name) {
  const doc = await lab.newDoc(owner, name);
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
        { id: 'Resp', type: 'Text' },
      ],
    ],
    ['AddTable', 'Interne', [{ id: 'Note', type: 'Text' }]],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null, null],
      {
        Email: [who.stag.email, who.rh.email, who.viewer.email],
        Groupes: [
          ['L', 'Stagiaires'],
          ['L', 'RH'],
          ['L', 'RH'],
        ],
      },
    ],
    [
      'BulkAddRecord',
      'Projets',
      [null, null, null, null],
      {
        Nom: ['Alpha', 'Beta', 'Gamma', 'Delta'],
        Salaire: [10, 20, 30, 40],
        Statut: ['Ok', 'Secret', 'Ok', 'Secret'],
        Resp: [who.stag.email, who.rh.email, who.stag.email, 'autre@x.fr'],
      },
    ],
    ['AddRecord', 'Interne', null, { Note: 'x' }],
  ]);
  await shareWithEveryone(owner, doc, who);
  return doc;
}

test("simulation et Grist d'accord sur des règles écrites à la main", { skip, timeout: 180000 }, async () => {
  const { owner, who } = await world(run);
  const doc = await newDocWith(owner, who, `diff-${run}`);
  const persons = (await lab.records(owner, doc, 'Personnes')).json.records;
  const rowsOf = () => persons.map(p => ({ id: p.id, values: p.fields }));
  const cases = [
    ['stag', who.stag, { access: 'editors', email: who.stag.email, name: who.stag.email.split('@')[0] }],
    ['rh', who.rh, { access: 'editors', email: who.rh.email, name: 'rh' }],
    ['viewer', who.viewer, { access: 'viewers', email: who.viewer.email, name: 'v' }],
    ['dehors', who.dehors, { access: 'editors', email: who.dehors.email, name: 'dehors' }],
    ['anon', lab.anonymous, { access: 'viewers', loggedIn: false }],
  ];
  const tables = { Projets: ['Nom', 'Salaire', 'Statut', 'Resp'], Interne: ['Note'], Personnes: ['Email', 'Groupes'] };
  const problems = [];
  const data = {}; // les données, lues avant toute règle (une règle peut fermer la table même au propriétaire)
  for (const t of Object.keys(tables)) data[t] = (await lab.records(owner, doc, t)).json.records;
  for (const [label, rules] of Object.entries(SCENARIOS)) {
    await lab.setRules(owner, doc, rules);
    const model = readModel(await lab.metaTable(owner, doc, '_grist_ACLResources'), await lab.metaTable(owner, doc, '_grist_ACLRules'));
    const ruler = new Ruler(model);
    for (const [name, person, spec] of cases) {
      const user = buildUser(spec, { attrName: ATTR.name, ...ATTR }, rowsOf);
      if (spec.loggedIn !== false) user.Name = spec.name;
      for (const [tableId, cols] of Object.entries(tables)) {
        const all = data[tableId];
        const rows = all.map(r => ({ id: r.id, view: new RowView(r.fields) }));
        const sim = viewOfTable(ruler, tableId, cols, rows, user);
        const real = await lab.records(person, doc, tableId);
        const { realIds, simIds, realCols, simCols } = readings(real, sim, cols);
        const where = `${label} / ${name} / ${tableId}`;
        if (JSON.stringify(realIds) !== JSON.stringify(simIds))
          problems.push(`${where} : lignes Grist ${JSON.stringify(realIds)} ≠ simulation ${JSON.stringify(simIds)}`);
        else if (realIds.length && JSON.stringify(cols.filter(c => realCols.has(c))) !== JSON.stringify(simCols))
          problems.push(`${where} : colonnes Grist ${[...realCols]} ≠ simulation ${simCols}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
