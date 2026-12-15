// Les boutons de la barre d'icônes d'une table (clic droit, ou « Droits de la table »), dans un vrai Grist (Playwright) : un droit déjà posé ici est en bleu, comme le dit la barre « Limité » de la table.
// Posé par une règle du document : bleu, trait pointillé ; choisi au brouillon : le même bleu, trait plein ; pas posé : sans couleur ; grisé par le rôle (un lecteur ne modifie jamais rien) : gris.
// Le test lit les couleurs calculées par le navigateur et les compare à celles des jetons de la charte, en clair puis en sombre.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, openWidget, skip, startLab } from './aides.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();
const CLEAN = { lowContrast: [], tiny: [], smallTargets: [], noName: [] };
const SECTION = 'section[data-table="Projets"]';
const bar = effect => `#pp-float .fb[data-effect="${effect}"]`;

// Ce que le bouton a de bleu ou de gris, tel que le navigateur le calcule, et les jetons de la charte (clair ou sombre) auxquels le comparer.
const looks = locator =>
  locator.evaluate(el => {
    const css = getComputedStyle(el);
    return { fond: css.backgroundColor, bordure: css.borderTopColor, trait: css.borderTopStyle, texte: css.color };
  });
const tokens = $ =>
  $('body').evaluate(() => {
    const read = (token, prop) => {
      const probe = document.createElement('i');
      probe.style[prop] = `var(${token})`;
      document.body.append(probe);
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    };
    return {
      accentFond: read('--accent-soft', 'backgroundColor'),
      accent: read('--accent', 'color'),
      accentTexte: read('--accent-ink', 'color'),
      creuxFond: read('--surface-sunken', 'backgroundColor'),
      discret: read('--text-muted', 'color'),
    };
  });

test(
  'la barre d’icônes d’une table : un droit déjà posé est en bleu (pointillé si une règle du document, plein si le brouillon), un droit grisé par le rôle reste gris',
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`bb-${run}`, `barre-droits-bleu-${run}`);
    try {
      // Des règles déjà posées : les stagiaires ne peuvent pas ajouter dans « Projets », et personne d'autre que les propriétaires ne supprime.
      await lab.setRules(owner, doc, [
        ['Projets', '*', 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', '-C'],
        ['Projets', '*', 'user.Access != OWNER', '-D'],
      ]);
      const { page, $, errors, shot } = await openWidget(browser, { server, doc, who: owner });
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('#pp-data').check();
      await $(`${SECTION} tbody tr.row`).first().waitFor();
      const open = async () => {
        await page.mouse.move(5, 5);
        const button = $(`${SECTION} .rightsbtn`);
        await button.waitFor();
        if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
        await $(bar('nocreate')).waitFor();
      };

      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(scheme === 'dark' ? 1200 : 300);
        await open();
        await page.waitForTimeout(300); // les couleurs d'un bouton se fondent en 0,12 s : on lit une fois posées
        const t = await tokens($);
        const blue = (seen, trait, what) => {
          assert.equal(seen.fond, t.accentFond, `${what} : fond bleu doux (${scheme})`);
          assert.equal(seen.bordure, t.accent, `${what} : contour bleu (${scheme})`);
          assert.equal(seen.texte, t.accentTexte, `${what} : texte bleu foncé (${scheme})`);
          assert.equal(seen.trait, trait, `${what} : trait ${trait} (${scheme})`);
        };

        // Posé par une règle du document : « Pas d'ajout » (pour le groupe) et « Pas de suppression » (pour tous les non-propriétaires).
        for (const effect of ['nocreate', 'nodelete']) {
          const button = $(bar(effect));
          assert.equal(await button.getAttribute('aria-pressed'), 'true', `${effect} est enfoncé`);
          assert.match(await button.getAttribute('class'), /is-on.*is-existing|is-existing.*is-on/);
          blue(await looks(button), 'dashed', `« ${effect} » posé par une règle du document`);
        }

        // Pas posé : sans couleur.
        const hide = $(bar('hide'));
        assert.equal(await hide.getAttribute('aria-pressed'), 'false');
        const plain = await looks(hide);
        assert.notEqual(plain.fond, t.accentFond, `« Cacher » n'est pas posé : pas de fond bleu (${scheme})`);
        assert.notEqual(plain.bordure, t.accent, `et pas de contour bleu (${scheme})`);

        // Choisi au brouillon : le même bleu, trait plein ; un second clic l'annule.
        const update = $(bar('noupdate'));
        await update.click();
        await $(`${bar('noupdate')}.is-draft`).waitFor();
        await page.waitForTimeout(300);
        blue(await looks($(bar('noupdate'))), 'solid', `« Pas de modification » choisi au brouillon`);
        await $(bar('noupdate')).click();
        await $(`${bar('noupdate')}:not(.is-on)`).waitFor();
        assert.equal(await $(bar('noupdate')).getAttribute('aria-pressed'), 'false', 'un second clic annule le choix');

        await page.mouse.move(5, 5);
        await open();
        assert.deepEqual(await $('#pp-float').evaluate(MEASURE), CLEAN, `la barre respecte les mesures d'accessibilité (${scheme})`);
        if (scheme === 'light') await shot('barre-droits-bleu-clair');
        else await shot('barre-droits-bleu-sombre');
        await page.keyboard.press('Escape');
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(500);

      // Un lecteur ne modifie jamais rien : ses boutons « Pas d'ajout / de modification / de suppression » sont enfoncés par le rôle, grisés et sans bleu.
      await $('button.pc[data-persona="role:viewers"]').click();
      await $(`${SECTION} tbody tr.row`).first().waitFor();
      await open();
      await page.waitForTimeout(300);
      const t = await tokens($);
      const locked = $(bar('noupdate'));
      assert.equal(await locked.getAttribute('aria-pressed'), 'true', 'le rôle enfonce le bouton');
      assert.equal(await locked.isDisabled(), true, 'et le grise');
      const seen = await looks(locked);
      assert.notEqual(seen.fond, t.accentFond, 'un droit grisé par le rôle n’est pas bleu');
      assert.equal(seen.fond, t.creuxFond, 'il reste gris');
      assert.equal(seen.texte, t.discret, 'au texte discret');
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
