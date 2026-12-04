// « Valider » dans un vrai Grist, ouvert comme le fait une personne (ouverture simple, un changement, un clic sur « Valider ») : il s'ouvre, et quand quelque chose l'en empêche, l'écran le dit
// avec le geste qui lève l'obstacle. Mesuré le 04/12 chez un utilisateur : la table des sauvegardes « PermissionsPlus » supprimée à la main laissait sa règle de protection dans le document ;
// Grist refuse alors tout changement de règles (« Invalid tables in rules ») et « Valider » restait éteint sans un mot. 472 essais passaient : aucun ne posait un changement dans un document dans cet état.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { openWidget, newRun, skip, startLab, storeSimulating } from './aides.mjs';
import { validate } from '../../js/app/actions/apply.js';

const run = newRun();
const SALAIRE = 'section[data-table="Projets"] th[data-col="Salaire"]';

// Cacher la colonne « Salaire » aux éditeurs (le premier geste d'une personne), puis attendre que la barre du bas compte le changement.
async function hideSalaire({ $, page }) {
  await $(SALAIRE).first().hover();
  await $('#pp-float .fb[data-effect="hide"]').click();
  await page.mouse.move(5, 5);
  await $('footer.bot .status', { hasText: '1 changement en attente' }).waitFor();
}

// « Valider », « Appliquer », puis le message « Appliqué ».
async function validateAndApply($) {
  await $('#pp-validate').click();
  await $('#pp-impact').waitFor();
  if (await $('#pp-impact-ack').count()) await $('#pp-impact-ack').check();
  await $('#pp-impact-apply').click();
  await $('.status.good').waitFor({ timeout: 40000 });
}

const resourcesOf = async (owner, doc) => (await lab.metaTable(owner, doc, '_grist_ACLResources')).map(r => r.tableId);

test("ouverture simple, un changement, « Valider » : le volet s'ouvre et le changement s'applique", { skip, timeout: 240000 }, async () => {
  const { owner, stag, doc, server, browser } = await startLab(`vb1-${run}`, `valider-simple-${run}`);
  try {
    const { ctx, $, page, errors } = await openWidget(browser, { server, doc, who: owner });
    await hideSalaire({ $, page });
    assert.equal(await $('#pp-validate').getAttribute('aria-disabled'), null, '« Valider » est libre');
    assert.equal(await $('#pp-blocked-why').count(), 0, 'aucune raison à dire');
    await validateAndApply($);
    const columns = Object.keys((await lab.records(stag, doc, 'Projets')).json.records[0].fields);
    assert.ok(!columns.includes('Salaire'), 'le stagiaire ne lit plus « Salaire »');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    await server.close?.();
  }
});

test(
  'la table des sauvegardes supprimée à la main : sa règle orpheline est retirée avec le changement, et dite',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, doc, server, browser } = await startLab(`vb2-${run}`, `valider-orpheline-${run}`);
    try {
      // Une première application avec sauvegarde crée la table « PermissionsPlus » et sa règle ; la personne supprime ensuite la table.
      const first = await storeSimulating(owner, doc);
      first.store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Statut' });
      assert.equal((await validate(first.store, first.port, { backup: true })).ok, true);
      assert.ok((await resourcesOf(owner, doc)).includes('PermissionsPlus'), 'la règle de protection est posée');
      assert.equal((await lab.apply(owner, doc, [['RemoveTable', 'PermissionsPlus']])).status, 200);
      assert.ok(
        (await resourcesOf(owner, doc)).includes('PermissionsPlus'),
        "Grist garde la règle de la table supprimée : c'est l'état qui bloquait tout",
      );
      // Sans le correctif, Grist refuse : le test dit le fait mesuré.
      const refused = await lab.apply(owner, doc, [
        ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: '', permissionsText: '+R', rulePos: 99 }],
      ]);
      assert.notEqual(refused.status, 200);

      const { ctx, $, page, errors } = await openWidget(browser, { server, doc, who: owner });
      await hideSalaire({ $, page });
      assert.equal(await $('#pp-validate').getAttribute('aria-disabled'), null, '« Valider » reste libre malgré la règle orpheline');
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      assert.match(
        await $('#pp-impact-repair').innerText(),
        /« PermissionsPlus » \(supprimée du document\) est retirée en même temps/,
        "la réparation est dite avant d'appliquer",
      );
      if (await $('#pp-impact-ack').count()) await $('#pp-impact-ack').check();
      await $('#pp-impact-apply').click();
      await $('.status.good').waitFor({ timeout: 40000 });
      const columns = Object.keys((await lab.records(stag, doc, 'Projets')).json.records[0].fields);
      assert.ok(!columns.includes('Salaire'), 'le changement est appliqué');
      assert.equal(
        (await lab.records(stag, doc, 'PermissionsPlus')).status,
        403,
        'la table des sauvegardes, recréée, est de nouveau fermée aux éditeurs',
      );
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);

test(
  'une règle sur une table disparue : « Valider » dit pourquoi, « Réparer » le libère, Grist accepte',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, doc, server, browser } = await startLab(`vb3-${run}`, `valider-cassee-${run}`);
    try {
      await lab.apply(owner, doc, [['AddTable', 'Vieille', [{ id: 'Note', type: 'Text' }]]]);
      await lab.setRules(owner, doc, [['Vieille', '*', 'user.Access == EDITOR', '-D']]);
      assert.equal((await lab.apply(owner, doc, [['RemoveTable', 'Vieille']])).status, 200);

      const { ctx, $, page, errors } = await openWidget(browser, { server, doc, who: owner });
      await hideSalaire({ $, page });
      // L'état, sans rien ouvrir : le bouton est éteint pour les lecteurs d'écran, la barre dit la raison et le geste.
      assert.equal(await $('#pp-validate').getAttribute('aria-disabled'), 'true');
      assert.equal(await $('#pp-validate').isDisabled(), true);
      assert.match(
        await $('#pp-blocked-why').innerText(),
        /« Valider » est éteint : une règle du document vise la table « Vieille », qui n'existe plus/,
      );
      assert.equal((await $('#pp-blocked-fix').innerText()).trim(), 'Réparer');
      assert.match(await $('#pp-validate').getAttribute('title'), /Cliquez sur « Réparer »/);
      assert.equal(await $('#pp-validate').getAttribute('aria-describedby'), 'pp-blocked-why');
      // Un clic sur le bouton éteint ne reste pas muet : le message complet, avec le geste.
      await $('#pp-validate').click({ force: true });
      await $('footer.bot .status.warn', { hasText: 'Grist refuserait tout changement de règles' }).waitFor();
      assert.equal(await $('#pp-impact').count(), 0, "le volet ne s'ouvre pas tant que la règle n'est pas réparée");
      await $('footer.bot .status .lk', { hasText: 'Réparer' }).click();
      // Réparé : « Valider » est libre, la raison disparaît, et l'application passe chez Grist.
      await $('#pp-validate:not([aria-disabled="true"])').waitFor();
      assert.equal(await $('#pp-blocked-why').count(), 0);
      await validateAndApply($);
      assert.ok(!(await resourcesOf(owner, doc)).includes('Vieille'), 'la règle cassée est partie du document');
      const columns = Object.keys((await lab.records(stag, doc, 'Projets')).json.records[0].fields);
      assert.ok(!columns.includes('Salaire'), 'le changement est appliqué');
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
