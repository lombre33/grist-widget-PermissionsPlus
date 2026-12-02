// Les références dites par leur valeur, dans un vrai Grist et dans le widget : des règles écrites à la main sur une colonne Référence (`rec.structure == 2`) se lisent
// « Structure est égal à « Direction… » » dans la pastille, le panneau des règles, la liste des changements et la fenêtre de validation, jamais « == 2 ».
// Les fiches de la table désignée se lisent toutes seules (sans cocher « Données »). Sans navigateur ni Grist : test/references-libelles.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { serve } from './serveur.mjs';
import { createStore } from '../../js/app/store.js';
import { changeList } from '../../js/app/changes.js';

const run = newRun();
const DSI = "Direction des systèmes d'information";
const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };
const noBareId = (text, where) =>
  assert.doesNotMatch(
    text.replace(DSI, '').replace(/« RH »/g, ''),
    /(?:^|[^\w])[12](?:[^\w]|$)/,
    `${where} : un numéro de fiche dans « ${text} »`,
  );

async function seed(owner, editor) {
  const doc = await lab.newDoc(owner, `ref-lib-${run}`);
  await lab.apply(owner, doc, [
    ['AddTable', 'Structures', [{ id: 'Nom', type: 'Text' }]],
    ['BulkAddRecord', 'Structures', [null, null], { Nom: ['RH', DSI] }],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'structure', type: 'Ref:Structures' },
        { id: 'tags', type: 'RefList:Structures' },
      ],
    ],
    ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], structure: [1, 2, 0], tags: [['L', 1], ['L', 1, 2], null] }],
  ]);
  // Les références montrent le nom de la fiche (la colonne « à afficher »).
  const tablesMeta = await lab.metaTable(owner, doc, '_grist_Tables');
  const columnsMeta = await lab.metaTable(owner, doc, '_grist_Tables_column');
  const structures = tablesMeta.find(t => t.tableId === 'Structures').id;
  const nom = columnsMeta.find(c => c.parentId === structures && c.colId === 'Nom').id;
  const projets = tablesMeta.find(t => t.tableId === 'Projets').id;
  const refs = columnsMeta.filter(c => c.parentId === projets && ['structure', 'tags'].includes(c.colId));
  await lab.apply(
    owner,
    doc,
    refs.map(c => ['UpdateRecord', '_grist_Tables_column', c.id, { visibleCol: nom }]),
  );
  await lab.share(owner, doc, { [editor.email]: 'editors' });
  // Deux règles écrites à la main : les éditeurs ne voient pas la structure 2, et ne modifient pas les projets étiquetés RH.
  await lab.apply(owner, doc, [
    ['AddRecord', '_grist_ACLResources', -1, { tableId: 'Projets', colIds: '*' }],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -1, aclFormula: 'user.Access == EDITOR and rec.structure == 2', permissionsText: '-R', rulePos: 1 },
    ],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -1, aclFormula: 'user.Access == EDITOR and 1 in rec.tags', permissionsText: '-U', rulePos: 2 },
    ],
  ]);
  return doc;
}

test(
  'références dans un vrai Grist : phrases, pastilles, changements et validation disent la valeur',
  { skip, timeout: 240000 },
  async () => {
    const { owner, ed } = await people(`rl-${run}`, ['owner', 'ed']);
    const doc = await seed(owner, ed);
    const port = await restPort(owner, doc);
    const store = createStore(port);
    await store.load();
    store.set({ persona: EDITORS });

    // Avant de lire les fiches, on dit « la fiche n° N » plutôt que de deviner ; le widget demande les tables désignées tout seul.
    assert.deepEqual(store.refTables(), ['Structures']);
    assert.ok(
      store.rulesView().rows.some(r => /la fiche n° 2/.test(r.sentence)),
      'sans les fiches, le numéro est dit comme tel',
    );
    await store.wantRows(store.refTables());

    const view = store.rulesView();
    const sentences = view.rows.filter(r => r.tableId === 'Projets').map(r => r.sentence);
    assert.ok(
      sentences.some(s => s.includes(`structure est égal à « ${DSI} »`)),
      sentences.join(' | '),
    );
    assert.ok(
      sentences.some(s => s.includes('tags contient « RH »')),
      sentences.join(' | '),
    );
    sentences.forEach(s => noBareId(s, 'phrase du panneau'));

    const items = store.applied().get('Projets').items;
    assert.equal(items.length, 2);
    const { itemText } = await import('../../js/acl/rules-view.js');
    items.map(itemText).forEach(t => {
      noBareId(t, 'pastille');
      assert.doesNotMatch(t, /\$|==/, 'pastille sans formule');
    });
    assert.ok(items.map(itemText).some(t => t.includes(`« ${DSI} »`)));

    // Retirer la règle du document : la liste des changements (fenêtre de validation, compteur) dit aussi la valeur.
    const hidden = items.find(i => i.effect === 'hide');
    store.restoreItem(hidden);
    const changes = changeList(store);
    assert.equal(changes.length, 1);
    assert.ok(changes[0].text.includes(`« ${DSI} »`), changes[0].text);
    noBareId(changes[0].text, 'liste des changements');
  },
);

test(
  'références dans le widget : la pastille et le panneau disent la valeur, sans cocher « Données »',
  { skip, timeout: 240000 },
  async () => {
    const { owner, ed } = await people(`rw-${run}`, ['owner', 'ed']);
    const doc = await seed(owner, ed);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const page = await ctx.newPage();
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame.locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await $('button.pc', { hasText: 'Éditeur' }).first().click();

      const chips = $('.hbar .hc');
      await chips.first().waitFor();
      // Les fiches de « Structures » se lisent toutes seules : la pastille finit par dire la valeur.
      await $(`.hbar .hc:has-text("${DSI}")`).waitFor({ timeout: 20000 });
      const texts = await chips.allInnerTexts();
      texts.forEach(t => {
        noBareId(t.replace(/\d+ lignes?/, ''), 'pastille');
        assert.doesNotMatch(t, /==|\$/);
      });
      assert.ok(
        texts.some(t => t.includes('« RH »')),
        texts.join(' | '),
      );

      // Le panneau des règles : une phrase par règle, avec la valeur.
      await $('#pp-open-rules').click();
      await $('#pp-rules').waitFor();
      const said = await $('#pp-rules .sent').allInnerTexts();
      assert.ok(
        said.some(s => s.includes(`« ${DSI} »`)),
        said.join(' | '),
      );
      said.forEach(s => noBareId(s, 'panneau'));

      // Retirer la règle et ouvrir « Valider » : le volet « Avant de valider » dit ce qui disparaît avec la valeur.
      await $(`.hbar .hc:has-text("${DSI}")`).click();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await $('#pp-impact-changes summary').click();
      const body = await $('#pp-impact-changes pre').innerText();
      assert.ok(body.includes(`« ${DSI} »`), body);
      body
        .split('\n')
        .filter(line => line.startsWith('•'))
        .forEach(line => noBareId(line, 'volet avant validation'));
      assert.ok(
        body.split('\n').some(line => line.startsWith('•')),
        'au moins un changement dit en phrase',
      );
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
