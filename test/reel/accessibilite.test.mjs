// L'accessibilité mesurée dans un vrai Grist, écran par écran : aucun texte sous 12 px, aucun contraste sous 4,5:1 (3:1 pour un grand texte), aucune cible sous 24 px (WCAG 2.2, 2.5.8),
// aucun bouton sans nom ; et au clavier, la barre d'icônes s'atteint d'un geste depuis un en-tête de colonne, les cellules se focalisent.
// Sont exemptés, comme le veut WCAG : les contrôles éteints, les cases dont la ligne entière se clique, les liens au fil d'une phrase, et la lettre d'initiale d'une page (la tuile de Grist :
// purement décorative, le nom de la page est écrit à côté ; elle prend le gris du thème de Grist, qui n'atteint pas 4,5:1).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();

test(
  "accessibilité : texte, contraste, cibles et noms mesurés écran par écran, barre d'icônes au clavier",
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `a11y-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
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
      await $('#pp-users').click();
      await $('#pp-existing-table').selectOption('Personnes');
      await $('#pp-existing-col').selectOption('Email');
      await $('button', { hasText: 'Relier cette table' }).click();
      await $('button.pc[data-persona="group:Stagiaires"]').waitFor();
      await $('#pp-users').click();
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('#pp-data').check();
      await $('section[data-table="Projets"] tbody tr.row').first().waitFor();

      const problems = [];
      const measure = async step => {
        await page.mouse.move(5, 5);
        // Une mesure prise pendant une transition de couleur ou un dessin en cours peut être fausse : on la reprend une fois avant de la compter.
        let found;
        for (let attempt = 0; attempt < 2; attempt++) {
          await page.waitForTimeout(400);
          found = await frame.locator('body').evaluate(MEASURE);
          if (!Object.values(found).some(list => list.length)) break;
        }
        for (const [kind, list] of Object.entries(found)) for (const item of list) problems.push(`${step} · ${kind} : ${item}`);
      };
      await measure('démarrage');
      await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
      await $('#pp-float .fb[data-effect="hide"]').click();
      await measure('colonne cachée');
      await $('#pp-open-rules').click();
      await measure('panneau des règles');
      await $('#pp-open-rules').click();
      await $('#pp-users').click();
      await measure("types d'utilisateurs");
      await $('#pp-users').click();
      await $('#pp-structure').click();
      await measure('structure');
      await $('#pp-structure').click();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await measure('impact avant validation');
      await $('#pp-impact-export summary').click();
      await measure("impact : menu d'export");
      await $('#pp-impact-export summary').click();
      await $('#pp-impact-back').click();
      await $('#pp-open-rules').click();
      assert.deepEqual(problems, [], `à corriger :\n${problems.join('\n')}`);

      // La barre d'icônes ne se pose jamais sous le pointeur : souris sur le bord droit de la ligne du nom de table, là où elle s'ouvre d'ordinaire.
      // Le faux Grist se redessine quand le panneau des règles s'ouvre : la boîte vaut null tant que la ligne n'est pas reposée, on la relit jusqu'à ce qu'elle y soit.
      let wh = null;
      for (let tries = 0; tries < 20 && !wh; tries++) {
        wh = await $('section[data-table="Projets"] .wh').boundingBox();
        if (!wh) await page.waitForTimeout(250);
      }
      assert.ok(wh, "la ligne du nom de la table est à l'écran");
      const pointer = { x: wh.x + wh.width - 60, y: wh.y + wh.height / 2 };
      await page.mouse.move(pointer.x, pointer.y);
      await $('#pp-float .fb').first().waitFor();
      await page.waitForTimeout(300);
      const bar = await $('#pp-float').boundingBox();
      assert.ok(
        !(pointer.x >= bar.x && pointer.x <= bar.x + bar.width && pointer.y >= bar.y && pointer.y <= bar.y + bar.height),
        `la barre n'est pas sous le pointeur (${JSON.stringify({ pointer, bar })})`,
      );
      await page.mouse.move(5, 5);
      await page.keyboard.press('Escape');

      // Au clavier : Entrée sur un en-tête de colonne ouvre la barre d'icônes et le focus y entre ; les flèches passent d'un bouton à l'autre ; Échap ramène sur l'en-tête.
      const active = () =>
        frame.locator('body').evaluate(() => {
          const a = document.activeElement;
          return {
            inBar: Boolean(a.closest && a.closest('#pp-float')),
            fk: a.dataset && a.dataset.fk,
            cell: a.dataset && a.dataset.cell,
            label: a.getAttribute && (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30),
          };
        });
      const head = $('section[data-table="Projets"] th[data-col="Statut"]');
      await head.focus();
      await page.keyboard.press('Enter');
      await $('#pp-float button').first().waitFor();
      await page.waitForTimeout(300);
      const first = await active();
      assert.equal(first.inBar, true, "Entrée sur un en-tête : le focus entre dans la barre d'icônes");
      await page.keyboard.press('ArrowRight');
      const second = await active();
      assert.equal(second.inBar, true);
      assert.notEqual(second.label, first.label, 'les flèches passent au bouton suivant');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      assert.equal((await active()).fk, 'c|Projets|Statut', "Échap ramène le focus sur l'en-tête");

      // Les cases se focalisent (une seule dans l'ordre de tabulation) ; les flèches vont de case en case ; Entrée choisit la case.
      assert.equal(
        await $('section[data-table="Projets"] td.cell[tabindex="0"]').count(),
        1,
        "une seule case dans l'ordre de tabulation par tableau",
      );
      await $('section[data-table="Projets"] td.cell[tabindex="0"]').focus();
      const start = (await active()).cell;
      await page.keyboard.press('ArrowRight');
      const right = (await active()).cell;
      assert.notEqual(right, start, 'flèche droite : la case suivante');
      await page.keyboard.press('ArrowDown');
      const down = (await active()).cell;
      assert.equal(down.split('|')[1], right.split('|')[1], 'flèche bas : même colonne');
      assert.notEqual(down.split('|')[2], right.split('|')[2], 'flèche bas : la ligne suivante');
      await page.keyboard.press('Enter');
      await $('td.cell.is-selected').waitFor();
      assert.equal(await $('td.cell.is-selected').getAttribute('data-cell'), down, 'Entrée choisit la case');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
