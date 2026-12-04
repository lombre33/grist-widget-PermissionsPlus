// « Condition… » montre toutes les règles qui limitent déjà ce public sur la table, dans un document comme celui des essais d'Alpha : beaucoup de règles écrites à la main dans la page
// des règles de Grist, sous toutes les formes (`rec.` ou `$`, sans parenthèses, « pas dans la liste », public non reconnu), à côté de celles du widget. Le widget ouvert par un propriétaire
// dans un vrai Grist (Playwright) : la fenêtre en dit autant que la pastille « Limité » de la table, « Modifier » n'est offert que pour la règle de la forme du widget, « Voir la règle »
// ouvre le panneau des règles sur la règle choisie, et un autre public a sa propre liste. Le même cas sans écran : test/condition-reprise.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, openLimits, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();
const MEMBER = '"Stagiaires" in user.Personne.Groupes';

// Les règles de la table « Projets » pour le groupe Stagiaires, dans l'ordre où Grist les lit ; puis du bruit : des règles d'autres groupes (une soixantaine, comme dans un document réel).
const FOR_STAG = [
  [`(user.Access != OWNER and ${MEMBER}) and ($Statut == "Secret")`, '-CRUD'], // la forme du widget
  [`user.Access != OWNER and ${MEMBER} and rec.Nom != "a" and rec.Nom != "b"`, '-R'], // à la main, sans parenthèses, avec `rec.`
  [`${MEMBER} and $Statut not in ["Ok", "Fait"]`, '-CRUD'], // à la main, sans `user.Access`
  [`user.Access != OWNER and ${MEMBER} and $Salaire > 1000`, '-D'],
  ['user.Access == EDITOR and rec.Nom == "zzz"', '-U'], // pour tous les éditeurs, donc aussi ce groupe
];
const NOISE = Array.from({ length: 60 }, (_, i) => [`user.Access != OWNER and "RH" in user.Personne.Groupes and $Nom == "n${i}"`, '-R']);

test(
  'Condition… montre les règles du document qui limitent ce public, écrites par le widget ou à la main, et chaque public a sa liste',
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`ce-${run}`, `condition-existantes-${run}`);
    try {
      await lab.setRules(
        owner,
        doc,
        [...FOR_STAG, ...NOISE].map(([formula, perms]) => ['Projets', '*', formula, perms]),
      );
      const rules = await lab.metaTable(owner, doc, '_grist_ACLRules');
      const idOf = formula => rules.find(r => r.aclFormula === formula).id;
      const { $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('#pp-data').check();
      await $('section[data-table="Projets"]').first().waitFor();
      const dialog = $('#pp-form-modal');
      const open = async () => {
        await $('section[data-table="Projets"] button', { hasText: 'Condition…' }).click();
        await dialog.waitFor();
      };
      const texts = async () => $('#pp-already li span').allInnerTexts();

      // Le groupe Stagiaires : les cinq règles qui le limitent, dans l'ordre du document, et pas les soixante des RH.
      await open();
      await $('#pp-already:not([hidden])').waitFor();
      assert.deepEqual(
        (await texts()).map(t => t.trim()),
        [
          'Masquer des lignes de « Projets » (Statut est égal à « Secret ») pour le groupe « Stagiaires ».',
          'Masquer des lignes de « Projets » (Nom est différent de « a » et Nom est différent de « b ») pour les personnes du groupe « Stagiaires ».',
          "Masquer des lignes de « Projets » (Statut n'est aucune de ces valeurs : « Ok », « Fait ») pour les personnes du groupe « Stagiaires ».",
          'Empêcher de supprimer des lignes de « Projets » (Salaire est supérieur à 1000) pour les personnes du groupe « Stagiaires ».',
          'Empêcher de modifier des lignes de « Projets » (Nom est égal à « zzz ») pour les éditeurs.',
        ],
      );
      assert.equal(await $('#pp-already [data-reuse]').count(), 1, '« Modifier » : la seule règle de la forme du widget');
      assert.equal(await $('#pp-already [data-show]').count(), 4, '« Voir la règle » : les quatre autres');
      assert.doesNotMatch(await $('#pp-already').innerText(), /null|undefined|\[object/, 'aucun texte parasite');
      await shot('condition-existantes');

      // La pastille « Limité » de la table dit la même chose : cinq règles.
      await dialog.locator('button', { hasText: 'Annuler' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await openLimits($, 'Projets');
      assert.match(await $('section[data-table="Projets"] .hsumbtn').first().innerText(), /règles?/);

      // Un autre public a sa propre liste : les éditeurs ne subissent qu'une règle, les lecteurs aucune.
      await open();
      await $('#pp-audience').selectOption({ label: 'Les éditeurs' });
      assert.deepEqual(
        (await texts()).map(t => t.trim()),
        ['Empêcher de modifier des lignes de « Projets » (Nom est égal à « zzz ») pour les éditeurs.'],
      );
      await $('#pp-audience').selectOption({ label: 'Les lecteurs' });
      await $('#pp-already').waitFor({ state: 'hidden' });
      await $('#pp-audience').selectOption({ label: 'Groupe « Stagiaires »' });
      await $('#pp-already:not([hidden])').waitFor();
      assert.equal(await $('#pp-already li').count(), 5);

      // « Voir la règle » : la fenêtre se ferme, le panneau des règles s'ouvre sur la règle choisie.
      const second = await $('#pp-already [data-show]').first().getAttribute('data-show');
      assert.equal(Number(second), idOf(FOR_STAG[1][0]));
      await $('#pp-already [data-show]').first().click();
      await dialog.waitFor({ state: 'hidden' });
      await $(`#pp-rules [data-rule="${second}"]`).waitFor();
      assert.match(await $(`#pp-rules [data-rule="${second}"]`).getAttribute('class'), /is-shown/);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
