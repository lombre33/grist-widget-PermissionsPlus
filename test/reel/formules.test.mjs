// Les colonnes calculées dans un vrai Grist : ce qu'une formule laisse lire à qui ne lit pas sa source (mesuré dans Grist 1.7.23), et la relecture qui le dit. Pour chaque cas, une vraie personne
// lit la valeur que les règles lui ferment (la fuite est réelle), la relecture nomme la colonne, et le correctif du widget ferme vraiment l'accès.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { validate } from '../../js/app/actions/apply.js';
import { loadedStore, newRun, people, wait } from './aides.mjs';

const skip = !lab.enabled();
const run = newRun();

// Le document : des salaires (que les règles fermeront), des projets qui les lisent de toutes les façons, et deux colonnes qui ne lisent rien d'interdit.
async function seed(tag) {
  const { owner, editor, viewer } = await people(tag, ['owner', 'editor', 'viewer']);
  const doc = await lab.newDoc(owner, `formules-${tag}`);
  const A = actions => lab.apply(owner, doc, actions);
  await A([
    [
      'AddTable',
      'Salaires',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Montant', type: 'Numeric' },
        { id: 'Service', type: 'Text' },
        { id: 'Prive', type: 'Bool' },
      ],
    ],
    [
      'BulkAddRecord',
      'Salaires',
      [null, null, null],
      { Nom: ['alice', 'bob', 'carl'], Montant: [1000, 2000, 3000], Service: ['RH', 'RH', 'IT'], Prive: [false, true, false] },
    ],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Budget', type: 'Numeric' },
        { id: 'Interne', type: 'Text' },
        { id: 'Confidentiel', type: 'Bool' },
        { id: 'Salaire', type: 'Ref:Salaires' },
      ],
    ],
    [
      'BulkAddRecord',
      'Projets',
      [null, null],
      { Nom: ['alice', 'bob'], Budget: [10, 20], Interne: ['i-a', 'i-b'], Confidentiel: [false, true], Salaire: [1, 2] },
    ],
  ]);
  const rows = async table => (await lab.metaTable(owner, doc, table)).map(r => r.id);
  const refOf = async (tableId, colId) => {
    const tables = await lab.metaTable(owner, doc, '_grist_Tables');
    const cols = await lab.metaTable(owner, doc, '_grist_Tables_column');
    const table = tables.find(t => t.tableId === tableId);
    return { table: table.id, col: (cols.find(c => c.parentId === table.id && c.colId === colId) || {}).id };
  };
  void rows;
  // La référence « Salaire » montre le nom du salarié (comme le fait le menu « Colonne affichée » de Grist).
  await A([
    ['UpdateRecord', '_grist_Tables_column', (await refOf('Projets', 'Salaire')).col, { visibleCol: (await refOf('Salaires', 'Nom')).col }],
    ['SetDisplayFormula', 'Projets', null, (await refOf('Projets', 'Salaire')).col, '$Salaire.Nom'],
  ]);
  const formula = (id, type, text) => ['AddColumn', 'Projets', id, { type, isFormula: true, formula: text }];
  await A([
    formula('LookupOne', 'Numeric', 'Salaires.lookupOne(Nom=$Nom).Montant'),
    formula('LookupRecs', 'Numeric', 'sum(r.Montant for r in Salaires.lookupRecords(Nom=$Nom))'),
    formula('ViaRef', 'Numeric', '$Salaire.Montant'),
    formula('CountAll', 'Int', 'len(Salaires.all)'),
    formula('Lk', 'Numeric', 'Salaires.lookupOne(Nom=$Nom).Montant'),
    formula('Derive', 'Numeric', '$Lk + 1'),
    formula('Derive2', 'Numeric', '$Derive + 1'),
    formula('SameHidden', 'Text', '$Interne.upper()'),
    formula('AggRows', 'Numeric', 'sum(Projets.all.Budget)'),
    formula('Double', 'Numeric', '$Budget * 2'), // ne lit rien d'interdit
    formula('Voisin', 'Numeric', 'Projets.lookupOne(Nom=$Nom).Budget'), // lit sa propre table, ouverte
    [
      'AddColumn',
      'Projets',
      'Trig',
      { type: 'Numeric', isFormula: false, formula: 'Salaires.lookupOne(Nom=$Nom).Montant', recalcWhen: 0, recalcDeps: null },
    ],
  ]);
  const salaires = (await refOf('Salaires', 'Service')).table;
  const summary = await A([['CreateViewSection', salaires, 0, 'record', [(await refOf('Salaires', 'Service')).col], null]]);
  assert.equal(summary.status, 200, summary.text);
  await lab.share(owner, doc, { [editor.email]: 'editors', [viewer.email]: 'viewers' });
  return { owner, editor, viewer, doc };
}

const OWNER_RW = table => [table, '*', 'user.Access == OWNER', '+R'];
const CLOSE_SALAIRES = [OWNER_RW('Salaires'), ['Salaires', '*', '', '-R']];

async function lintOf(owner, doc) {
  const store = createStore(await restPort(owner, doc));
  await store.load();
  return { store, points: store.lint() };
}
const loadedLint = async (owner, doc) => {
  const { store } = await loadedStore(owner, doc);
  return { store, points: store.lint() };
};
const leaks = (points, code = 'formula-leak') => points.filter(p => p.code === code);
const columnsOf = (points, tableId, code = 'formula-leak') =>
  leaks(points, code)
    .filter(p => p.tableId === tableId)
    .flatMap(p => p.context.hides[0].text.match(/« ([^»]+) »/g).map(x => x.replace(/[«»\s]/g, '')))
    .sort();
const readAs = async (who, doc, table = 'Projets') => {
  const r = await lab.records(who, doc, table);
  return r.status === 200 ? r.json.records : r.status;
};
const first = records => records.find(r => r.fields.Nom === 'alice').fields;

test(
  'table fermée : les formules, les dérivées, les déclencheurs et les références montrent ce que les éditeurs ne lisent pas ; le correctif ferme',
  { skip, timeout: 240000 },
  async () => {
    const { owner, editor, viewer, doc } = await seed(`tf-${run}`);
    await lab.addRecords(owner, doc, 'Projets', [{ fields: { Nom: 'carl', Budget: 30, Interne: 'i-c', Confidentiel: false, Salaire: 3 } }]);
    await lab.setRules(owner, doc, CLOSE_SALAIRES, null);
    assert.equal(await readAs(editor, doc, 'Salaires'), 403, 'la table des salaires est fermée aux éditeurs');

    const seen = first(await readAs(editor, doc));
    assert.equal(seen.LookupOne, 1000, 'une formule lit la table fermée : la valeur est lue');
    assert.equal(seen.LookupRecs, 1000);
    assert.equal(seen.ViaRef, 1000, 'une référence vers la table fermée : la valeur est lue');
    assert.equal(seen.CountAll, 3, 'même le nombre de lignes de la table fermée');
    assert.equal(seen.Derive, 1001, 'une colonne qui lit une colonne de formule montre la même chose');
    assert.equal(seen.Derive2, 1002, 'et celle qui lit celle-là aussi');
    const carl = (await readAs(editor, doc)).find(r => r.fields.Nom === 'carl').fields;
    assert.equal(carl.Trig, 3000, 'un déclencheur (colonne de donnée calculée à la création) aussi');
    const sum = await readAs(editor, doc, 'Salaires_summary_Service');
    assert.ok(Array.isArray(sum) && sum.length === 2, 'la table de synthèse ne reprend pas les règles de sa table source : elle se lit');
    assert.equal((await lab.records(owner, doc, 'Projets')).status, 200);

    const { store, points } = await lintOf(owner, doc);
    assert.deepEqual(
      columnsOf(points, 'Projets'),
      ['CountAll', 'Derive', 'Derive2', 'Lk', 'LookupOne', 'LookupRecs', 'Trig', 'ViaRef'],
      'la relecture nomme chaque colonne qui lit la table fermée (et les dérivées), et aucune autre',
    );
    const formulaPoint = leaks(points).find(p => p.tableId === 'Projets');
    assert.equal(formulaPoint.level, 'danger');
    assert.match(formulaPoint.head, /^Les éditeurs et les lecteurs lisent, dans « Projets »/);
    assert.deepEqual(formulaPoint.who, ['les éditeurs', 'les lecteurs']);
    assert.deepEqual(columnsOf(points, 'Projets', 'ref-display'), ['Salaire'], 'la référence montre le nom des salariés');
    assert.equal(leaks(points, 'ref-display')[0].level, 'warn');
    assert.ok(columnsOf(points, 'Salaires_summary_Service').length >= 3, 'la table de synthèse est nommée');
    assert.ok(
      leaks(points).every(p => p.fix),
      'chaque point propose de cacher',
    );

    for (const point of [...leaks(points), ...leaks(points, 'ref-display')]) store.fixPoint(point);
    const done = await validate(store, await restPort(owner, doc), { backup: false });
    assert.equal(done.ok, true, done.error);
    await wait(2500);
    const after = first(await readAs(editor, doc));
    for (const col of ['LookupOne', 'LookupRecs', 'ViaRef', 'CountAll', 'Lk', 'Derive', 'Derive2', 'Salaire'])
      assert.ok(!(col in after), `${col} n'est plus lisible par un éditeur`);
    assert.ok(!('LookupOne' in first(await readAs(viewer, doc))), 'ni par un lecteur');
    assert.equal(first(await readAs(editor, doc)).Double, 20, 'la colonne qui ne lit rien de fermé reste lisible');
    assert.equal(await readAs(editor, doc, 'Salaires_summary_Service'), 403, 'la synthèse est cachée en entier');
    assert.equal(first(await readAs(owner, doc)).LookupOne, 1000, 'les propriétaires lisent tout');
    assert.deepEqual(
      leaks((await lintOf(owner, doc)).points).concat(leaks((await lintOf(owner, doc)).points, 'ref-display')),
      [],
      'plus rien à signaler',
    );
  },
);

test(
  'colonne cachée : une formule qui la lit dans sa propre table la montre, et celle qui lit cette formule aussi',
  { skip, timeout: 180000 },
  async () => {
    const { owner, editor, doc } = await seed(`cc-${run}`);
    await lab.setRules(
      owner,
      doc,
      [
        ['Projets', 'Interne', 'user.Access == OWNER', '+R'],
        ['Projets', 'Interne', '', '-R'],
        ['Projets', 'Lk', 'user.Access == OWNER', '+R'],
        ['Projets', 'Lk', '', '-R'],
      ],
      null,
    );
    const seen = first(await readAs(editor, doc));
    assert.ok(!('Interne' in seen) && !('Lk' in seen), 'les deux colonnes sont cachées aux éditeurs');
    assert.equal(seen.SameHidden, 'I-A', 'la formule lit la colonne cachée : la valeur est lue');
    assert.equal(seen.Derive, 1001, 'même cachée, Lk se lit encore dans celle qui la lit');
    assert.equal(seen.Derive2, 1002);
    const { store, points } = await lintOf(owner, doc);
    assert.deepEqual(
      columnsOf(points, 'Projets'),
      ['Derive', 'Derive2', 'SameHidden'],
      'les trois colonnes, pas les autres (Salaires est ouverte)',
    );
    assert.equal(leaks(points)[0].level, 'danger');
    for (const point of leaks(points)) store.fixPoint(point);
    const done = await validate(store, await restPort(owner, doc), { backup: false });
    assert.equal(done.ok, true, done.error);
    await wait(2500);
    const after = first(await readAs(editor, doc));
    for (const col of ['SameHidden', 'Derive', 'Derive2']) assert.ok(!(col in after), `${col} cachée`);
    assert.deepEqual(leaks((await lintOf(owner, doc)).points), [], 'plus rien à signaler');
  },
);

test(
  'lignes cachées : un agrégat et une référence vers une ligne cachée la montrent (à vérifier, pas un danger)',
  { skip, timeout: 180000 },
  async () => {
    const { owner, editor, doc } = await seed(`lc-${run}`);
    await lab.setRules(
      owner,
      doc,
      [OWNER_RW('Projets'), ['Projets', '*', 'rec.Confidentiel', '-R'], OWNER_RW('Salaires'), ['Salaires', '*', 'rec.Prive', '-R']],
      null,
    );
    assert.deepEqual(
      (await readAs(editor, doc)).map(r => r.fields.Nom),
      ['alice'],
      'la ligne « bob » est cachée aux éditeurs',
    );
    assert.equal(first(await readAs(editor, doc)).AggRows, 30, "l'agrégat compte la ligne cachée (10 + 20)");
    assert.deepEqual(
      (await readAs(editor, doc, 'Salaires')).map(r => r.fields.Nom),
      ['alice', 'carl'],
      'la ligne « bob » des salaires est cachée aussi',
    );
    const { points } = await lintOf(owner, doc);
    const found = columnsOf(points, 'Projets');
    assert.ok(found.includes('AggRows'), "l'agrégat de lignes cachées est nommé");
    assert.ok(found.includes('LookupOne') && found.includes('CountAll'), 'les lectures de la table aux lignes cachées aussi');
    assert.ok(found.includes('Voisin'), 'chercher dans sa propre table peut tomber sur une ligne cachée : à vérifier');
    assert.ok(!found.includes('Double') && !found.includes('SameHidden'), 'pas celles qui ne lisent que la ligne même');
    assert.ok(
      leaks(points).every(p => p.level === 'warn'),
      'des lignes cachées seulement : à vérifier, pas un danger',
    );
  },
);

test('rien de fermé : rien à signaler, et les propriétaires ne sont jamais concernés', { skip, timeout: 120000 }, async () => {
  const { owner, doc } = await seed(`rf-${run}`);
  const { points } = await lintOf(owner, doc);
  assert.deepEqual([...leaks(points), ...leaks(points, 'ref-display')], [], 'aucune règle : les formules ne montrent rien de fermé');
  await lab.setRules(owner, doc, CLOSE_SALAIRES, null);
  assert.ok(leaks((await lintOf(owner, doc)).points).length > 0, 'avec la règle : des points');
  const asOwner = createStore(await restPort(owner, doc));
  await asOwner.load();
  asOwner.set({ persona: { kind: 'owner', role: 'owners' } });
  assert.deepEqual([...asOwner.simulate().leaks.keys()], [], 'un propriétaire regardé : aucune colonne concernée');
});

test(
  'un groupe qui lit la source : ses éditeurs lisent la table, la relecture ne les nomme pas et ne propose pas de correctif',
  { skip, timeout: 180000 },
  async () => {
    const { owner, editor, doc } = await seed(`gr-${run}`);
    const { rh } = await people(`gr-${run}`, ['rh']);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList' },
        ],
      ],
      ['AddRecord', 'Personnes', null, { Email: rh.email, Groupes: ['L', 'RH'] }],
    ]);
    await lab.share(owner, doc, { [rh.email]: 'editors' });
    await lab.setRules(owner, doc, [
      ['Personnes', '*', 'user.Access != OWNER', '-CRUD'],
      OWNER_RW('Salaires'),
      ['Salaires', '*', '"RH" in user.Personne.Groupes', '+R'],
      ['Salaires', '*', '', '-R'],
    ]);
    assert.equal((await readAs(rh, doc, 'Salaires')).length, 3, 'le groupe « RH » lit la table des salaires');
    assert.equal(await readAs(editor, doc, 'Salaires'), 403, "l'autre éditeur non");
    assert.equal(
      first(await readAs(editor, doc)).LookupOne,
      1000,
      'et lit pourtant la valeur par la formule : la fuite est réelle pour lui seul',
    );
    const { points } = await loadedLint(owner, doc);
    const formulas = leaks(points).find(p => p.tableId === 'Projets');
    assert.ok(formulas, 'la relecture signale la fuite');
    assert.ok(!/RH/.test(formulas.who.join(' ')), 'sans nommer le groupe qui lit la source');
    assert.ok(formulas.who.includes('les éditeurs absents de la table « Personnes »'), 'les éditeurs hors table, nommés');
    assert.match(formulas.head, /^Certains éditeurs et certains lecteurs lisent/, 'la phrase dit « certains » : une partie seulement');
    assert.equal(
      formulas.fix,
      undefined,
      'un groupe seul ne se vise pas par un rôle : pas de correctif, les règles du panneau le disent mieux',
    );
  },
);

test(
  'cases cachées : une formule qui lit une colonne cachée sur certaines lignes la montre sur ces lignes (à vérifier)',
  { skip, timeout: 180000 },
  async () => {
    const { owner, editor, doc } = await seed(`ca-${run}`);
    await lab.setRules(owner, doc, [['Projets', 'Interne', 'user.Access != OWNER and rec.Confidentiel', '-R']], null);
    const seen = await readAs(editor, doc);
    const bob = seen.find(r => r.fields.Nom === 'bob').fields;
    assert.deepEqual(bob.Interne, ['C'], 'la case « Interne » de la ligne confidentielle est censurée pour un éditeur (Grist rend « C »)');
    assert.equal(bob.SameHidden, 'I-B', 'la formule la montre quand même');
    assert.equal(first(seen).Interne, 'i-a', 'les autres lignes se lisent');
    const { points } = await loadedLint(owner, doc);
    const found = leaks(points).find(p => p.tableId === 'Projets');
    assert.ok(found && found.context.hides[0].text.includes('SameHidden'), 'la relecture nomme la colonne');
    assert.equal(found.level, 'warn', 'sur certaines lignes seulement : à vérifier');
    assert.ok(
      found.context.hides[0].groups.some(g => /colonne|cachée/.test(g.note)),
      'et dit ce qui est caché',
    );
  },
);
