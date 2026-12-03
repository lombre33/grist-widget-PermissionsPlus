// « Condition… » sur l'en-tête d'une colonne, à l'écran, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : le bouton de la barre de la colonne ouvre la même fenêtre que
// « Condition… » d'une table (effets « Masquer cette colonne » / « Interdire de la modifier »), les lignes de condition sont alignées avec un « Retirer » sur chacune (la première aussi),
// « Et » / « Ou » se change d'un clic, la phrase du résultat suit la saisie, et le choix pose une pastille et rend la case concernée masquée ou en lecture seule. Le même cas, côté Grist : condition-colonne.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { lookAsStagiaires, newRun, openLimits, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();

// Pose une ligne de condition « colonne opérateur valeur » dans la fenêtre ouverte, à la ligne numéro `at` (à partir de 0).
async function setRow(dialog, at, { column, op, value }) {
  const row = dialog.locator('.crow').nth(at);
  await row.locator('select[aria-label="Colonne"]').selectOption(column);
  await row.locator('select[aria-label="Condition"]').selectOption(op);
  if (value !== undefined) await row.locator('input[aria-label="Valeur"]:not([hidden])').fill(value);
}

test(
  "Condition… sur l'en-tête d'une colonne : la fenêtre des lignes, des lignes de condition alignées avec « Retirer » partout, « Et » / « Ou », la phrase du résultat, la case masquée ou en lecture seule",
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`cc-${run}`, `condition-colonne-ui-${run}`);
    try {
      const { ctx, page, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      const dialog = $('#pp-form-modal');
      const validate = n => $('#pp-validate', { hasText: `Valider (${n + 1})` }).waitFor(); // relier la table des personnes compte pour un changement

      // Le bouton est dans la barre de la colonne, après « Cacher » et « Pas de modification ».
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      const button = $('#pp-float .fb[data-condition="column"]');
      await button.waitFor();
      assert.equal((await button.innerText()).trim(), 'Condition…');
      assert.match(await button.getAttribute('title'), /seulement sur les lignes où une condition est vraie/);
      assert.deepEqual(
        await $('#pp-float .fb').evaluateAll(list =>
          list.map(b => b.dataset.effect || (b.dataset.switch ? 'switch' : b.dataset.condition)),
        ),
        ['switch', 'hide', 'noupdate', 'column'],
        'à la suite des boutons ordinaires',
      );
      await button.click();
      await dialog.waitFor();
      assert.equal((await $('#pp-form-title').innerText()).trim(), 'Colonne « Salaire » de « Projets »');
      assert.deepEqual(await dialog.locator('label.radio span').allTextContents(), ['Masquer cette colonne', 'Interdire de la modifier']);
      assert.equal(await $('#pp-float').isHidden(), true, 'la barre se referme');

      // Une ligne, déjà avec « Retirer » ; la phrase et l'aperçu suivent la saisie.
      assert.equal(await dialog.locator('.crow').count(), 1);
      assert.equal(await dialog.locator('.crow .cdel').count(), 1, 'la première ligne a son « Retirer »');
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await $('#pp-cond-preview').filter({ hasText: '1 ligne sur 2' }).waitFor();
      await $('#pp-cond-sentence')
        .filter({
          hasText:
            'Masquer la colonne « Salaire » de « Projets » (sur les lignes où Statut est égal à « Secret ») pour le groupe « Stagiaires ».',
        })
        .waitFor();

      // Des lignes alignées : toutes les colonnes de la grille au même endroit, « Retirer » compris.
      await dialog.locator('button', { hasText: '+ Ajouter une condition' }).click();
      await dialog.locator('button', { hasText: '+ Ajouter une condition' }).click();
      await setRow(dialog, 1, { column: 'Nom', op: 'ne', value: 'a' });
      await setRow(dialog, 2, { column: 'Salaire', op: 'gt', value: '15' });
      const rows = dialog.locator('.crow');
      assert.equal(await rows.count(), 3);
      const boxes = async selector => {
        const out = [];
        for (let i = 0; i < 3; i++) out.push(await rows.nth(i).locator(selector).first().boundingBox());
        return out;
      };
      for (const selector of ['select[aria-label="Colonne"]', 'select[aria-label="Condition"]', '.cval', '.cdel']) {
        const found = await boxes(selector);
        assert.equal(new Set(found.map(b => Math.round(b.x))).size, 1, `${selector} : même abscisse sur les trois lignes`);
        assert.equal(new Set(found.map(b => Math.round(b.width))).size, 1, `${selector} : même largeur sur les trois lignes`);
      }
      assert.equal(await dialog.locator('.crow .cdel').count(), 3, 'un « Retirer » par ligne');
      await shot('condition-colonne-lignes-alignees');

      // « Si » devant la première, « Et » devant les autres ; un clic sur « Et » les passe tous en « Ou », et la phrase le dit.
      assert.equal(await rows.nth(0).locator('.cword').isVisible(), true);
      assert.equal(await rows.nth(0).locator('.cconn').isHidden(), true);
      assert.deepEqual(await dialog.locator('.cconn:visible').allInnerTexts(), ['Et', 'Et']);
      await dialog.locator('.cconn:visible').first().click();
      assert.deepEqual(await dialog.locator('.cconn:visible').allInnerTexts(), ['Ou', 'Ou']);
      await $('#pp-cond-sentence')
        .filter({ hasText: 'Statut est égal à « Secret » ou Nom est différent de « a » ou Salaire est supérieur à « 15 »' })
        .waitFor();
      await dialog.locator('.cconn:visible').first().click();
      await $('#pp-cond-sentence')
        .filter({ hasText: 'Statut est égal à « Secret » et Nom est différent de « a » et Salaire est supérieur à « 15 »' })
        .waitFor();

      // Retirer la première ligne : la suivante devient la première (« Si »). Retirer toutes les lignes laisse une ligne neuve.
      await rows.nth(0).locator('.cdel').click();
      assert.equal(await rows.count(), 2);
      assert.equal(await rows.nth(0).locator('.cword').isVisible(), true, 'la deuxième ligne devient la première');
      assert.equal(await rows.nth(0).locator('select[aria-label="Colonne"]').inputValue(), 'Nom');
      await rows.nth(0).locator('.cdel').click();
      await rows.nth(0).locator('.cdel').click();
      assert.equal(await rows.count(), 1, 'la fenêtre ne se vide jamais');
      assert.equal(await rows.nth(0).locator('.cdel').count(), 1);

      // « Interdire de la modifier » sur « Statut est égal à Secret » : la pastille dit les lignes, la case de la ligne « Secret » passe en lecture seule.
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await dialog.locator('label.radio', { hasText: 'Interdire de la modifier' }).click();
      await dialog.locator('button.pp-modal-primary').click();
      await validate(1);
      await openLimits($, 'Projets');
      await $('section[data-table="Projets"] .hrow', {
        hasText: 'Colonne Salaire non modifiable (sur les lignes où Statut est égal à « Secret »)',
      }).waitFor();
      await $('section[data-table="Projets"] td.cell.ro[data-cell$="|Salaire|2"]').waitFor();
      assert.equal(
        await $('section[data-table="Projets"] td.cell.ro[data-cell$="|Salaire|1"]').count(),
        0,
        "l'autre ligne reste modifiable",
      );
      assert.equal(await $('section[data-table="Projets"] td.cell.ro[data-cell$="|Nom|2"]').count(), 0, 'les autres colonnes aussi');
      await shot('condition-colonne-lecture-seule');

      // Le même choix posé deux fois ne s'ajoute pas deux fois.
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      await $('#pp-float .fb[data-condition="column"]').click();
      await dialog.waitFor();
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await dialog.locator('label.radio', { hasText: 'Interdire de la modifier' }).click();
      await dialog.locator('button.pp-modal-primary').click();
      await validate(1);

      // « Masquer cette colonne » sur la même condition : la case de la ligne « Secret » est masquée, et « Annuler le dernier » rend la case lisible.
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      await $('#pp-float .fb[data-condition="column"]').click();
      await dialog.waitFor();
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await dialog.locator('button.pp-modal-primary').click();
      await validate(2);
      await $('section[data-table="Projets"] td.cell.censored[data-cell$="|Salaire|2"]').waitFor();
      assert.equal(await $('section[data-table="Projets"] td.cell.censored[data-cell$="|Salaire|1"]').count(), 0);
      await $('#pp-undo').click();
      await validate(1);
      assert.equal(await $('section[data-table="Projets"] td.cell.censored').count(), 0, 'rien de masqué après « Annuler »');

      // Rien de tout cela n'a écrit dans le document : « Valider » n'a pas été touché ; aucune erreur dans la page.
      assert.deepEqual(errors, []);
      await page.keyboard.press('Escape');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  'des groupes entre parenthèses : « Statut est Secret ou (Nom est a et Salaire est au moins 20) », un « Retirer » par groupe et par ligne, une valeur qui manque se dit, la règle posée masque les bonnes cases',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`ccg-${run}`, `condition-groupes-ui-${run}`);
    try {
      await lab.apply(owner, doc, [
        ['AddRecord', 'Projets', null, { Nom: 'a', Salaire: 30, Statut: 'Ok' }],
        ['AddRecord', 'Projets', null, { Nom: 'z', Salaire: 50, Statut: 'Ok' }],
      ]);
      const { ctx, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      const dialog = $('#pp-form-modal');
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      await $('#pp-float .fb[data-condition="column"]').click();
      await dialog.waitFor();
      const inner = dialog.locator('.cgroup .crow');

      // Une ligne, puis un groupe : il se relie par « Et » (le niveau du dessus), ses lignes entre elles par « Ou », avec deux lignes neuves.
      await setRow(dialog, 0, { column: 'Statut', op: 'eq', value: 'Secret' });
      await dialog.locator('button', { hasText: '+ Groupe' }).click();
      assert.equal(await dialog.locator('.cgroup').count(), 1);
      assert.equal(await inner.count(), 2, 'deux lignes neuves dans le groupe');
      assert.deepEqual(await dialog.locator('.cgroup > .clead .cconn:visible').allInnerTexts(), ['Et']);
      assert.deepEqual(
        await dialog.locator('.cgroup .cbox .cconn:visible').allInnerTexts(),
        ['Ou'],
        "les lignes du groupe se relient par l'autre mot",
      );
      assert.equal(await dialog.locator('.cgroup > .cdel').count(), 1, 'le groupe a son « Retirer »');
      assert.equal(await dialog.locator('.cgroup .cbox .cdel').count(), 2, 'et chaque ligne du groupe aussi');

      // Une valeur manque (la deuxième ligne du groupe) : la fenêtre le dit et reste ouverte.
      await setRow(dialog, 1, { column: 'Nom', op: 'eq', value: 'a' });
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-form-modal .err').filter({ hasText: 'Complétez la condition : une valeur manque.' }).waitFor();
      assert.equal(await dialog.isVisible(), true, 'la fenêtre reste ouverte');
      await dialog.locator('.cgroup .crow').nth(1).locator('input[aria-label="Valeur"]:not([hidden])').fill('x');
      assert.equal(await dialog.locator('.err').count(), 0, "l'erreur disparaît dès qu'on change la saisie");

      // « Ou » devient « Et » dans le groupe, le niveau du dessus passe en « Ou » : Statut est Secret ou (Nom est a et Salaire est au moins 20).
      await dialog.locator('.cgroup .cbox .cconn:visible').click();
      const second = inner.nth(1);
      await second.locator('select[aria-label="Colonne"]').selectOption('Salaire');
      await second.locator('select[aria-label="Condition"]').selectOption('gte');
      await second.locator('input[aria-label="Valeur"]:not([hidden])').fill('20');
      await dialog.locator('.cgroup > .clead .cconn:visible').click();
      await $('#pp-cond-sentence')
        .filter({
          hasText:
            'Masquer la colonne « Salaire » de « Projets » (sur les lignes où Statut est égal à « Secret » ou (Nom est égal à « a » et Salaire est au moins « 20 »)) pour le groupe « Stagiaires ».',
        })
        .waitFor();
      await $('#pp-cond-preview').filter({ hasText: '2 lignes sur 4' }).waitFor(); // la ligne « Secret » et la ligne « a » à 30 ; pas « a » à 10, pas « z »
      await shot('condition-groupes');

      // Retirer une ligne du groupe en laisse une ; retirer la dernière retire le groupe ; la ligne du dessus reste.
      await dialog.locator('.cgroup .cbox .cdel').first().click();
      assert.equal(await inner.count(), 1);
      await dialog.locator('.cgroup .cbox .cdel').first().click();
      assert.equal(await dialog.locator('.cgroup').count(), 0, 'un groupe sans ligne disparaît');
      assert.equal(await dialog.locator('.conds > .clevel > .crow').count(), 1, 'la ligne du dessus est restée');

      // Remettre le groupe, et poser le choix : les cases des lignes 2 (Secret) et 3 (« a » à 30) sont masquées, pas celles des lignes 1 et 4.
      await dialog.locator('button', { hasText: '+ Groupe' }).click();
      await setRow(dialog, 1, { column: 'Nom', op: 'eq', value: 'a' });
      await inner.nth(1).locator('select[aria-label="Colonne"]').selectOption('Salaire');
      await inner.nth(1).locator('select[aria-label="Condition"]').selectOption('gte');
      await inner.nth(1).locator('input[aria-label="Valeur"]:not([hidden])').fill('20');
      // Le niveau du dessus est resté en « Ou » : le groupe neuf prend l'autre mot, « Et » : Statut est Secret ou (Nom est a et Salaire est au moins 20).
      assert.deepEqual(await dialog.locator('.cgroup > .clead .cconn:visible').allInnerTexts(), ['Ou']);
      assert.deepEqual(await dialog.locator('.cgroup .cbox .cconn:visible').allInnerTexts(), ['Et']);
      await dialog.locator('button.pp-modal-primary').click();
      await $('#pp-validate', { hasText: 'Valider (2)' }).waitFor();
      for (const id of [2, 3]) await $(`section[data-table="Projets"] td.cell.censored[data-cell$="|Salaire|${id}"]`).waitFor();
      for (const id of [1, 4])
        assert.equal(await $(`section[data-table="Projets"] td.cell.censored[data-cell$="|Salaire|${id}"]`).count(), 0);
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
