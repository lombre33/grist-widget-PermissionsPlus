// « Condition… » sur l'en-tête d'une colonne : cacher la colonne ou interdire de la modifier seulement sur les lignes où une condition est vraie (la même fenêtre que pour des lignes).
// La règle écrite (colonne + condition), la simulation (case masquée, case en lecture seule), les phrases, les pastilles et la liste des changements, sans navigateur.
// Le même cas est mesuré dans un vrai Grist par test/reel/condition-colonne.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { choiceLabel } from '../js/acl/words/wording.js';
import { readModel } from '../js/acl/rules/model.js';
import { RowView } from '../js/acl/formula/formula-eval.js';
import { Ruler, viewOfTable } from '../js/acl/simulate/ruler.js';
import { appliedByTable, itemText } from '../js/acl/simulate/rules-applied.js';
import { ruleSentence } from '../js/acl/words/phrase.js';
import { userForPersona } from '../js/app/state/people-view.js';
import { effectState, findChoice } from '../js/app/actions/effects.js';
import { combineConditions, groupSentence, isGroup, missingValue } from '../js/acl/formula/condition.js';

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
const SECRET = { condition: '$Statut == "Secret"', conditionText: 'Statut est égal à « Secret »' };
const colChoice = (effect, extra = {}) => ({
  id: `${effect}-${extra.condition ? 'cond' : 'all'}`,
  effect,
  scope: 'column',
  tableId: 'Projets',
  colId: 'Salaire',
  audience: STAG,
  ...extra,
});
const modelWith = (choices, model = readModel([], [])) =>
  applyDraft(
    model,
    { ...emptyDraft(), choices },
    {
      people: PEOPLE,
      memoOf: c => choiceLabel(c, PEOPLE),
    },
  );
const person = (persona = STAG) => userForPersona({ ...persona, role: 'editors' }, LINK, PEOPLE);
const columnRules = model =>
  (model.resources.find(r => r.tableId === 'Projets' && JSON.stringify(r.colIds) === JSON.stringify(['Salaire'])) || { rules: [] }).rules;
const viewOf = (model, user = person()) =>
  viewOfTable(
    new Ruler(model),
    'Projets',
    COLUMNS,
    ROWS.map(r => ({ id: r.id, view: new RowView(r) })),
    user,
  );

test('une colonne sous condition : la règle de la colonne porte la condition (qui, puis les lignes)', () => {
  const hide = columnRules(modelWith([colChoice('hide', SECRET)]));
  assert.deepEqual(
    hide.map(r => [r.aclFormula, r.permissionsText]),
    [['(user.Access != OWNER and "Stagiaires" in user.Personne.Groupes) and ($Statut == "Secret")', '-RU']],
  );
  const lock = columnRules(modelWith([colChoice('noupdate', SECRET)]));
  assert.equal(lock[0].permissionsText, '-U');
  assert.match(
    lock[0].memo,
    /^Permissions\+ : Empêcher de modifier la colonne « Salaire » de « Projets » \(sur les lignes où Statut est égal à « Secret »\) pour le groupe « Stagiaires »$/,
  );
  // Sans condition, rien ne change : toute la colonne, comme avant.
  assert.equal(columnRules(modelWith([colChoice('hide')]))[0].aclFormula, 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes');
});

test("cacher la colonne sur certaines lignes : la colonne reste, ses cases sont masquées sur ces lignes seulement, et un autre groupe n'est pas touché", () => {
  const model = modelWith([colChoice('hide', SECRET)]);
  const view = viewOf(model);
  assert.deepEqual(view.hiddenColumns, [], "la colonne n'est pas cachée en entier");
  assert.deepEqual(view.censored, { 2: ['Salaire'] }, 'seule la case de la ligne « Secret » est masquée');
  assert.deepEqual(view.removedRows, [], 'aucune ligne retirée');
  assert.deepEqual(viewOf(model, person({ kind: 'group', value: 'RH' })).censored, {}, 'un autre groupe voit tout');
  assert.deepEqual(viewOf(model, userForPersona({ kind: 'owner', role: 'owners' }, LINK, PEOPLE)).censored, {}, 'les propriétaires aussi');
});

test('interdire de la modifier sur certaines lignes : la case est en lecture seule sur ces lignes, pas la colonne ni la ligne', () => {
  const model = modelWith([colChoice('noupdate', SECRET)]);
  const view = viewOf(model);
  assert.deepEqual(view.readOnlyCells, { 2: ['Salaire'] }, 'la case de la ligne « Secret »');
  assert.notEqual(view.colState.Salaire.update, 'deny', 'la colonne reste modifiable ailleurs');
  assert.notEqual(view.rowAccess[2].update, 'deny', 'la ligne reste modifiable pour ses autres colonnes');
  assert.deepEqual(view.censored, {}, 'on la voit toujours');
  assert.deepEqual(viewOf(model, person({ kind: 'group', value: 'RH' })).readOnlyCells, {});
  // Une colonne déjà non modifiable pour tout le monde n'est pas redite case par case.
  const both = viewOf(modelWith([colChoice('noupdate', SECRET), colChoice('noupdate')]));
  assert.deepEqual(both.readOnlyCells, {});
  assert.equal(both.colState.Salaire.update, 'deny');
});

test("la pastille et les phrases disent les lignes, avec les mots de la fenêtre, et se rétablissent d'un clic", () => {
  const choices = [colChoice('noupdate', SECRET)];
  const model = modelWith(choices);
  const user = person();
  const items = appliedByTable({ next: model, user, people: PEOPLE, choices }).get('Projets').items;
  assert.equal(items.length, 1);
  assert.equal(itemText(items[0]), 'Colonne Salaire non modifiable (sur les lignes où Statut est égal à « Secret »)');
  assert.equal(items[0].choiceId, choices[0].id, 'le clic retire le choix du brouillon');
  assert.equal(
    choiceLabel(choices[0], PEOPLE),
    'Empêcher de modifier la colonne « Salaire » de « Projets » (sur les lignes où Statut est égal à « Secret ») pour le groupe « Stagiaires »',
  );
  // La règle du document, relue plus tard (sans les mots du choix) : la phrase de la règle et celle de la pastille retrouvent la condition.
  const res = columnRulesResource(model);
  assert.equal(
    ruleSentence(res.rules[0], res, { people: PEOPLE }).text,
    'Les personnes du groupe « Stagiaires » ne peuvent pas modifier la colonne « Salaire » de « Projets » (quand Statut est égal à « Secret »).',
  );
  const later = appliedByTable({ next: model, user, people: PEOPLE, choices: [] }).get('Projets').items;
  assert.equal(itemText(later[0]), 'Colonne Salaire non modifiable (sur les lignes où Statut est égal à « Secret »)');
});

const columnRulesResource = model =>
  model.resources.find(r => r.tableId === 'Projets' && JSON.stringify(r.colIds) === JSON.stringify(['Salaire']));

test("les boutons de la barre ne confondent pas « Cacher » et « Cacher sur ces lignes » : le choix sous condition n'allume pas le bouton de toute la colonne", () => {
  const draft = { ...emptyDraft(), choices: [{ ...colChoice('hide', SECRET) }] };
  assert.equal(findChoice(draft, { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }, STAG), undefined);
  assert.ok(
    findChoice(draft, { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', condition: SECRET.condition }, STAG),
  );
  const model = modelWith(draft.choices);
  const sim = { tables: new Map([['Projets', viewOf(model)]]), applied: new Map() };
  assert.equal(
    effectState(sim, { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }),
    'mixed',
    'le bouton dit « déjà imposé en partie »',
  );
});

test('une condition sur la colonne elle-même, ou plusieurs conditions : la formule les relie par « et » ou « ou »', () => {
  const both = modelWith([
    colChoice('hide', {
      condition: '($Statut == "Secret") or ($Salaire > 25)',
      conditionText: 'Statut est égal à « Secret » ou Salaire est supérieur à « 25 »',
    }),
  ]);
  assert.deepEqual(viewOf(both).censored, { 2: ['Salaire'], 3: ['Salaire'] });
  assert.equal(
    columnRules(both)[0].aclFormula,
    '(user.Access != OWNER and "Stagiaires" in user.Personne.Groupes) and (($Statut == "Secret") or ($Salaire > 25))',
  );
});

// ---- Des conditions plus fluides : « Et » / « Ou », groupes entre parenthèses, au moins / au plus ----
const SECRET_RULE = { colId: 'Statut', op: 'eq', value: 'Secret', kindOf: 'text', colLabel: 'Statut' };
const AT_LEAST = { colId: 'Salaire', op: 'gte', value: '20', kindOf: 'number', colLabel: 'Salaire' };
const AT_MOST = { colId: 'Salaire', op: 'lte', value: '10', kindOf: 'number', colLabel: 'Salaire' };
const NO_NAME = { colId: 'Nom', op: 'empty', kindOf: 'text', colLabel: 'Nom' };

test('« au moins » et « au plus » : la formule, la phrase, et ce que la simulation retient', () => {
  assert.equal(combineConditions({ join: 'and', items: [AT_LEAST] }), '$Salaire >= 20');
  assert.equal(combineConditions({ join: 'and', items: [AT_MOST] }), '$Salaire <= 10');
  assert.equal(groupSentence({ join: 'and', items: [AT_LEAST] }), 'Salaire est au moins « 20 »');
  assert.equal(groupSentence({ join: 'and', items: [AT_MOST] }), 'Salaire est au plus « 10 »');
  const model = modelWith([colChoice('hide', { condition: '$Salaire >= 20', conditionText: 'Salaire est au moins « 20 »' })]);
  assert.deepEqual(viewOf(model).censored, { 2: ['Salaire'], 3: ['Salaire'] }, '20 et 30 y répondent, pas 10');
});

test('des groupes : « A et (B ou C) » se lit en formule, en phrase, et la règle de la colonne les garde', () => {
  const group = { join: 'and', items: [SECRET_RULE, { join: 'or', items: [AT_LEAST, NO_NAME] }] };
  assert.equal(combineConditions(group), '($Statut == "Secret") and (($Salaire >= 20) or (not $Nom))');
  assert.equal(groupSentence(group), 'Statut est égal à « Secret » et (Salaire est au moins « 20 » ou Nom est vide)');
  // Un groupe d'un seul élément se dit sans parenthèses ; un groupe vide ne dit rien.
  assert.equal(
    groupSentence({ join: 'or', items: [SECRET_RULE, { join: 'and', items: [AT_MOST] }] }),
    'Statut est égal à « Secret » ou Salaire est au plus « 10 »',
  );
  assert.equal(combineConditions({ join: 'and', items: [{ join: 'or', items: [] }] }), '');
  assert.equal(isGroup(group.items[1]), true);
  assert.equal(isGroup(SECRET_RULE), false);
  // Le choix posé avec ce groupe : la règle de la colonne le porte, la simulation masque les lignes qui y répondent.
  const condition = combineConditions({ join: 'or', items: [AT_MOST, { join: 'and', items: [SECRET_RULE, AT_LEAST] }] });
  assert.equal(condition, '($Salaire <= 10) or (($Statut == "Secret") and ($Salaire >= 20))');
  const model = modelWith([
    colChoice('hide', {
      condition,
      conditionText: groupSentence({ join: 'or', items: [AT_MOST, { join: 'and', items: [SECRET_RULE, AT_LEAST] }] }),
    }),
  ]);
  assert.deepEqual(
    viewOf(model).censored,
    { 1: ['Salaire'], 2: ['Salaire'] },
    'la ligne 1 (10 ou moins) et la ligne 2 (Secret et au moins 20)',
  );
  assert.match(
    columnRules(model)[0].aclFormula,
    /^\(user\.Access != OWNER and "Stagiaires" in user\.Personne\.Groupes\) and \(\(\$Salaire <= 10\) or /,
  );
  // Relue plus tard, la phrase de la règle garde les parenthèses.
  const res = columnRulesResource(model);
  assert.match(
    ruleSentence(res.rules[0], res, { people: PEOPLE }).text,
    /Salaire est au plus 10 ou \(Statut est égal à « Secret » et Salaire est au moins 20\)/,
  );
});

test('une valeur qui manque se dit : une condition « égal à » vide, dans un groupe aussi, ne passe pas', () => {
  const empty = { colId: 'Statut', op: 'eq', value: '', kindOf: 'text' };
  assert.equal(missingValue({ join: 'and', items: [empty] }), true);
  assert.equal(missingValue({ join: 'and', items: [SECRET_RULE, { join: 'or', items: [AT_LEAST, empty] }] }), true, 'dans un groupe');
  assert.equal(missingValue({ join: 'and', items: [SECRET_RULE, { join: 'or', items: [AT_LEAST, NO_NAME] }] }), false);
  assert.equal(
    missingValue({ join: 'and', items: [NO_NAME, { colId: 'Statut', op: 'filled', kindOf: 'text' }] }),
    false,
    'vide / rempli : aucune valeur à donner',
  );
});
