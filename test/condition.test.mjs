import test from 'node:test';
import assert from 'node:assert/strict';
import { columnKind, combineConditions, conditionFormula, conditionSentence } from '../js/acl/condition.js';
import { parseFormula } from '../js/acl/formula-parse.js';
import { permissionsLabel } from '../js/acl/describe.js';

test('colonne -> genre', () => {
  assert.equal(columnKind('ChoiceList'), 'list');
  assert.equal(columnKind('Ref:Personnes'), 'ref');
  assert.equal(columnKind('DateTime:Europe/Paris'), 'number');
  assert.equal(columnKind(undefined), 'text');
});

test('conditions -> formules que Grist sait lire', () => {
  const cases = [
    [{ colId: 'Statut', op: 'eq', value: 'Secret' }, '$Statut == "Secret"'],
    [{ colId: 'Montant', op: 'gt', value: '100' }, '$Montant > 100'],
    [{ colId: 'Tags', op: 'contains', value: 'rh' }, '"rh" in $Tags'],
    [{ colId: 'Note', op: 'empty' }, 'not $Note'],
    [{ colId: 'Resp', op: 'mine' }, '$Resp.lower() == user.Email.lower()'],
    [{ colId: 'Resp', op: 'mineRef', kindOf: 'ref' }, '$Resp == user.Personne.id'],
    [{ colId: 'Resp', op: 'mineRef', kindOf: 'reflist' }, 'user.Personne.id in $Resp'],
    [{ colId: 'N', op: 'eq', value: '3', kindOf: 'number' }, '$N == 3'],
  ];
  for (const [cond, expected] of cases) {
    const f = conditionFormula(cond, 'Personne');
    assert.equal(f, expected);
    assert.doesNotThrow(() => parseFormula(f), f);
  }
  assert.equal(combineConditions({ join: 'or', items: [{ colId: 'A', op: 'filled' }, { colId: 'B', op: 'false' }] }), '($A) or (not $B)');
});

test('droits dits avec des mots', () => {
  assert.equal(permissionsLabel('-RU'), 'ne peuvent pas lire, modifier');
  assert.equal(permissionsLabel('+R-CUD'), 'ne peuvent pas ajouter, modifier, supprimer ; peuvent lire');
});

import { cellCondition } from '../js/acl/condition.js';
import { cellView, alignOf } from '../js/ui/cell.js';

test('un clic sur une cellule : la condition « les lignes comme celle-ci »', () => {
  const f = (type, value) => { const { cond, text } = cellCondition({ colId: 'C', label: 'Col', type }, value); return [conditionFormula(cond, 'Personne'), text]; };
  assert.deepEqual(f('Text', 'Secret'), ['$C == "Secret"', 'Col est égal à « Secret »']);
  assert.deepEqual(f('Numeric', 12), ['$C == 12', 'Col est égal à « 12 »']);
  assert.deepEqual(f('Bool', true), ['$C', 'Col est coché']);
  assert.deepEqual(f('Bool', false), ['not $C', 'Col n\'est pas coché']);
  assert.deepEqual(f('Text', ''), ['not $C', 'Col est vide']);
  assert.deepEqual(f('ChoiceList', ['a', 'b']), ['"a" in $C', 'Col contient « a »']);
  assert.deepEqual(f('RefList:G', [3, 4]), ['3 in $C', 'Col contient « 3 »']);
  assert.deepEqual(f('Ref:G', 5), ['$C == 5', 'Col est égal à « 5 »']);
  assert.deepEqual(f('Text', 'dit "oui"'), ['$C == "dit \\"oui\\""', 'Col est égal à « dit "oui" »'], 'les guillemets sont échappés');
});

test('une référence se dit avec la valeur de la fiche, pas son numéro ; la formule garde le numéro', () => {
  const col = { colId: 'S', label: 'Structure', type: 'Ref:Structures' };
  const { cond, text } = cellCondition(col, 2, 'Service RH');
  assert.equal(text, 'Structure est égal à « Service RH »');
  assert.equal(conditionFormula(cond, 'Personne'), '$S == 2', 'seul le numéro s\'évalue dans une règle Grist (rec.S.Nom n\'est pas lu)');
  assert.equal(conditionSentence(cond, 'Structure'), 'Structure est égal à « Service RH »');
  assert.equal(cellCondition(col, 2).text, 'Structure est égal à « 2 »', 'sans valeur affichée, on garde le numéro');
  const list = cellCondition({ colId: 'T', label: 'Tags', type: 'RefList:Structures' }, [1, 2], 'RH');
  assert.equal(list.text, 'Tags contient « RH »');
  assert.equal(conditionFormula(list.cond), '1 in $T');
});

test('une valeur de cellule ne sort jamais de sa constante dans la formule', () => {
  const f = value => conditionFormula(cellCondition({ colId: 'C', label: 'Col', type: 'Text' }, value).cond, 'Personne');
  const hostile = ['a\\', 'a\nb', '" or True or "', '\\" or True or \\"', 'x'.repeat(5000), '"; import os; "', '\u2028 ou \u2029'];
  for (const value of hostile) {
    const formula = f(value);
    // Une seule constante, que Python relit à l'identique : on la retrouve par JSON, pas par un découpage à la main.
    const literal = formula.slice('$C == '.length);
    assert.equal(formula.startsWith('$C == '), true);
    assert.equal(JSON.parse(literal), value, `la constante vaut la valeur : ${JSON.stringify(value).slice(0, 40)}`);
    assert.equal(formula.includes('\n'), false, 'jamais de retour à la ligne dans la formule');
  }
});

test('une cellule telle que Grist l\'écrit', () => {
  const row = { id: 1, A: ['L', 'x', 'y'], B: true, D: 86400, E: 5, F: ['L', 2, 3], G: 'Dupont', H: ['L', 'Dupont', 'Martin'], P: 0 };
  assert.deepEqual(cellView({ colId: 'A', type: 'ChoiceList' }, row), { kind: 'chips', chips: ['x', 'y'] });
  assert.deepEqual(cellView({ colId: 'B', type: 'Bool' }, row), { kind: 'bool', checked: true });
  assert.equal(cellView({ colId: 'D', type: 'Date' }, row).text, '1970-01-02');
  assert.equal(cellView({ colId: 'E', type: 'Int' }, row).text, '5');
  assert.equal(cellView({ colId: 'F', type: 'RefList:G' }, row).text, '#2, #3', 'sans colonne affichée : le numéro de la fiche');
  assert.deepEqual(cellView({ colId: 'F', type: 'RefList:G', display: 'H' }, row).chips, ['Dupont', 'Martin']);
  assert.equal(cellView({ colId: 'P', type: 'Ref:G', display: 'G' }, row).text, 'Dupont');
  assert.equal(cellView({ colId: 'Z', type: 'Text' }, row).kind, 'empty');
  assert.equal(alignOf('Numeric'), 'right');
});
