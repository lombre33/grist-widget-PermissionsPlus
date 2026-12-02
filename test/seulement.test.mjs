// « Rien sauf ça » (js/acl/rules/only.js) : sur une colonne ou des lignes, le droit n'existe qu'à cet endroit pour le type d'utilisateur regardé, il est refusé partout ailleurs sur la table.
// Les règles écrites, la simulation, les pastilles, les phrases et la relecture, sans navigateur. Le même cas est mesuré dans un vrai Grist par test/reel/seulement.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { choiceLabel } from '../js/acl/words/wording.js';
import { lintRules } from '../js/acl/review/lint.js';
import { readModel } from '../js/acl/rules/model.js';
import { ONLY, baselinePermissions, complementOf, isOnlyChoice, unwrapNot } from '../js/acl/rules/only.js';
import { RowView } from '../js/acl/formula/formula-eval.js';
import { Ruler, viewOfTable } from '../js/acl/simulate/ruler.js';
import { appliedByTable, itemText } from '../js/acl/simulate/rules-applied.js';
import { ruleRows } from '../js/acl/words/rules-view.js';
import { splitWho } from '../js/acl/words/rules-who.js';
import { ruleSentence } from '../js/acl/words/phrase.js';
import { userForPersona } from '../js/app/state/people-view.js';
import { effectState } from '../js/app/actions/effects.js';
import { lockedEffects } from '../js/app/state/persona.js';

const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const PEOPLE = {
  attrName: 'Personne',
  tableId: 'Personnes',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  column: { colId: 'Groupes', type: 'ChoiceList' },
  groups: [
    { value: 'RH', label: 'RH' },
    { value: 'Stagiaires', label: 'Stagiaires' },
  ],
  rows: [],
};
const STAG = { kind: 'group', value: 'Stagiaires' };
const COLUMNS = ['Nom', 'Salaire', 'Statut'];
const ROWS = [
  { id: 1, Nom: 'a', Salaire: 10, Statut: 'Ok' },
  { id: 2, Nom: 'b', Salaire: 20, Statut: 'Secret' },
  { id: 3, Nom: 'c', Salaire: 30, Statut: 'Ok' },
];
const row = (id, condition) => ({ condition: condition || `$id == ${id}`, conditionText: `la ligne n° ${id}`, rowId: id });

const choice = (effect, scope, extra = {}) => ({
  id: `${effect}-${scope}-${extra.colId || extra.rowId || 'x'}`,
  effect,
  scope,
  tableId: 'Projets',
  audience: STAG,
  ...extra,
});
const rowChoice = (effect, id) => ({
  ...choice(effect, 'rows'),
  id: `${effect}-r${id}`,
  condition: `$id == ${id}`,
  conditionText: `la ligne n° ${id}`,
});
const draftOf = (choices, extra = {}) => ({ ...emptyDraft(), choices, ...extra });
const modelWith = (choices, model = readModel([], [])) =>
  applyDraft(model, draftOf(choices), { people: PEOPLE, memoOf: c => choiceLabel(c, PEOPLE) });
const person = (persona = STAG) => userForPersona({ ...persona, role: 'editors' }, LINK, PEOPLE);
const rulesOf = (model, colIds = '*') =>
  (model.resources.find(r => r.tableId === 'Projets' && JSON.stringify(r.colIds) === JSON.stringify(colIds)) || { rules: [] }).rules;
const viewOf = (model, user = person()) =>
  viewOfTable(
    new Ruler(model),
    'Projets',
    COLUMNS,
    ROWS.map(r => ({ id: r.id, view: new RowView(r) })),
    user,
  );

test("les choix « rien sauf ça » : ce qu'ils refusent ailleurs, et les cas qui ne s'écrivent pas", () => {
  assert.deepEqual(Object.keys(ONLY), ['onlyread', 'onlyupdate', 'onlydelete']);
  assert.equal(isOnlyChoice(choice('onlyread', 'column', { colId: 'Nom' })), true);
  assert.equal(isOnlyChoice(choice('onlydelete', 'column', { colId: 'Nom' })), false, 'une colonne ne se supprime pas : seules des lignes');
  assert.equal(isOnlyChoice(choice('onlyupdate', 'table')), false, 'on ne garde pas « un droit seulement ici » sur la table entière');
  assert.equal(isOnlyChoice(choice('hide', 'rows')), false);
  assert.equal(baselinePermissions([choice('onlyupdate', 'column')]), '-U');
  assert.equal(baselinePermissions([choice('onlyupdate', 'column'), choice('onlyread', 'column')]), '-RU');
  assert.equal(complementOf(['$id == 2']), 'not ($id == 2)');
  assert.equal(complementOf(['$id == 2', '$id == 3']), 'not (($id == 2) or ($id == 3))');
  assert.equal(complementOf(['', ' ']), null);
  assert.equal(unwrapNot('not ($id == 2)'), '$id == 2');
  assert.equal(unwrapNot('not (($a == ")") or ($b == 1))'), '($a == ")") or ($b == 1)', 'une parenthèse dans un texte ne ferme rien');
  assert.equal(unwrapNot('not ($a) or ($b)'), null, "« not (a) or (b) » n'est pas le contraire de tout");
  assert.equal(unwrapNot('$id == 2'), null);
});

test('des lignes : une seule règle de refus, sur le contraire de la condition', () => {
  const model = modelWith([rowChoice('onlyupdate', 2)]);
  assert.deepEqual(
    rulesOf(model).map(r => [r.aclFormula, r.permissionsText]),
    [['(user.Access != OWNER and "Stagiaires" in user.Personne.Groupes) and not ($id == 2)', '-U']],
  );
  assert.match(
    rulesOf(model)[0].memo,
    /^Permissions\+ : Ne laisser modifier que des lignes de « Projets » \(la ligne n° 2\) pour le groupe « Stagiaires »$/,
  );
  const view = viewOf(model);
  assert.equal(view.rowAccess[2].update, 'allow', 'la ligne choisie reste modifiable');
  assert.equal(view.rowAccess[1].update, 'deny');
  assert.equal(view.rowAccess[3].update, 'deny');
  assert.deepEqual(view.removedRows, [], 'on voit toujours tout : seule la modification est refusée ailleurs');
  const other = viewOf(model, person({ kind: 'group', value: 'RH' }));
  assert.deepEqual(
    Object.values(other.rowAccess).map(a => a.update),
    ['allow', 'allow', 'allow'],
    "un autre groupe n'est pas touché",
  );
  assert.equal(
    viewOf(model, userForPersona({ kind: 'owner', role: 'owners' }, LINK, PEOPLE)).rowAccess[1].update,
    'allow',
    'les propriétaires non plus',
  );
});

test("des lignes : « voir » refuse aussi l'ajout, la modification et la suppression ailleurs, comme « Cacher » ; plusieurs choix s'ajoutent (« celle-ci ou celle-là »)", () => {
  const one = modelWith([rowChoice('onlyread', 2)]);
  assert.equal(rulesOf(one)[0].permissionsText, '-CRUD');
  assert.deepEqual(viewOf(one).visibleRows, [2]);
  assert.deepEqual(viewOf(one).removedRows, [1, 3]);
  const two = modelWith([rowChoice('onlyread', 2), rowChoice('onlyread', 3)]);
  assert.equal(rulesOf(two).length, 1, 'une seule règle pour les deux choix');
  assert.equal(
    rulesOf(two)[0].aclFormula,
    '(user.Access != OWNER and "Stagiaires" in user.Personne.Groupes) and not (($id == 2) or ($id == 3))',
  );
  assert.deepEqual(rulesOf(two)[0].choiceIds, ['onlyread-r2', 'onlyread-r3']);
  assert.deepEqual(viewOf(two).visibleRows, [2, 3], "l'union, pas l'intersection");
  // Le droit refusé par un autre effet se garde séparément : voir seulement 2, modifier seulement 3.
  const mixed = modelWith([rowChoice('onlyread', 2), rowChoice('onlyupdate', 3)]);
  assert.equal(rulesOf(mixed).length, 2, 'une règle par droit');
});

test('une condition sur une colonne (une case cliquée) : les lignes qui y répondent seules', () => {
  const model = modelWith([
    { ...choice('onlyread', 'rows'), id: 'q', condition: '$Statut == "Ok"', conditionText: 'Statut est égal à « Ok »' },
  ]);
  assert.deepEqual(viewOf(model).visibleRows, [1, 3]);
  assert.equal(
    itemText(
      appliedByTable({
        next: model,
        user: person(),
        people: PEOPLE,
        choices: [{ id: 'q', conditionText: 'Statut est égal à « Ok »' }],
      }).get('Projets').items[0],
    ),
    'Visible seulement : lignes où Statut est égal à « Ok »',
  );
});

test('une colonne : le droit accordé à la colonne, au-dessous des règles de la colonne, et le refus du reste sur la table', () => {
  const model = modelWith([choice('onlyupdate', 'column', { colId: 'Nom' })]);
  assert.deepEqual(
    rulesOf(model, ['Nom']).map(r => [r.aclFormula, r.permissionsText]),
    [['user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', '+U']],
  );
  const rest = rulesOf(model);
  assert.equal(rest.length, 1);
  assert.deepEqual(
    [rest[0].aclFormula, rest[0].permissionsText, rest[0].baseline],
    ['user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', '-U', true],
  );
  assert.match(rest[0].memo, /^Permissions\+ : Rien d'autre sur la table « Projets » pour le groupe « Stagiaires »$/);
  const view = viewOf(model);
  assert.equal(view.colState.Nom.update, 'allow');
  assert.equal(view.colState.Salaire.update, 'deny');
  assert.equal(view.colState.Statut.update, 'deny');
  assert.deepEqual(view.hiddenColumns, [], 'on voit toujours tout');
  assert.equal(view.table.create, 'allow', 'ajouter et supprimer des lignes ne changent pas');
});

test("une colonne : « voir » cache les autres colonnes, et plusieurs colonnes ne font qu'un refus du reste", () => {
  const model = modelWith([
    choice('onlyread', 'column', { colId: 'Nom' }),
    choice('onlyread', 'column', { colId: 'Statut' }),
    choice('onlyupdate', 'column', { colId: 'Nom' }),
  ]);
  const rest = rulesOf(model);
  assert.equal(rest.length, 1, 'un seul refus du reste, pour la table et ce public');
  assert.equal(rest[0].permissionsText, '-RU');
  assert.deepEqual(rest[0].choiceIds, ['onlyread-column-Nom', 'onlyread-column-Statut', 'onlyupdate-column-Nom']);
  const view = viewOf(model);
  assert.deepEqual(view.hiddenColumns, ['Salaire']);
  assert.equal(view.colState.Nom.update, 'allow');
  assert.equal(view.colState.Statut.update, 'deny', 'Statut se voit, ne se modifie pas');
});

test("le droit d'une colonne ne rouvre pas ce qu'une règle de la colonne ferme déjà", () => {
  const base = readModel(
    [
      { id: 1, tableId: 'Projets', colIds: 'Nom' },
      { id: 2, tableId: '*', colIds: '*' },
    ],
    [
      { id: 5, resource: 1, rulePos: 2, aclFormula: 'user.Access != OWNER', permissionsText: '-U', memo: 'réservé aux propriétaires' },
      { id: 9, resource: 2, rulePos: 1, userAttributes: JSON.stringify(LINK) },
    ],
  );
  const model = modelWith([choice('onlyupdate', 'column', { colId: 'Nom' })], base);
  assert.deepEqual(
    rulesOf(model, ['Nom']).map(r => r.permissionsText),
    ['-U', '+U'],
    'le droit accordé passe après',
  );
  assert.equal(viewOf(model).colState.Nom.update, 'deny', 'la règle existante garde la main');
  const items = appliedByTable({ next: model, user: person(), people: PEOPLE, choices: [] }).get('Projets').items;
  assert.deepEqual(
    items.map(i => i.effect),
    ['noupdate'],
    'et la pastille ne dit pas « Modifiable seulement »',
  );
  const warnings = lintRules({
    model,
    schema: { tables: new Map([['Projets', { tableId: 'Projets', columns: COLUMNS.map(colId => ({ colId, type: 'Text' })) }]]) },
    people: PEOPLE,
    userOf: p => userForPersona(p, LINK, PEOPLE),
  }).filter(p => p.code === 'shadowed-rule');
  assert.equal(warnings.length, 1, 'la relecture signale le droit masqué');
});

test('des lignes ajoutées plus tard : elles ne répondent pas à la condition, elles restent fermées', () => {
  const model = modelWith([rowChoice('onlyupdate', 2)]);
  const later = [...ROWS, { id: 9, Nom: 'neuf', Salaire: 0, Statut: '' }];
  const view = viewOfTable(
    new Ruler(model),
    'Projets',
    COLUMNS,
    later.map(r => ({ id: r.id, view: new RowView(r) })),
    person(),
  );
  assert.equal(view.rowAccess[9].update, 'deny');
});

test("les pastilles : une par choix, avec ce que le choix garde ; le refus du reste n'est pas dit en plus", () => {
  const choices = [rowChoice('onlyupdate', 2), choice('onlyread', 'column', { colId: 'Nom' })];
  const model = modelWith(choices);
  const applied = appliedByTable({ next: model, user: person(), people: PEOPLE, choices }).get('Projets');
  assert.deepEqual(applied.flags, [], 'ni « Pas de modification » ni « Table cachée » pour le reste : les pastilles disent ce qui reste');
  assert.deepEqual(applied.items.map(itemText), ['Modifiable seulement : ligne n° 2', 'Visible seulement : colonne Nom']);
  assert.deepEqual(
    applied.items.map(i => [i.choiceId, i.ruleId]),
    [
      ['onlyupdate-r2', null],
      ['onlyread-column-Nom', null],
    ],
    "chaque pastille retrouve son choix (c'est ce qu'on retire pour la rétablir)",
  );
  // Pour une autre personne, rien.
  assert.equal(
    appliedByTable({ next: model, user: person({ kind: 'group', value: 'RH' }), people: PEOPLE, choices }).has('Projets'),
    false,
  );
});

test('lignes : la suppression a sa pastille, « Supprimable seulement » comme « Ligne non supprimable »', () => {
  const only = modelWith([rowChoice('onlydelete', 1)]);
  const itemsOf = (model, choices) =>
    appliedByTable({ next: model, user: person(), people: PEOPLE, choices }).get('Projets').items.map(itemText);
  assert.deepEqual(itemsOf(only, [rowChoice('onlydelete', 1)]), ['Supprimable seulement : ligne n° 1']);
  const refused = modelWith([rowChoice('nodelete', 1)]);
  assert.deepEqual(
    itemsOf(refused, [rowChoice('nodelete', 1)]),
    ['Ligne n° 1 non supprimable'],
    'le refus de supprimer une ligne se voit aussi',
  );
});

test('plusieurs lignes dans une règle : une pastille par choix, chacune se rétablit seule', () => {
  const choices = [rowChoice('onlyread', 2), rowChoice('onlyread', 3)];
  const items = appliedByTable({ next: modelWith(choices), user: person(), people: PEOPLE, choices }).get('Projets').items;
  assert.deepEqual(
    items.map(i => [itemText(i), i.choiceId]),
    [
      ['Visible seulement : ligne n° 2', 'onlyread-r2'],
      ['Visible seulement : ligne n° 3', 'onlyread-r3'],
    ],
  );
});

test('les règles du document : le même motif est reconnu une fois posé (lignes et colonne)', () => {
  const choices = [rowChoice('onlyupdate', 2), choice('onlyread', 'column', { colId: 'Nom' })];
  const drafted = modelWith(choices);
  // Le document tel que Grist le rend après « Valider » : les mêmes règles, avec des identifiants.
  const resources = drafted.resources.map((r, i) => ({
    id: i + 1,
    tableId: r.tableId,
    colIds: r.colIds === '*' ? '*' : r.colIds.join(','),
  }));
  const rules = drafted.resources.flatMap((r, i) =>
    r.rules.map((rule, k) => ({
      id: 100 + i * 10 + k,
      resource: i + 1,
      rulePos: 2 + i * 10 + k,
      aclFormula: rule.aclFormula,
      permissionsText: rule.permissionsText,
      memo: rule.memo,
    })),
  );
  const saved = readModel(resources, rules);
  const items = appliedByTable({ next: saved, user: person(), people: PEOPLE, choices: [] }).get('Projets');
  assert.deepEqual(items.flags, []);
  assert.deepEqual(items.items.map(itemText).sort(), ['Modifiable seulement : ligne n° 2', 'Visible seulement : colonne Nom'].sort());
  assert.ok(
    items.items.every(i => i.ruleId && !i.choiceId),
    'des règles du document : on les retire par leur identifiant',
  );
  assert.equal(
    splitWho(rules.find(r => r.permissionsText === '-U').aclFormula, PEOPLE).label,
    'Groupe Stagiaires',
    'le « qui » se reconnaît malgré le « not (…) »',
  );
  assert.equal(splitWho(rules.find(r => r.permissionsText === '-U').aclFormula, PEOPLE).cond, 'not ($id == 2)');
});

// Le document tel que Grist le rend après « Valider » : les règles du modèle, avec des identifiants.
function saved(model) {
  const resources = model.resources.map((r, i) => ({ id: i + 1, tableId: r.tableId, colIds: r.colIds === '*' ? '*' : r.colIds.join(',') }));
  const rules = model.resources.flatMap((r, i) =>
    r.rules.map((rule, k) => ({
      id: 100 + i * 10 + k,
      resource: i + 1,
      rulePos: 2 + i * 10 + k,
      aclFormula: rule.aclFormula,
      permissionsText: rule.permissionsText,
      memo: rule.memo,
    })),
  );
  return readModel(resources, rules);
}

test("des lignes : un choix qui s'ajoute à une règle « rien sauf ça » du document la remplace par une seule règle (« celle-ci ou celle-là »), sinon les deux refus se cumuleraient", () => {
  const document = saved(modelWith([rowChoice('onlyupdate', 2)]));
  const before = rulesOf(document).find(r => r.permissionsText === '-U');
  const model = modelWith([rowChoice('onlyupdate', 3)], document);
  const rules = rulesOf(model).filter(r => r.permissionsText === '-U');
  assert.equal(rules.length, 1, 'une seule règle de refus, pas deux');
  assert.equal(rules[0].id, before.id, "c'est la règle du document qui change, pas une de plus");
  assert.match(rules[0].aclFormula, /and not \(\(\$id == 2\) or \(\$id == 3\)\)$/);
  assert.deepEqual(
    ROWS.map(r => viewOf(model).rowAccess[r.id].update),
    ['deny', 'allow', 'allow'],
  );
  // Le panneau dit une règle modifiée, et la liste des changements un seul changement qui nomme le choix.
  const { counts } = ruleRows({ base: document, next: model, choices: [rowChoice('onlyupdate', 3)], people: PEOPLE });
  assert.deepEqual([counts.new, counts.mod], [0, 1]);
  // Un autre droit ou un autre public ne se mélange pas.
  const other = modelWith([rowChoice('onlydelete', 3)], document);
  assert.equal(rulesOf(other).filter(r => r.permissionsText === '-U').length, 1);
  assert.equal(rulesOf(other).filter(r => r.permissionsText === '-D').length, 1);
  const someoneElse = modelWith([{ ...rowChoice('onlyupdate', 3), audience: { kind: 'group', value: 'RH' } }], document);
  assert.equal(rulesOf(someoneElse).filter(r => r.permissionsText === '-U').length, 2);
});

test("une colonne : si le document refuse déjà ce droit à tout ce public, le refus du reste n'est pas posé une seconde fois", () => {
  const document = saved(modelWith([choice('onlyupdate', 'column', { colId: 'Nom' })]));
  const next = modelWith([choice('onlyupdate', 'column', { colId: 'Statut' })], document);
  assert.equal(rulesOf(next).filter(r => r.baseline).length, 0, 'le refus du reste est déjà dans le document');
  assert.equal(rulesOf(next).filter(r => r.permissionsText === '-U').length, 1);
  assert.deepEqual(
    ['Nom', 'Salaire', 'Statut'].map(c => viewOf(next).colState[c].update),
    ['allow', 'deny', 'allow'],
  );
});

test('les phrases du panneau : ce que la règle refuse, dit sans formule', () => {
  const model = modelWith([
    rowChoice('onlyupdate', 2),
    {
      ...rowChoice('onlyread', 3),
      condition: '($Statut == "Ok") and ($Salaire > 5)',
      conditionText: 'Statut est égal à « Ok » et Salaire est supérieur à 5',
    },
    choice('onlyupdate', 'column', { colId: 'Nom' }),
  ]);
  const say = (res, rule) => ruleSentence(rule, res, { people: PEOPLE });
  const wide = model.resources.find(r => r.tableId === 'Projets' && r.colIds === '*');
  const sentences = wide.rules.map(rule => say(wide, rule).text);
  assert.ok(
    sentences.includes(
      'Les personnes du groupe « Stagiaires » ne peuvent pas modifier les lignes de « Projets » où le numéro de ligne est différent de 2.',
    ),
    sentences.join(' | '),
  );
  assert.ok(
    sentences.some(text =>
      /aucun droit sur les lignes de « Projets » où Statut est différent de « Ok » ou Salaire est au plus 5/.test(text),
    ),
    sentences.join(' | '),
  );
  assert.ok(
    sentences.includes('Les personnes du groupe « Stagiaires » ne peuvent pas modifier la table « Projets ».'),
    'le refus du reste (colonne) se dit tel quel',
  );
  assert.ok(
    wide.rules.every(rule => say(wide, rule).understood),
    'toutes les règles se disent',
  );
  const col = model.resources.find(r => r.tableId === 'Projets' && r.colIds !== '*');
  assert.equal(say(col, col.rules[0]).text, 'Les personnes du groupe « Stagiaires » peuvent modifier la colonne « Nom » de « Projets ».');
});

test('le panneau et la liste des changements : le refus du reste est une règle nouvelle, rangée sous les autres', () => {
  const base = readModel([], []);
  const choices = [choice('onlyupdate', 'column', { colId: 'Nom' })];
  const view = ruleRows({ base, next: modelWith(choices, base), choices, people: PEOPLE, tableOrder: ['Projets'] });
  assert.deepEqual(view.counts, { new: 2, mod: 0, keep: 0, del: 0 });
  const baseline = view.rows.find(r => r.baseline);
  assert.deepEqual(baseline.choiceIds, ['onlyupdate-column-Nom']);
  assert.equal(baseline.status, 'new');
  assert.deepEqual(
    view.sections[0].blocks.map(b => b.title),
    ['Table Projets · colonne Nom', 'Table Projets'],
    "la colonne d'abord, la table ensuite, comme Grist",
  );
});

test('les boutons : un lecteur ne modifie ni ne supprime jamais, un propriétaire garde tout', () => {
  assert.deepEqual(
    lockedEffects({ kind: 'role', value: 'viewers', role: 'viewers' }).effects.filter(e => e.startsWith('only')),
    ['onlyupdate', 'onlydelete'],
  );
  assert.deepEqual(
    lockedEffects({ kind: 'owner' }).effects.filter(e => e.startsWith('only')),
    ['onlyread', 'onlyupdate', 'onlydelete'],
  );
  assert.deepEqual(lockedEffects({ kind: 'role', value: 'editors', role: 'editors' }).effects, []);
});

test("l'état d'un bouton : allumé quand une règle (du brouillon ou du document) garde ce droit à cet endroit", () => {
  const choices = [rowChoice('onlyupdate', 2), choice('onlyread', 'column', { colId: 'Nom' })];
  const model = modelWith(choices);
  const sim = {
    tables: new Map([['Projets', viewOf(model)]]),
    applied: appliedByTable({ next: model, user: person(), people: PEOPLE, choices }),
  };
  assert.equal(effectState(sim, { effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...row(2) }), 'on');
  assert.equal(effectState(sim, { effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...row(3) }), 'off');
  assert.equal(effectState(sim, { effect: 'onlyread', scope: 'rows', tableId: 'Projets', ...row(2) }), 'off', 'un autre droit');
  assert.equal(effectState(sim, { effect: 'onlyread', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'on');
  assert.equal(effectState(sim, { effect: 'onlyread', scope: 'column', tableId: 'Projets', colId: 'Statut' }), 'off');
  assert.equal(effectState(sim, { effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'off');
});
