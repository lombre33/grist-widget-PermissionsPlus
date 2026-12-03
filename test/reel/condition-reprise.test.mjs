// « Condition… » reprend ce qui est déjà posé, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : une règle posée avec la fenêtre puis validée
// (appliquée dans Grist) se montre en haut de la fenêtre quand on la rouvre pour le même public, la reposer à l'identique est refusé (pas de doublon), « Modifier » reprend
// ses lignes de condition et son effet, et le remplacement fait dire à Grist autre chose : l'ancienne règle part, la nouvelle compte. Le même cas sans écran : condition-reprise.test.mjs (à la racine de test/).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { lookAsStagiaires, newRun, openWidget, skip, startLab, wait } from './aides.mjs';

const run = newRun();

async function setRow(dialog, at, { column, op, value }) {
  const row = dialog.locator('.crow').nth(at);
  await row.locator('select[aria-label="Colonne"]').selectOption(column);
  await row.locator('select[aria-label="Condition"]').selectOption(op);
  if (value !== undefined) await row.locator('input[aria-label="Valeur"]:not([hidden])').fill(value);
}

test(
  'Condition… rouverte après validation : la règle posée se montre, la reposer est refusé, « Modifier » la reprend et la remplace',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, doc, server, browser } = await startLab(`cr-${run}`, `condition-reprise-${run}`);
    try {
      const { $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      const dialog = $('#pp-form-modal');
      const openRows = async () => {
        await $('section[data-table="Projets"] button', { hasText: 'Condition…' }).click();
        await dialog.waitFor();
      };
      const names = async () => {
        const r = await lab.records(stag, doc, 'Projets');
        return r.status === 200 ? r.json.records.map(x => x.fields.Nom) : r.status;
      };
      const patch = (id, fields) => lab.patchRecords(stag, doc, 'Projets', [{ id, fields }]).then(r => r.status);

      // Rien n'est posé : le bloc « Déjà posé » ne se montre pas. On pose « masquer les lignes Secret » pour le groupe Stagiaires et on valide.
      await openRows();
      assert.equal(await $('#pp-already').isHidden(), true, 'rien de posé : pas de bloc');
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-validate', { hasText: 'Valider (2)' }).waitFor(); // (relier la table des personnes compte pour un changement)
      await $('#pp-validate').click();
      await $('#pp-impact-apply:not([disabled])').click();
      await $('.status.good', { hasText: 'Appliqué' }).waitFor({ timeout: 60000 });
      await wait(2500);
      assert.deepEqual(await names(), ['a'], 'Grist : les stagiaires ne voient plus la ligne « Secret »');

      // Rouverte : la règle du document se montre, dite en mots, avec « Modifier ».
      await openRows();
      await $('#pp-already:not([hidden])').waitFor();
      assert.equal(
        (await $('#pp-already li span').innerText()).trim(),
        'Masquer des lignes de « Projets » (Statut est égal à « Secret ») pour le groupe « Stagiaires ».',
      );
      assert.equal(await $('#pp-already [data-reuse]').count(), 1);
      assert.doesNotMatch(await $('#pp-already').innerText(), /null/, 'aucun texte parasite');
      await shot('condition-reprise-deja-pose');

      // Un autre public n'a rien de posé : le bloc disparaît ; le public d'origine le ramène.
      await $('#pp-audience').selectOption({ label: 'Tout le monde (sauf les propriétaires)' });
      await $('#pp-already').waitFor({ state: 'hidden' });
      await $('#pp-audience').selectOption({ label: 'Groupe « Stagiaires »' });
      await $('#pp-already:not([hidden])').waitFor();

      // La reposer à l'identique : refusé, la fenêtre reste, rien n'est ajouté au brouillon.
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-form-modal .err', { hasText: 'déjà posée' }).waitFor();
      assert.equal(await $('#pp-validate').isDisabled(), true, 'aucun changement : rien à valider');

      // « Modifier » reprend l'effet et les lignes de condition dans la fenêtre.
      await $('#pp-already [data-reuse]').click();
      assert.equal(await dialog.locator('label.radio', { hasText: 'Masquer ces lignes' }).locator('input').isChecked(), true);
      assert.equal(await dialog.locator('.crow').count(), 1);
      assert.equal(await dialog.locator('.crow select[aria-label="Colonne"]').inputValue(), 'Statut');
      assert.equal(await dialog.locator('.crow select[aria-label="Condition"]').inputValue(), 'eq');
      assert.equal(await dialog.locator('.crow input[aria-label="Valeur"]:not([hidden])').inputValue(), 'Secret');
      assert.match(await $('#pp-already .hint').innerText(), /la remplace/);
      await $('#pp-cond-sentence')
        .filter({ hasText: 'Masquer des lignes de « Projets » (Statut est égal à « Secret ») pour le groupe « Stagiaires ».' })
        .waitFor();
      await shot('condition-reprise-modifier');

      // Remplacer « masquer » par « interdire de les modifier » : l'ancienne règle part, la nouvelle compte (un changement de chaque).
      await dialog.locator('label.radio', { hasText: /^Interdire de les modifier$/ }).click();
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-validate', { hasText: 'Valider (2)' }).waitFor();
      await $('#pp-validate').click();
      await $('#pp-impact-ack:visible')
        .check({ timeout: 3000 })
        .catch(() => {}); // (« J'ai relu » si l'accès s'élargit : les stagiaires revoient la ligne)
      await $('#pp-impact-apply:not([disabled])').click();
      await $('.status.good', { hasText: 'Appliqué' }).waitFor({ timeout: 60000 });
      await wait(2500); // le temps que Grist recharge les règles
      assert.deepEqual(await names(), ['a', 'b'], "Grist : la ligne « Secret » se lit de nouveau (l'ancienne règle est partie)");
      assert.equal(await patch(2, { Nom: 'b2' }), 403, 'Grist : mais la ligne « Secret » ne se modifie plus');
      assert.equal(await patch(1, { Nom: 'a2' }), 200, 'les autres lignes se modifient');

      // Rouverte encore : une seule règle est montrée, la nouvelle (pas de doublon avec l'ancienne).
      await openRows();
      await $('#pp-already:not([hidden])').waitFor();
      assert.equal(await $('#pp-already li').count(), 1);
      assert.match(
        await $('#pp-already li span').innerText(),
        /^Empêcher de modifier des lignes de « Projets » \(Statut est égal à « Secret »\)/,
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
