// Les colonnes calculées dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : en regardant comme les éditeurs, l'en-tête d'une colonne qui lit une table fermée porte un
// repère (dit dans son info-bulle), une ligne sous la table mène à la relecture, et le correctif cache la colonne pour eux sans rien appliquer avant « Valider ».
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

async function seed(owner, editor, doc) {
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Salaires',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Montant', type: 'Numeric' },
      ],
    ],
    ['BulkAddRecord', 'Salaires', [null, null], { Nom: ['alice', 'bob'], Montant: [1000, 2000] }],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Budget', type: 'Numeric' },
      ],
    ],
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['alice', 'bob'], Budget: [10, 20] }],
  ]);
  await lab.apply(owner, doc, [
    ['AddColumn', 'Projets', 'Prime', { type: 'Numeric', isFormula: true, formula: 'Salaires.lookupOne(Nom=$Nom).Montant / 10' }],
    ['AddColumn', 'Projets', 'Double', { type: 'Numeric', isFormula: true, formula: '$Budget * 2' }],
  ]);
  await lab.share(owner, doc, { [editor.email]: 'editors' });
  await lab.setRules(
    owner,
    doc,
    [
      ['Salaires', '*', 'user.Access == OWNER', '+R'],
      ['Salaires', '*', '', '-R'],
    ],
    null,
  );
}

test(
  'les éditeurs regardés : la colonne qui lit les salaires porte un repère, la ligne sous la table mène à la relecture, le correctif la cache',
  { skip, timeout: 180000 },
  async () => {
    const { owner, editor } = await people(`fu-${run}`, ['owner', 'editor']);
    const doc = await lab.newDoc(owner, `formules-ui-${run}`);
    await seed(owner, editor, doc);
    assert.equal(
      (await lab.records(editor, doc, 'Projets')).json.records[0].fields.Prime,
      100,
      'un éditeur lit bien la prime, calculée sur la table fermée',
    );
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      const section = $('section[data-table="Projets"]');
      await section.locator('th.col[data-col="Prime"]').waitFor();
      await $('button.pc[data-persona="owner"]').click();
      await section.locator('th.col[data-col="Prime"]').waitFor();
      assert.equal(await section.locator('th.has-leak').count(), 0, 'le propriétaire lit tout : aucun repère');
      assert.equal(await $('.lkbar').count(), 0);

      await $('button.pc[data-persona="role:editors"]').click();
      const prime = section.locator('th.col[data-col="Prime"]');
      await prime.locator('.leakmark').waitFor();
      assert.equal(await prime.getAttribute('data-leak'), 'danger');
      assert.match(
        await prime.getAttribute('title'),
        /Montre ce qui est fermé à ce type d'utilisateur : « Salaires » \(table fermée\)/,
        "l'info-bulle dit ce que la colonne lit",
      );
      assert.match(await prime.locator('.leakmark').getAttribute('aria-label'), /« Salaires »/, "et les lecteurs d'écran aussi");
      assert.equal(
        await section.locator('th.col[data-col="Double"] .leakmark').count(),
        0,
        'la colonne qui ne lit rien de fermé : aucun repère',
      );
      const bar = section.locator('.lkbar');
      assert.match(await bar.innerText(), /1 colonne calculée montre ce qui est fermé à ce type d'utilisateur/);
      assert.match(await bar.getAttribute('title'), /« Prime »/);
      await shot('formules-reperes');

      await bar.locator('button').click();
      await $('#pp-lint').waitFor();
      const point = $('#pp-lint li.lintpt[data-code="formula-leak"]');
      assert.match(await point.locator('.ttl').innerText(), /« Prime » \(Projets\) montre ce qui est fermé pour les éditeurs/);
      assert.match(await point.locator('.lvl').innerText(), /Danger/);
      assert.match(await point.locator('.cx', { hasText: 'Lisent' }).innerText(), /« Salaires » \(table fermée\)/);
      assert.match(
        await point.getAttribute('title'),
        /lit la colonne lit aussi ce qu'elle est allée chercher/,
        "le détail est dans l'info-bulle",
      );
      await shot('formules-relecture');

      await point.locator('button.fix').click();
      await $('#pp-lint li.lintpt[data-code="formula-leak"]').waitFor({ state: 'detached' });
      await $('#pp-open-lint').click();
      await section.locator('th.col[data-col="Double"]').waitFor();
      assert.equal(
        await section.locator('th.col[data-col="Prime"]').count(),
        0,
        'le correctif est au brouillon : la colonne est cachée aux éditeurs',
      );
      assert.equal(await $('.lkbar').count(), 0, 'plus de ligne sous la table');
      assert.equal(
        (await lab.records(editor, doc, 'Projets')).json.records[0].fields.Prime,
        100,
        "mais rien n'est appliqué : Grist n'a pas changé",
      );
      await shot('formules-corrigees');
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
