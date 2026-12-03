// Le volet de gauche du faux Grist est celui de Grist : même arbre, mêmes tuiles, mêmes retraits, mêmes pages repliées, même géométrie et mêmes couleurs, mesurés dans un vrai Grist
// sur le même document (pages imbriquées, emoji, repliées par défaut). Ce que le widget ajoute (les tables de la page) tient à droite de la même ligne, sans rien déplacer.
// Mesuré aussi avec le panneau des règles ouvert à droite (le faux Grist est alors plus étroit) : toujours une page par ligne.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { contextAs, dismissPrompts, newRun, skip, startLab } from './aides.mjs';

const run = newRun();
// [nom, retrait, table, repliée par défaut]
const PAGES = [
  ['👋 Bienvenue', 0, 'Projets'],
  ['Interface Suivi Projets', 0, 'Projets'],
  ['🗃️ DATA SUPPORT', 0, 'Projets'],
  ['fournisseurs', 1, 'Projets'],
  ['📱 Programmes', 1, 'Projets', true],
  ['Actions Innovations', 2, 'Projets'],
  ['🌈 Annuaires', 1, 'Personnes'],
  ['Annuaire Personnes', 2, 'Personnes'],
  ['🏢 Annuaire Structure', 2, 'Projets', true],
  ['Établissements', 3, 'Projets'],
  ['Salles et lieux de réunion avec un nom très long pour la direction', 1, 'Projets'],
];

// Ce que le vrai Grist montre : une entrée par page visible (les pages sous une page repliée n'ont aucune hauteur).
const readReal = page =>
  page.evaluate(() => {
    const box = el => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, width: b.width, height: b.height };
    };
    const css = (el, props) => {
      const s = getComputedStyle(el);
      return Object.fromEntries(props.map(p => [p, s[p]]));
    };
    const rows = [...document.querySelectorAll('.test-treeview-itemHeaderWrapper')]
      .filter(w => w.getBoundingClientRect().height > 0)
      .map(w => {
        const tile = w.querySelector('.test-docpage-initial');
        const label = w.querySelector('.test-docpage-label');
        const arrow = w.querySelector('.test-treeview-itemArrow');
        const header = w.querySelector('.test-treeview-itemHeader');
        return {
          name: label.textContent,
          tile: tile.textContent,
          depth: Math.round(box(w.querySelector('.test-treeview-offset')).width / 10),
          arrow: getComputedStyle(arrow).visibility === 'visible',
          height: box(w).height,
          tileLeft: box(tile).left - box(w).left,
          labelLeft: box(label).left - box(tile).left,
          selected: header.classList.contains('selected'),
          tileStyle: css(tile, ['backgroundColor', 'color', 'boxShadow', 'fontSize', 'borderTopLeftRadius']),
          size: css(label, ['fontSize']).fontSize,
          headerStyle: css(header, ['backgroundColor', 'color']),
          emoji: /\p{Extended_Pictographic}/u.test(tile.textContent),
        };
      });
    return rows;
  });

// Ce que le widget montre : les mêmes mesures, page par page.
const readWidget = nav =>
  [...nav.querySelectorAll('li.pg')]
    .filter(li => li.querySelector('.gp[data-page]:not([data-page="raw"])'))
    .map(li => {
      const box = el => {
        const b = el.getBoundingClientRect();
        return { left: b.left, top: b.top, width: b.width, height: b.height };
      };
      const css = (el, props) => {
        const s = getComputedStyle(el);
        return Object.fromEntries(props.map(p => [p, s[p]]));
      };
      const row = li.querySelector('.prow');
      const tile = li.querySelector('.ptile');
      const label = li.querySelector('.gp .nm');
      const chip = li.querySelector('.pt .tchip');
      return {
        name: label.textContent,
        tile: tile.textContent,
        depth: Number(li.dataset.depth),
        arrow: Boolean(li.querySelector('.pchev:not(.ph)')),
        height: box(row).height,
        tileLeft: box(tile).left - box(row).left,
        labelLeft: box(label).left - box(tile).left,
        selected: row.classList.contains('is-current'),
        tileStyle: css(tile, ['backgroundColor', 'color', 'boxShadow', 'fontSize', 'borderTopLeftRadius']),
        size: css(label, ['fontSize']).fontSize,
        headerStyle: css(li.querySelector('.phead'), ['backgroundColor', 'color']),
        chip: chip ? { left: box(chip).left, right: box(chip).right, top: box(chip).top, height: box(chip).height } : null,
        rowBox: box(row),
        labelBox: box(label),
        truncated: label.scrollWidth > label.clientWidth,
      };
    });

async function openDocument(owner, doc, browser, server) {
  const made = [];
  for (const [name, indentation, table, collapsed] of PAGES) {
    const { viewRef } = await lab.addPage(owner, doc, table, 'record');
    await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', viewRef, { name }]]);
    made.push({ viewRef, indentation, collapsed });
  }
  const pages = await lab.metaTable(owner, doc, '_grist_Pages');
  await lab.apply(
    owner,
    doc,
    made.map(({ viewRef, indentation, collapsed }, i) => {
      const row = pages.find(p => p.viewRef === viewRef);
      const fields = { indentation, pagePos: 100 + i, ...(collapsed ? { options: JSON.stringify({ collapsed: true }) } : {}) };
      return row ? ['UpdateRecord', '_grist_Pages', row.id, fields] : ['AddRecord', '_grist_Pages', null, { viewRef, ...fields }];
    }),
  );
  const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
  // L'aide de test pose elle-même une ligne de page en plus de celle que Grist crée : un vrai document n'en a qu'une par page, on retire la seconde.
  const own = (await lab.metaTable(owner, doc, '_grist_Pages')).filter(p => p.viewRef === viewRef);
  if (own.length > 1)
    await lab.apply(
      owner,
      doc,
      own.slice(1).map(p => ['RemoveRecord', '_grist_Pages', p.id]),
    );
  const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
  return { ctx, made, widgetViewRef: viewRef };
}

test(
  'volet de gauche : le même arbre que Grist, mesuré dans un vrai Grist (tuiles, retraits, flèches, replis, géométrie, couleurs)',
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(run, `volet-${run}`);
    try {
      const { ctx, made, widgetViewRef } = await openDocument(owner, doc, browser, server);
      // Le vrai Grist, sur la première page créée (la page « Bienvenue » est celle qui est sélectionnée).
      const gristPage = await ctx.newPage();
      await gristPage.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${made[0].viewRef}`);
      await gristPage.locator('.test-treeview-itemHeader').first().waitFor({ timeout: 30000 });
      await dismissPrompts(gristPage);
      await gristPage.waitForTimeout(800);
      const real = await readReal(gristPage);

      const widgetPage = await ctx.newPage();
      await widgetPage.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${widgetViewRef}`);
      const frame = widgetPage.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame.locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(widgetPage);
      await $('.gnav li.pg').first().waitFor();
      // Dans Grist, la page « Bienvenue » est ouverte : dans le widget, on ouvre la même, pour comparer la ligne sélectionnée.
      await $('.gnav .gp[data-page]', { hasText: 'Bienvenue' }).first().click();
      await widgetPage.waitForTimeout(500);
      const mine = await $('.gnav').first().evaluate(readWidget);

      assert.deepEqual(
        mine.map(r => r.name),
        real.map(r => r.name),
        'les mêmes pages, dans le même ordre, avec les mêmes pages repliées',
      );
      assert.ok(real.length >= PAGES.length - 3 && real.some(r => r.depth === 2), `un arbre à plusieurs niveaux (${real.length} lignes)`);
      assert.ok(
        !mine.some(r => r.name === 'Actions Innovations' || r.name === 'Établissements'),
        'une page repliée par défaut cache ses sous-pages',
      );
      const round = n => Math.round(n * 10) / 10;
      real.forEach((r, i) => {
        const m = mine[i];
        const where = `« ${r.name} »`;
        assert.equal(m.tile, r.tile, `${where} : même tuile (emoji ou initiale)`);
        assert.equal(m.depth, r.depth, `${where} : même niveau`);
        assert.equal(m.arrow, r.arrow, `${where} : flèche de repli aux mêmes pages`);
        assert.equal(round(m.height), round(r.height), `${where} : même hauteur de ligne`);
        assert.equal(round(m.tileLeft), round(r.tileLeft), `${where} : la tuile commence au même endroit (retrait et flèche)`);
        assert.equal(round(m.labelLeft), round(r.labelLeft), `${where} : le nom suit la tuile à la même distance`);
        assert.equal(m.size, r.size, `${where} : même taille de nom`);
        assert.equal(m.selected, r.selected, `${where} : même ligne sélectionnée`);
        assert.deepEqual(
          { ...m.tileStyle, boxShadow: m.tileStyle.boxShadow === 'none' },
          { ...r.tileStyle, boxShadow: r.tileStyle.boxShadow === 'none' },
          `${where} : même couleur et même cadre de tuile`,
        );
      });
      const selected = real.find(r => r.selected);
      assert.ok(selected, 'une page est sélectionnée dans Grist');
      assert.deepEqual(mine.find(r => r.selected).headerStyle, selected.headerStyle, 'la ligne sélectionnée a les mêmes couleurs');
      const plain = real.findIndex(r => !r.selected);
      assert.equal(mine[plain].headerStyle.color, real[plain].headerStyle.color, 'les lignes ordinaires ont la même couleur de texte');
      assert.ok(real.some(r => r.emoji) && real.some(r => !r.emoji), "des tuiles d'emoji et des tuiles de lettre");

      // Les couleurs viennent du thème que Grist envoie au widget : il les reçoit, et changer de thème change les couleurs du volet (ici un thème de l'instance, d'autres couleurs).
      assert.ok(
        await $('html').evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--grist-theme-left-panel-active-page-bg').trim(),
        ),
        'le thème de Grist est reçu et posé sur la page du widget',
      );
      await $('html').evaluate(async () => {
        const { applyGristTheme } = await import('./js/ui/stage/grist-theme.js');
        applyGristTheme({
          colors: {
            'left-panel-active-page-bg': '#ff00ff',
            'left-panel-active-page-fg': '#00ff00',
            'left-panel-page-initials-bg': 'rgb(1, 2, 3)',
            'page-panels-left-panel-bg': 'rgb(4, 5, 6)',
          },
        });
      });
      const themed = await $('.gnav')
        .first()
        .evaluate(nav => ({
          active: getComputedStyle(nav.querySelector('.prow.is-current .phead')).backgroundColor,
          activeText: getComputedStyle(nav.querySelector('.prow.is-current .phead')).color,
          tile: getComputedStyle([...nav.querySelectorAll('.ptile:not(.is-emoji):not(.is-icon)')].find(t => !t.closest('.is-current')))
            .backgroundColor,
          panel: getComputedStyle(nav).backgroundColor,
        }));
      assert.deepEqual(
        themed,
        { active: 'rgb(255, 0, 255)', activeText: 'rgb(0, 255, 0)', tile: 'rgb(1, 2, 3)', panel: 'rgb(4, 5, 6)' },
        'les couleurs du volet suivent le thème',
      );

      // Ce que le widget ajoute est à droite de la même ligne : la mention de table ne déplace ni ne coupe rien.
      for (const m of mine) {
        if (!m.chip) continue;
        assert.ok(m.chip.left >= m.labelBox.left, `« ${m.name} » : la table est à droite du nom`);
        assert.ok(
          m.chip.top >= m.rowBox.top - 1 && m.chip.top + m.chip.height <= m.rowBox.top + m.rowBox.height + 1,
          `« ${m.name} » : la table est sur la même ligne`,
        );
      }
      assert.ok(
        mine.filter(m => m.name !== 'Salles et lieux de réunion avec un nom très long pour la direction').every(m => !m.truncated),
        "aucun nom court n'est coupé",
      );

      // Replier et déplier à la souris, comme dans Grist : la flèche de « Programmes » ouvre « Actions Innovations ».
      // Le widget se redessine après le clic : on attend la sous-page (ou son départ) au lieu de lire le volet aussitôt.
      const child = $('.gnav li.pg .gp[data-page] .nm', { hasText: /^Actions Innovations$/ });
      const programmes = $('.gnav li.pg', { has: $('.gp .nm', { hasText: /^Programmes$/ }) }).first();
      await programmes.locator('.pchev').click();
      await child.waitFor({ timeout: 5000 }); // la flèche déplie les sous-pages
      await programmes.locator('.pchev').click();
      await child.waitFor({ state: 'detached', timeout: 5000 }); // et les replie
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

// Pour chaque page du volet : sa profondeur, sa hauteur et où commencent son nom et sa tuile.
const measure = nav =>
  [...nav.querySelectorAll('li.pg')]
    .filter(li => li.querySelector('.gp[data-page]:not([data-page="raw"])'))
    .map(li => {
      const box = selector => {
        const b = li.querySelector(selector).getBoundingClientRect();
        return { left: b.left, right: b.right, height: b.height };
      };
      return {
        depth: Number(li.dataset.depth),
        height: li.getBoundingClientRect().height,
        name: box('.gp .nm'),
        tile: box('.gp .ptile'),
        row: box('.prow'),
        chip: li.querySelector('.pt .tchip') ? box('.pt .tchip') : null,
      };
    });

function assertTree(rows, where) {
  for (const r of rows) {
    assert.equal(r.height, 30, `${where} : une page par ligne de 30 px (profondeur ${r.depth})`);
    assert.ok(r.name.left >= r.tile.right, `${where} : le nom suit la tuile`);
    if (r.chip) assert.ok(r.chip.left >= r.name.left, `${where} : la table est à droite du nom`);
  }
  for (let i = 1; i < rows.length; i++) {
    const [parent, child] = [rows[i - 1], rows[i]];
    if (child.depth > parent.depth)
      assert.equal(
        Math.round(child.name.left - parent.name.left),
        10 * (child.depth - parent.depth),
        `${where} : une sous-page commence 10 px plus à droite par niveau`,
      );
    if (child.depth === parent.depth)
      assert.equal(Math.round(child.name.left), Math.round(parent.name.left), `${where} : deux pages du même niveau s'alignent`);
  }
}

test(
  "volet de gauche : une page par ligne et sous-pages indentées, replié quand un panneau est ouvert à droite, ramené d'un clic",
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`${run}-b`, `volet-b-${run}`);
    try {
      const { ctx, widgetViewRef } = await openDocument(owner, doc, browser, server);
      const page = await ctx.newPage();
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${widgetViewRef}`);
      const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame.locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await $('.gnav li.pg').first().waitFor();

      const nested = () => $('.gnav').evaluate(measure);
      let rows = await nested();
      assert.ok(
        rows.some(r => r.depth === 2),
        'trois niveaux de pages',
      );
      assertTree(rows, 'volet seul');

      // Un panneau ouvert à droite (les règles) replie le volet : le faux Grist garde sa place. Un bouton le ramène, toujours une page par ligne, aux mêmes retraits, et le replie de nouveau.
      assert.equal(await $('#pp-nav-toggle').count(), 0, 'pas de bouton tant qu’aucun panneau n’est ouvert');
      await $('#pp-open-rules').click();
      await $('#pp-rules').waitFor();
      await $('.gnav').waitFor({ state: 'detached' }); // le volet est replié
      const toggle = $('#pp-nav-toggle');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await toggle.getAttribute('aria-label'), 'Afficher les pages du document');
      await toggle.click();
      await $('.gnav li.pg').first().waitFor();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await page.waitForTimeout(400);
      rows = await nested();
      assertTree(rows, 'panneau des règles ouvert, volet ramené');
      await toggle.click();
      await $('.gnav').waitFor({ state: 'detached' }); // un deuxième clic le replie
      await toggle.click();
      await $('#pp-open-rules').click();
      await $('#pp-nav-toggle').waitFor({ state: 'detached' });
      await $('.gnav li.pg').first().waitFor();
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
