// La relecture de sécurité en plein écran, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : elle recouvre tout le cadre du widget, le reste de la page est inerte,
// la liste des points est à gauche et le point choisi à droite (colonnes en pastilles repliables), l'action reste à l'écran, les flèches changent de point, le correctif passe au point suivant,
// Échap rend le focus à la pastille.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';
import { chromium, newRun, openWidget, people, plain, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const COLUMNS = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']; // huit colonnes calculées qui lisent « Salaires » : six pastilles, « + 2 autres »

// Une table « Salaires » fermée aux non-propriétaires, une table « Projets » dont huit colonnes la lisent, une table des personnes que des règles par groupe rendent utile (et que les éditeurs
// peuvent modifier : un second point, « Danger », avec son correctif).
async function seed(owner, editor, name) {
  const doc = await lab.newDoc(owner, name);
  const text = id => ({ id, type: 'Text' });
  await lab.apply(owner, doc, [
    ['AddTable', 'Personnes', [text('Email'), { id: 'Groupes', type: 'ChoiceList' }]],
    ['AddTable', 'Salaires', [text('Nom'), text('Montant')]],
    ['AddTable', 'Projets', [text('Nom')]],
    ['AddRecord', 'Personnes', null, { Email: editor.email, Groupes: ['L', 'RH'] }],
    ['AddRecord', 'Salaires', null, { Nom: 'a', Montant: '100' }],
    ['AddRecord', 'Projets', null, { Nom: 'a' }],
  ]);
  await lab.apply(
    owner,
    doc,
    COLUMNS.map(id => ['AddColumn', 'Projets', id, { type: 'Text', isFormula: true, formula: 'Salaires.lookupOne(Nom=$Nom).Montant' }]),
  );
  await lab.share(owner, doc, { [editor.email]: 'editors' });
  await lab.setRules(owner, doc, [
    ['Salaires', '*', 'user.Access == OWNER', '+R'],
    ['Salaires', '*', '', '-R'],
    ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'],
  ]);
  return doc;
}

const frame = async $ => $('html').evaluate(() => ({ width: innerWidth, height: innerHeight }));
const picked = async $ => plain(await $('#pp-lint .ls-item[aria-current="true"] .ttl').innerText());
// Attend (le dessin suit le clic à l'image suivante) que le point choisi soit celui-là, et qu'il ait le focus si `focused`.
const waitPicked = ($, text, focused = false) =>
  $(`#pp-lint .ls-item[aria-current="true"]${focused ? ':focus' : ''}`, { hasText: text }).waitFor();
const focusedKey = $ =>
  $('body').evaluate(() => (document.activeElement && document.activeElement.dataset.restore) || document.activeElement.id || '');

test(
  "la relecture prend tout le cadre : liste à gauche, point à droite, action à l'écran, flèches, correctif, Échap",
  { skip, timeout: 240000 },
  async () => {
    const { owner, editor } = await people(`pe-${run}`, ['owner', 'editor']);
    const doc = await seed(owner, editor, `plein-ecran-${run}`);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { $, page, shot, errors } = await openWidget(browser, { server, doc, who: owner, table: 'Projets' });
      await $('#pp-open-lint').waitFor();
      assert.match(
        await $('#pp-open-lint').innerText(),
        /Points à vérifier \(2\)/,
        'la table des personnes ouverte aux éditeurs, et les huit colonnes',
      );

      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      const screen = $('#pp-lint');
      assert.equal(await screen.getAttribute('role'), 'dialog');
      assert.equal(await screen.getAttribute('aria-modal'), 'true');
      const size = await frame($);
      const box = await screen.evaluate(el => el.getBoundingClientRect().toJSON());
      assert.deepEqual([box.x, box.y, box.width, box.height], [0, 0, size.width, size.height], 'il recouvre tout le cadre du widget');
      for (const part of ['.top', '.work', '.bot'])
        assert.equal(await $(part).evaluate(el => el.inert), true, `${part} : le reste de la page est inerte`);
      assert.equal(
        await $('.ls-item[aria-current="true"]').evaluate(el => document.activeElement === el),
        true,
        "le focus entre dans l'écran, sur le point choisi",
      );

      // La liste : un groupe « Danger » (deux points), le premier choisi ; le point à droite dit son titre court, pour qui, pourquoi.
      assert.equal(await $('#pp-lint .ls-group.lv-danger li.lintpt').count(), 2);
      assert.match(await $('#pp-lint .ls-sub').first().innerText(), /\d+ dangers?/, "le compte des gravités dans l'en-tête");
      assert.match(await picked($), /Les éditeurs peuvent s'ajouter à un groupe/, 'le premier point est choisi');

      await $('#pp-lint .ls-item', { hasText: '« Projets » recopie des données fermées' }).click();
      const detail = $('#pp-lint .ls-detail[data-code="formula-leak"]');
      await detail.waitFor();
      assert.equal(
        plain(await detail.locator('.ls-h').innerText()),
        'Les éditeurs et les lecteurs lisent, dans « Projets », des données qui leur sont fermées',
        'une phrase : qui lit quoi, où',
      );
      assert.match(
        plain(await detail.locator('.ls-lead').innerText()),
        /^Ces données viennent de « Salaires » : 8 colonnes de « Projets » les recopient avec une formule\.$/,
      );
      assert.deepEqual(await detail.locator('.lf-flow .lf-node.is-who .lf-name').allInnerTexts(), ['les éditeurs', 'les lecteurs']);
      const source = detail.locator('.lf-src');
      assert.match(await source.locator('.lf-src-h').innerText(), /Va chercher dans « Salaires »\s*table fermée\s*8 colonnes/);
      assert.equal(await source.locator('.lf-row').count(), 8, 'les huit colonnes, chacune avec sa formule');
      assert.deepEqual(await source.locator('.lf-col').allInnerTexts(), COLUMNS);
      assert.equal(await source.locator('.lf-code').first().innerText(), 'Salaires.lookupOne(Nom=$Nom).Montant');
      await source.locator('.lf-src-h').click();
      await source.locator('.lf-row').first().waitFor({ state: 'detached' });
      assert.equal(await source.locator('.lf-src-h').getAttribute('aria-expanded'), 'false', 'la source se replie');
      await source.locator('.lf-src-h').click();
      await source.locator('.lf-row').first().waitFor();
      assert.match(await detail.locator('.ls-rule-s').innerText(), /ne voit pas la table « Salaires »/, 'la règle en cause');

      // L'action reste à l'écran, en bas du point.
      const act = await detail.locator('.ls-act').evaluate(el => el.getBoundingClientRect().toJSON());
      assert.ok(act.bottom <= size.height + 1 && act.bottom >= size.height - 4, "la barre d'action est collée au bas de l'écran");
      assert.match(await detail.locator('button.fix').innerText(), /Cacher ces colonnes pour les éditeurs et les lecteurs/);
      assert.match(
        await detail.locator('button.look').innerText(),
        /Voir « Projets » comme un éditeur/,
        'et voir la table comme la personne',
      );
      await shot('relecture-plein-ecran');

      // Les mesures d'accessibilité de l'écran (contraste, taille du texte, cibles, noms).
      await $('body').evaluate(() => document.activeElement && document.activeElement.blur());
      assert.deepEqual(
        await $('body').evaluate(MEASURE),
        { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
        "le plein écran respecte les mesures d'accessibilité",
      );

      // Les flèches changent de point, et le focus suit.
      await $('#pp-lint .ls-item').first().click();
      await waitPicked($, "Les éditeurs peuvent s'ajouter à un groupe", true);
      await page.keyboard.press('ArrowDown');
      await waitPicked($, '« Projets » recopie des données fermées', true);
      await page.keyboard.press('ArrowUp');
      await waitPicked($, "Les éditeurs peuvent s'ajouter à un groupe", true);

      // « Voir « Projets » comme un éditeur » ferme l'écran : le faux Grist regarde les éditeurs, sur la table du point, et la colonne en cause porte son repère.
      await $('#pp-lint .ls-item', { hasText: '« Projets » recopie des données fermées' }).click();
      await $('#pp-lint button.look').click();
      await $('#pp-lint').waitFor({ state: 'detached' });
      await $('button.pc[data-persona="role:editors"][aria-checked="true"]').waitFor();
      await $('section[data-table="Projets"] th.col[data-col="A1"] .leakmark').waitFor();
      assert.equal(await $('.bot').evaluate(el => el.inert), false, 'la page est de nouveau active');
      await $('button.pc[data-persona="owner"]').click();
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();

      // « Voir la règle » ferme l'écran et ouvre les règles.
      await $('#pp-lint .ls-item', { hasText: '« Projets » recopie des données fermées' }).click();
      await $('#pp-lint .ls-rule button[data-act="show-rule"]').click();
      await $('#pp-rules').waitFor();
      assert.equal(await $('#pp-lint').count(), 0, 'un seul panneau à la fois : les règles remplacent la relecture');
      assert.equal(await $('.bot').evaluate(el => el.inert), false, 'la page est de nouveau active');

      // Le point choisi se retrouve à la réouverture ; le correctif ajoute au brouillon et passe au point suivant.
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      assert.match(await picked($), /« Projets » recopie des données fermées/, 'le point choisi est gardé');
      await $('#pp-lint button.fix').click();
      await $('#pp-lint li.lintpt[data-code="formula-leak"]').waitFor({ state: 'detached' });
      await waitPicked($, "Les éditeurs peuvent s'ajouter à un groupe"); // le point suivant est choisi
      assert.equal(await $('#pp-lint li.lintpt').count(), 1);
      assert.equal(
        (await lab.records(editor, doc, 'Projets')).json.records[0].fields.A1,
        '100',
        "rien n'est appliqué : l'éditeur lit encore la colonne",
      );

      // Échap ferme, le focus revient à la pastille.
      await page.keyboard.press('Escape');
      await $('#pp-lint').waitFor({ state: 'detached' });
      assert.equal(await focusedKey($), 'pp-open-lint', 'le focus revient à la pastille');
      assert.match(await $('#pp-open-lint').innerText(), /Points à vérifier \(1\)/);
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
