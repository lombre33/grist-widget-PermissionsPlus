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
  await $('#pp-status', { hasText: '1 changement en attente' }).waitFor();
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
        /La table des sauvegardes a été supprimée du document : sa règle est retirée en même temps/,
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
      // L'essentiel d'abord, le reste derrière « Détails », qui reste déplié quand l'écran se redessine.
      const bubble = $('footer.bot .status.warn');
      const details = bubble.locator('details.long');
      assert.doesNotMatch(await bubble.innerText(), /en même temps que vos changements/, 'les détails sont repliés');
      await details.locator('summary').click();
      assert.match(await bubble.innerText(), /Cette règle sera retirée en même temps que vos changements/);
      await $('#pp-open-matrix').click();
      await $('.mx-wrap').waitFor();
      assert.equal(await details.evaluate(el => el.open), true, 'toujours déplié après un redessin');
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

// Le lien vers la table des personnes (« propriété d'utilisateur » de Grist) dont la table ou la colonne a été supprimée : Grist refuse alors tout changement de règles
// (« Invalid columns in User Attribute rules: Personnes.Email », mesuré le 04/12). Avant, le widget ne le voyait pas : « Valider » restait éteint sans un mot.
for (const [label, kill, said, via] of [
  [
    'la colonne des e-mails supprimée',
    [['RemoveColumn', 'Personnes', 'Email']],
    /vise la colonne « Email » de « Personnes », qui n'existe plus/,
    'barre',
  ],
  ['la table des personnes supprimée', [['RemoveTable', 'Personnes']], /vise la table « Personnes », qui n'existe plus/, 'panneau'],
]) {
  test(
    `le lien vers les personnes, ${label} : « Valider » dit pourquoi, « Réparer » retire le lien, Grist accepte`,
    { skip, timeout: 300000 },
    async () => {
      const { owner, stag, doc, server, browser } = await startLab(`vb4-${run}-${label.length}`, `valider-lien-${run}-${label.length}`);
      try {
        await lab.setRules(owner, doc, [['Projets', 'Statut', 'user.Access == EDITOR and "RH" not in user.Personne.Groupes', '-R']]);
        assert.equal((await lab.apply(owner, doc, kill)).status, 200);
        const refused = await lab.apply(owner, doc, [
          ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: '', permissionsText: '+R', rulePos: 99 }],
        ]);
        assert.notEqual(refused.status, 200, 'Grist refuse en effet : le lien vise une table ou une colonne disparue');

        const { ctx, $, page, errors } = await openWidget(browser, { server, doc, who: owner });
        await hideSalaire({ $, page });
        assert.equal(await $('#pp-validate').getAttribute('aria-disabled'), 'true');
        assert.match(await $('#pp-blocked-why').innerText(), said);
        assert.equal((await $('#pp-blocked-fix').innerText()).trim(), 'Réparer');
        await $('#pp-validate').click({ force: true });
        await $('footer.bot .status.warn', { hasText: 'Grist refuserait tout changement de règles' }).waitFor();
        // Le geste est dit à deux endroits : dans la barre du bas, et dans le panneau « Règles d'accès » (la bannière disparaît une fois le lien retiré du brouillon).
        if (via === 'barre') await $('footer.bot .status .lk', { hasText: 'Réparer' }).click();
        else {
          await $('#pp-open-rules').click();
          await $('#pp-repair').click();
          await $('#pp-open-rules').click();
          assert.equal(await $('#pp-repair').count(), 0, 'plus rien à réparer : la bannière part');
        }
        await $('#pp-validate:not([aria-disabled="true"])').waitFor();
        assert.equal(await $('#pp-blocked-why').count(), 0);
        await validateAndApply($);
        const links = (await lab.metaTable(owner, doc, '_grist_ACLRules')).filter(r => r.userAttributes);
        assert.equal(links.length, 0, 'le lien cassé est parti du document');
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
}
