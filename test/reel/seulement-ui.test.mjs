// « Rien sauf ça » à l'écran, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : la barre d'icônes d'une colonne, d'une ligne et d'une case a un interrupteur « Rien sauf ça »
// qui change le sens de ses boutons (sans les multiplier), un clic pose la pastille « … seulement … » sous la table, « Cacher » et « Voir seulement » se remplacent, le tout au clavier aussi. Le même cas, côté Grist : seulement.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();

test(
  "la barre d'une colonne, d'une ligne et d'une case : l'interrupteur « Rien sauf ça » change le sens des boutons, pose une pastille, se parcourt au clavier",
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh } = await people(`su-${run}`, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `seulement-ui-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame.locator(sel, opts);
      const shot = async name => {
        if (process.env.PP_SHOTS_DIR) {
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}.png` });
        }
      };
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
      // Relier la table des personnes est un changement du brouillon : « Valider (n) » compte à partir de là.
      const validate = n => $('#pp-validate', { hasText: `Valider (${n + 1})` }).waitFor();
      const effects = () => $('#pp-float .fb:not(.fswitch)').evaluateAll(list => list.map(b => b.dataset.effect));
      const toggle = $('#pp-float .fb[data-switch="only"]');
      const pills = () => $('section[data-table="Projets"] .hc.only');

      // Une colonne : les boutons ordinaires (cacher, modifier) et, au bout de la barre, un seul interrupteur « Rien sauf ça » — pas une rangée de plus.
      await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
      await toggle.waitFor();
      assert.deepEqual(await effects(), ['hide', 'noupdate']);
      assert.equal(await $('#pp-float .fb').count(), 3, "deux boutons et l'interrupteur");
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
      assert.equal((await toggle.textContent()).trim(), 'Rien sauf ça');
      assert.match(
        await toggle.getAttribute('title'),
        /retirent partout ailleurs sur la table/,
        "l'info-bulle dit ce que l'interrupteur change",
      );
      await shot('seulement-interrupteur-eteint');

      // Allumé : les mêmes boutons gardent le droit ici (voir, modifier), à la même place.
      await toggle.click();
      await $('#pp-float .fb[data-effect="onlyupdate"]').waitFor();
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await effects(), ['onlyread', 'onlyupdate'], 'une colonne ne se supprime pas : pas de « Supprimer »');
      assert.equal(await $('#pp-float .fb').count(), 3, "la barre n'est pas plus grande");
      assert.match(await $('#pp-float .fb[data-effect="onlyupdate"]').getAttribute('title'), /seule cette colonne reste modifiable/);
      assert.equal(await $('#pp-float .fb[data-effect="onlyupdate"]').getAttribute('aria-pressed'), 'false');
      await shot('seulement-interrupteur-allume');
      await $('#pp-float .fb[data-effect="onlyupdate"]').click();
      await validate(1);
      assert.equal(await $('#pp-float .fb[data-effect="onlyupdate"]').getAttribute('aria-pressed'), 'true', "le bouton s'allume");
      await pills().first().waitFor();
      assert.match(
        await pills().first().innerText(),
        /Modifiable seulement : colonne Nom/,
        'la pastille sous la table le dit, sans parler du refus du reste',
      );
      assert.equal(await pills().count(), 1);
      await shot('seulement-pastille');

      // L'interrupteur reste allumé d'une cible à l'autre ; la colonne d'à côté ne s'allume pas.
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      await $('#pp-float .fb[data-effect="onlyupdate"]').waitFor();
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
      assert.equal(await $('#pp-float .fb[data-effect="onlyupdate"]').getAttribute('aria-pressed'), 'false');

      // Éteint, la barre de Nom montre les boutons ordinaires et un point sur l'interrupteur : un « Rien sauf ça » est déjà posé ici.
      await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
      await toggle.click();
      await $('#pp-float .fb[data-effect="hide"]').waitFor();
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
      assert.match(await toggle.getAttribute('class'), /has-only/, "le point dit qu'un « Rien sauf ça » est posé ici");
      assert.match(await toggle.getAttribute('title'), /déjà posé ici/);
      assert.equal(await $('#pp-float .fb[data-effect="hide"]').getAttribute('aria-pressed'), 'false');

      // « Voir seulement » et « Cacher » sur la même colonne se remplacent, et on le dit ; « Annuler le dernier » rend le choix remplacé.
      await toggle.click();
      await $('#pp-float .fb[data-effect="onlyread"]').click();
      await validate(2);
      assert.match((await pills().allInnerTexts()).join(' | '), /Visible seulement : colonne Nom/);
      await toggle.click();
      await $('#pp-float .fb[data-effect="hide"]').click();
      await validate(2);
      assert.match(await $('p.status').first().innerText(), /remplacé/, 'et on le dit');
      assert.doesNotMatch((await pills().allInnerTexts()).join(' | '), /Visible seulement/, 'le « Voir seulement » est remplacé');
      await $('#pp-undo').click();
      await validate(2);
      assert.match((await pills().allInnerTexts()).join(' | '), /Visible seulement : colonne Nom/, '« Annuler » rend le choix remplacé');
      await $('#pp-undo').click();
      await validate(1);

      // Une ligne : voir, modifier, supprimer.
      await $('[data-fk="r|Projets|1"]').hover();
      await toggle.waitFor();
      await toggle.click();
      await $('#pp-float .fb[data-effect="onlydelete"]').waitFor();
      assert.deepEqual(await effects(), ['onlyread', 'onlyupdate', 'onlydelete']);
      await $('#pp-float .fb[data-effect="onlydelete"]').click();
      await validate(2);
      assert.match((await pills().allInnerTexts()).join(' | '), /Supprimable seulement : ligne n° 1/);
      await shot('seulement-barre-ligne');

      // Une case : « toutes les lignes où cette colonne vaut comme ici ».
      await $('td.cell[data-cell="Projets|Statut|2"]').click();
      await $('#pp-float .fb[data-switch="only"]').waitFor();
      assert.deepEqual(await effects(), ['onlyread', 'onlyupdate', 'onlydelete'], "l'interrupteur reste allumé");
      await $('#pp-float .fb[data-effect="onlyread"]').click();
      await validate(3);
      assert.match((await pills().allInnerTexts()).join(' | '), /Visible seulement : lignes où Statut est égal à « Secret »/);
      const dataRows = $('section[data-table="Projets"] tbody tr.row[data-row]');
      for (let tries = 0; tries < 20 && (await dataRows.count()) !== 1; tries++) await page.waitForTimeout(250);
      assert.equal(await dataRows.count(), 1, 'la simulation ne montre plus que la ligne gardée');

      // Sur une table : pas d'interrupteur, une table se règle d'un seul bloc.
      await page.keyboard.press('Escape');
      await $('section[data-table="Projets"] [data-fk="t|Projets"]').first().hover();
      await $('#pp-float .fb[data-effect="hide"]').waitFor();
      assert.equal(await $('#pp-float .fb[data-switch="only"]').count(), 0);

      // L'accessibilité de la barre avec son interrupteur (texte, contraste, cibles, noms).
      await $('section[data-table="Projets"] th[data-col="Statut"]').first().hover();
      await toggle.waitFor();
      await shot('seulement-barre-colonne');
      await page.mouse.move(5, 5);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      assert.deepEqual(await $('body').evaluate(MEASURE), { lowContrast: [], tiny: [], smallTargets: [], noName: [] });

      // Au clavier : Entrée sur un en-tête ouvre la barre, les flèches passent d'un bouton à l'autre jusqu'à l'interrupteur, Entrée le change ; Entrée sur un bouton pose le choix.
      await $('section[data-table="Projets"] th[data-col="Statut"]').first().focus();
      await page.keyboard.press('Enter');
      await toggle.waitFor();
      const labels = await $('#pp-float button').evaluateAll(list => list.map(b => b.getAttribute('aria-label')));
      assert.equal(labels.length, 3);
      assert.ok(labels.every(Boolean), 'chaque bouton a un nom');
      assert.match(labels[0], /^Rien sauf ça : allumé\./, "l'interrupteur est le premier de la barre et dit son état à un lecteur d'écran");
      await $('#pp-float .fb[data-effect="onlyread"]').focus();
      await page.keyboard.press('ArrowLeft');
      assert.equal(
        await frame.locator('body').evaluate(() => document.activeElement.dataset.switch),
        'only',
        "la flèche mène à l'interrupteur",
      );
      await page.keyboard.press('Enter');
      await $('#pp-float .fb[data-effect="hide"]').waitFor();
      assert.equal(
        await frame.locator('body').evaluate(() => document.activeElement.dataset.switch),
        'only',
        "le focus reste sur l'interrupteur",
      );
      await page.keyboard.press('ArrowRight');
      assert.equal(await frame.locator('body').evaluate(() => document.activeElement.dataset.effect), 'hide');
      await page.keyboard.press('Enter');
      await validate(4);
      await page.keyboard.press('Escape');

      // « Annuler » rend tout, un par un.
      for (const n of [3, 2, 1, 0]) {
        await $('#pp-undo').click();
        await validate(n);
      }
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
