// Une page à plusieurs widgets, dans un vrai Grist puis dans le faux : Grist range les widgets en rangées et en colonnes (`_grist_Views.layoutSpec`), et réduit ceux qu'on lui demande de réduire
// en étiquettes dans la barre du haut de la page. Le faux Grist du widget doit montrer les mêmes widgets, dans le même ordre de lecture et les mêmes rangées, les réduits en étiquettes.
// Mesuré : sans disposition écrite, Grist range deux widgets par ligne (le dernier seul s'ils sont en nombre impair) ; « Collapse widget » écrit `collapsed: [{ leaf }]` dans l'ordre des réductions
// et retire le widget de la disposition ; les étiquettes se lisent dans `.test-layoutTray-layout`.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const TITLES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

async function seed(owner, doc) {
  await lab.apply(owner, doc, [
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
    ['AddTable', 'Taches', [{ id: 'Titre', type: 'Text' }]],
    ['BulkAddRecord', 'Projets', [null], { Nom: ['a'] }],
    ['BulkAddRecord', 'Taches', [null], { Titre: ['t'] }],
  ]);
  const tr = (await owner.get(`/api/docs/${doc}/tables/_grist_Tables/data`)).json;
  const ref = t => tr.id[tr.tableId.indexOf(t)];
  const first = (await lab.apply(owner, doc, [['CreateViewSection', ref('Projets'), 0, 'record', null, null]])).json.retValues[0];
  const sections = [first.sectionRef];
  for (const [t, kind] of [
    ['Taches', 'record'],
    ['Projets', 'detail'],
    ['Taches', 'chart'],
    ['Projets', 'record'],
  ])
    sections.push(
      (await lab.apply(owner, doc, [['CreateViewSection', ref(t), first.viewRef, kind, null, null]])).json.retValues[0].sectionRef,
    );
  await lab.apply(owner, doc, [
    ['UpdateRecord', '_grist_Views', first.viewRef, { name: 'Suivi' }],
    ...sections.map((id, i) => ['UpdateRecord', '_grist_Views_section', id, { title: TITLES[i] }]),
  ]);
  return { viewRef: first.viewRef, sections };
}

// Ce que Grist dessine : les titres des widgets dépliés dans l'ordre de lecture, leurs rangées (combien de titres par ligne) et les étiquettes réduites.
const readGrist = page =>
  page.evaluate(() => {
    const leaves = [...document.querySelectorAll('.layout_leaf')]
      .filter(el => el.querySelector('.viewsection_title')?.closest('.layout_leaf') === el)
      .map(el => ({
        title: el.querySelector('.viewsection_title').innerText.trim().toLowerCase(),
        top: Math.round(el.getBoundingClientRect().top / 8),
        left: el.getBoundingClientRect().left,
      }))
      .sort((a, b) => a.top - b.top || a.left - b.left);
    const rows = [];
    for (const leaf of leaves)
      (rows.length && rows[rows.length - 1].top === leaf.top
        ? rows[rows.length - 1].titles
        : rows[rows.push({ top: leaf.top, titles: [] }) - 1].titles
      ).push(leaf.title);
    const tray = document.querySelector('.test-layoutTray-layout');
    return { rows: rows.map(r => r.titles), tray: tray ? [...tray.children].map(e => e.innerText.trim().toLowerCase()) : [] };
  });

// Ce que le faux Grist dessine, de la même façon (le widget est dans un cadre).
const readFake = frame =>
  frame.locator('body').evaluate(() => {
    const leaves = [...document.querySelectorAll('.pl-root section.wg')].map(el => {
      const box = el.getBoundingClientRect();
      return { title: el.querySelector('.wt').innerText.trim().toLowerCase(), top: Math.round(box.top / 8), left: box.left };
    });
    leaves.sort((a, b) => a.top - b.top || a.left - b.left);
    const rows = [];
    for (const leaf of leaves)
      (rows.length && rows[rows.length - 1].top === leaf.top
        ? rows[rows.length - 1].titles
        : rows[rows.push({ top: leaf.top, titles: [] }) - 1].titles
      ).push(leaf.title);
    return {
      rows: rows.map(r => r.titles),
      tray: [...document.querySelectorAll('.pl-tray .pl-chip')].map(e => e.innerText.trim().toLowerCase()),
    };
  });

test(
  'une page à plusieurs widgets : dans le faux Grist, les mêmes rangées que dans Grist, et les widgets réduits en étiquettes',
  { skip, timeout: 240000 },
  async () => {
    const { owner } = await people(`pf-${run}`, ['owner']);
    const doc = await lab.newDoc(owner, `page-fidele-${run}`);
    const { viewRef } = await seed(owner, doc);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const grist = await (await contextAs(browser, owner, { width: 1500, height: 1000 })).newPage();
      const openGrist = async () => {
        await grist.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
        await grist.locator('.viewsection_title').first().waitFor();
        await dismissPrompts(grist);
        await grist.waitForTimeout(500);
      };
      const fake = async () => {
        const { page, $ } = await openWidget(browser, { server, doc, who: owner, table: 'Projets' });
        await $(`.gp[data-page="${viewRef}"]`).click();
        await $('.pl-root').waitFor();
        const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
        const seen = await readFake(frame);
        await page.context().close();
        return seen;
      };

      // 1. Sans disposition écrite : deux par ligne, le dernier seul.
      assert.equal((await lab.metaTable(owner, doc, '_grist_Views')).find(v => v.id === viewRef).layoutSpec, '', 'rien d’écrit au départ');
      await openGrist();
      const first = await readGrist(grist);
      assert.deepEqual(first.rows, [['alpha', 'bravo'], ['charlie', 'delta'], ['echo']], 'Grist range deux widgets par ligne');
      assert.deepEqual(first.tray, []);
      assert.deepEqual(await fake(), first, 'le faux Grist range pareil, sans étiquette');

      // 2. On réduit deux widgets dans Grist (comme le ferait une personne) : le texte de disposition change, le faux Grist le suit.
      for (const title of ['delta', 'bravo']) {
        const leaf = grist
          .locator('.layout_leaf')
          .filter({ has: grist.locator('.viewsection_title', { hasText: new RegExp(`^${title}$`, 'i') }) })
          .first();
        await leaf.hover();
        await leaf.locator('.test-section-menu-viewLayout').click();
        await grist.getByText('Collapse widget').first().click();
        await grist.waitForTimeout(1500);
      }
      const spec = JSON.parse((await lab.metaTable(owner, doc, '_grist_Views')).find(v => v.id === viewRef).layoutSpec);
      assert.equal(spec.collapsed.length, 2, 'Grist écrit les deux widgets réduits dans `collapsed`');
      await openGrist();
      const reduced = await readGrist(grist);
      assert.deepEqual(
        reduced.tray.map(t => t.replace(/ .*/, '')),
        ['delta', 'bravo'],
        'les étiquettes de Grist : dans l’ordre des réductions',
      );
      assert.deepEqual(reduced.rows.flat().sort(), ['alpha', 'charlie', 'echo']);
      const faked = await fake();
      assert.deepEqual(faked.rows, reduced.rows, 'les widgets dépliés sont rangés comme Grist les range');
      assert.deepEqual(
        faked.tray,
        reduced.tray.map(t => t),
        'les étiquettes : mêmes widgets, même ordre',
      );
    } finally {
      await browser.close();
      server.close?.();
    }
  },
);
