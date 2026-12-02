// Le faux Grist dans un vrai Grist : les nombres et les choix s'écrivent comme Grist les écrit (devise et langue du document, couleurs des choix), et un gros tableau se parcourt
// (« Afficher 50 de plus », un filtre simple).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const plain = text => text.replace(/[\s  ]/g, ' ');

test(
  'fidélité du faux Grist : nombres, devise, couleurs des choix ; gros tableau : plus de lignes et filtre',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `fidelite-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    await lab.apply(owner, doc, [
      ['UpdateRecord', '_grist_DocInfo', 1, { documentSettings: JSON.stringify({ locale: 'fr-FR', currency: 'EUR' }) }],
      ['ModifyColumn', 'Projets', 'Salaire', { widgetOptions: JSON.stringify({ numMode: 'currency' }) }],
      [
        'AddColumn',
        'Projets',
        'Etat',
        {
          type: 'Choice',
          widgetOptions: JSON.stringify({
            choices: ['Ouvert', 'Secret'],
            choiceOptions: { Secret: { fillColor: '#FF0000', textColor: '#FFFFFF' } },
          }),
        },
      ],
      ['BulkUpdateRecord', 'Projets', [1, 2], { Etat: ['Ouvert', 'Secret'], Salaire: [42000, 18500.5] }],
      [
        'BulkAddRecord',
        'Projets',
        Array(58).fill(null),
        { Nom: Array.from({ length: 58 }, (_, i) => `ligne-${i + 3}`), Salaire: Array(58).fill(1), Statut: Array(58).fill('Ok') },
      ],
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
      await $('#pp-data').check();
      const projets = 'section[data-table="Projets"]';
      await $(`${projets} tbody tr.row`).first().waitFor();

      // Les nombres comme Grist les écrit : devise et langue du document.
      const salaires = (await $(`${projets} td[data-cc="Projets|Salaire"]`).allTextContents()).map(plain);
      assert.equal(salaires[0], '42 000,00 €');
      assert.equal(salaires[1], '18 500,50 €');
      // Les choix prennent les couleurs du document ; sans couleur, le gris de Grist.
      const colors = await $(`${projets} td[data-cc="Projets|Etat"] .cellchip`).evaluateAll(chips =>
        chips.map(c => getComputedStyle(c).backgroundColor),
      );
      assert.equal(colors[1], 'rgb(255, 0, 0)', 'la couleur du choix « Secret »');
      assert.notEqual(colors[0], colors[1], "un choix sans couleur n'a pas celle d'un autre");

      // Un gros tableau : quinze lignes d'abord, « Afficher 50 de plus », un filtre.
      assert.equal(await $(`${projets} tbody tr.row:not(.newrow)`).count(), 15);
      assert.match(await $(`${projets} .more`).innerText(), /60 lignes/);
      await $(`${projets} button[data-more="Projets"]`).click();
      await $(`${projets} tbody tr.row:not(.newrow)`).nth(59).waitFor();
      assert.equal(
        await $(`${projets} tbody tr.row:not(.newrow)`).count(),
        60,
        "tout est affiché après « Afficher 50 de plus » (il n'en restait que 45)",
      );
      await $(`${projets} .rowfilter`).fill('ligne-33');
      await $(`${projets} .rowfilter`).press('Enter');
      await $(`${projets} .more`).filter({ hasText: 'contiennent « ligne-33 »' }).waitFor();
      assert.equal(await $(`${projets} tbody tr.row:not(.newrow)`).count(), 1, 'le filtre garde les lignes qui contiennent le mot');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
