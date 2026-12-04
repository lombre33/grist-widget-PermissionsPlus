// Les sauvegardes décrites et relues dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : la description se tape dans le volet « ce qui change pour qui »
// (et reste quand le volet se redessine), elle titre la sauvegarde, la ligne se déplie sur ce qui a changé (aussi pour une sauvegarde plus ancienne), « Simuler » ne change rien
// dans Grist, « Abandonner la simulation » la laisse, « Revenir à ces règles » ouvre le volet puis applique, et l'écran passe les mesures d'accessibilité.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();
const DESCRIPTION = 'Rouvrir les fournisseurs aux éditeurs';

test('décrire une sauvegarde, la relire, la simuler sans rien appliquer, puis y revenir', { skip, timeout: 240000 }, async () => {
  const { owner, rh } = await people(`sv-${run}`, ['owner', 'rh']);
  const doc = await lab.newDoc(owner, `sauvegardes-ui-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList' },
      ],
    ],
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
    ['AddTable', 'Fournisseurs', [{ id: 'Nom', type: 'Text' }]],
    ['BulkAddRecord', 'Fournisseurs', [null], { Nom: ['x'] }],
  ]);
  await lab.share(owner, doc, { [rh.email]: 'editors' });
  await lab.setRules(owner, doc, [
    ['Fournisseurs', '*', 'user.Access == OWNER', '+R'],
    ['Fournisseurs', '*', '', '-R'],
  ]);
  assert.equal((await lab.records(rh, doc, 'Fournisseurs')).status, 403, 'départ : la table est fermée aux éditeurs');
  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    const { page, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });

    // 1. Rétablir « Fournisseurs » pour les éditeurs, « Valider » : le volet propose de décrire le changement.
    await $('[data-restore="Fournisseurs"]').click();
    await $('#pp-validate').click();
    await $('#pp-impact').waitFor();
    const note = $('#pp-impact-note');
    assert.match(await $('.imp-note').innerText(), /Décrire ce changement/);
    assert.equal(await note.inputValue(), '', 'facultatif : vide au départ');
    assert.match(await note.getAttribute('placeholder'), /^Ex\. :/);
    assert.equal(await note.getAttribute('maxlength'), '140');
    await note.fill(DESCRIPTION);
    await $('#pp-impact-ack').check(); // le volet se redessine : la description reste, et le point d'insertion aussi
    assert.equal(await $('#pp-impact-note').inputValue(), DESCRIPTION, 'la description survit au redessin du volet');
    await $('#pp-impact-note').focus();
    await page.keyboard.press('End');
    await page.keyboard.type(' !');
    assert.equal(await $('#pp-impact-note').inputValue(), `${DESCRIPTION} !`, 'on peut taper à la suite');
    await $('#pp-impact-note').fill(DESCRIPTION);
    await shot('sauvegardes-description');
    await $('#pp-impact-apply').click();
    await page.waitForTimeout(4000);
    await $('.status.good').waitFor({ timeout: 30000 });
    assert.equal((await lab.records(rh, doc, 'Fournisseurs')).status, 200, 'Grist a rouvert la table aux éditeurs');

    // 2. L'onglet « Sauvegardes et modèles » : la description titre la sauvegarde, avec sa date, ses règles et le nombre de changements.
    await $('#pp-open-rules').click();
    await $('[data-tab="saves"]').click();
    const item = $('.item[data-save]').first();
    await item.waitFor();
    assert.equal(await item.locator('b').innerText(), DESCRIPTION);
    assert.match(await item.locator('small').innerText(), /\d{2}\/\d{2}\/\d{4}.* · \d+ règles? · 1 changement$/);
    assert.equal(await $('.item .nodesc').count(), 0);

    // 3. La ligne se déplie sur ce qui a changé.
    assert.equal(await item.locator('details.recap').getAttribute('open'), null, 'repliée au départ');
    await item.locator('details.recap summary').click();
    assert.match(await item.locator('.recap-list li').first().innerText(), /^Retirer une règle \(Table Fournisseurs/);
    assert.equal(await item.locator('.recap-how').count(), 0, 'une sauvegarde décrite dit ses changements : rien à déduire');
    assert.match(await item.locator('button', { hasText: 'Simuler' }).getAttribute('title'), /rien n'est appliqué/);

    // 4. Une sauvegarde plus ancienne, sans changements gardés : on les retrouve en comparant avec la suivante.
    await lab.apply(owner, doc, [
      [
        'AddRecord',
        'PermissionsPlus',
        null,
        {
          Type: 'sauvegarde',
          Nom: 'Avant application',
          Date: '2026-11-30T10:00:00.000Z',
          Contenu: JSON.stringify({ resources: [], rules: [] }),
        },
      ],
    ]);
    await page.reload();
    await $('section.wg').first().waitFor({ timeout: 30000 });
    await $('#pp-open-rules').click();
    await $('[data-tab="saves"]').click();
    const old = $('.item[data-save]').nth(1);
    await old.waitFor();
    assert.equal(await old.locator('b').innerText(), 'Avant application');
    assert.doesNotMatch(
      await old.locator('small').innerText(),
      /changement/,
      "pas de nombre de changements : la sauvegarde n'en a rien gardé",
    );
    await old.locator('details.recap summary').click();
    await old.locator('.recap-list li').first().waitFor();
    assert.match(await old.locator('.recap-how').innerText(), /Déduit en comparant avec la sauvegarde suivante/);
    assert.match(await old.locator('.recap-list li').first().innerText(), /^Ajouter une règle \(/);

    // Les mesures d'accessibilité de l'onglet, une ligne dépliée comprise.
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    const found = await page.frameLocator(`iframe[src^="${server.url}"]`).first().locator('body').evaluate(MEASURE);
    assert.deepEqual(
      found,
      { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
      "l'onglet des sauvegardes respecte les mesures d'accessibilité",
    );
    await shot('sauvegardes-onglet');

    // 5. « Simuler » : le document est montré avec les règles de la sauvegarde, la bannière le dit, Grist ne change pas.
    const newest = $('.item[data-save]').first();
    await newest.locator('button', { hasText: 'Simuler' }).click();
    await $('#pp-restore-note').waitFor();
    const banner = await $('#pp-restore-note').innerText();
    assert.equal(banner, `Simulation de « ${DESCRIPTION} » : rien n'est appliqué.`);
    // Les numéros de règles supprimées sont repris par Grist pour les règles ajoutées ensuite : la règle rétablie se lit « Ajouté » ou « Modifié » selon le numéro qu'elle retrouve.
    await $('.rr.st-new, .rr.st-mod').first().waitFor();
    assert.equal((await lab.records(rh, doc, 'Fournisseurs')).status, 200, 'simuler ne ferme rien dans Grist');
    await shot('sauvegardes-simulation');

    // 6. « Abandonner la simulation » la laisse : plus de bannière, plus de changement à valider.
    await $('#pp-restore-abandon').click();
    await $('#pp-restore-note').waitFor({ state: 'detached' });
    assert.equal(await $('#pp-validate').isDisabled(), true, 'rien à valider');

    // 7. « Revenir à ces règles » : le volet « ce qui change pour qui » s'ouvre (la table se referme), puis « Appliquer » applique.
    await $('[data-tab="saves"]').click();
    await $('.item[data-save]').first().locator('button', { hasText: 'Simuler' }).click();
    await $('#pp-restore-go').click();
    await $('#pp-impact').waitFor();
    assert.match(await $('.imp-group.closes h4').innerText(), /Ce qui se ferme/);
    assert.equal(await $('#pp-impact-note').inputValue(), '', 'la description du retour est à écrire de nouveau');
    await $('#pp-impact-apply').click();
    await page.waitForTimeout(4000);
    await $('.status.good').waitFor({ timeout: 30000 });
    assert.equal((await lab.records(rh, doc, 'Fournisseurs')).status, 403, 'la table est de nouveau fermée aux éditeurs');

    // 8. Le retour a laissé sa propre sauvegarde, « Sans description », en tête.
    await $('#pp-open-rules').click();
    await $('[data-tab="saves"]').click();
    await $('.item[data-save]').first().locator('b.nodesc').waitFor();
    assert.equal(await $('.item[data-save]').first().locator('b').innerText(), 'Sans description');
    // Sans description, la bannière dit la sauvegarde par sa date.
    await $('.item[data-save]').first().locator('button', { hasText: 'Simuler' }).click();
    assert.match(await $('#pp-restore-note').innerText(), /^Simulation de la sauvegarde du \d{2}\/\d{2}\/\d{4}.* : rien n'est appliqué\.$/);
    await $('#pp-restore-abandon').click();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
