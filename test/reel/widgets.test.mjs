// Les widgets personnalisés, de bout en bout dans un vrai Grist : une sonde (test/reel/sonde/) est placée dans une page du document, ouverte par de vraies personnes
// dans un navigateur, et note ce que Grist lui remet. Le faux Grist dit « il reçoit les lignes et colonnes que cette personne lit, pas une de plus ; avec l'accès complet
// il lit aussi les autres tables qu'elle lit » : on compare cette phrase à ce que la sonde reçoit. La sonde n'est pas le widget : ces essais ne chargent jamais du code
// lu dans un document ailleurs que dans le Grist de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, freshStore, newRun, readProbe, root, skip, validateAndSettle } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { serve } from './serveur.mjs';
import { createStore } from '../../js/app/state/store.js';
import { widgetNotes } from '../../js/ui/widget/widget-frame.js';

const run = newRun();
const idCondition = id => ({ condition: `$id == ${id}`, conditionText: `la ligne n° ${id}` });

test(
  'widget personnalisé : ce que Grist lui remet est ce que la simulation annonce, selon son accès et la personne',
  { skip, timeout: 300000 },
  async t => {
    const owner = await lab.person(`o-wi-${run}@example.com`);
    const ed = await lab.person(`e-wi-${run}@example.com`);
    const doc = await lab.newDoc(owner, `widgets-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Projets',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Salaire', type: 'Numeric' },
          { id: 'Statut', type: 'Text' },
        ],
      ],
      ['AddTable', 'Autre', [{ id: 'Note', type: 'Text' }]],
      ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], Salaire: [1, 2, 3], Statut: ['Ok', 'Secret', 'Ok'] }],
      ['AddRecord', 'Autre', null, { Note: 'n' }],
    ]);
    await lab.share(owner, doc, { [ed.email]: 'editors' });

    // Les éditeurs ne voient ni la colonne Salaire, ni la ligne 2 de Projets, ni la table Autre : posé par les icônes, validé.
    const port = await restPort(owner, doc);
    const store = createStore(port);
    await store.load();
    await store.loadAllRows();
    store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
    assert.equal(store.toggle({ effect: 'hide', scope: 'rows', tableId: 'Projets', rowId: 2, ...idCondition(2) }), 'added');
    assert.equal(store.toggle({ effect: 'hide', scope: 'table', tableId: 'Autre' }), 'added');
    await validateAndSettle(store, port);

    const fresh = await freshStore(port);
    const sim = fresh.simulate();
    const projets = sim.tables.get('Projets');
    assert.deepEqual(projets.hiddenColumns, ['Salaire']);
    assert.deepEqual(projets.removedRows, [2]);
    assert.equal(sim.tables.get('Autre').hidden, true);

    const server = await serve(root);
    const browser = await chromium.launch();
    const probeUrl = `${server.url}/test/reel/sonde/index.html`;
    // La sonde, ouverte par `who` dans une page à l'accès `access` : ce que Grist lui a remis.
    const probe = (who, viewRef) => readProbe(browser, server.url, doc, who, viewRef);

    try {
      const read = await lab.addWidgetPage(owner, doc, 'Projets', probeUrl, 'read table');
      const full = await lab.addWidgetPage(owner, doc, 'Projets', probeUrl, 'full');
      const view = projets;
      const table = fresh.state.schema.tables.get('Projets');
      const widgetFor = access => ({ fields: [], customView: { access } });
      const notes = (access, user) => widgetNotes({ widget: widgetFor(access), table, view, user, tables: ['Projets'] });
      const ids = rows => rows.map(r => r.id);

      // Lecture de la table : le propriétaire reçoit tout, l'éditeur ce que la simulation lui laisse ; aucune autre table.
      const ownerRead = await probe(owner, read.viewRef);
      assert.deepEqual(ownerRead.records.ids, [1, 2, 3]);
      assert.ok(ownerRead.records.fields.includes('Salaire'), 'le propriétaire reçoit Salaire');
      assert.equal(ownerRead.other.ok, false, '« lit cette table » : pas les autres tables');
      const edRead = await probe(ed, read.viewRef);
      const expectedIds = ids(fresh.rowsOf('Projets')).filter(id => !projets.removedRows.includes(id));
      assert.deepEqual(edRead.records.ids, expectedIds, "l'éditeur reçoit les lignes que la simulation lui laisse");
      assert.equal(edRead.records.fields.includes('Salaire'), false, 'la colonne cachée ne parvient pas au widget');
      for (const col of table.columns.map(c => c.colId).filter(c => !projets.hiddenColumns.includes(c)))
        assert.ok(edRead.records.fields.includes(col), `${col} parvient au widget`);
      assert.match(notes('read table', { Access: 'editors' })[0].text, /ne lui parviennent pas : Salaire/);

      // Accès complet : le propriétaire lit aussi Autre ; l'éditeur non, car Autre lui est cachée (le widget agit avec les droits de la personne).
      const ownerFull = await probe(owner, full.viewRef);
      assert.deepEqual(ownerFull.other, { ok: true, rows: 1 }, '« accès complet » : le propriétaire lit les autres tables');
      const edFull = await probe(ed, full.viewRef);
      assert.equal(edFull.other.ok, false, "accès complet, mais Autre est cachée à l'éditeur : le widget ne la lit pas non plus");
      assert.deepEqual(edFull.records.ids, expectedIds);
      t.diagnostic(
        `reçu — propriétaire (lit la table) : ${JSON.stringify(ownerRead)} ; éditeur (lit la table) : ${JSON.stringify(edRead)} ; propriétaire (complet) : ${JSON.stringify(ownerFull.other)} ; éditeur (complet) : ${JSON.stringify(edFull.other)}`,
      );
      assert.match(notes('full', { Access: 'editors' })[1].text, /Accès complet.*avec les droits de la personne/);
    } finally {
      await browser.close();
      server.close();
    }
  },
);
