// Les pages que Grist retire à un éditeur, mesurées dans un vrai Grist (1.7.22) : une page dont une table est fermée disparaît, et toute sa branche avec elle (sous-pages comprises, même ouvertes) ;
// les pages voisines et celles d'après restent. La simulation montre exactement les mêmes pages (même ordre, mêmes retraits), et le volet dit ce qui manque et pourquoi.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { readModel } from '../../js/acl/model.js';
import { Ruler, viewOfTable } from '../../js/acl/ruler.js';
import { buildSchema } from '../../js/grist/schema.js';
import { hiddenPages, pageRows } from '../../js/ui/nav.js';

const run = newRun();
// [nom, retrait, table]
const PAGES = [
  ['Racine', 0, 'Ouverte'],
  ['ParentFerme', 0, 'Fermee'],
  ['EnfantOuvert', 1, 'Ouverte'],
  ['PetitEnfant', 2, 'Ouverte'],
  ['FrereFerme', 1, 'Fermee'],
  ['EnfantApresFerme', 2, 'Ouverte'],
  ['Autre', 0, 'Ouverte'],
];

test(
  'une page cachée emporte sa branche : même volet que Grist pour un éditeur, et le widget dit les pages cachées',
  { skip: skip || !chromium, timeout: 240000 },
  async () => {
    const { owner, editor } = await people(`pc-${run}`, ['owner', 'editor']);
    const doc = await lab.newDoc(owner, `pages-cachees-${run}`);
    await lab.apply(owner, doc, [
      ['AddTable', 'Ouverte', [{ id: 'Nom', type: 'Text' }]],
      ['AddTable', 'Fermee', [{ id: 'Nom', type: 'Text' }]],
      ['BulkAddRecord', 'Ouverte', [null], { Nom: ['a'] }],
      ['BulkAddRecord', 'Fermee', [null], { Nom: ['x'] }],
    ]);
    await lab.share(owner, doc, { [editor.email]: 'editors' });
    const made = [];
    for (const [name, indentation, table] of PAGES) {
      const { viewRef } = await lab.addPage(owner, doc, table, 'record');
      await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', viewRef, { name }]]);
      made.push({ viewRef, indentation });
    }
    const pages = await lab.metaTable(owner, doc, '_grist_Pages');
    await lab.apply(
      owner,
      doc,
      made.map(({ viewRef, indentation }, i) => {
        const row = pages.find(p => p.viewRef === viewRef);
        const fields = { indentation, pagePos: 100 + i };
        return row ? ['UpdateRecord', '_grist_Pages', row.id, fields] : ['AddRecord', '_grist_Pages', null, { viewRef, ...fields }];
      }),
    );
    await lab.clearRules(owner, doc);
    await lab.apply(owner, doc, [
      ['AddRecord', '_grist_ACLResources', -1, { tableId: 'Fermee', colIds: '*' }],
      ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: 'user.Access != OWNER', permissionsText: '-R', rulePos: 1 }],
    ]);
    const server = await serve(root);
    const { viewRef: widgetPage } = await lab.addWidgetPage(owner, doc, 'Ouverte', `${server.url}/index.html`);
    const own = (await lab.metaTable(owner, doc, '_grist_Pages')).filter(p => p.viewRef === widgetPage);
    if (own.length > 1)
      await lab.apply(
        owner,
        doc,
        own.slice(1).map(p => ['RemoveRecord', '_grist_Pages', p.id]),
      );

    const browser = await chromium.launch();
    try {
      // Le volet de Grist, vu par l'éditeur : les pages (nom et retrait).
      const ctx = await contextAs(browser, editor, { width: 1280, height: 900 });
      const gristPage = await ctx.newPage();
      await gristPage.goto(`${process.env.GRIST_URL}/o/docs/doc/${doc}`);
      await gristPage.locator('[class*="docpage-label"]').first().waitFor({ timeout: 40000 });
      await dismissPrompts(gristPage);
      await gristPage.waitForTimeout(800);
      const real = await gristPage.evaluate(() =>
        [...document.querySelectorAll('.test-treeview-itemHeaderWrapper')]
          .filter(w => w.getBoundingClientRect().height > 0)
          .map(w => [
            w.querySelector('.test-docpage-label').textContent,
            Math.round(w.querySelector('.test-treeview-offset').getBoundingClientRect().width / 10),
          ]),
      );
      await ctx.close();
      const names = real.map(r => r[0]);
      assert.ok(names.includes('Racine') && names.includes('Autre'), `l'éditeur voit les pages ouvertes : ${names}`);
      for (const gone of ['ParentFerme', 'EnfantOuvert', 'PetitEnfant', 'FrereFerme', 'EnfantApresFerme'])
        assert.ok(!names.includes(gone), `${gone} n'est pas dans le volet de l'éditeur : ${names}`);

      // La simulation, sur les mêmes règles.
      const meta = {};
      for (const [key, table] of Object.entries({
        tables: '_grist_Tables',
        columns: '_grist_Tables_column',
        views: '_grist_Views',
        sections: '_grist_Views_section',
        fields: '_grist_Views_section_field',
        pages: '_grist_Pages',
      }))
        meta[key] = await lab.metaTable(owner, doc, table);
      const schema = buildSchema(meta);
      const model = readModel(await lab.metaTable(owner, doc, '_grist_ACLResources'), await lab.metaTable(owner, doc, '_grist_ACLRules'));
      const ruler = new Ruler(model);
      const user = { Access: 'editors', Email: editor.email, IsLoggedIn: true };
      const sim = { tables: new Map([...schema.tables.keys()].map(t => [t, { hidden: viewOfTable(ruler, t, [], [], user).hidden }])) };
      const store = { state: { schema, collapsed: new Set() } };
      const simulated = pageRows(store, sim).map(r => [r.page.name, r.depth]);
      const expected = real.filter(([name]) => schema.pages.some(p => p.name === name));
      assert.deepEqual(simulated, expected, "la simulation montre les mêmes pages que Grist à l'éditeur, aux mêmes retraits");
      assert.deepEqual(
        hiddenPages(store, sim).map(h => [h.page.name, h.why]),
        [
          ['Fermee', 'table'],
          ['ParentFerme', 'table'],
          ['EnfantOuvert', 'branch'],
          ['PetitEnfant', 'branch'],
          ['FrereFerme', 'table'],
          ['EnfantApresFerme', 'branch'],
        ],
        'la page de la table fermée, la page qui la montre et toute sa branche',
      );

      // Le widget, en éditeur : les pages absentes sont dites, avec leur raison.
      const ownerCtx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const page = await ownerCtx.newPage();
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${widgetPage}`);
      const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame.locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await $('.gnav li.pg').first().waitFor();
      // Au départ le widget regarde le rôle Éditeur : les pages cachées sont déjà dites. Le propriétaire, lui, voit tout.
      await $('.gnav li.hid[data-hidden-page]').first().waitFor();
      await $('button.pc', { hasText: 'Propriétaire' }).first().click();
      await $('.gnav li.pg .gp[data-page] .nm', { hasText: 'FrereFerme' }).waitFor();
      assert.equal(await $('.gnav li.hid[data-hidden-page]').count(), 0, 'le propriétaire voit tout : aucune page cachée');
      await $('button.pc', { hasText: 'Éditeur' }).first().click();
      await $('.gnav li.hid[data-hidden-page]').first().waitFor();
      const shown = await $('.gnav li.pg .gp[data-page] .nm').allTextContents();
      assert.deepEqual(
        shown.filter(n => PAGES.some(p => p[0] === n)),
        names.filter(n => PAGES.some(p => p[0] === n)),
        "le volet du widget montre les mêmes pages que Grist à l'éditeur",
      );
      const said = await $('.gnav li.hid[data-hidden-page]').evaluateAll(els =>
        els.map(e => [e.querySelector('s').textContent, e.querySelector('.soft').textContent, e.title]),
      );
      assert.deepEqual(
        said.map(s => [s[0], s[1]]),
        [
          ['Fermee', 'table cachée'],
          ['ParentFerme', 'table cachée'],
          ['EnfantOuvert', 'sous une page cachée'],
          ['PetitEnfant', 'sous une page cachée'],
          ['FrereFerme', 'table cachée'],
          ['EnfantApresFerme', 'sous une page cachée'],
        ],
      );
      assert.match(said[1][2], /« Fermee »/, "l'infobulle nomme la table cachée");
      assert.match(said[2][2], /« ParentFerme »/, "l'infobulle nomme la page dont elle dépend");
      await ownerCtx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
