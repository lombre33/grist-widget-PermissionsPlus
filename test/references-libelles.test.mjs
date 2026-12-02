// Les références dites par leur valeur, jamais par leur numéro : une règle de Grist compare une colonne Référence à un numéro de fiche (`$structure == 2`, mesuré dans
// test/reel/references.test.mjs), mais le widget dit « structure est égal à « Direction » » partout où il dit une condition : phrases du panneau des règles (nouvelle, existante,
// modifiée, supprimée), « condition avant » d'une règle modifiée, pastilles des éléments cachés (règles écrites à la main comprises), liste des changements et fenêtre de validation.
// Sans navigateur ni Grist ; la même chose dans un vrai Grist : test/reel/references-libelles.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { readModel } from '../js/acl/rules/model.js';
import { appliedByTable, itemText } from '../js/acl/simulate/rules-applied.js';
import { ruleRows } from '../js/acl/words/rules-view.js';
import { formulaSentence, rowConditionSentence, ruleSentence } from '../js/acl/words/phrase.js';
import { createWords, refRowLabel, refTablesOfRules, refTarget } from '../js/acl/formula/ref-labels.js';
import { combineConditions, conditionSentence } from '../js/acl/formula/condition.js';

const DSI = "Direction des systèmes d'information";
const column = (colId, type, extra = {}) => ({ id: colId, colId, label: colId, type, ...extra });
const schema = {
  tables: new Map([
    ['Structures', { tableId: 'Structures', columns: [column('Nom', 'Text')] }],
    [
      'Projets',
      {
        tableId: 'Projets',
        columns: [
          column('Nom', 'Text'),
          column('Statut', 'Text'),
          column('structure', 'Ref:Structures', { label: 'Structure', visible: 'Nom' }),
          column('tags', 'RefList:Structures', { label: 'Étiquettes', visible: 'Nom' }),
        ],
      },
    ],
  ]),
};
const structures = [
  { id: 1, Nom: 'RH' },
  { id: 2, Nom: DSI },
];
let loaded = true;
const words = createWords({ schema: () => schema, rowsOf: tableId => (loaded && tableId === 'Structures' ? structures : []) });
const people = {
  attrName: 'Personne',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  groups: [{ value: 'RH', label: 'RH' }],
  rows: [],
};
const editor = { Access: 'editors', Email: 'x@example.com', IsLoggedIn: true };
const res = { tableId: 'Projets', colIds: '*' };
const say = (formula, perms = '-R') => ruleSentence({ aclFormula: formula, permissionsText: perms }, res, { people, words });

// Aucune sortie ne porte le numéro d'une fiche (1 ou 2) : un chiffre isolé, ou « n° 1 ».
const noBareId = (text, where) =>
  assert.doesNotMatch(text, /(?:^|[^\w])[12](?:[^\w]|$)/, `${where} : un numéro de fiche s'est glissé dans « ${text} »`);

test("les mots d'une référence : valeur de la fiche, « vide » pour 0, numéro seulement si la fiche manque", () => {
  assert.equal(refTarget(schema.tables.get('Projets').columns[2]), 'Structures');
  assert.equal(refTarget(schema.tables.get('Projets').columns[0]), null);
  assert.equal(refRowLabel({ visible: 'Nom' }, structures[1]), DSI);
  assert.equal(refRowLabel({ visible: null }, structures[1]), '#2', 'sans colonne à afficher, Grist montre le numéro');
  assert.equal(words.refText('Projets', 'structure', 2), `« ${DSI} »`);
  assert.equal(words.refText('Projets', 'tags', 1), '« RH »', 'une liste de références se dit aussi');
  assert.equal(words.refText('Projets', 'structure', 0), 'vide', '0 est la référence vide dans Grist');
  assert.equal(words.refText('Projets', 'structure', 9), 'la fiche n° 9', 'une fiche absente est dite telle quelle plutôt que devinée');
  assert.equal(words.refText('Projets', 'Statut', 2), null, "une colonne qui n'est pas une référence n'est pas touchée");
  assert.equal(words.refText('Projets', 'structure', 'abc'), null);
  assert.deepEqual(words.colLabels('Projets'), { Nom: 'Nom', Statut: 'Statut', structure: 'Structure', tags: 'Étiquettes' });
});

test('phrases : chaque forme de comparaison avec une référence dit la valeur', () => {
  const cases = {
    'rec.structure == 2': `Structure est égal à « ${DSI} »`,
    '$structure != 2': `Structure est différent de « ${DSI} »`,
    '2 == $structure': `Structure est égal à « ${DSI} »`,
    '2 in $tags': `Étiquettes contient « ${DSI} »`,
    '1 not in $tags': 'Étiquettes ne contient pas « RH »',
    '$structure in [1, 2]': `Structure est l'une de ces valeurs : « RH », « ${DSI} »`,
    '$structure == 0': 'Structure est égal à vide',
    '$structure == 1 or $tags == 2': `Structure est égal à « RH » ou Étiquettes est égal à « ${DSI} »`,
    '$structure == 2 and $Statut == "Secret"': `Structure est égal à « ${DSI} » et Statut est égal à « Secret »`,
  };
  for (const [formula, expected] of Object.entries(cases)) {
    const said = say(`user.Access == EDITOR and ${formula.includes(' or ') ? `(${formula})` : formula}`);
    assert.ok(said.understood, `comprise : ${formula}`);
    assert.ok(said.text.includes(expected), `« ${formula} » dit « ${expected} » : ${said.text}`);
    noBareId(said.text.replace(/« RH »/g, ''), formula);
    assert.equal(rowConditionSentence(formula, res, words), expected, `rowConditionSentence : ${formula}`);
  }
  // Sans les mots (aucune valeur à lire), la phrase garde l'ancien comportement : on ne devine rien.
  assert.match(ruleSentence({ aclFormula: '$structure == 2', permissionsText: '-R' }, res, { people }).text, /structure est égal à 2/);
  // Le texte d'une colonne qui n'est pas une référence n'est jamais pris pour un numéro de fiche.
  assert.ok(say('$Statut == "2"').text.includes('« 2 »'));
});

// Un document qui a déjà des règles écrites à la main sur une référence.
const resources = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: '*' },
];
const rules = [
  { id: 10, resource: 2, rulePos: 1, aclFormula: 'user.Access == EDITOR and rec.structure == 2', permissionsText: '-R', memo: '' },
  { id: 11, resource: 2, rulePos: 2, aclFormula: 'user.Access == EDITOR and 1 in rec.tags', permissionsText: '-U', memo: '' },
  { id: 12, resource: 1, rulePos: 3, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
];
const base = () => readModel(resources, rules);

test('pastilles : les règles du document disent la valeur de la fiche, pas son numéro', () => {
  const applied = appliedByTable({ next: base(), user: editor, people, words });
  const texts = applied.get('Projets').items.map(itemText);
  assert.deepEqual(
    texts.sort(),
    [`Lignes où Étiquettes contient « RH » non modifiables`, `Lignes où Structure est égal à « ${DSI} » cachées`].sort(),
  );
  for (const t of texts) noBareId(t.replace(/« RH »/g, ''), 'pastille');
});

test('panneau des règles : phrase de chaque état (nouvelle, existante, modifiée, supprimée) et « condition avant »', () => {
  const view = ruleRows({ base: base(), next: base(), people, words, tableOrder: ['Projets'] });
  const sentences = view.rows.filter(r => r.ruleId === 10 || r.ruleId === 11).map(r => r.sentence);
  assert.equal(sentences.length, 2);
  assert.ok(
    sentences.some(s => s.includes(`Structure est égal à « ${DSI} »`)),
    sentences.join(' | '),
  );
  assert.ok(
    sentences.some(s => s.includes('Étiquettes contient « RH »')),
    sentences.join(' | '),
  );

  // Une règle modifiée : la phrase d'après et la condition d'avant disent la valeur.
  const edited = JSON.parse(JSON.stringify(rules));
  edited[0].aclFormula = 'user.Access == EDITOR and rec.structure == 1';
  const nextModel = readModel(resources, edited);
  const modView = ruleRows({ base: base(), next: nextModel, people, words, tableOrder: ['Projets'] });
  const mod = modView.rows.find(r => r.ruleId === 10);
  assert.equal(mod.status, 'mod');
  assert.ok(mod.sentence.includes('Structure est égal à « RH »'), mod.sentence);
  assert.match(mod.was, new RegExp(`condition avant : .*Structure est égal à « ${DSI.replace(/[()]/g, '\\$&')} »`));
  noBareId(mod.was.replace(DSI, ''), 'condition avant');

  // Une règle supprimée : sa phrase (reprise dans la liste des changements et la fenêtre de validation) dit la valeur.
  const removed = readModel(
    resources,
    rules.filter(r => r.id !== 10),
  );
  const delView = ruleRows({ base: base(), next: removed, people, words, tableOrder: ['Projets'] });
  const del = delView.rows.find(r => r.status === 'del');
  assert.ok(del.sentence.includes(`« ${DSI} »`), del.sentence);

  // Une règle nouvelle posée par le widget : sa condition vient du formulaire (la valeur y est déjà dite) et le panneau la dit avec les mêmes mots.
  const group = { join: 'and', items: [{ colId: 'structure', op: 'eq', value: '2', kindOf: 'ref', valueLabel: DSI }] };
  const choice = {
    id: 'c1',
    effect: 'hide',
    scope: 'rows',
    tableId: 'Projets',
    condition: combineConditions(group),
    conditionText: group.items.map(c => conditionSentence(c, 'Structure')).join(' et '),
    audience: { kind: 'role', value: 'editors', role: 'editors' },
  };
  const fresh = applyDraft(readModel(resources, []), { ...emptyDraft(), choices: [choice] }, { people, memoOf: () => 'x' });
  const freshView = ruleRows({ base: readModel(resources, []), next: fresh, choices: [choice], people, words, tableOrder: ['Projets'] });
  const nouvelle = freshView.rows.find(r => r.status === 'new' && r.tableId === 'Projets');
  assert.ok(nouvelle.sentence.includes(`Structure est égal à « ${DSI} »`), nouvelle.sentence);
  assert.equal(
    itemText(appliedByTable({ next: fresh, user: editor, people, words, choices: [choice] }).get('Projets').items[0]),
    `Lignes où Structure est égal à « ${DSI} » cachées`,
  );
});

test('formulaSentence : la condition entière (qui et quand), ou rien si on ne sait pas la dire', () => {
  assert.equal(
    formulaSentence(`user.Access == EDITOR and rec.structure == 2`, res, { people, words }),
    `les éditeurs quand Structure est égal à « ${DSI} »`,
  );
  assert.equal(formulaSentence('', res, { people, words }), 'toujours');
  assert.equal(formulaSentence('someFunction($structure) == 2', res, { people, words }), null);
});

test('les tables à lire pour dire les références : celles que désignent les colonnes que des règles lisent', () => {
  assert.deepEqual(refTablesOfRules(base(), schema), ['Structures']);
  const text = readModel(resources, [
    { id: 20, resource: 2, rulePos: 1, aclFormula: 'user.Access == EDITOR and rec.Statut == "Secret"', permissionsText: '-R', memo: '' },
  ]);
  assert.deepEqual(refTablesOfRules(text, schema), [], 'une règle sur du texte ne demande aucune lecture de plus');
  const doc = readModel(
    [{ id: 1, tableId: 'Projets', colIds: 'Nom' }],
    [{ id: 1, resource: 1, rulePos: 1, aclFormula: '$structure == 1', permissionsText: '-R', memo: '' }],
  );
  assert.deepEqual(refTablesOfRules(doc, schema), ['Structures'], 'une règle de colonne lit aussi la ligne');
});

test("fiches pas encore lues : « la fiche n° N », puis la valeur dès qu'elles sont là", () => {
  loaded = false;
  try {
    assert.ok(say('rec.structure == 2').text.includes('la fiche n° 2'), say('rec.structure == 2').text);
    assert.ok(!say('rec.structure == 2').text.includes(DSI));
  } finally {
    loaded = true;
  }
  assert.ok(say('rec.structure == 2').text.includes(DSI));
});
