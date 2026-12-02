// Les pages des tables que le widget crée, dans un vrai Grist : Grist crée à chaque table ajoutée une page à la racine de la liste des pages ; le widget la range en sous-page indentée
// de la page où il tourne (par la table des personnes, des groupes, ou celle des sauvegardes). Mesuré : `AddTable` rend le numéro de la vue de la page ; `pagePos` accepte une valeur
// à virgule ; Grist montre alors la page en retrait sous la page du widget.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { createStore } from '../../js/app/store.js';
import { saveItem } from '../../js/app/apply.js';
import { createPeopleActions } from '../../js/app/people-setup.js';
import { withTidyPages } from '../../js/app/page-tidy.js';

const run = newRun();

// Les pages du document, dans l'ordre de l'arbre : [{ name, indentation }].
async function tree(owner, doc) {
  const pages = (await lab.metaTable(owner, doc, '_grist_Pages')).sort((a, b) => a.pagePos - b.pagePos);
  const views = new Map((await lab.metaTable(owner, doc, '_grist_Views')).map(v => [v.id, v.name]));
  return pages.map(p => ({ name: views.get(p.viewRef), indentation: p.indentation, viewRef: p.viewRef }));
}

// Un document avec une table « Projets » et une page du widget (adresse `url`) ; la page du widget n'est pas la dernière pour que l'ordre se vérifie aussi.
async function seed(owner, tag, url) {
  const doc = await lab.newDoc(owner, `pages-${tag}`);
  await lab.apply(owner, doc, [['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]]]);
  const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', url);
  await lab.apply(owner, doc, [['AddTable', 'Budgets', [{ id: 'Nom', type: 'Text' }]]]); // une page de plus, créée après celle du widget
  return { doc, viewRef };
}

test(
  'une table créée par un lot du widget : sa page se range sous la page du widget, les autres pages gardent leur place',
  { skip: !lab.enabled(), timeout: 120000 },
  async () => {
    const { owner } = await people(`pr-${run}`, ['owner']);
    const url = 'http://127.0.0.1:9/widget/index.html';
    const { doc, viewRef } = await seed(owner, `rest-${run}`, url);
    const before = await tree(owner, doc);
    assert.deepEqual(
      before.map(p => p.indentation),
      [0, 0, 0, 0, 0],
      'au départ, toutes les pages sont à la racine',
    );
    const port = withTidyPages({
      ...(await restPort(owner, doc)),
      ownSpot: async () => ({ url: `${url}?access=full&readonly=false`, tableId: 'Projets' }),
    });
    const result = await port.apply(createPeopleActions({ mode: 'reflist', names: ['RH', 'IT'] }));
    assert.ok(
      result.retValues.some(v => v && v.views),
      'Grist rend le numéro de la vue de chaque table créée',
    );
    const after = await tree(owner, doc);
    const names = after.map(p => `${'  '.repeat(p.indentation)}${p.name}`);
    const at = after.findLastIndex(p => p.viewRef === viewRef);
    assert.deepEqual(
      names.slice(at + 1, at + 3),
      ['  Groupes', '  Personnes'],
      `les deux pages viennent juste après celle du widget, indentées : ${names.join(' | ')}`,
    );
    assert.equal(after[at].indentation, 0, 'la page du widget ne bouge pas');
    assert.equal(after[at + 3].name, 'Budgets', 'la page créée avant reste à sa place, après les sous-pages');
    assert.equal(after[at + 3].indentation, 0);
    // Une seconde table, plus tard : elle prend sa place à la suite des sous-pages.
    await port.apply([['AddTable', 'Archives', [{ id: 'Nom', type: 'Text' }]]]);
    const again = (await tree(owner, doc)).map(p => `${'  '.repeat(p.indentation)}${p.name}`);
    assert.deepEqual(
      again.slice(at + 1, at + 4),
      ['  Groupes', '  Personnes', '  Archives'],
      `à la suite des sous-pages : ${again.join(' | ')}`,
    );
  },
);

test(
  'la table des sauvegardes aussi : créée avec le modèle, sa page est une sous-page de celle du widget',
  { skip: !lab.enabled(), timeout: 120000 },
  async () => {
    const { owner } = await people(`ps-${run}`, ['owner']);
    const url = 'http://127.0.0.1:9/widget/';
    const { doc, viewRef } = await seed(owner, `saves-${run}`, url);
    const port = withTidyPages({ ...(await restPort(owner, doc)), ownSpot: async () => ({ url, tableId: 'Projets' }) });
    const store = createStore(port);
    await store.load();
    await saveItem(store, port, { type: 'modele', name: 'essai', content: { choices: [] } });
    const after = await tree(owner, doc);
    const at = after.findLastIndex(p => p.viewRef === viewRef);
    assert.deepEqual([after[at + 1].name, after[at + 1].indentation], ['PermissionsPlus', 1]);
    assert.equal((await lab.records(owner, doc, 'PermissionsPlus')).json.records.length, 1, 'et le modèle y est bien enregistré');
  },
);

test(
  'le widget ouvert dans Grist, « Créer la table « Personnes » et la relier » : la page des personnes est indentée sous la page du widget',
  { skip, timeout: 180000 },
  async () => {
    const { owner } = await people(`pw-${run}`, ['owner']);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { doc, viewRef } = await seed(owner, `ui-${run}`, `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const $ = (sel, opts) => page.frameLocator(`iframe[src^="${server.url}"]`).first().locator(sel, opts);
      const shot = async name => {
        if (process.env.PP_SHOTS_DIR) {
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}.png` });
        }
      };
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await $('#pp-users').click();
      await $('input[data-source="create"]').check(); // le document a des tables : le widget propose d'abord d'en relier une
      await $('#pp-new-mode').selectOption('reflist');
      await $('#pp-new-groups').fill('RH, IT');
      await $('button', { hasText: 'Créer la table « Personnes » et la relier' }).click();
      await $('#pp-dialog-modal button', { hasText: 'Créer' }).click();
      await $('.status.good', { hasText: 'Tables créées' }).waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      const after = await tree(owner, doc);
      const at = after.findLastIndex(p => p.viewRef === viewRef);
      assert.deepEqual(
        after.slice(at + 1, at + 3).map(p => [p.name, p.indentation]),
        [
          ['Groupes', 1],
          ['Personnes', 1],
        ],
        "le widget a rangé les pages qu'il vient de créer",
      );
      // Grist les montre en retrait sous la page du widget.
      await page.reload();
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      const x = async text =>
        (
          await page
            .locator('.test-treeview-itemHeader', { hasText: text })
            .first()
            .locator('.test-docpage-label, [class*="label"]')
            .first()
            .boundingBox()
        ).x;
      assert.ok(
        (await x('Personnes')) > (await x('New page')) + 5,
        'dans la liste des pages de Grist, « Personnes » est en retrait de la page du widget',
      );
      await shot('pages-rangees');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
