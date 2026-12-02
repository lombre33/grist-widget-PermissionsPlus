// Les tables système (`_grist_…`) lues par un widget à accès complet, dans un vrai Grist, selon la personne : ce que Grist rend vraiment, que l'aperçu doit reproduire
// (Permissions+ lui-même les lit pour trouver les tables, les pages et les règles). La sonde (test/reel/sonde/) demande chaque table par `?other=`.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, readProbe, root, skip, validateAndSettle } from './aides.mjs';
import { serve } from './serveur.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { systemTable } from '../../js/ui/widget-data.js';

const run = newRun();
const META = [
  '_grist_Tables',
  '_grist_Tables_column',
  '_grist_Views',
  '_grist_Views_section',
  '_grist_Views_section_field',
  '_grist_Pages',
  '_grist_ACLResources',
  '_grist_ACLRules',
  '_grist_Shares',
  '_grist_DocInfo',
];

test('tables système lues par un widget à accès complet : propriétaire, éditeur, lecteur', { skip, timeout: 400000 }, async t => {
  const owner = await lab.person(`o-me-${run}@example.com`);
  const ed = await lab.person(`e-me-${run}@example.com`);
  const vw = await lab.person(`v-me-${run}@example.com`);
  const doc = await lab.newDoc(owner, `meta-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
      ],
    ],
    ['AddTable', 'Autre', [{ id: 'Note', type: 'Text' }]],
    ['AddRecord', 'Projets', null, { Nom: 'a', Salaire: 1 }],
  ]);
  await lab.share(owner, doc, { [ed.email]: 'editors', [vw.email]: 'viewers' });
  // Le document a des règles : Salaire caché aux éditeurs, la table Autre cachée à tous sauf aux propriétaires (posé par les icônes, validé comme le fait le widget).
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
  assert.equal(store.toggle({ effect: 'hide', scope: 'table', tableId: 'Autre' }), 'added');
  await validateAndSettle(store, port);
  const server = await serve(root);
  const browser = await chromium.launch();
  const probeUrl = `${server.url}/test/reel/sonde/index.html`;
  const probe = async (who, viewRef) => (await readProbe(browser, server.url, doc, who, viewRef)).other;
  try {
    // Une page à la sonde par table système (elles s'ajoutent aux pages du document : les poser toutes avant de lire, pour comparer les mêmes lignes).
    const wanted = META.filter(m => m !== '_grist_DocInfo');
    const pages = {};
    for (const meta of wanted) pages[meta] = await lab.addWidgetPage(owner, doc, 'Projets', `${probeUrl}?other=${meta}`, 'full');
    await new Promise(r => setTimeout(r, 1500));
    // Ce que le faux Grist rendrait à chaque personne, d'après les règles posées (lues dans le document tel qu'il est maintenant).
    const fresh = createStore(port);
    await fresh.load();
    await fresh.loadAllRows();
    const personas = {
      owner: { kind: 'owner', role: 'owners' },
      editors: { kind: 'role', value: 'editors', role: 'editors' },
      viewers: { kind: 'role', value: 'viewers', role: 'viewers' },
    };
    const faux = (who, meta) => {
      fresh.set({ persona: personas[who] });
      const sim = fresh.simulate();
      return systemTable(meta, { meta: fresh.state.meta, sim, user: sim.user });
    };
    const seen = {};
    for (const meta of wanted) {
      seen[meta] = {
        owner: await probe(owner, pages[meta].viewRef),
        editors: await probe(ed, pages[meta].viewRef),
        viewers: await probe(vw, pages[meta].viewRef),
      };
      for (const who of Object.keys(personas)) {
        assert.equal(seen[meta][who].ok, true, `${meta} : Grist la rend à ${who}`);
        assert.equal(faux(who, meta).id.length, seen[meta][who].rows, `${meta} : l'aperçu rend à ${who} autant de lignes que Grist`);
      }
    }
    assert.ok(seen._grist_Tables.editors.rows > 0 && seen._grist_Tables_column.viewers.rows > 0, 'la structure est lue par tous');
    assert.ok(seen._grist_ACLRules.owner.rows > 0, 'le propriétaire lit les règles');
    assert.equal(seen._grist_ACLRules.editors.rows, 0, 'les éditeurs, limités en lecture par les règles, les reçoivent vides');
    assert.equal(seen._grist_ACLResources.editors.rows, 0);
    t.diagnostic(
      `lignes lues (propriétaire, éditeurs, lecteurs) : ${Object.entries(seen)
        .map(([k, v]) => `${k} ${v.owner.rows}/${v.editors.rows}/${v.viewers.rows}`)
        .join(' ; ')}`,
    );
    assert.throws(() => faux('owner', '_grist_DocInfo'), /non servie/, 'les autres tables système ne sont pas servies, et le disent');
  } finally {
    await browser.close();
    server.close();
  }
});
