// La fenêtre « Condition… » dans un vrai Grist : une colonne à choix se règle dans la liste de ses valeurs (pas de faute de frappe possible), la colonne proposée d'abord est
// celle dont on choisit les valeurs, l'aperçu dit « N lignes sur M » (ou qu'aucune ne correspond), et un mot par droit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

test(
  "Condition… : liste des valeurs d'un choix, colonne proposée, aperçu du nombre de lignes, un mot par droit",
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `condition-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    await lab.apply(owner, doc, [
      ['AddColumn', 'Projets', 'Etat', { type: 'Choice', widgetOptions: JSON.stringify({ choices: ['Ouvert', 'Secret', 'Clos'] }) }],
      ['BulkUpdateRecord', 'Projets', [1, 2], { Etat: ['Ouvert', 'Secret'] }],
    ]);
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
      await $('button.pc[data-persona="role:editors"]').click();

      await $('section[data-table="Projets"] button', { hasText: 'Condition…' }).click();
      const dialog = $('#pp-form-modal');
      await dialog.waitFor();
      // La colonne proposée d'abord est celle dont les valeurs se choisissent (Etat), pas « Nom ».
      assert.equal(await dialog.locator('select[aria-label="Colonne"]').inputValue(), 'Etat', "la colonne à choix est proposée d'abord");
      // Sa valeur se choisit dans la liste de ses choix.
      const options = await dialog.locator('select[aria-label="Valeur"]:not([hidden]) option').allTextContents();
      assert.deepEqual(options, ['Ouvert', 'Secret', 'Clos'], 'la liste des valeurs est celle des choix de la colonne');
      assert.equal(await dialog.locator('input[aria-label="Valeur"]').isHidden(), true, 'pas de saisie libre pour un choix');
      // L'aperçu : combien de lignes sur combien.
      await dialog.locator('select[aria-label="Valeur"]:not([hidden])').selectOption('Secret');
      await frame.locator('#pp-cond-preview').filter({ hasText: '1 ligne sur 2' }).waitFor();
      await dialog.locator('select[aria-label="Valeur"]:not([hidden])').selectOption('Clos');
      await frame.locator('#pp-cond-preview.is-empty').waitFor();
      assert.match(await frame.locator('#pp-cond-preview').innerText(), /Aucune ligne sur 2 ne correspond : la règle ne changerait rien\./);
      // Une colonne de texte : saisie libre, et l'aperçu suit ce qu'on écrit.
      await dialog.locator('select[aria-label="Colonne"]').selectOption('Nom');
      await dialog.locator('input[aria-label="Valeur"]').fill('a');
      await frame.locator('#pp-cond-preview').filter({ hasText: '1 ligne sur 2' }).waitFor();
      // Un mot par droit : les mêmes verbes que partout.
      const wording = await dialog.locator('label.radio span').allTextContents();
      assert.deepEqual(wording, [
        'Masquer ces lignes',
        'Interdire de les modifier',
        'Interdire de les supprimer',
        'Interdire de les modifier et de les supprimer',
      ]);
      // Poser la règle sur « Secret » : elle entre au brouillon avec sa phrase.
      await dialog.locator('select[aria-label="Colonne"]').selectOption('Etat');
      await dialog.locator('select[aria-label="Valeur"]:not([hidden])').selectOption('Secret');
      await dialog.locator('label.radio', { hasText: 'Interdire de les modifier' }).first().click();
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-validate', { hasText: 'Valider (1)' }).waitFor();
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
