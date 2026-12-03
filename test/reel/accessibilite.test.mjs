// L'accessibilité mesurée dans un vrai Grist, écran par écran : aucun texte sous 12 px, aucun contraste sous 4,5:1 (3:1 pour un grand texte), aucune cible sous 24 px (WCAG 2.2, 2.5.8),
// aucun bouton sans nom ; et au clavier, la barre d'icônes s'atteint d'un geste depuis un en-tête de colonne, les cellules se focalisent.
// Sont exemptés, comme le veut WCAG : les contrôles éteints, les cases dont la ligne entière se clique, les liens au fil d'une phrase, et la lettre d'initiale d'une page (la tuile de Grist :
// purement décorative, le nom de la page est écrit à côté ; elle prend le gris du thème de Grist, qui n'atteint pas 4,5:1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAsStagiaires, newRun, openWidget, skip, startLab } from './aides.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();

test(
  "accessibilité : texte, contraste, cibles et noms mesurés écran par écran, barre d'icônes au clavier",
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(run, `a11y-${run}`);
    try {
      const { ctx, page, $ } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);

      const problems = [];
      const measure = async step => {
        await page.mouse.move(5, 5);
        // Une mesure prise pendant une transition de couleur ou un dessin en cours peut être fausse : on la reprend une fois avant de la compter.
        let found;
        for (let attempt = 0; attempt < 2; attempt++) {
          await page.waitForTimeout(400);
          found = await $('body').evaluate(MEASURE);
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

      // Le mode sombre de Grist (le widget en reçoit le thème) : mêmes mesures sur les écrans principaux. Le nom de la table de la page choisie, en clair sur gris foncé, passait sous 4,5:1.
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(1200);
      const darkStart = problems.length;
      await measure('sombre : panneau des règles');
      await $('#pp-open-rules').click();
      await measure('sombre : démarrage');
      await $('#pp-users').click();
      await measure("sombre : types d'utilisateurs");
      await $('#pp-users').click();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await measure('sombre : impact avant validation');
      await $('#pp-impact-back').click();
      await $('#pp-open-rules').click();
      assert.deepEqual(problems.slice(darkStart), [], `à corriger en mode sombre :\n${problems.slice(darkStart).join('\n')}`);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(800);

      // La barre d'icônes ne se pose jamais sous le pointeur : souris sur le bord droit de la ligne du nom de table, là où elle s'ouvre d'ordinaire.
      // Le faux Grist se redessine encore un instant après l'ouverture du panneau : on remesure la ligne et on rebouge la souris (un redessin fait perdre le survol) jusqu'à ce que la barre s'ouvre.
      let pointer = null;
      for (let tries = 0; tries < 20 && !(await $('#pp-float .fb').count()); tries++) {
        const wh = await $('section[data-table="Projets"] .wh').boundingBox();
        if (wh) {
          pointer = { x: wh.x + wh.width - 60 + (tries % 2), y: wh.y + wh.height / 2 };
          await page.mouse.move(pointer.x, pointer.y);
        }
        await page.waitForTimeout(300);
      }
      assert.ok(pointer, "la ligne du nom de la table est à l'écran");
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
        $('body').evaluate(() => {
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
