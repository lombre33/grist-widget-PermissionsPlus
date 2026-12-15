import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFormula } from '../js/acl/formula/formula-parse.js';
import { readModel } from '../js/acl/rules/model.js';
import { Ruler, viewOfTable } from '../js/acl/simulate/ruler.js';
import { RowView } from '../js/acl/formula/formula-eval.js';
import { applyDraft } from '../js/acl/rules/draft.js';
import { diffActions } from '../js/acl/rules/diff.js';

const user = (o = {}) => ({ Access: 'editors', Email: 'a@x.fr', IsLoggedIn: true, ...o });

test('formules : arbre identique à Grist', () => {
  assert.deepEqual(parseFormula('user.Access == OWNER'), ['Eq', ['Attr', ['Name', 'user'], 'Access'], ['Name', 'OWNER']]);
  assert.deepEqual(parseFormula('$a in [1, "b"]'), ['In', ['Attr', ['Name', 'rec'], 'a'], ['List', ['Const', 1], ['Const', 'b']]]);
  assert.deepEqual(parseFormula('not user.IsLoggedIn'), ['Not', ['Attr', ['Name', 'user'], 'IsLoggedIn']]);
  assert.deepEqual(parseFormula('rec.x is None'), ['Is', ['Attr', ['Name', 'rec'], 'x'], ['Const', null]]);
  assert.equal(parseFormula(''), null);
  assert.throws(() => parseFormula('a == == b'));
});

test('règles par défaut de Grist', () => {
  const r = new Ruler(readModel([], []));
  assert.equal(r.tableAccess('T', { user: user({ Access: 'viewers' }) }).read, 'allow');
  assert.equal(r.tableAccess('T', { user: user({ Access: 'viewers' }) }).update, 'deny');
  assert.equal(r.tableAccess('T', { user: user({ Access: 'editors' }) }).update, 'allow');
  assert.equal(r.tableAccess('T', { user: user({ Access: null }) }).read, 'deny');
});

test("un lecteur n'écrit jamais, quoi que disent les règles (mesuré dans Grist)", () => {
  const rulesFor = (formula, text) =>
    readModel([{ id: 1, tableId: 'T', colIds: '*' }], [{ id: 1, resource: 1, aclFormula: formula, permissionsText: text, rulePos: 1 }]);
  const viewer = user({ Access: 'viewers' });
  const editor = user({ Access: 'editors' });
  for (const [formula, text] of [
    ['user.Access == VIEWER', '+U'],
    ['', '+CUD'],
    ['user.Access == VIEWER', '+CRUD'],
    ['', '+CRUDS'],
  ]) {
    const r = new Ruler(rulesFor(formula, text));
    const t = r.tableAccess('T', { user: viewer });
    assert.deepEqual([t.create, t.update, t.delete], ['deny', 'deny', 'deny'], `lecteur, ${formula || 'sans condition'} → ${text}`);
    assert.equal(r.columnAccess('T', 'A', { user: viewer }).update, 'deny', 'colonne : pareil');
    assert.equal(r.schemaAccess({ user: viewer }), 'deny', 'structure : jamais pour un lecteur');
  }
  const open = new Ruler(rulesFor('', '+CRUD'));
  assert.equal(open.tableAccess('T', { user: viewer }).read, 'allow', 'la lecture reste celle des règles');
  assert.equal(open.tableAccess('T', { user: editor }).update, 'allow', 'un éditeur garde ce que la règle lui donne');
  const rows = [{ id: 1, view: new RowView({ A: 1 }) }];
  const v = viewOfTable(new Ruler(rulesFor('user.Access == VIEWER', '+U')), 'T', ['A'], rows, viewer);
  assert.equal(v.rowAccess[1].update, 'deny', 'ligne par ligne : un lecteur ne modifie pas');
});

test('masquer une colonne à un groupe, puis le diff', () => {
  const people = { attrName: 'Personne', lookupColId: 'Email', groupsColId: 'Groupes', groupsType: 'ChoiceList' };
  const model = readModel([], []);
  const draft = {
    removed: [],
    choices: [
      { id: 'c1', effect: 'hide', scope: 'column', tableId: 'T', colId: 'Salaire', audience: { kind: 'group', value: 'Stagiaires' } },
    ],
  };
  const next = applyDraft(model, draft, { people, memoOf: () => 'test' });
  const ruler = new Ruler(next);
  const rows = [{ id: 1, view: new RowView({ Nom: 'x', Salaire: 1 }) }];
  const intern = user({ Personne: new RowView({ Groupes: ['L', 'Stagiaires'] }) });
  const other = user({ Personne: new RowView({ Groupes: ['L', 'RH'] }) });
  assert.deepEqual(viewOfTable(ruler, 'T', ['Nom', 'Salaire'], rows, intern).hiddenColumns, ['Salaire']);
  assert.deepEqual(viewOfTable(ruler, 'T', ['Nom', 'Salaire'], rows, other).hiddenColumns, []);
  const actions = diffActions({ resources: [], rules: [] }, next);
  assert.equal(actions[0][0], 'BulkAddRecord');
  assert.equal(actions.at(-1)[2].length, 1);
});

test('masquer des lignes par condition', () => {
  const model = applyDraft(
    readModel([], []),
    {
      removed: [],
      choices: [{ id: 'c', effect: 'hide', scope: 'rows', tableId: 'T', condition: '$Statut == "Secret"', audience: { kind: 'anon' } }],
    },
    { people: null },
  );
  const ruler = new Ruler(model);
  const rows = [
    { id: 1, view: new RowView({ Statut: 'Secret' }) },
    { id: 2, view: new RowView({ Statut: 'Ok' }) },
  ];
  const v = viewOfTable(ruler, 'T', ['Statut'], rows, user({ IsLoggedIn: false, Access: 'viewers' }));
  assert.deepEqual(v.visibleRows, [2]);
});

test('« … and user.Access != OWNER » : une partie qui ne lit pas la ligne tranche pour toutes les lignes (mesuré : le propriétaire lit 3 lignes sur 3)', () => {
  const model = formula =>
    readModel([{ id: 1, tableId: 'T', colIds: '*' }], [{ id: 1, resource: 1, aclFormula: formula, permissionsText: '-R', rulePos: 1 }]);
  const owner = user({ Access: 'owners' });
  const editor = user({ Access: 'editors' });
  for (const formula of ['rec.Statut == "Secret" and user.Access != OWNER', 'user.Access != OWNER and rec.Statut == "Secret"']) {
    const ruler = new Ruler(model(formula));
    assert.equal(ruler.tableAccess('T', { user: owner }).read, 'allow', `propriétaire : ${formula}`);
    assert.equal(ruler.tableAccess('T', { user: editor }).read, 'mixed', `éditeur : ${formula}`);
  }
  // « ou » garde l'ordre de Grist (une page ne se cache que si Grist dit « refusé » pour la table) : une partie vraie après la lecture de la ligne ne tranche pas, avant elle si.
  const orRuler = formula => new Ruler(model(formula));
  assert.equal(orRuler('rec.Statut == "Secret" or user.Access == EDITOR').tableAccess('T', { user: editor }).read, 'mixed');
  assert.equal(orRuler('user.Access == EDITOR or rec.Statut == "Secret"').tableAccess('T', { user: editor }).read, 'deny');
  // Les deux parties lisent la ligne : rien ne tranche, la dépendance aux lignes reste.
  const both = new Ruler(model('rec.Statut == "Secret" and rec.Nom == "a"'));
  assert.equal(both.tableAccess('T', { user: editor }).read, 'mixed');
});

test("une règle qui lit la ligne là où il n'y en a pas lève NEED_ROW_DATA sans reconstruire une erreur à chaque évaluation (construire une Error capture la pile : plus des deux tiers de la relecture)", async () => {
  const { compileFormula } = await import('../js/acl/formula/formula-eval.js');
  const rule = compileFormula(parseFormula('rec.Statut == "Secret"'));
  const thrown = () => {
    try {
      rule({ user: user() });
    } catch (e) {
      return e;
    }
    return null;
  };
  const first = thrown();
  assert.equal(first.code, 'NEED_ROW_DATA');
  assert.match(first.message, /rec/);
  assert.equal(thrown(), first, 'la même erreur, pas une nouvelle par évaluation');
  const other = compileFormula(parseFormula('newRec.Statut == "x"'));
  assert.throws(
    () => other({ user: user() }),
    e => e.code === 'NEED_ROW_DATA' && /newRec/.test(e.message) && e !== first,
    'une erreur par nom lu (rec, newRec)',
  );
  assert.equal(rule({ user: user(), rec: new RowView({ Statut: 'Secret' }) }), true, 'avec une ligne, la règle se lit comme avant');
});
