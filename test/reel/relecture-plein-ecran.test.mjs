// La relecture de sécurité en plein écran, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : elle recouvre tout le cadre du widget, le reste de la page est inerte,
// la liste des points est à gauche et le point choisi à droite (colonnes en pastilles repliables), l'action reste à l'écran, les flèches changent de point, le correctif passe au point suivant,
// Échap rend le focus à la pastille ; sur un cadre étroit, la liste puis le point.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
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
const picked = async $ => $('#pp-lint .ls-item[aria-current="true"] .ttl').innerText();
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

      await $('#pp-lint .ls-item', { hasText: 'colonnes de « Projets »' }).click();
      const detail = $('#pp-lint .ls-detail[data-code="formula-leak"]');
      await detail.waitFor();
      assert.match(
        await detail.locator('.ls-h').innerText(),
        /^8 colonnes de « Projets » montrent ce qui est fermé$/,
        'une phrase courte, sans la liste des personnes',
      );
      assert.deepEqual(await detail.locator('.ls-block', { hasText: 'Personnes concernées' }).locator('.ls-chip').allInnerTexts(), [
        'les éditeurs',
        'les lecteurs',
      ]);
      const source = detail.locator('.ls-src');
      assert.match(await source.locator('.ls-src-h').innerText(), /« Salaires »\s*table fermée\s*8 colonnes/);
      assert.equal(await source.locator('.ls-chip').count(), 6, 'six pastilles de colonnes au départ');
      await source.locator('.ls-more').click();
      await source.locator('.ls-chip').nth(7).waitFor();
      assert.deepEqual(await source.locator('.ls-chip').allInnerTexts(), COLUMNS, 'tout se déplie');
      assert.equal(await source.locator('.ls-more').innerText(), 'Réduire');
      assert.match(await detail.locator('.ls-rule-s').innerText(), /ne voit pas la table « Salaires »/, 'la règle en cause');

      // L'action reste à l'écran, en bas du point.
      const act = await detail.locator('.ls-act').evaluate(el => el.getBoundingClientRect().toJSON());
      assert.ok(act.bottom <= size.height + 1 && act.bottom >= size.height - 4, "la barre d'action est collée au bas de l'écran");
      assert.match(await detail.locator('button.fix').innerText(), /Cacher ces colonnes pour les éditeurs et les lecteurs/);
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
      await waitPicked($, 'colonnes de « Projets »', true);
      await page.keyboard.press('ArrowUp');
      await waitPicked($, "Les éditeurs peuvent s'ajouter à un groupe", true);

      // « Voir la règle » ferme l'écran et ouvre les règles.
      await $('#pp-lint .ls-item', { hasText: 'colonnes de « Projets »' }).click();
      await $('#pp-lint .ls-rule button[data-act="show-rule"]').click();
      await $('#pp-rules').waitFor();
      assert.equal(await $('#pp-lint').count(), 0, 'un seul panneau à la fois : les règles remplacent la relecture');
      assert.equal(await $('.bot').evaluate(el => el.inert), false, 'la page est de nouveau active');

      // Le point choisi se retrouve à la réouverture ; le correctif ajoute au brouillon et passe au point suivant.
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      assert.match(await picked($), /colonnes de « Projets »/, 'le point choisi est gardé');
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

test(
  'sur un cadre étroit : la liste des points, puis le point choisi avec « Tous les points » pour revenir',
  { skip, timeout: 240000 },
  async () => {
    const { owner, editor } = await people(`pn-${run}`, ['owner', 'editor']);
    const doc = await seed(owner, editor, `plein-ecran-etroit-${run}`);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { $, shot, errors } = await openWidget(browser, {
        server,
        doc,
        who: owner,
        table: 'Projets',
        viewport: { width: 640, height: 900 },
      });
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      assert.equal(await $('#pp-lint').getAttribute('data-show'), 'list');
      assert.equal(await $('#pp-lint .ls-list').isVisible(), true, "la liste d'abord");
      assert.equal(await $('#pp-lint .ls-detail').isVisible(), false, "le point est caché tant qu'on n'en a pas choisi");
      await shot('relecture-etroite-liste');
      await $('#pp-lint .ls-item', { hasText: 'colonnes de « Projets »' }).click();
      await $('#pp-lint .ls-detail').waitFor({ state: 'visible' });
      assert.equal(await $('#pp-lint .ls-list').isVisible(), false);
      assert.equal(await $('#pp-lint .ls-act button.fix').isVisible(), true, "l'action reste à l'écran");
      await shot('relecture-etroite-point');
      await $('#pp-lint .ls-back').click();
      await $('#pp-lint .ls-list').waitFor({ state: 'visible' });
      assert.equal(await $('#pp-lint .ls-detail').isVisible(), false, '« Tous les points » revient à la liste');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
