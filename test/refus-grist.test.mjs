// Les refus de Grist à l'application des règles (11/12) : le widget ne doit jamais envoyer ce que Grist refuse, doit le dire d'avance quand il le voit venir, et ne jamais montrer le texte
// anglais de Grist tout seul. Sans navigateur ; la même chose, comparée une à une avec un vrai Grist, est dans test/reel/formules-refusees.test.mjs et test/reel/refus-brouillon.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFormula } from '../js/acl/formula/formula-parse.js';
import {
  cellCondition,
  combineConditions,
  conditionFormula,
  notANumber,
  numberLiteral,
  numberProblem,
  parseNumber,
} from '../js/acl/formula/condition.js';
import { readCondition } from '../js/acl/formula/condition-read.js';
import { createStore } from '../js/app/state/store.js';
import { CHANGED_ELSEWHERE, checkBeforeApply, validate } from '../js/app/actions/apply.js';
import { blockedBy, knownRefusal, unknownRefusal } from '../js/app/state/role.js';

const refused = formula => {
  try {
    parseFormula(formula);
    return null;
  } catch (e) {
    return e.message;
  }
};

test("les formules que Grist refuse sont refusées par le widget avant l'envoi (mesuré dans Grist 1.7.23)", () => {
  const REFUSED = [
    ['$Nb > -3', /0 - 3/], // le signe moins devant une valeur : « Unsupported syntax »
    ['rec.Nb == -1e-7', /0 - 3/],
    ['-rec.Nb < 3', /signe « - »/],
    ['$État == "x"', /rec\.État/], // « $ » devant une lettre accentuée : « SyntaxError »
    ['$ Nom == "x"', /rec\.Nom/],
    ['foo == 1', /« foo » n'est pas connu de Grist/], // « Unknown variable »
    ['len(rec.Nom) > 1', /« len » n'est pas connu/],
    ['NaN < rec.Nb', /« NaN »/],
    ['1 < rec.Nb < 3', /enchaînées/],
    ['rec.Nom ==== 1', null],
    ['lambda: 1', null],
    ['rec.Nb ** 2 > 1', null],
    ['rec.Nom[0] == "a"', null],
    ['rec.Nom == \n "a"', /une seule ligne/],
    ['   ', /vide/],
  ];
  for (const [formula, said] of REFUSED) {
    const message = refused(formula);
    assert.ok(message, `refusée : ${JSON.stringify(formula)}`);
    if (said) assert.match(message, said, formula);
  }
  const ACCEPTED = [
    '$Nb > 0 - 3',
    'rec.État == "x"',
    '$a_é == "x"',
    'user.Access != OWNER and user.Personne.Groupes == "a"',
    'newRec.Nom == rec.Nom',
    'rec.Nom.lower() == user.Email.lower()',
    '(rec.Nom ==\n "a")',
    'rec.Nb > 1e+21',
    'rec.Nom == "a#b" # un commentaire',
    '',
  ];
  for (const formula of ACCEPTED) assert.equal(refused(formula), null, `acceptée : ${JSON.stringify(formula)}`);
});

test("les nombres saisis : virgule décimale, milliers, signe ; ce qui n'en est pas un est dit", () => {
  const NUMBERS = [
    ['12', 12],
    [' 12 ', 12],
    ['-3', -3],
    ['+5', 5],
    ['1,5', 1.5],
    ['1.5', 1.5],
    ['1 200', 1200],
    ['1 200,5', 1200.5],
    ['-1 000 000', -1000000],
    ['1e3', 1000],
    ['.5', 0.5],
  ];
  for (const [text, num] of NUMBERS) assert.equal(parseNumber(text), num, text);
  for (const text of ['abc', '12 €', '1,2,3', '', '  ', '1 2', 'NaN', 'Infinity', '0x10', '1e999', '--3', null, undefined])
    assert.equal(parseNumber(text), null, String(text));
  assert.equal(numberLiteral(3), '3');
  assert.equal(numberLiteral(0), '0');
  assert.equal(numberLiteral(-0), '0');
  assert.equal(numberLiteral(-3), '0 - 3', 'jamais « -3 » : Grist le refuse');
  assert.equal(numberLiteral(-2.5), '0 - 2.5');
  assert.equal(numberLiteral(-1e-7), '0 - 1e-7');
  assert.equal(numberLiteral(1e21), '1e+21');
});

test("une condition sur un nombre négatif ou décimal s'écrit comme Grist la lit, et se relit à l'identique", () => {
  const one = (op, value, colId = 'Salaire') => ({ colId, op, value, kindOf: 'number' });
  const formula = cond => conditionFormula(cond);
  assert.equal(formula(one('gt', '-3')), '$Salaire > 0 - 3');
  assert.equal(formula(one('lte', '-2,5')), '$Salaire <= 0 - 2.5');
  assert.equal(formula(one('eq', '-1')), '$Salaire == 0 - 1');
  assert.equal(formula(one('ne', '1 200,5')), '$Salaire != 1200.5');
  assert.equal(formula(one('lt', 'abc')), null, "une valeur qui n'est pas un nombre ne s'écrit pas (jamais « NaN »)");
  for (const op of ['gt', 'gte', 'lt', 'lte', 'eq', 'ne']) {
    const f = formula(one(op, '-7'));
    assert.equal(refused(f), null, `Grist lit « ${f} »`);
    const read = readCondition(f, [{ colId: 'Salaire', type: 'Numeric' }]);
    assert.deepEqual(read.items[0], { colId: 'Salaire', op, value: '-7' }, `se relit : ${f}`);
  }
  assert.equal(formula({ colId: 'Nom', op: 'eq', value: 'x', kindOf: 'text' }), '$Nom == "x"');
  // Un clic sur une case de nombre négatif.
  const { cond } = cellCondition({ colId: 'Salaire', type: 'Numeric' }, -5, '-5');
  assert.equal(formula(cond), '$Salaire == 0 - 5');
});

test("une valeur qui n'est pas un nombre est dite avec quoi faire : un nombre à écrire, ou pour une date un clic sur une case", () => {
  const salary = { colId: 'Salaire', colLabel: 'Salaire (€)', colType: 'Numeric', value: ' 12 € ' };
  assert.equal(
    numberProblem(salary),
    "« 12 € » n'est pas un nombre (colonne « Salaire (€) ») : écrivez par exemple 12, -3 ou 1,5, sans unité ni texte.",
  );
  for (const colType of ['Date', 'DateTime:Europe/Paris']) {
    const said = numberProblem({ colId: 'Debut', colType, value: '2026-01-15' });
    assert.match(said, /« 2026-01-15 » : une date ne se saisit pas ici/);
    assert.match(said, /Cliquez plutôt sur une case de cette colonne/);
    assert.doesNotMatch(said, /n'est pas un nombre/, 'pas de conseil qui ne marche pas pour une date');
  }
});

test("une condition qu'on ne sait pas écrire ne s'efface pas : aucune formule plutôt qu'une règle trop large", () => {
  const good = { colId: 'Nom', op: 'eq', value: 'x', kindOf: 'text' };
  const bad = { colId: 'Salaire', op: 'gt', value: 'abc', kindOf: 'number' };
  assert.equal(combineConditions({ join: 'and', items: [good, bad] }), '');
  assert.equal(combineConditions({ join: 'or', items: [good, { join: 'and', items: [bad] }] }), '');
  assert.equal(
    combineConditions({ join: 'and', items: [good, { colId: 'Chef', op: 'mineRef', kindOf: 'ref' }] }),
    '',
    'sans table des personnes reliée',
  );
  assert.equal(combineConditions({ join: 'and', items: [good] }), '$Nom == "x"');
  assert.equal(notANumber({ join: 'and', items: [good, bad] }), bad);
  assert.equal(notANumber({ join: 'and', items: [good, { join: 'or', items: [bad] }] }), bad, 'jusque dans un groupe');
  assert.equal(notANumber({ join: 'and', items: [good, { ...bad, value: '-4,5' }] }), null);
  assert.equal(notANumber({ join: 'and', items: [{ ...bad, kindOf: 'text', op: 'contains' }] }), null, 'un texte peut contenir « abc »');
});

// Les refus tels que Grist 1.7.23 les rend (relevés dans un vrai Grist : test/reel/refus-brouillon.test.mjs les provoque un à un).
const GRIST_REFUSALS = [
  [
    'Duplicate ACLResource 2: an ACLResource with the same tableId and colIds already exists',
    /deux listes de règles.*Rien n'a été modifié[\s\S]*n° 2/,
  ],
  ['ACLRule 2 invalid because listed after default rule', /remontez la règle n° 2 au-dessus de « Tous les autres »/],
  ['Invalid rule for tableId *, colIds Nom', /« toutes les tables » limitée à des colonnes\.[\s\S]*Colonnes visées : Nom\./],
  ['ACLRule 1 invalid; user attributes must be on the default resource', /doit se trouver dans la liste « toutes les tables »/],
  ['User attribute rule 1 is invalid', /incomplet/],
  ['Invalid columns in User Attribute rules: Personnes.Nope', /Le lien vers la table des personnes vise une table ou une colonne/],
  ['ACLRule 1 refers to an invalid ACLResource 9999', /ne sont plus celles que le widget a lues.*Rechargez la page/],
  ['Invalid permissions specification \\"+Z\\"', /droits « \+Z »/],
  [
    'Invalid columns in rules for table Projets: Fantome',
    /colonnes qui n'existent plus dans la table « Projets »[\s\S]*Colonnes disparues : Fantome\./,
  ],
  ['Invalid tables in rules: Fantome', /table qui n'existe plus[\s\S]*Table disparue : Fantome\./],
  ["Unknown variable 'foo'", /ne connaît pas « foo »/],
  ['[Sandbox] SyntaxError invalid syntax on line 1 col 11', /ne sait pas lire la formule/],
  ['[Sandbox] SyntaxError Unsupported syntax at 1:10 on line None col None', /« 0 - 3 »/],
  ["[Sandbox] SyntaxError Can't use chained comparisons on line None col None", /ne sait pas lire la formule/],
  ['Access rules cannot be changed with this credential', /ne permet pas de changer les règles d'accès/],
  ['Blocked by structure access rules', /la table des sauvegardes.*Autres options/],
  ['Only owners can modify access rules', /Seul un propriétaire/],
];

test('chaque refus de Grist est dit en français, avec ce qui est arrivé et quoi faire', () => {
  for (const [raw, said] of GRIST_REFUSALS) {
    const text = knownRefusal(raw);
    assert.ok(text, `traduit : ${raw}`);
    assert.match(text, said, raw);
    assert.doesNotMatch(text, /ACLRule|ACLResource|Sandbox|Unknown variable/, `pas d'anglais de Grist dans : ${text}`);
  }
  assert.equal(knownRefusal('quelque chose que personne ne connaît'), null);
  const unknown = unknownRefusal('quelque chose\n que personne  ne connaît');
  assert.match(
    unknown,
    /^Grist a refusé ces changements \(« quelque chose que personne ne connaît »\)\. Rien n'a été modifié\. Rechargez la page/,
  );
});

// Un document d'une table « Projets » et d'une table de personnes, pour poser des choix et voir ce qu'ils deviennent.
function documentWith(rulesRows) {
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Projets' },
      { id: 3, tableId: 'Personnes' },
    ],
    _grist_Tables_column: [
      { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
      { id: 8, parentId: 3, colId: 'Email', type: 'Text', parentPos: 1 },
      {
        id: 9,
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
    _grist_ACLResources: [{ id: 1, tableId: '*', colIds: '*' }],
    _grist_ACLRules: [{ id: 1, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' }],
    Projets: [{ id: 1, Nom: 'a', Salaire: 1 }],
    Personnes: [{ id: 1, Email: 'a@x.fr', Groupes: ['L', 'Stagiaires'] }],
    ...rulesRows,
  };
  const applied = [];
  return {
    meta,
    applied,
    async fetchRows(t) {
      if (!(t in meta)) throw new Error('inconnue');
      return structuredClone(meta[t]); // comme Grist : chaque lecture rend des lignes neuves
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
const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };

test("un choix qui vise un groupe alors que la table des personnes n'est plus reliée est dit, jamais « rien à appliquer » en silence", async () => {
  const port = documentWith();
  const store = createStore(port);
  await store.load();
  await store.setLink(LINK);
  store.set({ persona: { kind: 'group', value: 'Stagiaires', role: 'editors' } });
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
  assert.equal(blockedBy(store, checkBeforeApply(store)), null, 'relié : rien ne gêne');
  await store.setLink(null);
  assert.equal(store.pending().actions.length, 0, "le choix n'écrit plus rien");
  const why = blockedBy(store, checkBeforeApply(store));
  assert.equal(why.code, 'choice-unwritable');
  assert.equal(why.fix, 'undo');
  assert.match(
    why.text,
    /Ce choix ne peut pas s'écrire en règle : « Cacher la colonne « Salaire » de « Projets » pour le groupe « Stagiaires » »[\s\S]*rien ne serait appliqué/,
  );
  store.undo(); // le lien revient
  assert.equal(blockedBy(store, checkBeforeApply(store)), null);
});

test("des règles changées ailleurs depuis la lecture : rien n'est envoyé, la phrase le dit et propose de recharger", async () => {
  const port = documentWith();
  const store = createStore(port);
  await store.load();
  store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' });
  // Rien n'a bougé : le lot part.
  const first = await validate(store, port, { backup: false });
  assert.equal(first.ok, true, first.error);
  assert.equal(port.applied.length, 1);
  // Quelqu'un d'autre pose une règle dans le document (page « Règles d'accès » de Grist, autre propriétaire) pendant que le widget attend.
  const other = documentWith();
  const stale = createStore(other);
  await stale.load();
  stale.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  stale.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' });
  other.meta._grist_ACLRules.push({ id: 7, resource: 1, rulePos: 5, aclFormula: 'user.Access == EDITOR', permissionsText: '-D', memo: '' });
  const result = await validate(stale, other, { backup: false });
  assert.equal(result.ok, false);
  assert.equal(result.reload, true, 'le widget propose de recharger la page');
  assert.equal(result.error, CHANGED_ELSEWHERE);
  assert.match(result.error, /changements en cours sont gardés : rechargez la page[\s\S]*Rien n'a été modifié/);
  assert.equal(other.applied.length, 0, "rien n'est envoyé à Grist");
});

test("le refus de Grist à l'envoi est dit en français, sans l'enveloppe ni le texte anglais", async () => {
  for (const [thrown, said] of [
    ['{"error":"Invalid permissions specification \\"+Z\\""}', /droits « \+Z »/],
    ['HTTP 400 {"error":"Unknown variable \'foo\'"}', /ne connaît pas « foo »/],
    ['{"error":"ACLRule 1 refers to an invalid ACLResource 9999"}', /ne sont plus celles que le widget a lues/],
    [
      'un message que personne ne connaît',
      /^Grist a refusé ces changements \(« un message que personne ne connaît »\)\. Rien n'a été modifié/,
    ],
  ]) {
    const port = documentWith();
    port.apply = async () => {
      throw new Error(thrown);
    };
    const store = createStore(port);
    await store.load();
    store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' });
    const result = await validate(store, port, { backup: false });
    assert.equal(result.ok, false);
    assert.match(result.error, said, thrown);
  }
});
