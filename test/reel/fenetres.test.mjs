// Les fenêtres du widget se ressemblent, dans un vrai Grist : même cadre, « Annuler » à gauche et le bouton qui fait l'action à droite (en bleu), les mots en français (le kit met « Cancel »
// quand on ne lui en donne pas), Échap qui referme sans rien faire, et des phrases courtes (le détail est derrière un « ? » ou une info-bulle).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAsStagiaires, newRun, openWidget, skip, startLab, wait } from './aides.mjs';

const run = newRun();
const VERBS = ['Valider', 'Ajouter au brouillon', 'Enregistrer', 'Ajouter', 'Créer', 'Supprimer', 'Appliquer sans sauvegarde'];
const SHORT = 140;

test(
  'les fenêtres : un même cadre, « Annuler » puis le bouton qui agit, des mots français, des phrases courtes, Échap referme',
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`fen-${run}`, `fenetres-${run}`);
    try {
      const { ctx, page, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      const seen = [];

      // Ce que la fenêtre ouverte montre : son titre, ses boutons (dans l'ordre, le bleu marqué `*`), la longueur de ses phrases.
      const look = async name => {
        const box = $('.pp-modal-box:visible').last();
        await box.waitFor();
        const info = await box.evaluate(el => ({
          title: el.querySelector('h3').textContent,
          buttons: [...el.querySelectorAll('.pp-modal-actions button')]
            .filter(b => b.getClientRects().length)
            .map(b => ({ text: b.textContent, primary: b.classList.contains('pp-modal-primary') })),
          sentences: [...el.querySelectorAll('.pp-dialog-message, .hint, .err')].map(p => p.textContent.trim()).filter(Boolean),
        }));
        assert.ok(info.title.length > 0, `${name} : un titre`);
        assert.equal(info.buttons.length, 2, `${name} : deux boutons (${info.buttons.map(b => b.text)})`);
        assert.equal(info.buttons[0].text, 'Annuler', `${name} : « Annuler » à gauche`);
        assert.equal(info.buttons[0].primary, false);
        assert.equal(info.buttons[1].primary, true, `${name} : le bouton qui agit est à droite, en bleu`);
        assert.ok(VERBS.includes(info.buttons[1].text), `${name} : « ${info.buttons[1].text} » est un des verbes du widget`);
        for (const sentence of info.sentences)
          assert.ok(sentence.length <= SHORT, `${name} : phrase trop longue (${sentence.length}) : ${sentence}`);
        seen.push(`${name} : ${info.title} [${info.buttons.map(b => b.text).join(' | ')}]`);
        await shot(`fenetre-${seen.length}`);
        return info;
      };
      const closes = async name => {
        await page.keyboard.press('Escape');
        await $('.pp-modal-box:visible').first().waitFor({ state: 'hidden' });
        assert.equal(await $('.pp-modal-box:visible').count(), 0, `${name} : Échap referme la fenêtre`);
      };

      // 1. Créer la table des personnes : une confirmation.
      await $('#pp-users').click();
      await $('input[data-source="create"]').check();
      // Le document a déjà une table « Personnes » (non reliée) : la nouvelle porte un autre nom, dit avant de créer, sur le bouton comme dans la fenêtre.
      await $('button', { hasText: 'Créer la table « Personnes2 » et la relier' }).click();
      const create = await look('créer les tables');
      assert.equal(create.title, 'Créer la table « Personnes2 » ?');
      assert.match(create.sentences[0], /Des tables du document portent déjà ces noms et ne sont pas touchées : on crée « Personnes2 »/);
      await closes('créer les tables');
      await $('input[data-source="table"]').check();
      await $('#pp-users').click();

      // 2. Une personne et ses groupes (des formulaires).
      await lookAsStagiaires($);
      await $('#pp-users').click();
      await $('summary', { hasText: 'Personnes (' }).click();
      await $('button', { hasText: '+ Ajouter une personne' }).click();
      assert.equal((await look('ajouter une personne')).buttons[1].text, 'Ajouter');
      await closes('ajouter une personne');
      await $('button', { hasText: 'Groupes…' }).first().click();
      assert.equal((await look('groupes d’une personne')).buttons[1].text, 'Enregistrer');
      await closes('groupes d’une personne');
      await $('.gl li[data-group="Stagiaires"] button').click();
      assert.equal((await look('personnes d’un groupe')).buttons[1].text, 'Enregistrer');
      await closes('personnes d’un groupe');
      await $('#pp-users').click();

      // 3. Les lignes d'une table : le brouillon.
      await $('section[data-table="Projets"] button', { hasText: 'Condition…' }).first().click();
      assert.equal((await look('lignes')).buttons[1].text, 'Ajouter au brouillon');
      await $('#pp-form-modal input[aria-label="Valeur"]').fill('a');
      await $('#pp-form-modal button.pp-modal-primary').click();
      await $('#pp-form-modal').waitFor({ state: 'hidden' });

      // 4. Un modèle : un nom, puis sa suppression (une confirmation qui dit « définitive »).
      await $('#pp-open-rules').click();
      await $('[data-tab="saves"]').click();
      const hint = await $('#pp-rules .hint').innerText();
      assert.ok(hint.length <= SHORT, `le texte de l'onglet est court (${hint.length}) : ${hint}`);
      assert.equal(await $('#pp-rules .hint .qm').count(), 1, 'le détail est derrière un « ? »');
      await $('button', { hasText: 'Enregistrer le brouillon comme modèle' }).click();
      assert.equal((await look('enregistrer un modèle')).buttons[1].text, 'Enregistrer');
      await $('#pp-dialog-input').fill('Mon modèle');
      await $('#pp-dialog-modal .pp-modal-primary').click();
      // Enregistrer le premier modèle crée la table des sauvegardes et la protège : Grist recharge la page, le brouillon est retrouvé.
      await $('.status', { hasText: 'Brouillon retrouvé' }).waitFor({ timeout: 30000 });
      await $('#pp-open-rules').click();
      await $('[data-tab="saves"]').click();
      await $('.item', { hasText: 'Mon modèle' }).waitFor();
      await $('.item', { hasText: 'Mon modèle' }).locator('button', { hasText: 'Supprimer' }).click();
      const del = await look('supprimer un modèle');
      assert.equal(del.title, 'Supprimer ce modèle ?');
      assert.match(del.sentences[0], /suppression définitive/);
      // « Supprimer » est demandé avec le focus sur « Annuler » : un Entrée distrait ne supprime rien.
      assert.equal(await $('#pp-dialog-modal .pp-modal-box button:focus').innerText(), 'Annuler');
      await closes('supprimer un modèle');
      assert.equal(await $('.item', { hasText: 'Mon modèle' }).count(), 1, 'rien n’a été supprimé');

      // 5. Les règles : la légende tient en une ligne, le reste est derrière un « ? ».
      await $('[data-tab="rules"]').click();
      const legend = await $('#pp-rules .legend').innerText();
      assert.match(legend, /R lire · U modifier · C créer · D supprimer/);
      assert.ok(legend.length <= SHORT, `la légende est courte (${legend.length})`);
      assert.equal(await $('#pp-rules .legend .qm').count(), 1);
      await $('#pp-open-rules').click();

      // 6. Valider : le volet d'impact a « Annuler » à gauche et « Appliquer » à droite ; « Autres options… » demande avant d'appliquer sans sauvegarde.
      await $('#pp-validate').click();
      await $('#pp-impact .imp-foot').waitFor();
      const foot = await $('#pp-impact .imp-foot button').evaluateAll(list => list.map(b => b.textContent));
      assert.equal(foot[0], 'Annuler');
      assert.match(foot.at(-1), /^Appliquer/);
      await $('#pp-impact-options').click();
      const without = await look('appliquer sans sauvegarde');
      assert.equal(without.buttons[1].text, 'Appliquer sans sauvegarde');
      assert.equal(await $('#pp-dialog-modal .pp-modal-box button:focus').innerText(), 'Annuler', 'le focus arrive sur « Annuler »');
      await $('#pp-dialog-modal .pp-modal-box button', { hasText: 'Annuler' }).click();
      await $('#pp-dialog-modal .pp-modal-box').waitFor({ state: 'hidden' });
      assert.equal(await $('#pp-impact').count(), 1, 'rien n’a été appliqué : le volet reste ouvert');
      await $('#pp-impact-back').click();
      await $('#pp-impact').waitFor({ state: 'detached' });

      // 7. Le volet de la structure : un titre court, « Fermer » en haut à droite.
      await $('#pp-structure').click();
      await $('#pp-structure-panel').waitFor();
      assert.equal((await $('#pp-structure-panel h3').innerText()).replace(/\s*\?$/, ''), 'Structure du document');
      assert.equal(await $('#pp-structure-panel .uph .close').innerText(), 'Fermer');
      const long = await $('#pp-structure-panel > p').evaluateAll(
        (list, max) => list.map(p => p.textContent.length).filter(n => n > max),
        SHORT,
      );
      assert.deepEqual(long, [], 'aucune phrase du volet n’est longue');
      await wait(200);

      assert.deepEqual(errors, [], "aucune erreur JavaScript pendant l'ouverture des fenêtres");
      console.log(seen.join('\n'));
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
