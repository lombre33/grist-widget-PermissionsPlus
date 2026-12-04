// Le rapport d'impact (js/app/actions/impact-report.js) : le tableau à copier (tabulations ou Markdown), sans rien qu'un tableur lise comme une formule ni qu'une page Markdown interprète.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportRows, toMarkdown, toTsv } from '../js/app/actions/impact-report.js';
import { impactSubjects } from '../js/app/state/store-impact.js';

const side = (label, sub = '') => ({ tone: 'read', label, sub });
const entry = (over = {}) => ({
  id: 'e0',
  kind: 'closes',
  public: false,
  who: { label: 'Éditeurs', names: ['Éditeurs'] },
  target: { kind: 'table', tableIds: ['Projets'] },
  before: side('Modifie', '3 lignes'),
  after: side('Lit', '1 colonne masquée'),
  lines: [{ kind: 'closes', text: 'ne peut plus modifier de ligne' }],
  ...over,
});
const result = (entries, extra = {}) => ({
  entries,
  opens: entries.filter(e => e.kind === 'opens').length,
  closes: entries.filter(e => e.kind === 'closes').length,
  types: { total: 3, touched: ['Éditeurs'], untouched: ['Propriétaires', 'Lecteurs'] },
  people: { total: 1, touched: [], untouched: ['ana@x.fr'], capped: false },
  ...extra,
});

test('les lignes du rapport : un en-tête, puis une ligne par entrée', () => {
  const rows = reportRows(
    result([
      entry(),
      entry({
        id: 'e1',
        kind: 'opens',
        who: { label: '2 personnes précises', names: ['a@x.fr', 'b@x.fr'] },
        target: { kind: 'table', tableIds: ['A', 'B', 'C', 'D'] },
        lines: [
          { kind: 'opens', text: 'voit la table' },
          { kind: 'closes', text: 'ne voit plus la colonne « X »' },
        ],
      }),
    ]),
  );
  assert.deepEqual(rows[0], ['Qui', 'Où', 'Avant', 'Après', 'Effet', 'Détail', 'Règle en cause']);
  assert.deepEqual(rows[1], [
    'Éditeurs',
    '« Projets »',
    'Modifie (3 lignes)',
    'Lit (1 colonne masquée)',
    'réduit',
    'ne peut plus modifier de ligne',
    '',
  ]);
  assert.equal(rows[2][0], 'a@x.fr, b@x.fr', 'les noms de personnes sont dits');
  assert.equal(rows[2][1], '« A », « B » et 2 autres tables');
  assert.equal(
    rows[2][5],
    'voit la table (élargit) ; ne voit plus la colonne « X » (réduit)',
    'une entrée qui ouvre et ferme dit lequel pour chaque phrase',
  );
});

test('tabulations : une ligne par entrée, jamais de retour à la ligne dans une cellule, une apostrophe devant ce qui ressemble à une formule', () => {
  const tsv = toTsv(
    reportRows(
      result([
        entry({ who: { label: '=HYPERLINK("x")', names: ['=HYPERLINK("x")'] }, target: { kind: 'table', tableIds: ['Ligne\nDeux\tTab'] } }),
      ]),
    ),
  );
  const lines = tsv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines.every(l => l.split('\t').length === 7));
  assert.ok(lines[1].startsWith('\'=HYPERLINK("x")\t'), 'une formule de tableur est neutralisée');
  assert.ok(lines[1].includes('« Ligne Deux Tab »'), 'retours à la ligne et tabulations deviennent des espaces');
  for (const bad of ['+1', '-1', '@SUM(A1)']) assert.ok(toTsv([[bad]]).startsWith("'"), bad);
  assert.equal(toTsv([['a', 'b']]), 'a\tb');
});

test('la règle en cause est dite dans la dernière colonne, avec « retirée » ou « ajoutée »', () => {
  const rows = reportRows(
    result([
      entry({
        causes: [
          { kind: 'removed', text: 'Tout le monde ne voit pas les lignes de « Projets » où Nom est égal à « Test ».' },
          { kind: 'added', text: 'Les éditeurs ne peuvent pas supprimer.' },
        ],
      }),
    ]),
  );
  assert.equal(
    rows[1][6],
    'retirée : Tout le monde ne voit pas les lignes de « Projets » où Nom est égal à « Test ». ; ajoutée : Les éditeurs ne peuvent pas supprimer.',
  );
  assert.match(toMarkdown(result([entry({ causes: [{ kind: 'removed', text: 'Une règle.' }] })])), /\| retirée : Une règle\. \|/);
});

test("Markdown : les changements, les accès élargis puis réduits, qui n'est pas touché ; rien d'interprétable", () => {
  const md = toMarkdown(
    result([
      entry({
        id: 'e0',
        kind: 'opens',
        who: { label: 'Visiteurs sans compte', names: ['Visiteurs sans compte'] },
        lines: [{ kind: 'opens', text: 'voit la table' }],
      }),
      entry({ id: 'e1', who: { label: 'A|B <b>', names: ['A|B <b>'] } }),
    ]),
    {
      changes: [
        { kind: 'new', text: 'Masquer la table « Projets »' },
        { kind: 'del', text: 'Retirer une règle' },
      ],
      date: '2026-11-30',
    },
  );
  assert.match(md, /^# Impact des règles d'accès du 2026-11-30/);
  assert.match(md, /## 2 changements\n\n- Masquer la table « Projets »\n- Retirer une règle/);
  assert.ok(md.indexOf('## Accès élargis (1)') < md.indexOf('## Accès réduits (1)'), "l'élargissement d'abord");
  assert.match(
    md,
    /\| Qui \| Où \| Avant \| Après \| Détail \| Règle en cause \|\n\| --- \| --- \| --- \| --- \| --- \| --- \|/,
    'un tableau Markdown, sans la colonne « Effet » (le titre le dit)',
  );
  assert.ok(md.includes('A\\|B &lt;b&gt;'), 'la barre verticale est protégée et les balises neutralisées');
  assert.ok(!md.includes('<b>'));
  assert.match(md, /Rien ne change pour : Lecteurs, ana@x\.fr\./, 'les propriétaires ne sont pas cités : rien ne les touche jamais');
});

test('rien ne change : le dit, sans tableau', () => {
  const md = toMarkdown(result([]), { changes: [{ kind: 'link', text: 'Relier la table « Personnes »' }] });
  assert.match(md, /Aucun accès ne change pour personne\./);
  assert.ok(!md.includes('| Qui |'));
  assert.match(md, /# Impact des règles d'accès\n/, 'sans date, pas de « du  »');
});

test("les types comparés : un groupe est couvert par son rôle, une personne par tous les types ; le public seulement si le document l'est", () => {
  const people = {
    groups: [{ value: 'RH', label: 'RH' }],
    rows: [
      { id: 1, values: { Email: 'a@x.fr' } },
      { id: 2, values: { Email: '' } },
    ],
    lookupColId: 'Email',
  };
  const list = impactSubjects({ people, publicAccess: 'none', groupRole: 'editors' });
  assert.deepEqual(
    list.map(s => s.id),
    ['owner', 'editors', 'viewers', 'outsider', 'group:RH', 'person:1', 'person:2'],
  );
  assert.deepEqual(list.find(s => s.id === 'group:RH').coveredBy, ['editors']);
  assert.equal(list.find(s => s.id === 'person:2').label, '#2', 'une personne sans adresse garde un nom lisible');
  assert.equal(list.find(s => s.id === 'person:1').group, 'person');
  const publicList = impactSubjects({ people: null, publicAccess: 'viewers' });
  assert.deepEqual(
    publicList.map(s => s.id),
    ['owner', 'editors', 'viewers', 'anon'],
  );
  assert.equal(publicList.find(s => s.id === 'anon').public, true);
  assert.deepEqual(
    impactSubjects({ people, publicAccess: 'none', groupRole: 'viewers' }).find(s => s.id === 'group:RH').persona.role,
    'viewers',
  );
});
