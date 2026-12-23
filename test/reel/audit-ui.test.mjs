// Les défauts relevés par l'audit UI/UX du 03/12/2026, dans un vrai Grist (Playwright) : la barre du haut ne saute plus au premier changement (« Abandonner le brouillon » est en bas, à côté du
// compte des changements), le panneau des types a un titre d'une ligne, les rôles se disent comme Grist en français (« Propriétaires et éditeurs », pas « Owners et Editors »), les messages vides
// des sauvegardes s'alignent comme les titres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAsStagiaires, newRun, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();

test(
  'barre du haut stable au premier changement, brouillon abandonné depuis le bas, titre court, rôles en français, messages vides alignés',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`au-${run}`, `audit-ui-${run}`);
    try {
      const { ctx, page, $, errors } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      const topHeight = async () => (await $('header.top').boundingBox()).height;

      // Le brouillon n'a qu'un changement (le lien vers « Personnes ») : la barre n'a pas de bouton « Abandonner » en haut, et poser un premier choix ne lui ajoute pas de rangée.
      const before = await topHeight();
      assert.equal(await $('header.top #pp-discard').count(), 0, "« Abandonner le brouillon » n'est plus dans la barre du haut");
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      await $('#pp-float .fb[data-effect="hide"]').click();
      await $('#pp-structure.is-risk').waitFor(); // la structure devient un point à voir avec le premier choix : c'est ce qui faisait passer la barre à trois rangées
      await page.mouse.move(5, 5);
      assert.equal(await topHeight(), before, 'la barre du haut garde sa hauteur : le tableau ne bouge pas sous le pointeur');

      // En bas, à côté de la phrase qui compte les changements ; un clic retire tout le brouillon.
      const discard = $('footer.bot #pp-discard');
      await discard.waitFor();
      assert.match(await $('footer.bot .pending').innerText(), /2 changements en attente/);
      assert.equal(await discard.innerText(), 'Abandonner');
      assert.equal(await discard.getAttribute('aria-label'), 'Abandonner le brouillon');
      const bottom = (await $('footer.bot').boundingBox()).height;
      assert.ok(bottom < 50, `la barre du bas tient sur une ligne : la phrase et le geste ne passent pas à la ligne (${bottom} px)`);
      await discard.click();
      await $('footer.bot #pp-discard').waitFor({ state: 'detached' });
      // Le lien vers « Personnes » part avec le brouillon : le groupe regardé n'existe plus, une bulle le dit une fois, au-dessus de la barre du bas.
      assert.match(await $('footer.bot .status').innerText(), /n'existe plus/);
      await $('footer.bot .status .close').click();
      await $('footer.bot .status').waitFor({ state: 'detached' });
      assert.equal(await $('footer.bot .pending').innerText(), '', 'sans changement, la barre du bas ne dit rien');
      assert.equal(await $('#pp-validate').isDisabled(), true, 'plus rien à valider');

      // Le panneau des types : un titre d'une ligne (la question va en infobulle), pas de « ? » seul sur la ligne suivante.
      await $('#pp-users').click();
      const title = $('.uph h3');
      await title.waitFor();
      assert.equal((await title.innerText()).trim(), "Types d'utilisateurs");
      assert.match(await title.getAttribute('title'), /Qui sont-ils/);
      await $('#pp-users').click();

      // Les règles par défaut de Grist et la colonne « Qui » disent les rôles comme Grist en français.
      await $('#pp-open-rules').click();
      const rules = await $('#pp-rules').innerText();
      assert.match(rules, /Propriétaires et éditeurs : tout est permis/);
      assert.match(rules, /Lecteurs : lecture seule/);
      assert.doesNotMatch(rules, /\b(Owners|Editors|Viewers)\b/, 'plus de rôle en anglais dans les phrases');

      // Rien de gardé : un seul bloc (icône, titre, phrase, bouton), et le bouton éteint dit pourquoi à côté de lui.
      await $('button', { hasText: 'Sauvegardes et modèles' }).first().click();
      await $('#pp-rules .empty h3', { hasText: "Rien n'est encore gardé" }).waitFor();
      assert.equal(await $('#pp-rules .empty').count(), 1);
      assert.equal(await $('#pp-rules .empty #pp-save-model').isDisabled(), true);
      assert.match(await $('#pp-save-model-why').innerText(), /Posez d'abord un changement/);
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);

test(
  'sous une table serrée par un panneau large, « Limité » et « Tout rétablir » ne se chevauchent pas',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`au2-${run}`, `audit-ui-serre-${run}`);
    try {
      const { ctx, page, $, errors } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      for (const col of ['Salaire', 'Statut']) {
        await page.mouse.move(5, 5);
        await $(`section[data-table="Projets"] th[data-col="${col}"]`).first().hover();
        await $('#pp-float .fb[data-effect="hide"]').click();
      }
      await $('section[data-table="Projets"] .hbar').waitFor();
      await $('#pp-open-matrix').click();
      await $('#pp-matrix').waitFor();
      await page.mouse.move(5, 5);
      const { stage, rects } = await $('section[data-table="Projets"] .hbar').evaluate(bar => ({
        stage: document.querySelector('.stage').getBoundingClientRect().width,
        rects: [...bar.children]
          .map(c => c.getBoundingClientRect())
          .map(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })),
      }));
      assert.ok(stage >= 200, `le faux Grist garde de la place à côté du panneau large (${stage} px)`);
      assert.equal(rects.length, 2, 'le résumé et « Tout rétablir »');
      const [a, b] = rects;
      const apart = a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
      assert.ok(apart, `« Limité » et « Tout rétablir » ne se recouvrent pas (${JSON.stringify(rects)})`);
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
