// Les formules de règles que Grist refuse, comparées une à une avec ce que le widget accepte (11/12). Le widget ne doit JAMAIS laisser partir une formule que Grist refuse : « Valider »
// le dirait d'avance (checkBeforeApply) au lieu de laisser Grist répondre « Unsupported syntax at 1:10 ». Mesuré dans Grist 1.7.23 :
//  - le signe moins devant une valeur (`$Nb > -3`) est refusé : « 0 - 3 » passe ; le widget écrivait « -3 » pour toute condition « inférieur à -3 », ou un clic sur une case négative ;
//  - « $ » devant une lettre accentuée (`$État`) est refusé (le « $ » n'est remplacé que devant une lettre ASCII) : « rec.État » passe. Grist range pourtant tous les identifiants de colonnes en ASCII
//    (« État » devient « Etat », mesuré avec AddTable, AddColumn et RenameColumn) : seule une formule écrite à la main peut s'y heurter ;
//  - un nom inconnu (`foo`, `len(…)`, `NaN`) est refusé : « Unknown variable » ; un nombre saisi « 1,5 » ou « abc » devenait « NaN ».
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people, wait } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { parseFormula } from '../../js/acl/formula/formula-parse.js';
import { combineConditions, conditionFormula } from '../../js/acl/formula/condition.js';
import { createStore } from '../../js/app/state/store.js';
import { validate } from '../../js/app/actions/apply.js';

const skip = !lab.enabled();
const run = newRun();

const widgetReads = formula => {
  try {
    parseFormula(formula);
    return true;
  } catch (e) {
    return false;
  }
};

// Un document d'une table « Projets » (Grist range « État » en « Etat » : les identifiants de colonnes sont toujours en ASCII).
async function projectsDoc(owner, name) {
  const doc = await lab.newDoc(owner, name);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Etat', type: 'Text' },
        { id: 'a_e', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
        { id: 'Oui', type: 'Bool' },
      ],
    ],
  ]);
  return doc;
}

// Grist accepte-t-il cette formule dans une règle ? (une seule règle sur la table, les précédentes sont retirées)
async function gristAccepts(owner, doc, formula) {
  await lab.clearRules(owner, doc);
  const r = await lab.apply(owner, doc, [
    ['AddRecord', '_grist_ACLResources', -1, { tableId: 'Projets', colIds: '*' }],
    ['AddRecord', '_grist_ACLRules', null, { resource: -1, rulePos: 1, aclFormula: formula, permissionsText: '-D', memo: '' }],
  ]);
  return r.status === 200;
}

// Chaque formule : le widget et Grist sont d'accord.
const BOTH_ACCEPT = [
  '$Nom == "x"',
  '$a_é == "x"',
  '$_x == 1',
  'rec.État == "x"',
  '$Salaire > 0 - 3',
  '$Salaire > 1e21',
  '$Salaire > 1e+21',
  '$Salaire > 0 - 1e+21',
  '$Salaire > 1.',
  '$Salaire > .5',
  '$Salaire % 2 == 0',
  'rec.Salaire + 1 > 2',
  'rec.Salaire - 1 > 2',
  'rec.Salaire * 2 > 2',
  'rec.Salaire / 2 > 2',
  'rec.Nom == "O\'Hara"',
  'rec.Nom == "a\\\\b"',
  'rec.Nom == "a#b"',
  'rec.Nom == "a$b"',
  'rec.Nom == "a\\nb"',
  'rec.Nom == "é日🙂"',
  "rec.Nom == 'x'",
  'rec.Nom == "\\u00e9"',
  'rec.Nom == "tab\\t"',
  'rec.Nom == "\\x41"',
  'user.Email.lower() == "a@b.fr"',
  'user.Access != OWNER',
  'user.Access in [EDITOR, VIEWER]',
  'not user.IsLoggedIn',
  'newRec.Nom == rec.Nom',
  'rec.Nom.lower() == "a"',
  'rec.Nom.upper() == "A"',
  'rec.Nom is None',
  'rec.Nom is not None',
  '"x" in rec.Nom',
  '"x" not in rec.Nom',
  '(1, 2) == rec.Salaire',
  'rec.Oui == True',
  '$id == 3',
  'user.Personne.Email == rec.Nom',
  'user.Personne.id == rec.Salaire',
  'user.LinkKey.x == "a"',
  'user.Name == "x"',
  '(rec.Nom == "a") and (rec.Salaire > 1) or not rec.Oui',
  'rec.Nom == "a" # un commentaire',
  '(rec.Nom ==\n "a")',
  'True',
  'None',
  '',
];
const BOTH_REFUSE = [
  '$État == "x"',
  '$ Nom == "x"',
  '$1x == 1',
  'foo == 1',
  'len(rec.Nom) > 1',
  'NaN < rec.Salaire',
  'Infinity > rec.Salaire',
  'rec.Nom ==== 1',
  '1 < rec.Salaire < 3',
  'lambda: 1',
  'rec.Salaire ** 2 > 1',
  'rec.Salaire // 2 > 1',
  'rec.Nom[0] == "a"',
  '[1, 2][0] == 1',
  '{1} == 1',
  '1 if rec.Oui else 2',
  'f"a" == rec.Nom',
  '$Salaire > -3',
  '$Salaire == -1e-7',
  '-rec.Salaire < 3',
  '+rec.Salaire > 1',
  '~rec.Salaire',
  'rec.Nom == "a" and',
  'and rec.Nom',
  'not',
  'rec.Nom in',
  'rec.Nom ==',
  '(rec.Nom == "a"',
  'rec.Nom = "a"',
  'rec.Nom == "a";',
  'rec.Nom == \n "a"',
];
// Le widget est plus strict que Grist sur quelques écritures qu'il n'écrit jamais (nombres avec tiret bas ou en hexadécimal, textes collés) : jamais l'inverse.
const WIDGET_STRICTER = ['$Salaire > 1_000', '$Salaire > 0x10', '"a" "b" == rec.Nom'];

test(
  "formules : le widget accepte exactement ce que Grist accepte (liste mesurée), jamais ce qu'il refuse",
  { skip, timeout: 600000 },
  async () => {
    const { owner } = await people(`frm-${run}`, ['owner']);
    const doc = await projectsDoc(owner, `frm-${run}`);
    for (const formula of BOTH_ACCEPT) {
      assert.equal(await gristAccepts(owner, doc, formula), true, `Grist accepte ${JSON.stringify(formula)}`);
      assert.equal(widgetReads(formula), true, `le widget lit ${JSON.stringify(formula)}`);
    }
    for (const formula of BOTH_REFUSE) {
      assert.equal(await gristAccepts(owner, doc, formula), false, `Grist refuse ${JSON.stringify(formula)}`);
      assert.equal(widgetReads(formula), false, `le widget refuse ${JSON.stringify(formula)} d'avance`);
    }
    for (const formula of WIDGET_STRICTER) {
      assert.equal(await gristAccepts(owner, doc, formula), true, `Grist accepte ${JSON.stringify(formula)}`);
      assert.equal(widgetReads(formula), false, `le widget, plus strict, refuse ${JSON.stringify(formula)}`);
    }
  },
);

// Les valeurs qu'une personne peut saisir ou cliquer, pour chaque genre de colonne.
const NUMBER_VALUES = [
  '0',
  '-0',
  '3',
  '-3',
  '-2,5',
  '2.5',
  '1e3',
  '1e21',
  '-1e21',
  '1e-7',
  '-1e-7',
  '123456789012345678901234567890',
  '1 200',
  '-1 200,5',
  '+4',
];
const TEXT_VALUES = ['x', "O'Hara", 'a"b', 'a\\b', 'a#b', 'a$b', '$Nom', 'a\nb', 'tab\t', 'é日🙂', ' espace ', '', '-3', 'NaN'];

test(
  'chaque condition que le widget sait écrire est lue par Grist : nombres négatifs, décimaux, textes à caractères spéciaux',
  { skip, timeout: 600000 },
  async () => {
    const { owner } = await people(`gen-${run}`, ['owner']);
    const doc = await projectsDoc(owner, `gen-${run}`);
    const cases = [];
    for (const op of ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'])
      for (const value of NUMBER_VALUES) cases.push({ colId: 'Salaire', op, value, kindOf: 'number' });
    for (const colId of ['Nom', 'Etat', 'a_e'])
      for (const op of ['eq', 'ne', 'contains', 'notcontains'])
        for (const value of TEXT_VALUES.filter(v => v !== '')) cases.push({ colId, op, value, kindOf: 'text' });
    for (const colId of ['Nom', 'Etat', 'Oui', 'Salaire'])
      for (const op of ['empty', 'filled', 'mine', 'notmine', 'true', 'false'])
        cases.push({ colId, op, kindOf: colId === 'Oui' ? 'bool' : 'text' });
    let written = 0;
    for (const cond of cases) {
      const formula = conditionFormula(cond, 'Personne');
      if (!formula) continue; // une condition qu'on ne sait pas écrire n'est jamais envoyée (voir condition.js)
      written++;
      const full = combineConditions({ join: 'and', items: [cond, { colId: 'Nom', op: 'eq', value: 'z', kindOf: 'text' }] }, 'Personne');
      assert.equal(widgetReads(full), true, `le widget lit ${full}`);
      assert.equal(await gristAccepts(owner, doc, `(user.Access != OWNER) and (${full})`), true, `Grist accepte ${full}`);
    }
    assert.ok(written > 250, `assez de conditions essayées (${written})`);
    // Une valeur qui n'est pas un nombre ne s'écrit pas (plus de « NaN »).
    for (const value of ['abc', '12 €', '1,2,3', '--3'])
      assert.equal(conditionFormula({ colId: 'Salaire', op: 'gt', value, kindOf: 'number' }), null, value);
  },
);

test(
  'un document chargé : « inférieur à -1,5 » et un texte passent par « Valider », Grist les accepte, et les lignes vues sont celles que la simulation annonçait',
  { skip, timeout: 300000 },
  async () => {
    const { owner, editor } = await people(`flow-${run}`, ['owner', 'editor']);
    const doc = await projectsDoc(owner, `flow-${run}`);
    await lab.apply(owner, doc, [
      [
        'BulkAddRecord',
        'Projets',
        [null, null, null, null],
        { Nom: ['a', 'b', 'c', 'd'], Etat: ['x', 'y', 'x', 'y'], Salaire: [-5, 0, 10, -1], Oui: [false, false, false, false] },
      ],
    ]);
    await lab.share(owner, doc, { [editor.email]: 'editors' });
    const port = await restPort(owner, doc);
    const store = createStore(port);
    await store.load();
    await store.loadAllRows();
    store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    const below = { colId: 'Salaire', op: 'lt', value: '-1,5', kindOf: 'number', colLabel: 'Salaire' };
    const stateY = { colId: 'Etat', op: 'eq', value: 'y', kindOf: 'text', colLabel: 'Etat' };
    for (const cond of [below, stateY])
      store.toggle({
        effect: 'hide',
        scope: 'rows',
        tableId: 'Projets',
        condition: conditionFormula(cond),
        conditionText: `${cond.colId} ${cond.op} ${cond.value}`,
      });
    const written = store
      .pending()
      .next.resources.find(r => r.tableId === 'Projets')
      .rules.map(r => r.aclFormula);
    assert.deepEqual(written.sort(), ['(user.Access == EDITOR) and ($Etat == "y")', '(user.Access == EDITOR) and ($Salaire < 0 - 1.5)']);
    const result = await validate(store, port, { backup: false });
    assert.equal(result.ok, true, result.error);
    await wait(1000);
    const seen = (await lab.records(editor, doc, 'Projets')).json.records.map(r => r.fields.Nom).sort();
    // « a » vaut -5 (moins que -1,5) ; « b » et « d » ont l'état « y » : seule « c » reste visible pour un éditeur, comme la simulation du widget le disait.
    assert.deepEqual(seen, ['c']);
    const simulated = store.simulate().tables.get('Projets').visibleRows.length;
    assert.equal(simulated, 1, 'la simulation annonçait la même chose');
  },
);
