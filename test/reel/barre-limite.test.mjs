// La barre « Limité » sous une table, dans un vrai Grist (Playwright) : une seule ligne qui résume ce qui est caché (« 1 ligne cachée par 1 règle · 1 colonne cachée »), « Tout rétablir » sur la même ligne,
// le détail en phrases au dépliage (une ligne par règle, qu'un clic rétablit, rangées sous le public qu'elles visent) ; le dépliage se garde d'un dessin à l'autre.
// La barre dit pour qui elle parle (« Limité pour le groupe Stagiaires ») et, au dépliage, qui chaque règle vise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAsStagiaires, newRun, openLimits, openWidget, skip, startLab } from './aides.mjs';
import * as lab from './lab.mjs';

const run = newRun();

test(
  'la barre « Limité » : un résumé d’une ligne, « Tout rétablir », le détail en phrases au dépliage',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`bl-${run}`, `barre-limite-${run}`);
    try {
      const { $, errors, shot } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      const section = 'section[data-table="Projets"]';
      assert.equal(await $(`${section} .hbar`).count(), 0, 'rien de limité : pas de barre');

      // Une colonne cachée, puis les lignes « Secret » cachées.
      await $(`${section} th[data-col="Salaire"]`).first().hover();
      await $('#pp-float .fb[data-effect="hide"]').click();
      await $(`${section} td.cell`, { hasText: 'Secret' }).click();
      await $('#pp-float .fcap', { hasText: 'Statut' }).waitFor();
      await $('#pp-float .fb[data-effect="hide"]').click();
      const toggle = $(`${section} .hsumbtn`);
      await $(`${section} .hsumbtn .hsum`, { hasText: '1 ligne cachée par 1 règle · 1 colonne cachée' }).waitFor();

      // Une seule ligne, détail fermé : pas de pastille, « Tout rétablir » à côté du résumé.
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await $(`${section} .hbar .hrow`).count(), 0, 'le détail est fermé');
      const heights = await $(`${section} .hbar`).evaluate(bar => bar.getBoundingClientRect().height);
      assert.ok(heights < 40, `la barre tient sur une ligne (${heights} px)`);
      await $(`${section} .hbar .hall`, { hasText: 'Tout rétablir' }).waitFor();
      assert.match(await toggle.getAttribute('title'), /Cachées quand Statut est égal à « Secret »/, 'le survol dit le détail en phrases');
      assert.equal(
        (await $(`${section} .hbar .hlt`).innerText()).trim(),
        'Limité pour le groupe Stagiaires',
        'la barre dit pour qui elle parle',
      );
      assert.match(
        await toggle.getAttribute('title'),
        /^Limité pour une personne du groupe « Stagiaires » \(éditeur\) : /,
        'le survol dit aussi le rôle regardé',
      );
      await shot('barre-limite-fermee');

      // Le détail : une phrase par règle, une ligne chacune.
      await toggle.click();
      await $(`${section} .hlist .hrow`).first().waitFor();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.deepEqual(await $(`${section} .hlist .hct`).allInnerTexts(), [
        'Colonne Salaire cachée',
        'Cachées quand Statut est égal à « Secret »',
      ]);
      assert.deepEqual(await $(`${section} .hlist .hn`).allInnerTexts(), ['', '1 ligne'], 'le nombre de lignes est à droite de sa règle');
      assert.deepEqual(
        await $(`${section} .hlist .hwho`).allInnerTexts(),
        ['Pour les personnes du groupe « Stagiaires »'],
        'les deux règles visent le même public : il est dit une fois, au-dessus',
      );
      await $(`${section} .hlist .hrow`, { hasText: 'Cachées quand' }).hover();
      await $(`${section} .hlist .hrow`, { hasText: 'Cachées quand' }).locator('.hrest .rt').waitFor();
      assert.ok(
        (await $(`${section} .hlist .hrow`, { hasText: 'Cachées quand' })
          .locator('.hrest .rt')
          .evaluate(e => e.getBoundingClientRect().width)) > 20,
        '« Rétablir » se lit au survol de la ligne',
      );
      await shot('barre-limite-ouverte');

      // Un clic sur une phrase rétablit cette règle seulement ; le dépliage reste.
      await $(`${section} .hlist .hrow`, { hasText: 'Colonne Salaire cachée' }).locator('.hrest').click();
      await $(`${section} .hsumbtn .hsum`, { hasText: /^1 ligne cachée par 1 règle$/ }).waitFor();
      assert.equal(await $(`${section} .hsumbtn`).getAttribute('aria-expanded'), 'true', 'le dépliage se garde');
      assert.equal(await $(`${section} .hlist .hrow`).count(), 1);
      assert.equal((await $(`${section} .hbar .hall`).innerText()).trim(), 'Rétablir', 'une seule règle : « Rétablir »');

      // « Tout rétablir » vide la barre.
      await $(`${section} .hbar .hall`).click();
      await $(`${section} .hbar`).waitFor({ state: 'detached' });
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);

test(
  'la barre « Limité » dit, pour chaque règle du document, qui elle vise (pas seulement le type regardé)',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`bq-${run}`, `barre-limite-qui-${run}`);
    try {
      // Deux règles écrites à la main, qui ne visent pas les mêmes personnes : le groupe Stagiaires, puis tout le monde sauf les propriétaires.
      await lab.setRules(owner, doc, [
        ['Projets', '*', 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes and $Statut == "Secret"', '-R'],
        ['Projets', '*', 'user.Access != OWNER and $Salaire > 15', '-U'],
      ]);
      const { $, errors, shot } = await openWidget(browser, { server, doc, who: owner });
      // La table des personnes est déjà reliée par les règles du document : on regarde le groupe tout de suite.
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('#pp-data').check();
      const section = 'section[data-table="Projets"]';
      await $(`${section} tbody tr.row`).first().waitFor();
      await openLimits($, 'Projets');
      assert.deepEqual(
        await $(`${section} .hlist .hwho`).allInnerTexts(),
        ['Pour les personnes du groupe « Stagiaires »', 'Pour tout le monde sauf les propriétaires'],
        'chaque public a son titre, dans l’ordre des règles',
      );
      const groups = await $(`${section} .hlist .hgroup`).evaluateAll(nodes =>
        nodes.map(n => ({ who: n.querySelector('.hwho').textContent, lines: [...n.querySelectorAll('.hct')].map(c => c.textContent) })),
      );
      assert.deepEqual(groups, [
        { who: 'Pour les personnes du groupe « Stagiaires »', lines: ['Cachées quand Statut est égal à « Secret »'] },
        { who: 'Pour tout le monde sauf les propriétaires', lines: ['Non modifiables quand Salaire est supérieur à 15'] },
      ]);
      // Retirer une règle du document vaut pour tous ceux qu'elle vise : le bouton le dit avant le clic.
      const second = $(`${section} .hlist .hrow`, { hasText: 'Non modifiables' }).locator('.hrest');
      assert.match(await second.getAttribute('title'), /elle vise tout le monde sauf les propriétaires/);
      await shot('barre-limite-qui');

      // Regardé comme « les éditeurs » (rôle), la règle du groupe ne les vise pas : un seul public.
      await $('button.pc[data-persona="role:editors"]').click();
      await $(`${section} .hbar .hlt`, { hasText: 'Limité pour les éditeurs' }).waitFor();
      await openLimits($, 'Projets');
      assert.deepEqual(await $(`${section} .hlist .hwho`).allInnerTexts(), ['Pour tout le monde sauf les propriétaires']);

      // La flèche de la barre la replie, sans que la souris bouge, puis la déplie de nouveau.
      const toggle = $(`${section} .hsumbtn`);
      await toggle.click();
      await $(`${section} .hlist`).waitFor({ state: 'detached', timeout: 3000 });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'la barre est repliée');
      await toggle.click();
      await $(`${section} .hlist`).waitFor();
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
