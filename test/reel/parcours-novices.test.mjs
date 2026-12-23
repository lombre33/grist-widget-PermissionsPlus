// Le parcours d'une personne qui découvre le widget, de bout en bout dans un vrai Grist (Playwright) : relier la table des personnes, regarder un groupe, cacher une colonne, changer d'avis
// (annuler, refaire, abandonner), appliquer, puis revenir à la sauvegarde. À chaque étape, ce que Grist rend vraiment à de vraies personnes est comparé à ce que le widget annonce.
// Mesuré à la main avant la sortie Alpha : « Abandonner » retirait le lien vers la table des personnes mais laissait le groupe regardé (une pastille qui ne menait nulle part,
// et les icônes répondaient « choisissez d'abord qui regarder »).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { lookAsStagiaires, newRun, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();
const columnsOf = async (who, doc) => Object.keys((await lab.records(who, doc, 'Projets')).json.records[0].fields);

test(
  "parcours : cacher une colonne à un groupe, changer d'avis, appliquer, revenir à la sauvegarde",
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, rh, doc, server, browser } = await startLab(`pn-${run}`, `parcours-${run}`);
    try {
      const { ctx, page, $, errors, shot } = await openWidget(browser, { server, doc, who: owner });
      const salaire = $('section[data-table="Projets"] th[data-col="Salaire"]');
      const hideSalaire = async () => {
        await salaire.first().hover();
        await $('#pp-float .fb[data-effect="hide"]').click();
        await page.mouse.move(5, 5);
      };
      const pending = () => $('footer.bot .pending').innerText();

      // 1. Relier la table des personnes et regarder les stagiaires : le lien est un changement du brouillon.
      await lookAsStagiaires($);
      assert.match(await pending(), /1 changement en attente/);
      await shot('parcours-1-stagiaires');

      // 2. « Abandonner » retire le lien : le groupe regardé n'existe plus, le widget le dit et regarde de nouveau les éditeurs.
      await $('footer.bot #pp-discard').click();
      await $('button.pc[aria-checked="true"]', { hasText: 'Éditeur' }).waitFor();
      assert.match(await $('footer.bot .status').innerText(), /n'existe plus/, 'la bulle du bas le dit');
      assert.equal(await $('button.pc[data-persona^="group:"]').count(), 0, 'plus de groupe proposé sans table des personnes');
      await $('footer.bot .status .lk', { hasText: 'Fermer' }).click();
      await $('footer.bot .status').waitFor({ state: 'detached' });
      await shot('parcours-2-abandonne');
      // Les icônes agissent sur les éditeurs, sans dire « choisissez d'abord » devant une pastille qui paraît choisie.
      await $('#pp-data').check();
      await $('section[data-table="Projets"] tbody tr.row').first().waitFor();
      await hideSalaire();
      assert.match(await pending(), /1 changement en attente/);
      await $('footer.bot #pp-discard').click();

      // 3. Annuler le dernier : le lien posé en premier part avec le groupe regardé ; refaire le rend.
      await lookAsStagiaires($);
      await $('#pp-undo').click();
      await $('button.pc[aria-checked="true"]', { hasText: 'Éditeur' }).waitFor();
      await $('#pp-redo').click();
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('section[data-table="Projets"] tbody tr.row').first().waitFor();

      // 4. Cacher « Salaire » aux stagiaires : rien n'est écrit avant « Valider », puis Grist rend aux stagiaires un document sans cette colonne.
      await hideSalaire();
      await $('section[data-table="Projets"] th[data-col="Salaire"]').waitFor({ state: 'detached' });
      assert.ok((await columnsOf(stag, doc)).includes('Salaire'), "avant « Valider », rien n'est écrit");
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await shot('parcours-3-impact');
      if (await $('#pp-impact-ack').count()) await $('#pp-impact-ack').check();
      await $('#pp-impact-apply').click();
      await $('.status.good').waitFor({ timeout: 40000 });
      assert.deepEqual(await columnsOf(stag, doc), ['Nom', 'Statut'], 'le stagiaire ne lit plus « Salaire »');
      assert.ok((await columnsOf(rh, doc)).includes('Salaire'), 'les RH la lisent toujours');
      assert.ok((await columnsOf(owner, doc)).includes('Salaire'), 'le propriétaire aussi');
      // Appliquer ne change pas le type regardé : le lien est maintenant dans le document.
      await $('button.pc[aria-checked="true"]', { hasText: 'Stagiaires' }).waitFor();

      await $('footer.bot .status .lk', { hasText: 'Fermer' }).click(); // le message « Appliqué » ne doit pas faire croire que le retour est déjà fait

      // 5. Revenir en arrière : « Simuler » prépare le retour au brouillon (rien n'est appliqué), « Valider » l'applique.
      await $('#pp-open-rules').click();
      await $('button', { hasText: 'Sauvegardes et modèles' }).first().click();
      await $('button', { hasText: 'Simuler' }).first().click();
      await $('#pp-validate:not([disabled]):not([aria-disabled="true"])').waitFor();
      assert.ok(!(await columnsOf(stag, doc)).includes('Salaire'), "tant que le retour n'est pas validé, rien ne change");
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      if (await $('#pp-impact-ack').count()) await $('#pp-impact-ack').check();
      await $('#pp-impact-apply').click();
      await $('.status.good').waitFor({ timeout: 40000 });
      assert.ok((await columnsOf(stag, doc)).includes('Salaire'), 'après le retour, le stagiaire relit « Salaire »');
      await shot('parcours-4-revenu');
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
