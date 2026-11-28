import test from 'node:test';
import assert from 'node:assert/strict';
import { columnKind, combineConditions, conditionFormula } from '../js/acl/condition.js';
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
