// « Condition… » reprend ce qui est déjà posé : la formule d'une règle écrite par le widget se relit en lignes de condition (colonne, opérateur, valeur, Et / Ou, groupes), la fenêtre
// montre les règles du document pour le public choisi, et une règle identique n'est pas posée deux fois. Sans navigateur ; le même cas est mesuré dans un vrai Grist par test/reel/condition-reprise.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { combineConditions } from '../js/acl/formula/condition.js';
import { readCondition } from '../js/acl/formula/condition-read.js';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { existingConditionRules, sameExistingRule } from '../js/acl/rules/existing-conditions.js';
import { readModel } from '../js/acl/rules/model.js';
import { userForPersona } from '../js/app/state/people-view.js';
import { personaOfAudience } from '../js/app/state/persona.js';

const COLUMNS = [
  { colId: 'Nom', label: 'Nom', type: 'Text' },
  { colId: 'Salaire', label: 'Salaire', type: 'Numeric' },
  { colId: 'Statut', label: 'Statut', type: 'Choice' },
  { colId: 'Fait', label: 'Fait', type: 'Bool' },
  { colId: 'Tags', label: 'Tags', type: 'ChoiceList' },
  { colId: 'Chef', label: 'Chef', type: 'Ref:Personnes' },
  { colId: 'Equipe', label: 'Équipe', type: 'RefList:Equipes' },
];
const PEOPLE = {
  attrName: 'Personne',
  tableId: 'Personnes',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  column: { colId: 'Groupes', type: 'ChoiceList' },
  groups: [{ value: 'Stagiaires', label: 'Stagiaires' }],
  rows: [],
};
const STAG = { kind: 'group', value: 'Stagiaires' };
const row = (colId, op, value) => ({ colId, op, ...(value === undefined ? {} : { value }) });

test("une condition écrite par le widget se relit à l'identique, opérateur par opérateur", () => {
  const cases = [
    row('Nom', 'eq', 'a "b" \\ et (c) and d'),
    row('Nom', 'ne', 'x'),
    row('Nom', 'contains', 'ou'),
    row('Nom', 'empty'),
    row('Nom', 'filled'),
    row('Nom', 'mine'),
    row('Nom', 'notmine'),
    row('Salaire', 'gte', '20'),
    row('Salaire', 'lte', '-2.5'),
    row('Salaire', 'gt', '1'),
    row('Salaire', 'lt', '9'),
    row('Statut', 'eq', 'Secret'),
    row('Fait', 'true'),
    row('Fait', 'false'),
    row('Tags', 'contains', 'rouge'),
    row('Tags', 'notcontains', 'bleu'),
    row('Chef', 'eq', '3'),
    row('Chef', 'mineRef'),
    row('Chef', 'notmineRef'),
    row('Equipe', 'contains', '2'),
    row('Equipe', 'mineRef'),
    row('Equipe', 'notmineRef'),
  ];
  const KIND = { Salaire: 'number', Chef: 'ref', Equipe: 'reflist', Tags: 'list', Statut: 'choice', Fait: 'bool' };
  for (const item of cases) {
    const kindOf = KIND[item.colId] || 'text';
    const formula = combineConditions({ join: 'and', items: [{ ...item, kindOf }] }, 'Personne');
    const read = readCondition(formula, COLUMNS);
    assert.ok(read, `relue : ${formula}`);
    assert.equal(read.items.length, 1);
    assert.equal(
      combineConditions({ join: 'and', items: [{ ...read.items[0], kindOf }] }, 'Personne'),
      formula,
      `même formule : ${formula}`,
    );
  }
});

test('Et, Ou et un groupe se relisent comme ils ont été posés', () => {
  const group = {
    join: 'and',
    items: [
      { colId: 'Statut', op: 'eq', value: 'Secret', kindOf: 'choice' },
      {
        join: 'or',
        items: [
          { colId: 'Nom', op: 'eq', value: 'a', kindOf: 'text' },
          { colId: 'Salaire', op: 'gte', value: '20', kindOf: 'number' },
        ],
      },
    ],
  };
  const formula = combineConditions(group, 'Personne');
  const read = readCondition(formula, COLUMNS);
  assert.equal(read.join, 'and');
  assert.equal(read.items[0].colId, 'Statut');
  assert.equal(read.items[1].join, 'or');
  assert.deepEqual(
    read.items[1].items.map(i => [i.colId, i.op, i.value]),
    [
      ['Nom', 'eq', 'a'],
      ['Salaire', 'gte', '20'],
    ],
  );
  // « ne désigne pas la personne » s'écrit avec un « ou » : il ne coupe pas la condition en deux, seul ou dans un groupe.
  const notMine = { colId: 'Chef', op: 'notmineRef', kindOf: 'ref' };
  const sauf = readCondition(
    combineConditions({ join: 'and', items: [{ colId: 'Statut', op: 'eq', value: 'Secret', kindOf: 'choice' }, notMine] }, 'Personne'),
    COLUMNS,
  );
  assert.deepEqual(
    sauf.items.map(i => [i.colId, i.op]),
    [
      ['Statut', 'eq'],
      ['Chef', 'notmineRef'],
    ],
  );
  const dansGroupe = readCondition(
    combineConditions(
      {
        join: 'and',
        items: [
          { colId: 'Statut', op: 'eq', value: 'Secret', kindOf: 'choice' },
          { join: 'or', items: [notMine, { colId: 'Nom', op: 'empty', kindOf: 'text' }] },
        ],
      },
      'Personne',
    ),
    COLUMNS,
  );
  assert.deepEqual(
    dansGroupe.items[1].items.map(i => [i.colId, i.op]),
    [
      ['Chef', 'notmineRef'],
      ['Nom', 'empty'],
    ],
  );
  const ou = readCondition('($Statut == "Secret") or ($Nom == "a")', COLUMNS);
  assert.equal(ou.join, 'or');
  assert.equal(ou.items.length, 2);
});

test("ce qu'on ne sait pas relire n'est pas deviné", () => {
  for (const formula of [
    '$Statut == "Secret" or $Nom == "a" and $Fait', // et / ou mêlés sans parenthèses
    '$Inconnue == "x"', // colonne disparue
    'rec.Statut == "Secret"', // écrite à la main
    '$Statut == "a" and', // incomplète
    '($Nom == "a") and (($Nom == "b") or (($Nom == "c") and ($Fait)))', // deux niveaux de groupe
    '$Salaire > "x"', // un nombre attendu
    '$Chef != user.Personne.id', // écrit à la main, sans la clause de la personne sans fiche : pas la forme du widget
    '$Chef != user.Personne.id or not user.Autre.id', // la clause doit viser la même propriété
    '$Fait > 1', // opérateur absent pour une case à cocher
    '',
  ]) {
    assert.equal(readCondition(formula, COLUMNS), null, formula);
  }
});

function modelWith(choices) {
  const base = readModel([{ id: 1, tableId: 'Projets', colIds: '*' }], []);
  const next = applyDraft(base, { ...emptyDraft(), choices }, { people: PEOPLE });
  return readModel(
    next.resources.map((r, i) => ({ id: i + 1, tableId: r.tableId, colIds: r.colIds === '*' ? '*' : r.colIds.join(',') })),
    next.resources.flatMap((r, i) =>
      r.rules.map((rule, at) => ({
        id: 100 * (i + 1) + at,
        resource: i + 1,
        aclFormula: rule.aclFormula,
        permissionsText: rule.permissionsText,
        rulePos: at,
      })),
    ),
  );
}

const SECRET = { condition: '$Statut == "Secret"', conditionText: 'Statut est égal à « Secret »' };
const choice = (effect, scope, extra = {}) => ({
  id: `${effect}-${scope}`,
  effect,
  scope,
  tableId: 'Projets',
  audience: STAG,
  ...(scope === 'column' ? { colId: 'Salaire' } : {}),
  ...SECRET,
  ...extra,
});

test('la fenêtre montre les règles déjà posées pour ce public, et seulement celles-là', () => {
  const model = modelWith([
    choice('hide', 'rows'),
    choice('noupdate', 'rows', { condition: '($Nom == "a") or ($Fait)', conditionText: 'x' }),
    choice('hide', 'rows', { audience: { kind: 'all' } }),
    choice('noupdate', 'column'),
  ]);
  const rows = existingConditionRules(model, emptyDraft(), { scope: 'rows', tableId: 'Projets' }, STAG, {
    people: PEOPLE,
    columns: COLUMNS,
  });
  assert.deepEqual(rows.map(r => r.effect).sort(), ['hide', 'noupdate']);
  assert.match(
    rows.find(r => r.effect === 'hide').text,
    /^Masquer des lignes de « Projets » \(Statut est égal à « Secret »\) pour le groupe « Stagiaires »\.$/,
  );
  assert.match(rows.find(r => r.effect === 'noupdate').text, /Nom est égal à « a » ou Fait est coché/);
  const others = existingConditionRules(
    model,
    emptyDraft(),
    { scope: 'rows', tableId: 'Projets' },
    { kind: 'all' },
    { people: PEOPLE, columns: COLUMNS },
  );
  assert.equal(others.length, 1, 'un autre public a sa propre liste');
  const column = existingConditionRules(model, emptyDraft(), { scope: 'column', tableId: 'Projets', colId: 'Salaire' }, STAG, {
    people: PEOPLE,
    columns: COLUMNS,
  });
  assert.deepEqual(
    column.map(r => r.effect),
    ['noupdate'],
  );
  assert.match(
    column[0].text,
    /Empêcher de modifier la colonne « Salaire » de « Projets » \(sur les lignes où Statut est égal à « Secret »\) pour le groupe « Stagiaires »\./,
  );
  const none = existingConditionRules(model, emptyDraft(), { scope: 'column', tableId: 'Projets', colId: 'Nom' }, STAG, {
    people: PEOPLE,
    columns: COLUMNS,
  });
  assert.deepEqual(none, [], 'une autre colonne : rien');
});

test('une règle retirée ou modifiée au brouillon ne se montre plus', () => {
  const model = modelWith([choice('hide', 'rows')]);
  const target = { scope: 'rows', tableId: 'Projets' };
  const [only] = existingConditionRules(model, emptyDraft(), target, STAG, { people: PEOPLE, columns: COLUMNS });
  assert.ok(only);
  assert.deepEqual(
    existingConditionRules(model, { ...emptyDraft(), removed: [only.ruleId] }, target, STAG, { people: PEOPLE, columns: COLUMNS }),
    [],
  );
  assert.deepEqual(
    existingConditionRules(model, { ...emptyDraft(), edits: { [only.ruleId]: '-U' } }, target, STAG, { people: PEOPLE, columns: COLUMNS }),
    [],
  );
});

// Le document d'Antoine : des règles écrites à la main dans la page des règles de Grist, sous toutes les formes, sur la même table que celles du widget.
const MEMBER = `"Stagiaires" in user.Personne.Groupes`;
const HAND = [
  [10, `user.Access != OWNER and ${MEMBER} and rec.Statut != "A" and rec.Statut != "B"`, '-R'],
  [11, `${MEMBER} and $Statut not in ["A", "B"]`, '-CRUD'],
  [12, 'user.Access == EDITOR and rec.Nom == "zzz"', '-U'],
  [13, `user.Access != OWNER and ${MEMBER} and $Nom == "q"`, '-D'],
  [14, `user.Access != OWNER and "RH" in user.Personne.Groupes and $Nom == "rh"`, '-R'], // un autre groupe
  [15, `user.Access != OWNER and ${MEMBER}`, '-CRUD'], // toute la table : ce n'est pas une règle sur des lignes
  [16, 'user.Access == VIEWER and $Nom == "lecteur"', '-R'], // les lecteurs seulement
  [17, `(user.Access != OWNER and ${MEMBER}) and ($Statut == "Secret")`, '-UD'], // la forme du widget : « interdire de modifier et de supprimer »
];
const handModel = () =>
  readModel(
    [
      { id: 1, tableId: 'Projets', colIds: '*' },
      { id: 2, tableId: 'Projets', colIds: 'Salaire' },
    ],
    [
      ...HAND.map(([id, aclFormula, permissionsText], at) => ({ id, resource: 1, aclFormula, permissionsText, rulePos: at })),
      {
        id: 30,
        resource: 2,
        aclFormula: `user.Access != OWNER and ${MEMBER} and rec.Statut == "Secret"`,
        permissionsText: '-U',
        rulePos: 20,
      },
      { id: 31, resource: 2, aclFormula: `user.Access != OWNER and ${MEMBER}`, permissionsText: '-RU', rulePos: 21 },
    ],
  );
const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const userOfAudience = audience => userForPersona(personaOfAudience(audience, PEOPLE), LINK, PEOPLE);
const listed = (draft, target, audience, user = userOfAudience(audience)) =>
  existingConditionRules(handModel(), draft, target, audience, { people: PEOPLE, columns: COLUMNS, user });

test('les règles écrites à la main qui limitent ce public sur ces lignes se montrent aussi, dites en phrase, sans être reprenables', () => {
  const rows = listed(emptyDraft(), { scope: 'rows', tableId: 'Projets' }, STAG);
  assert.deepEqual(
    rows.map(r => r.ruleId),
    [10, 11, 12, 13, 17],
    "dans l'ordre du document ; ni l'autre groupe (14), ni la table entière (15), ni les lecteurs (16)",
  );
  assert.deepEqual(
    rows.map(r => [r.effect, r.reusable]),
    [
      ['hide', false],
      ['hide', false],
      ['noupdate', false],
      ['nodelete', false],
      ['readonly', true],
    ],
  );
  assert.equal(
    rows[0].text,
    'Masquer des lignes de « Projets » (Statut est différent de « A » et Statut est différent de « B ») pour les personnes du groupe « Stagiaires ».',
  );
  assert.equal(
    rows[1].text,
    "Masquer des lignes de « Projets » (Statut n'est aucune de ces valeurs : « A », « B ») pour les personnes du groupe « Stagiaires ».",
  );
  assert.equal(
    rows[2].text,
    'Empêcher de modifier des lignes de « Projets » (Nom est égal à « zzz ») pour les éditeurs.',
    'un autre public qui comprend celui-ci',
  );
  assert.equal(
    rows[3].text,
    'Empêcher de supprimer des lignes de « Projets » (Nom est égal à « q ») pour les personnes du groupe « Stagiaires ».',
  );
  assert.equal(rows[4].group.items[0].value, 'Secret', 'celle de la forme du widget se relit toujours : « Modifier » la reprend');
  assert.ok(rows.every(r => !/null|undefined/.test(r.text)));
  // Ce que la pastille « Limité » compte pour ce public, la fenêtre le montre : mêmes règles.
});

test("une règle ne se montre qu'au public qu'elle vise : lecteurs, éditeurs, tout le monde, visiteurs, un autre groupe", () => {
  const target = { scope: 'rows', tableId: 'Projets' };
  const ids = audience => listed(emptyDraft(), target, audience).map(r => r.ruleId);
  assert.deepEqual(ids({ kind: 'role', value: 'viewers' }), [16], 'les lecteurs : la règle des lecteurs');
  assert.deepEqual(ids({ kind: 'role', value: 'editors' }), [12], 'les éditeurs : la règle des éditeurs, pas celles du groupe');
  assert.deepEqual(ids({ kind: 'all' }), [12], 'tout le monde (éditeur) : pareil');
  assert.deepEqual(ids({ kind: 'anon' }), [16], 'les visiteurs lisent comme des lecteurs : la règle des lecteurs');
  assert.deepEqual(ids({ kind: 'group', value: 'RH' }), [12, 14], "un autre groupe : ses règles, et celles des éditeurs qu'il est aussi");
});

test('sans personne pour représenter le public, seules les règles de la forme du widget se montrent (comme avant)', () => {
  const target = { scope: 'rows', tableId: 'Projets' };
  assert.deepEqual(
    listed(emptyDraft(), target, STAG, null).map(r => r.ruleId),
    [17],
  );
});

test('une règle à la main retirée ou modifiée au brouillon ne se montre plus ; une règle de colonne ne se montre que pour ses lignes', () => {
  const target = { scope: 'rows', tableId: 'Projets' };
  const ids = draft => listed(draft, target, STAG).map(r => r.ruleId);
  assert.deepEqual(ids({ ...emptyDraft(), removed: [10, 13] }), [11, 12, 17]);
  assert.deepEqual(ids({ ...emptyDraft(), edits: { 11: '-U' } }), [10, 12, 13, 17]);
  // Une colonne : la règle sous condition (30) se montre ; celle qui ferme toute la colonne (31) se règle avec les icônes.
  const column = listed(emptyDraft(), { scope: 'column', tableId: 'Projets', colId: 'Salaire' }, STAG);
  assert.deepEqual(
    column.map(r => [r.ruleId, r.effect, r.reusable]),
    [[30, 'noupdate', false]],
  );
  assert.equal(
    column[0].text,
    'Empêcher de modifier la colonne « Salaire » de « Projets » (sur les lignes où Statut est égal à « Secret ») pour les personnes du groupe « Stagiaires ».',
  );
  assert.deepEqual(listed(emptyDraft(), { scope: 'column', tableId: 'Projets', colId: 'Nom' }, STAG), []);
});

test('une règle identique à celle du document est reconnue (pas de doublon), une différente non', () => {
  const model = modelWith([choice('hide', 'rows')]);
  const same = choice('hide', 'rows', { id: 'x' });
  assert.ok(sameExistingRule(model, emptyDraft(), same, PEOPLE));
  assert.equal(sameExistingRule(model, emptyDraft(), choice('noupdate', 'rows'), PEOPLE), undefined, 'un autre droit');
  assert.equal(
    sameExistingRule(model, emptyDraft(), choice('hide', 'rows', { condition: '$Nom == "a"' }), PEOPLE),
    undefined,
    'une autre condition',
  );
  assert.equal(
    sameExistingRule(model, emptyDraft(), choice('hide', 'rows', { audience: { kind: 'all' } }), PEOPLE),
    undefined,
    'un autre public',
  );
  assert.equal(sameExistingRule(model, emptyDraft(), choice('hide', 'column'), PEOPLE), undefined, 'une colonne, pas des lignes');
  const removed = { ...emptyDraft(), removed: [sameExistingRule(model, emptyDraft(), same, PEOPLE).id] };
  assert.equal(sameExistingRule(model, removed, same, PEOPLE), undefined, 'une règle retirée au brouillon peut être reposée');
});
