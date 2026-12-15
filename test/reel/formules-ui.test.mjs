// Les colonnes calculées dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : en regardant comme les éditeurs, l'en-tête d'une colonne qui lit une table fermée porte un
// repère (dit dans son info-bulle), une ligne sous la table mène à la relecture, et le correctif cache la colonne pour eux sans rien appliquer avant « Valider ».
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, plain, root, skip } from './aides.mjs';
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
    ['AddVisibleColumn', 'Projets', 'Prime', { type: 'Numeric', isFormula: true, formula: 'Salaires.lookupOne(Nom=$Nom).Montant / 10' }],
    ['AddVisibleColumn', 'Projets', 'Double', { type: 'Numeric', isFormula: true, formula: '$Budget * 2' }],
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
      // La page se redessine à l'image suivante : on attend que le repère des éditeurs soit parti avant de compter (sinon on lit l'ancien dessin).
      await section.locator('th.has-leak').first().waitFor({ state: 'detached' });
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
      assert.match(await bar.innerText(), /1 colonne calculée montre ce qui est fermé/);
      assert.match(await bar.getAttribute('title'), /« Prime »/);
      await shot('formules-reperes');

      await bar.locator('button').click();
      await $('#pp-lint').waitFor();
      const item = $('#pp-lint li.lintpt[data-code="formula-leak"]');
      assert.match(await item.locator('.ls-kind').innerText(), /colonnes calculées/i, 'la famille du point');
      assert.equal(
        plain(await item.locator('.ttl').innerText()),
        '« Prime » de « Projets » recopie des données fermées',
        'le titre court de la liste',
      );
      assert.equal(await item.locator('.ls-sub').innerText(), '1 colonne · éditeurs, lecteurs', 'combien, et pour qui');
      assert.match(
        await item.locator('.ls-item').getAttribute('title'),
        /Les éditeurs et les lecteurs lisent, dans « Projets », des données qui leur sont fermées/,
        'la phrase entière en info-bulle',
      );
      const detail = $('#pp-lint .ls-detail[data-code="formula-leak"]');
      assert.match(await detail.locator('.lvl').innerText(), /Danger/);
      assert.equal(
        plain(await detail.locator('.ls-h').innerText()),
        'Les éditeurs et les lecteurs lisent, dans « Projets », des données qui leur sont fermées',
        'qui lit quoi, où : une phrase',
      );
      assert.match(
        plain(await detail.locator('.ls-lead').innerText()),
        /Ces données viennent de « Salaires » : 1 colonne de « Projets » la recopie avec une formule\./,
      );
      const flow = detail.locator('.lf-flow');
      assert.match(await flow.locator('.lf-node.is-closed').innerText(), /Salaires/, 'la case « fermé »');
      assert.match(await flow.locator('.lf-node.is-cols').innerText(), /1 colonne de « Projets »/, 'la case « colonnes »');
      assert.deepEqual(await flow.locator('.lf-node.is-who .lf-name').allInnerTexts(), ['les éditeurs', 'les lecteurs'], 'la case « qui »');
      const source = detail.locator('.lf-src');
      assert.match(
        await source.locator('.lf-src-h').innerText(),
        /Va chercher dans « Salaires »\s*table fermée\s*1 colonne/,
        'la source fermée, et combien de colonnes la lisent',
      );
      assert.equal(await source.locator('.lf-col').innerText(), 'Prime', 'la colonne qui la lit');
      assert.equal(await source.locator('.lf-code').innerText(), 'Salaires.lookupOne(Nom=$Nom).Montant / 10', 'sa formule');
      assert.deepEqual(await source.locator('.lf-code mark').allInnerTexts(), ['Salaires'], 'ce qui est fermé est marqué dans la formule');
      assert.match(
        await detail.locator('.ls-why').innerText(),
        /lit la colonne lit aussi ce qu'elle est allée chercher/,
        "l'explication est écrite à droite",
      );
      await shot('formules-relecture');

      await detail.locator('button.fix').click();
      await $('#pp-lint li.lintpt[data-code="formula-leak"]').waitFor({ state: 'detached' });
      await $('#pp-lint-close').click();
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
