// « Chacun ne voit que ses lignes », posé depuis la fenêtre « Condition… » dans un vrai Grist (Playwright) : « Responsable n'est pas l'adresse de la personne connectée » (une colonne de texte)
// et « ne désigne pas la personne connectée » (une référence à la table des personnes), pour tout le monde sauf les propriétaires. Mesuré avant la sortie Alpha : la fenêtre ne savait dire que
// « est l'adresse de… », le contraire de ce qu'on veut ; la recette « chaque personne ne voit que ses lignes » ne s'écrivait qu'à la main.
// Ce que lisent de vraies personnes est comparé à ce que le widget montre quand on les regarde : une personne connectée mais absente de la table des personnes ne voit aucune ligne, même
// celle dont la référence est vide (son identifiant, comme celui d'une référence vide, vaut 0 : c'est la clause `or not user.X.id`).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openNavPage, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const names = async (who, doc, table) => (await lab.records(who, doc, table)).json.records.map(r => r.fields.Nom);

test(
  "ses lignes seulement : « n'est pas l'adresse de la personne connectée » et « ne désigne pas la personne connectée »",
  { skip, timeout: 300000 },
  async () => {
    const { owner, karim, marc, dehors, lecteur } = await people(`sl-${run}`, ['owner', 'karim', 'marc', 'dehors', 'lecteur']);
    const doc = await lab.newDoc(owner, `ses-lignes-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['Equipe'] }) },
        ],
      ],
      [
        'BulkAddRecord',
        'Personnes',
        [null, null, null],
        {
          Email: [karim.email, marc.email, lecteur.email],
          Groupes: [
            ['L', 'Equipe'],
            ['L', 'Equipe'],
            ['L', 'Equipe'],
          ],
        },
      ],
      [
        'AddTable',
        'Projets',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Resp', type: 'Text' },
        ],
      ],
      [
        'AddTable',
        'Taches',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Chef', type: 'Ref:Personnes' },
        ],
      ],
      // Projets : deux à Karim (l'un écrit en majuscules, Grist compare sans la casse), un à Marc, un sans responsable. Tâches : une à Karim, une à Marc, une sans chef.
      [
        'BulkAddRecord',
        'Projets',
        [null, null, null, null],
        { Nom: ['p1', 'p2', 'p3', 'p4'], Resp: [karim.email, marc.email, karim.email.toUpperCase(), ''] },
      ],
      ['BulkAddRecord', 'Taches', [null, null, null], { Nom: ['t1', 't2', 't3'], Chef: [1, 2, 0] }],
    ]);
    await lab.share(owner, doc, {
      [karim.email]: 'editors',
      [marc.email]: 'editors',
      [dehors.email]: 'editors',
      [lecteur.email]: 'viewers',
    });
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { ctx, page, $, errors, shot } = await openWidget(browser, { server, doc, who: owner });

      // Relier la table des personnes, puis poser les deux règles par la fenêtre « Condition… ».
      await $('#pp-users').click();
      await $('#pp-existing-table').selectOption('Personnes');
      await $('#pp-existing-col').selectOption('Email');
      await $('button', { hasText: 'Relier cette table' }).click();
      await $('button.pc[data-persona="group:Equipe"]').waitFor();
      await $('#pp-users').click();
      const poser = async (table, colonne, operateur) => {
        await openNavPage($, table);
        await $(`section[data-table="${table}"] button`, { hasText: 'Condition…' }).click();
        const dialog = $('#pp-form-modal');
        await dialog.waitFor();
        await dialog.locator('select[aria-label="Colonne"]').selectOption(colonne);
        const labels = await dialog.locator('select[aria-label="Condition"] option').allTextContents();
        assert.ok(
          labels.some(l => /^n'est pas l'adresse de la personne connectée$|^ne désigne pas la personne connectée$/.test(l)),
          `le contraire est proposé : ${labels.join(' / ')}`,
        );
        await dialog.locator('select[aria-label="Condition"]').selectOption(operateur);
        await dialog.locator('select[aria-label="Pour qui ?"]').selectOption({ label: 'Tout le monde (sauf les propriétaires)' });
        await dialog.locator('label.radio', { hasText: 'Masquer ces lignes' }).first().click();
        return dialog;
      };
      const projets = await poser('Projets', 'Resp', 'notmine');
      assert.match(await $('#pp-cond-sentence').innerText(), /Resp n'est pas l'adresse de la personne connectée/);
      await shot('ses-lignes-condition');
      await projets.locator('button.pp-modal-primary').click();
      const taches = await poser('Taches', 'Chef', 'notmineRef');
      assert.match(await $('#pp-cond-sentence').innerText(), /Chef ne désigne pas la personne connectée/);
      await taches.locator('button.pp-modal-primary').click();
      await $('#pp-validate', { hasText: 'Valider (3)' }).waitFor(); // le lien, puis les deux règles

      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      if (await $('#pp-impact-ack').count()) await $('#pp-impact-ack').check();
      await $('#pp-impact-apply').click();
      await $('.status.good').waitFor({ timeout: 40000 });

      // « Déjà posé » reprend la règle dans la fenêtre : le contraire se relit comme il a été posé.
      await $('section[data-table="Taches"] button', { hasText: 'Condition…' }).click();
      await $('#pp-audience').selectOption({ label: 'Tout le monde (sauf les propriétaires)' });
      await $('#pp-already:not([hidden])').waitFor();
      assert.match(await $('#pp-already').innerText(), /Chef ne désigne pas la personne connectée/);
      await page.keyboard.press('Escape');

      // Ce que Grist rend vraiment.
      assert.deepEqual(
        (await names(karim, doc, 'Projets')).sort(),
        ['p1', 'p3'],
        'Karim lit ses deux projets (la casse de son adresse ne compte pas)',
      );
      assert.deepEqual(await names(marc, doc, 'Projets'), ['p2'], 'Marc lit le sien');
      assert.deepEqual(await names(lecteur, doc, 'Projets'), [], "une personne de la table qui n'est responsable de rien ne lit rien");
      assert.deepEqual(
        await names(dehors, doc, 'Projets'),
        [],
        'une personne absente de la table ne lit rien, pas même le projet sans responsable',
      );
      assert.deepEqual((await names(owner, doc, 'Projets')).sort(), ['p1', 'p2', 'p3', 'p4'], 'le propriétaire lit tout');
      assert.deepEqual(await names(karim, doc, 'Taches'), ['t1'], 'Karim lit sa tâche');
      assert.deepEqual(await names(marc, doc, 'Taches'), ['t2'], 'Marc lit la sienne');
      assert.deepEqual(await names(lecteur, doc, 'Taches'), [], "une personne de la table qui n'est chef de rien ne lit rien");
      assert.deepEqual(
        await names(dehors, doc, 'Taches'),
        [],
        'une personne sans fiche ne lit pas la tâche sans chef (identifiant 0 contre référence vide)',
      );
      assert.deepEqual((await names(owner, doc, 'Taches')).sort(), ['t1', 't2', 't3'], 'le propriétaire lit tout');

      // Ce que le widget montre quand on regarde ces personnes : pareil.
      if (!(await $('#pp-data').isVisible())) await $('#pp-show').click();
      await $('#pp-data').check();
      const regarder = async email => {
        await $('#pp-users').click();
        await $('#pp-person').fill(email);
        await page.keyboard.press('Enter');
        await $('#pp-users').click();
      };
      const lignes = async table => {
        await openNavPage($, table);
        await page.waitForTimeout(600);
        return $(`section[data-table="${table}"] tbody tr.row:not(.newrow)`).count();
      };
      await regarder(marc.email);
      assert.equal(await lignes('Projets'), 1, 'le widget montre à Marc un projet');
      assert.equal(await lignes('Taches'), 1, 'et une tâche');
      await regarder(dehors.email);
      assert.equal(await lignes('Projets'), 0, 'le widget ne montre aucun projet à une personne absente de la table');
      assert.equal(await lignes('Taches'), 0, 'ni aucune tâche');
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
