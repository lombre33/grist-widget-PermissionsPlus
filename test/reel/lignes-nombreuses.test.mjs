// Un tableau plus long que ce que le widget lit (2 000 lignes) dans un vrai Grist (Playwright) : le widget dit le vrai nombre de lignes du document et que seules les premières sont lues,
// au lieu de donner le nombre lu pour le tout ; l'aperçu de la fenêtre « Condition… » ne dit pas « la règle ne changerait rien » quand il n'a vu qu'une partie des lignes.
// Mesuré avant la sortie Alpha (tableau de 30 000 lignes) : la ligne sous la table disait « 2000 lignes (les 2000 premières lignes lues) » sans jamais dire combien le tableau en compte.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const TOTAL = 2100;

test(
  'un tableau de plus de 2 000 lignes : le widget dit combien il en lit et combien le tableau en compte',
  { skip, timeout: 300000 },
  async () => {
    const { owner } = await people(`ln-${run}`, ['owner']);
    const doc = await lab.newDoc(owner, `lignes-nombreuses-${run}`);
    // Les 2 100 lignes : « Rare » ne vaut « oui » que sur les 50 dernières, que le widget ne lit pas.
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Gros',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Rare', type: 'Text' },
        ],
      ],
      [
        'BulkAddRecord',
        'Gros',
        Array(TOTAL).fill(null),
        {
          Nom: Array.from({ length: TOTAL }, (_, i) => `n${i + 1}`),
          Rare: Array.from({ length: TOTAL }, (_, i) => (i >= 2050 ? 'oui' : 'non')),
        },
      ],
    ]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { ctx, $, errors, shot } = await openWidget(browser, { server, doc, who: owner, table: 'Gros' });
      await $('#pp-data').check();
      const info = $('section[data-table="Gros"] .more span').first();
      await info.waitFor({ timeout: 40000 });
      const text = (await info.innerText()).replace(/[  ]/g, ' ');
      assert.match(text, /2000 lignes \(le widget lit les 2000 premières lignes sur 2100\)/, text);
      await shot('lignes-nombreuses-info');

      // L'aperçu de « Condition… » : les 50 dernières lignes ne sont pas lues, il ne peut pas conclure que la règle ne change rien.
      await $('section[data-table="Gros"] button', { hasText: 'Condition…' }).click();
      const dialog = $('#pp-form-modal');
      await dialog.waitFor();
      await dialog.locator('select[aria-label="Colonne"]').selectOption('Rare');
      await dialog.locator('select[aria-label="Condition"]').selectOption('eq');
      await dialog.locator('input[aria-label="Valeur"]:not([hidden])').fill('oui');
      const preview = $('#pp-cond-preview');
      const said = (await preview.innerText()).replace(/[  ]/g, ' ');
      assert.match(said, /Aucune ligne parmi les 2000 premières lignes sur 2100 ne correspond \(les autres ne sont pas lues\)/, said);
      assert.doesNotMatch(said, /ne changerait rien/);
      await shot('lignes-nombreuses-condition');

      // Une règle sur les premières lignes : la barre « Limité », l'impact et « Qui voit quoi » disent que le nombre porte sur les lignes lues seulement.
      await dialog.locator('select[aria-label="Colonne"]').selectOption('Nom');
      await dialog.locator('input[aria-label="Valeur"]:not([hidden])').fill('n1');
      await dialog.locator('button.pp-modal-primary').click();
      await $('section[data-table="Gros"] .hsum', { hasText: 'au moins 1 ligne cachée par 1 règle' }).waitFor();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      const partial =
        'Tables lues en partie, leurs lignes sont comptées sur les premières seulement : « Gros » (les 2000 premières lignes sur 2100).';
      assert.match(await $('#pp-impact').innerText(), new RegExp(partial.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      await shot('lignes-nombreuses-impact');
      await $('#pp-open-matrix').click();
      assert.equal((await $('#pp-matrix-partial').innerText()).trim(), partial);
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
