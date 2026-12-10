// Les tables que seule la page « Données source » (Raw data) montre, mesurées dans un vrai Grist : une table dont on a retiré la page sans supprimer les données, ou dont les seules pages
// sont cachées à un éditeur, reste dans « Raw data » pour le propriétaire, l'éditeur et le lecteur (avec les mêmes droits que par une page), et manque au volet de gauche. Le volet du widget
// les range dans une zone « Tables sans page », sous l'arbre des pages et au-dessus des pages et des tables cachées, d'après la même simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, openWidgetPage, people, root, simulatePages, skip } from './aides.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';
import { serve } from './serveur.mjs';
import { rawOnlyTables } from '../../js/app/pages/pages-tree.js';

const run = newRun();
// [nom, retrait, table] : la page « EnfantMixte » est sous « ParentFerme » (table fermée aux non-propriétaires) : pour un éditeur, toute la branche disparaît.
const PAGES = [
  ['Ouverte', 0, 'Ouverte'],
  ['ParentFerme', 0, 'Fermee'],
  ['EnfantMixte', 1, 'Mixte'],
];
// Les tables qu'aucune page ne montre : deux d'entre elles se rangent dans l'ordre de Grist (par identifiant, sans tenir compte de la casse : B10, B9, B_2).
const SANS_PAGE = ['Orpheline', 'Cachee', 'Abeille', 'B9', 'B10', 'B_2'];

async function seed(owner, editor, viewer) {
  const doc = await lab.newDoc(owner, `sans-page-${run}`);
  const tables = ['Ouverte', 'Fermee', 'Mixte', ...SANS_PAGE];
  await lab.apply(
    owner,
    doc,
    tables.map(id => ['AddTable', id, [{ id: 'Nom', type: 'Text' }]]),
  );
  await lab.apply(owner, doc, [['BulkAddRecord', 'Orpheline', [null], { Nom: ['o'] }]]);
  // Grist crée une page par table : on les retire toutes (les données restent), puis on pose les pages voulues.
  const views = (await lab.metaTable(owner, doc, '_grist_Views')).filter(v => tables.includes(v.name));
  await lab.apply(owner, doc, [['BulkRemoveRecord', '_grist_Views', views.map(v => v.id)]]);
  const made = [];
  for (const [name, indentation, table] of PAGES) {
    const { viewRef } = await lab.addPage(owner, doc, table, 'record');
    await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', viewRef, { name }]]);
    made.push({ viewRef, indentation });
  }
  const rows = await lab.metaTable(owner, doc, '_grist_Pages');
  await lab.apply(
    owner,
    doc,
    made.map(({ viewRef, indentation }, i) => {
      const row = rows.find(p => p.viewRef === viewRef);
      const fields = { indentation, pagePos: 100 + i };
      return row ? ['UpdateRecord', '_grist_Pages', row.id, fields] : ['AddRecord', '_grist_Pages', null, { viewRef, ...fields }];
    }),
  );
  await lab.share(owner, doc, { [editor.email]: 'editors', [viewer.email]: 'viewers' });
  await lab.setRules(
    owner,
    doc,
    [
      ['Fermee', '*', 'user.Access != OWNER', '-R'],
      ['Cachee', '*', 'user.Access != OWNER', '-R'],
    ],
    null,
  );
  return doc;
}

// Ce que le vrai Grist montre à `who` : les pages du volet de gauche, puis les tables de la page « Raw data ».
async function readGrist(browser, who, doc) {
  const ctx = await contextAs(browser, who, { width: 1280, height: 900 });
  try {
    const page = await ctx.newPage();
    await page.goto(`${process.env.GRIST_URL}/o/docs/doc/${doc}`);
    await page.locator('.test-tools-raw').waitFor({ timeout: 40000 });
    await dismissPrompts(page);
    await page.waitForTimeout(800);
    const pages = await page.evaluate(() =>
      [...document.querySelectorAll('.test-treeview-itemHeaderWrapper')]
        .filter(w => w.getBoundingClientRect().height > 0)
        .map(w => w.querySelector('.test-docpage-label').textContent),
    );
    await page.locator('.test-tools-raw').click();
    await page.locator('.test-raw-data-table-title').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    const raw = await page.evaluate(() => [...document.querySelectorAll('.test-raw-data-table-title')].map(e => e.textContent));
    return { pages, raw };
  } finally {
    await ctx.close();
  }
}

// Ce que le widget annonce pour `access` : les tables sans page, d'après la simulation sur le document.
async function simulated(owner, doc, who, access) {
  const { schema, sim } = await simulatePages(owner, doc, who, access);
  return rawOnlyTables({ state: { schema, collapsed: new Set() } }, sim).map(o => [o.table.tableId, o.pages.map(p => p.name)]);
}

test(
  'tables sans page : Grist les liste dans « Raw data » (propriétaire, éditeur, lecteur), avec les mêmes droits que par une page ; le widget dit les mêmes',
  { skip: skip || !chromium, timeout: 300000 },
  async () => {
    const { owner, editor, viewer } = await people(`sp-${run}`, ['owner', 'editor', 'viewer']);
    const doc = await seed(owner, editor, viewer);
    const browser = await chromium.launch();
    try {
      const { schema } = await simulatePages(owner, doc, editor);
      const tablesOfPages = names => new Set(names.flatMap(n => schema.pages.find(p => p.name === n)?.widgets.map(w => w.tableId) ?? []));
      // Les tables de « Raw data » qu'aucune page du volet ne montre : ce que Grist laisse seulement à « Données source ».
      const realRawOnly = ({ pages, raw }) => raw.filter(id => !tablesOfPages(pages).has(id));
      const real = {
        owner: await readGrist(browser, owner, doc),
        editor: await readGrist(browser, editor, doc),
        viewer: await readGrist(browser, viewer, doc),
      };

      // Le propriétaire voit toutes les pages et toutes les tables ; l'éditeur et le lecteur perdent la table fermée et, avec elle, la page et toute sa branche.
      assert.ok(
        real.owner.pages.includes('EnfantMixte') && real.owner.pages.includes('ParentFerme'),
        `le propriétaire voit toutes les pages : ${real.owner.pages}`,
      );
      assert.ok(
        !real.editor.pages.includes('EnfantMixte') && !real.editor.pages.includes('ParentFerme'),
        `pour l'éditeur, la branche est retirée : ${real.editor.pages}`,
      );
      assert.deepEqual(real.viewer.pages, real.editor.pages, "le lecteur a le même volet que l'éditeur");
      assert.ok(
        real.editor.raw.includes('Mixte') && real.editor.raw.includes('Orpheline'),
        `« Raw data » de l'éditeur liste Mixte et Orpheline : ${real.editor.raw}`,
      );
      assert.ok(
        !real.editor.raw.includes('Cachee') && !real.editor.raw.includes('Fermee'),
        "« Raw data » ne liste pas les tables fermées à l'éditeur",
      );
      assert.deepEqual(real.viewer.raw, real.editor.raw, "le lecteur lit les mêmes tables que l'éditeur dans « Raw data »");
      assert.ok(real.owner.raw.includes('Cachee') && real.owner.raw.includes('Fermee'), '« Raw data » du propriétaire les liste toutes');

      // La simulation du widget dit la même chose, dans le même ordre.
      const sim = {
        owner: await simulated(owner, doc, owner, 'owners'),
        editor: await simulated(owner, doc, editor, 'editors'),
        viewer: await simulated(owner, doc, viewer, 'viewers'),
      };
      for (const who of ['owner', 'editor', 'viewer'])
        assert.deepEqual(
          sim[who].map(r => r[0]),
          realRawOnly(real[who]),
          `${who} : le widget range dans « Tables sans page » ce que Grist laisse seulement à « Raw data », dans le même ordre`,
        );
      assert.deepEqual(
        sim.editor,
        [
          ['Abeille', []],
          ['B10', []],
          ['B9', []],
          ['B_2', []],
          ['Mixte', ['EnfantMixte']],
          ['Orpheline', []],
        ],
        "l'éditeur : quatre tables sans page, Mixte dont la seule page est cachée (le widget dit laquelle), et Orpheline",
      );
      assert.deepEqual(
        sim.owner.map(r => r[0]),
        ['Abeille', 'B10', 'B9', 'B_2', 'Cachee', 'Orpheline'],
        "le propriétaire : Mixte est sur la page « EnfantMixte » qu'il voit ; la table fermée aux autres, sans page, est chez lui",
      );

      // Les droits sont ceux de la table, pas ceux d'une page : lue par l'API comme par « Raw data », la table sans page suit les règles.
      const read = (who, table) => lab.records(who, doc, table);
      assert.equal((await read(editor, 'Orpheline')).status, 200, "l'éditeur lit une table sans page");
      assert.equal((await read(viewer, 'Orpheline')).status, 200, 'le lecteur aussi');
      assert.equal((await read(editor, 'Mixte')).status, 200, 'et une table dont la seule page lui est cachée');
      assert.equal((await read(editor, 'Cachee')).status, 403, 'une table fermée sans page lui reste fermée');
      assert.equal(
        (await lab.patchRecords(editor, doc, 'Orpheline', [{ id: 1, fields: { Nom: 'e' } }])).status,
        200,
        "l'éditeur la modifie",
      );
      assert.equal(
        (await lab.patchRecords(viewer, doc, 'Orpheline', [{ id: 1, fields: { Nom: 'v' } }])).status,
        403,
        'le lecteur ne la modifie pas',
      );
      await lab.setRules(
        owner,
        doc,
        [
          ['Fermee', '*', 'user.Access != OWNER', '-R'],
          ['Cachee', '*', 'user.Access != OWNER', '-R'],
          ['Orpheline', '*', 'user.Access != OWNER', '-U'],
        ],
        null,
      );
      assert.equal(
        (await lab.patchRecords(editor, doc, 'Orpheline', [{ id: 1, fields: { Nom: 'e2' } }])).status,
        403,
        'une règle « pas de modification » sur la table sans page tient : pas besoin de page pour la poser',
      );
      await lab.setRules(
        owner,
        doc,
        [
          ['Fermee', '*', 'user.Access != OWNER', '-R'],
          ['Cachee', '*', 'user.Access != OWNER', '-R'],
        ],
        null,
      );
    } finally {
      await browser.close();
    }
  },
);

test(
  'tables sans page : la zone du volet de gauche du widget, sous les pages et avant les éléments cachés, avec la poignée des droits de chaque table',
  { skip: skip || !chromium, timeout: 300000 },
  async () => {
    const { owner, editor, viewer } = await people(`spw-${run}`, ['owner', 'editor', 'viewer']);
    const doc = await seed(owner, editor, viewer);
    const server = await serve(root);
    const { viewRef } = await lab.addWidgetPage(owner, doc, 'Ouverte', `${server.url}/index.html`);
    const own = (await lab.metaTable(owner, doc, '_grist_Pages')).filter(p => p.viewRef === viewRef);
    if (own.length > 1)
      await lab.apply(
        owner,
        doc,
        own.slice(1).map(p => ['RemoveRecord', '_grist_Pages', p.id]),
      );
    const browser = await chromium.launch();
    try {
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const { page, $, shot, errors } = await openWidgetPage(ctx, { server, doc, viewRef });
      const zone = () => $('.gnav li[data-raw-only]').evaluateAll(els => els.map(e => e.dataset.rawOnly));

      // Au départ, le widget regarde le rôle Éditeur : les tables sans page sont déjà dites, dans l'ordre de Grist, sous les pages et avant les éléments cachés.
      await $('.gnav li[data-raw-only]').first().waitFor();
      assert.deepEqual(await zone(), ['Abeille', 'B10', 'B9', 'B_2', 'Mixte', 'Orpheline']);
      assert.deepEqual(
        await $('.gnav h2.gh').evaluateAll(els => els.map(e => e.querySelector('.ghname').textContent)),
        ['Tables sans page', 'Pages cachées', 'Tables cachées'],
        'la zone est sous les pages et au-dessus des pages et des tables cachées',
      );
      assert.equal(await $('.gnav h2.gh', { hasText: 'Tables sans page' }).locator('.cnt').innerText(), '6', 'le compte de la zone');
      const titles = Object.fromEntries(
        await $('.gnav li[data-raw-only] .gp').evaluateAll(els => els.map(e => [e.dataset.rawTable, e.title])),
      );
      assert.match(titles.Orpheline, /aucune page ne la montre/, "l'infobulle dit pourquoi : aucune page");
      assert.match(titles.Mixte, /« EnfantMixte »/, "l'infobulle nomme la page cachée qui montre la table");
      assert.match(titles.Mixte, /seulement dans « Données source »/);
      assert.equal(
        await $('.gnav li[data-raw-only]')
          .first()
          .evaluate(e => e.getBoundingClientRect().height),
        30,
        'une ligne de 30 px, comme une page',
      );
      assert.equal(
        await $('.gnav li[data-raw-only] .gp[data-page]').count(),
        0,
        "ces lignes ne sont pas des pages (le volet de Grist ne les a pas) : aucune ne porte le numéro d'une page",
      );
      // Les tables cachées à l'éditeur ne sont pas dans la zone : elles restent dans « Tables cachées ».
      assert.deepEqual((await $('.gnav li.hid:not([data-hidden-page]) s').allTextContents()).sort(), ['Cachee', 'Fermee']);
      assert.ok(!(await zone()).includes('Cachee') && !(await zone()).includes('Fermee'));
      await shot('tables-sans-page-editeur');

      // Le propriétaire voit « Mixte » sur sa page, et la table fermée aux autres est chez lui sans page.
      await $('button.pc', { hasText: 'Propriétaire' }).first().click();
      await $('.gnav li[data-raw-only="Cachee"]').waitFor();
      assert.deepEqual(await zone(), ['Abeille', 'B10', 'B9', 'B_2', 'Cachee', 'Orpheline']);
      await $('button.pc', { hasText: 'Éditeur' }).first().click();
      await $('.gnav li[data-raw-only="Mixte"]').waitFor();

      // Une table sans page s'ouvre au centre, comme une table de « Données source » dans Grist : sa ligne est la ligne choisie.
      await $('.gnav .gp[data-raw-table="Orpheline"]').click();
      await $('.stage .pagetitle', { hasText: 'Orpheline' }).waitFor(); // la section « Orpheline » existe aussi dans « Données source » : on attend le titre de la table
      assert.equal(await $('.stage .pagetitle').innerText(), 'Orpheline');
      assert.equal(await $('.gnav .gp[data-raw-table="Orpheline"]').getAttribute('aria-current'), 'true');
      assert.equal(
        await $('.gnav .gp[data-page="raw"]').count(),
        0,
        'le volet du widget ne montre pas « Données source » (Antoine, 03/12)',
      );
      assert.equal(await $('.gnav li[data-raw-only="Orpheline"] .prow.is-current').count(), 1);
      // Au clavier : Entrée sur le nom d'une autre table y mène.
      await $('.gnav .gp[data-raw-table="Abeille"]').focus();
      await page.keyboard.press('Enter');
      await $('.stage .pagetitle', { hasText: 'Abeille' }).waitFor();
      assert.equal(await $('.stage .pagetitle').innerText(), 'Abeille');

      // La poignée des droits : le survol ouvre la barre d'icônes de la table ; « Pas de modification » est un brouillon que la ligne dit aussitôt.
      const handle = $('.gnav li[data-raw-only="Orpheline"] .tchip');
      assert.equal(await handle.count(), 1, 'une poignée par ligne');
      assert.match(await handle.getAttribute('aria-label'), /Orpheline : régler ses droits/);
      assert.equal(await handle.innerText(), '', "la poignée n'écrit pas le nom une seconde fois");
      await handle.hover();
      await $('#pp-float .fb[data-effect="noupdate"]').waitFor();
      await shot('tables-sans-page-barre');
      await $('#pp-float .fb[data-effect="noupdate"]').click();
      await $('.gnav li[data-raw-only="Orpheline"] .mk[title="Pas de modification"]').waitFor();
      await $('.gnav li[data-raw-only="Abeille"]').hover();
      assert.equal(await $('.gnav li[data-raw-only="Abeille"] .mk').count(), 0, "une autre table n'est pas touchée");
      // Un clic droit sur la ligne ouvre la même barre, à la souris.
      await $('.gnav .gp[data-raw-table="B9"]').click({ button: 'right' });
      await $('#pp-float .fb[data-effect="noupdate"]').waitFor();
      await page.keyboard.press('Escape');

      // Lisible : texte, contraste et cibles de l'écran avec la zone (la mesure des autres écrans est dans accessibilite.test.mjs).
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
      const found = await $('body').evaluate(MEASURE);
      assert.deepEqual(
        Object.entries(found).flatMap(([kind, list]) => list.map(item => `${kind} : ${item}`)),
        [],
        "la zone passe la mesure d'accessibilité",
      );
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
