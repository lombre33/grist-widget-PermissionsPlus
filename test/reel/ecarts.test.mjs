// Deux écarts du simulateur, mesurés dans un vrai Grist (1.7.22) puis corrigés :
// 1. une page à deux vues, dont une sur une table fermée à la lecture, disparaît du volet de gauche (la simulation exigeait que toutes les tables le soient) ;
// 2. un lecteur n'écrit jamais, même si une règle le lui permet (la simulation lui laissait l'écriture que la règle donnait).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people } from './aides.mjs';
import { readModel } from '../../js/acl/model.js';
import { Ruler, viewOfTable } from '../../js/acl/ruler.js';
import { RowView } from '../../js/acl/formula-eval.js';
import { buildSchema } from '../../js/grist/schema.js';
import { pageRows } from '../../js/ui/nav.js';

const run = newRun();
const rule = async (owner, doc, tableId, formula, perm) => {
  await lab.clearRules(owner, doc);
  const r = await lab.apply(owner, doc, [
    ['AddRecord', '_grist_ACLResources', -1, { tableId, colIds: '*' }],
    ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: formula, permissionsText: perm, rulePos: 1 }],
  ]);
  assert.equal(r.status, 200, r.text);
};

test("un lecteur n'écrit jamais : Grist répond 403 et la simulation aussi", { skip: !lab.enabled(), timeout: 120000 }, async () => {
  const { owner, viewer } = await people(`ec-${run}`, ['owner', 'viewer']);
  const doc = await lab.newDoc(owner, `ecart-lecteur-${run}`);
  await lab.apply(owner, doc, [
    ['AddTable', 'Ouverte', [{ id: 'Nom', type: 'Text' }]],
    ['BulkAddRecord', 'Ouverte', [null, null], { Nom: ['a', 'b'] }],
  ]);
  await lab.share(owner, doc, { [viewer.email]: 'viewers' });
  for (const [formula, perm] of [
    ['user.Access == VIEWER', '+U'],
    ['', '+CUD'],
    ['user.Access == VIEWER', '+CRUD'],
    ['user.Access == VIEWER', '+CRUDS'],
  ]) {
    await rule(owner, doc, 'Ouverte', formula, perm);
    const patch = await lab.patchRecords(viewer, doc, 'Ouverte', [{ id: 1, fields: { Nom: 'modifié' } }]);
    const add = await lab.addRecords(viewer, doc, 'Ouverte', [{ fields: { Nom: 'nouveau' } }]);
    const del = await lab.deleteRows(viewer, doc, 'Ouverte', [2]);
    const column = await viewer.post(`/api/docs/${doc}/apply`, [['AddColumn', 'Ouverte', 'Neuve', { type: 'Text' }]]);
    const label = `${formula || 'sans condition'} → ${perm}`;
    assert.deepEqual([patch.status, add.status, del.status], [403, 403, 403], `Grist refuse l'écriture à un lecteur (${label})`);
    assert.notEqual(column.status, 200, `Grist refuse un changement de structure à un lecteur (${label})`);
    const model = readModel(await lab.metaTable(owner, doc, '_grist_ACLResources'), await lab.metaTable(owner, doc, '_grist_ACLRules'));
    const ruler = new Ruler(model);
    const user = { Access: 'viewers', Email: viewer.email, IsLoggedIn: true };
    const access = ruler.tableAccess('Ouverte', { user });
    assert.deepEqual([access.create, access.update, access.delete], ['deny', 'deny', 'deny'], `la simulation aussi (${label})`);
    assert.equal(ruler.schemaAccess({ user }), 'deny', `et la structure (${label})`);
    const view = viewOfTable(ruler, 'Ouverte', ['Nom'], [{ id: 1, view: new RowView({ Nom: 'a' }) }], user);
    assert.equal(view.rowAccess[1].update, 'deny', `et ligne par ligne (${label})`);
  }
  const names = (await lab.records(owner, doc, 'Ouverte')).json.records.map(r => r.fields.Nom);
  assert.deepEqual(names, ['a', 'b'], "rien n'a été écrit");
});

test(
  'une page dont une seule table est fermée disparaît du volet de gauche',
  { skip: !lab.enabled() || !chromium, timeout: 180000 },
  async () => {
    const { owner, editor } = await people(`ep-${run}`, ['owner', 'editor']);
    const doc = await lab.newDoc(owner, `ecart-page-${run}`);
    await lab.apply(owner, doc, [
      ['AddTable', 'Ouverte', [{ id: 'Nom', type: 'Text' }]],
      ['AddTable', 'Fermee', [{ id: 'Nom', type: 'Text' }]],
      ['BulkAddRecord', 'Ouverte', [null], { Nom: ['a'] }],
      ['BulkAddRecord', 'Fermee', [null], { Nom: ['x'] }],
    ]);
    await lab.share(owner, doc, { [editor.email]: 'editors' });
    const tabs = (await owner.get(`/api/docs/${doc}/tables/_grist_Tables/data`)).json;
    const ref = id => tabs.id[tabs.tableId.indexOf(id)];
    const made = await lab.apply(owner, doc, [['CreateViewSection', ref('Ouverte'), 0, 'record', null, null]]);
    const { viewRef } = made.json.retValues[0];
    await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', viewRef, { name: 'PageDouble' }]]);
    await lab.apply(owner, doc, [['CreateViewSection', ref('Fermee'), viewRef, 'record', null, null]]);
    await rule(owner, doc, 'Fermee', 'user.Access != OWNER', '-R');

    const browser = await chromium.launch();
    try {
      const leftPanel = async who => {
        const ctx = await contextAs(browser, who, { width: 1280, height: 800 });
        try {
          const page = await ctx.newPage();
          await page.goto(`${process.env.GRIST_URL}/o/docs/doc/${doc}`);
          await page.locator('[class*="docpage-label"]').first().waitFor({ timeout: 40000 });
          await dismissPrompts(page);
          return await page.evaluate(() => [...document.querySelectorAll('[class*="docpage-label"]')].map(e => e.textContent.trim()));
        } finally {
          await ctx.close();
        }
      };
      const real = await leftPanel(editor);
      const asOwner = await leftPanel(owner);
      assert.ok(asOwner.includes('PageDouble') && asOwner.includes('Fermee'), `le propriétaire voit tout : ${asOwner}`);
      assert.ok(
        !real.includes('PageDouble') && !real.includes('Fermee') && real.includes('Ouverte'),
        `l'éditeur ne voit ni la page à deux vues ni la page de la table fermée : ${real}`,
      );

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
      const simulated = pageRows({ state: { schema, collapsed: new Set() } }, sim).map(r => r.page.name);
      const expected = real.filter(n => schema.pages.some(p => p.name === n));
      assert.deepEqual(simulated, expected, "la simulation montre les mêmes pages que Grist à l'éditeur");
    } finally {
      await browser.close();
    }
  },
);
