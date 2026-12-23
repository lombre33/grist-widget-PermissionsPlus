// Le volet « Droits » de la barre du haut dans un vrai Grist : la pastille, les huit boutons « Tout donner » / « Tout retirer » (état enfoncé, détail, message), rouvrir une table depuis « Tables
// cachées », la copie des droits d'un autre groupe (fenêtre qui dit d'avance ce qui se copie), « Valider » qui ouvre « ce qui change pour qui », et les mesures d'accessibilité en clair
// et en sombre.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { openWidget, plain, skip, startLab, newRun, textWhen } from './aides.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();
const who = name => `user.Access != OWNER and "${name}" in user.Personne.Groupes`;
const CLEAN = { lowContrast: [], tiny: [], smallTargets: [], noName: [] };

test(
  'le volet « Droits » : tout retirer la lecture ferme tout et le dit, une table se rouvre depuis « Tables cachées », la copie des droits de RH se vérifie avant de se poser',
  { skip, timeout: 420000 },
  async () => {
    const lab1 = await startLab(`ddui-${run}`, `droits-document-ui-${run}`);
    const { owner, doc, server, browser } = lab1;
    try {
      await lab.apply(owner, doc, [
        ['AddTable', 'Taches', [{ id: 'Libelle', type: 'Text' }]],
        ['AddRecord', 'Taches', null, { Libelle: 'x' }],
      ]);
      await lab.setRules(owner, doc, [
        ['*', '*', 'user.Access == OWNER', '+CRUDS'],
        ['*', '*', '', '+CRUD-S'],
        ['Projets', 'Salaire', who('Stagiaires'), '-RU'],
        ['Projets', 'Salaire', who('RH'), '+RU'],
        ['Projets', 'Salaire', '', '-U'],
        ['Projets', '*', `(${who('Stagiaires')}) and ($Statut == "Secret")`, '-CRUD'],
        ['Projets', '*', '', '+CRUD'],
      ]);
      const { page, $, errors, shot } = await openWidget(browser, { server, doc, who: owner, land: 'Projets' });

      // Un propriétaire n'a pas de droits à régler : le volet le dit et dit quoi faire.
      await $('#pp-rights').waitFor();
      assert.equal(plain(await $('#pp-rights').innerText()), 'Droits');
      await $('button.pc', { hasText: 'Propriétaire' }).first().click();
      await $('#pp-rights').click();
      assert.match(plain(await $('#pp-rights-none').innerText()), /propriétaires gardent tous les droits sur tout le document/);
      await $('#pp-rights-close').click();

      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('#pp-rights').click();
      await $('#pp-rights-panel').waitFor();
      assert.equal(await $('#pp-rights-panel .rrow').count(), 4);
      assert.equal(await $('#pp-rights-panel button.rg').count(), 8);
      for (const button of await $('#pp-rights-panel button.rg').all()) assert.equal(await button.getAttribute('aria-pressed'), 'false');
      assert.equal(await $('#pp-rights-reopen').count(), 0, 'rien de retiré : pas encore de phrase sur la façon de rouvrir une table');
      await shot('droits-1-panneau');

      // Tout retirer « Lire » : les quatre droits sont retirés (sans lecture, le reste n'a pas de sens), rien n'est écrit dans le document.
      await $('button.rg[data-right="read"][data-goal="take"]').click();
      await $('#pp-rights-note').waitFor();
      for (const right of ['create', 'read', 'update', 'delete'])
        assert.equal(await $(`button.rg[data-right="${right}"][data-goal="take"]`).getAttribute('aria-pressed'), 'true', right);
      assert.equal(plain(await $('#pp-rights').innerText()), 'Droits : tout retiré (au brouillon)');
      assert.match(plain(await $('.rrow[data-right="update"] .rstate').innerText()), /retiré avec « Lire »/);
      assert.match(plain(await $('#pp-rights-note').innerText()), /Tout retirer « Lire » pour le groupe « Stagiaires »/);
      assert.equal(await $('#pp-rights-reopen').isVisible(), true, 'la façon de rouvrir une table est dite');
      assert.equal(await $('#pp-validate').isEnabled(), true);
      await $('.empty h3', { hasText: "Plus rien n'est visible" }).waitFor();
      assert.equal(
        (await lab.records(owner, doc, 'Projets')).status,
        200,
        "rien n'est appliqué avant « Valider » : le propriétaire lit encore",
      );
      await shot('droits-2-retire');

      // Rouvrir « Taches » depuis « Tables cachées » : une exception pour cette table, les autres restent fermées.
      await $('#pp-nav-toggle[aria-expanded="false"]')
        .click({ timeout: 3000 })
        .catch(() => {});
      await $('.gnav li.hid button.back[aria-label="Rétablir la table Taches"]').click();
      await $('.gnav li.hid button.back[aria-label="Rétablir la table Taches"]').waitFor({ state: 'detached' });
      assert.equal(
        await $('.gnav li.hid button.back[aria-label="Rétablir la table Projets"]').count(),
        1,
        'Projets reste dans « Tables cachées »',
      );

      // Mesures d'accessibilité du volet, en clair puis en sombre.
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.mouse.move(5, 5);
        await page.waitForTimeout(800);
        assert.deepEqual(await $('#pp-drawer').evaluate(MEASURE), CLEAN, `le volet respecte les mesures d'accessibilité (${scheme})`);
      }
      await page.emulateMedia({ colorScheme: 'light' });

      // Un deuxième clic sur le bouton enfoncé enlève le réglage.
      await $('button.rg[data-right="read"][data-goal="take"]').click();
      await $('.rrow[data-right="read"] .rstate[data-state="none"]').waitFor();
      assert.equal(await $('button.rg[data-right="read"][data-goal="take"]').getAttribute('aria-pressed'), 'false');

      // La copie : la fenêtre dit d'avance ce qui se copie et ne pose rien avant « Copier au brouillon ».
      await $('#pp-copy-from').selectOption({ label: 'RH' });
      await $('#pp-copy-open').click();
      await $('#pp-copy-report').waitFor();
      assert.match(plain(await $('#pp-copy-report').innerText()), /règle copiée sur 1 table : « Projets » \(1\)/);
      assert.match(
        plain(await $('#pp-form-modal h2, #pp-form-title').first().innerText()),
        /Donner à le groupe « Stagiaires » les mêmes droits que le groupe « RH »/,
      );
      await shot('droits-3-copie');
      const before = await $('#pp-undo').isEnabled();
      await $('#pp-form-modal button.pp-modal-primary').click();
      await $('#pp-form-modal').waitFor({ state: 'hidden' });
      assert.match(
        await textWhen($('.status'), /mêmes droits que le groupe « RH » : 1 règle copiée/),
        /mêmes droits que le groupe « RH » : 1 règle copiée/,
      );
      assert.equal(before, true);

      // « Valider » ouvre « ce qui change pour qui » : rien n'est encore écrit.
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      assert.match(plain(await $('#pp-impact').innerText()), /Stagiaires/, '« ce qui change pour qui » parle du groupe');
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await page.context().close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
