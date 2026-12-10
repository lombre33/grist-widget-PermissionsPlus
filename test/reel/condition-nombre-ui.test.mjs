// La fenêtre « Condition… » dans un vrai Grist, sur une colonne de nombres (11/12) : une valeur qui n'est pas un nombre est dite dans la fenêtre au lieu de partir en « NaN » (Grist : « Unknown variable »),
// « -1,5 » est lu comme un nombre négatif et s'écrit « 0 - 1.5 » (Grist refuse le signe moins devant une valeur), et la règle posée par « Valider » cache bien la ligne à l'éditeur.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, seedPeopleAndProjects, skip, wait } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

test(
  'Condition… sur un nombre : « abc » est dit, « -1,5 » passe par Valider, Grist range la règle et la ligne négative disparaît pour un éditeur',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `condition-nombre-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    await lab.apply(owner, doc, [['BulkUpdateRecord', 'Projets', [1, 2], { Salaire: [-5, 20] }]]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { ctx, $ } = await openWidget(browser, { server, doc, who: owner });
      await $('button.pc[data-persona="role:editors"]').click();
      await $('section[data-table="Projets"] button', { hasText: 'Condition…' }).click();
      const dialog = $('#pp-form-modal');
      await dialog.waitFor();
      await dialog.locator('select[aria-label="Colonne"]').selectOption('Salaire');
      await dialog.locator('.crow select[aria-label="Condition"]').selectOption('lt');
      const value = dialog.locator('input[aria-label="Valeur"]');
      // « abc » : la fenêtre le dit et reste ouverte (avant : « NaN » partait à Grist, qui refusait à « Valider »).
      await value.fill('abc');
      await dialog.locator('button.pp-modal-primary').click();
      await dialog.locator('.err', { hasText: /« abc » n'est pas un nombre \(colonne « Salaire »\)/ }).waitFor();
      assert.equal(await $('#pp-validate', { hasText: 'Valider' }).isDisabled(), true, "rien n'a été posé au brouillon");
      // « -1,5 » : un nombre négatif, avec la virgule des Français ; l'aperçu compte la ligne à -5.
      await value.fill('-1,5');
      await $('#pp-cond-preview').filter({ hasText: '1 ligne sur 2' }).waitFor();
      await dialog.locator('label.radio', { hasText: 'Masquer ces lignes' }).first().click();
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-validate', { hasText: 'Valider (1)' }).waitFor();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      if (await $('#pp-impact-ack').count()) await $('#pp-impact-ack').check(); // seulement quand un accès est élargi
      await $('#pp-impact-apply:not([disabled])').click();
      await $('.status.good', { hasText: /Appliqué/ }).waitFor({ timeout: 60000 });
      await wait(1500);
      const rules = (await lab.metaTable(owner, doc, '_grist_ACLRules')).map(r => r.aclFormula).filter(f => f.includes('Salaire'));
      assert.deepEqual(rules, ['(user.Access == EDITOR) and ($Salaire < 0 - 1.5)'], 'la formule que Grist a rangée : pas de « -1.5 »');
      const seen = (await lab.records(stag, doc, 'Projets')).json.records.map(r => r.fields.Salaire);
      assert.deepEqual(seen, [20], "l'éditeur ne voit plus la ligne à -5");
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
