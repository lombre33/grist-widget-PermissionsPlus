// Le rouge n'est pris que par les vrais dangers, mesuré dans un vrai Grist (Playwright) : ce qui est caché ou limité par choix (zones « Pages cachées » et « Tables cachées » du volet de gauche,
// puces des tables) est en gris calme ; un point « à vérifier » prend le gris et le pointillé (jamais le rouge) ; « Danger » et une structure ouverte devant des règles de lecture gardent le rouge.
// Le test lit les couleurs réellement calculées par le navigateur et les compare à celles des jetons rouges de la charte.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, openLimits, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();

// Des tables fermées aux non-propriétaires (cachées, avec leur page), une table sans page, des règles sur « Projets » (colonne, lignes, ajout) : de quoi remplir le volet.
const BASE_RULES = [
  ['Salaires', '*', 'user.Access != OWNER', '-R'],
  ['Archive', '*', 'user.Access != OWNER', '-R'],
  ['Projets', 'Salaire', 'user.Access != OWNER', '-R'],
  ['Projets', '*', 'user.Access != OWNER and rec.Statut == "Secret"', '-R'],
  ['Projets', '*', 'user.Access != OWNER', '-C'],
];
// Un point « à vérifier » : une règle de lecture qui cache des lignes aux propriétaires aussi.
const WARN_RULES = [...BASE_RULES, ['Projets', '*', 'rec.Statut == "Interne"', '-R']];
// Un point « Danger » : un groupe décide des droits, et les éditeurs peuvent modifier la table des personnes.
const DANGER_RULES = [...BASE_RULES, ['Projets', '*', '"RH" in user.Personne.Groupes', '+R']];

async function seed(owner, doc) {
  await lab.apply(owner, doc, [
    ['AddTable', 'Salaires', [{ id: 'Nom', type: 'Text' }]],
    ['AddTable', 'Archive', [{ id: 'Nom', type: 'Text' }]],
    ['AddTable', 'Orpheline', [{ id: 'Nom', type: 'Text' }]],
  ]);
  const orphan = (await lab.metaTable(owner, doc, '_grist_Views')).filter(v => v.name === 'Orpheline');
  await lab.apply(owner, doc, [['BulkRemoveRecord', '_grist_Views', orphan.map(v => v.id)]]);
}

// Les couleurs rouges de la charte, telles que le navigateur les calcule (clair ou sombre), puis ce qu'un élément et tout ce qu'il contient en prennent.
const redsOf = $ =>
  $('body').evaluate(() =>
    ['--danger', '--danger-ink', '--danger-soft'].map(token => {
      const probe = document.createElement('i');
      probe.style.color = `var(${token})`;
      document.body.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return rgb;
    }),
  );

// Ce qu'un élément (et ses descendants) a de rouge : la couleur du texte, d'une bordure visible ou du fond (la liste de ce qui déborde, vide si rien n'est rouge).
const redIn = (locator, reds) =>
  locator.evaluateAll((roots, wanted) => {
    const found = [];
    for (const root of roots)
      for (const el of [root, ...root.querySelectorAll('*')]) {
        const css = getComputedStyle(el);
        const props = { color: css.color, fond: css.backgroundColor };
        for (const side of ['Top', 'Bottom', 'Left', 'Right'])
          if (css[`border${side}Style`] !== 'none' && parseFloat(css[`border${side}Width`]) > 0)
            props[`bordure-${side}`] = css[`border${side}Color`];
        for (const [prop, value] of Object.entries(props)) {
          const name = `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className}` : ''}`;
          if (wanted.includes(value)) found.push(`${name} ${prop}`);
        }
      }
    return found;
  }, reds);

const borderOf = (locator, side = 'Top') => locator.evaluate((el, s) => getComputedStyle(el)[`border${s}Color`], side);

test(
  'le rouge est réservé aux vrais dangers : volet de gauche calme, « à vérifier » en gris pointillé, « Danger » et la structure en rouge',
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`rg-${run}`, `rouge-${run}`);
    try {
      await seed(owner, doc);
      await lab.setRules(owner, doc, WARN_RULES);

      // 1. Regardé comme les stagiaires : le volet de gauche ne porte aucun rouge, même avec des zones cachées et des règles sur les tables.
      const { $, errors, shot } = await openWidget(browser, { server, doc, who: owner });
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('#pp-data').check();
      await $('section[data-table="Projets"] tbody tr.row').first().waitFor();
      const reds = await redsOf($);
      assert.equal(new Set(reds).size, 3, 'les trois rouges de la charte se distinguent');
      await $('.gnav h2.gh', { hasText: 'Pages cachées' }).waitFor();
      await $('.gnav h2.gh', { hasText: 'Tables cachées' }).waitFor();
      assert.equal(await $('.gnav li.hid').count(), 4, 'deux pages et deux tables cachées');
      assert.ok(await $('.gnav .tchip .mk').count(), 'les puces des tables disent les droits retirés');
      assert.ok(await $('.gnav .tchip .cnt').count(), 'et le nombre de règles');
      assert.deepEqual(await redIn($('.gnav'), reds), [], 'aucun rouge dans le volet de gauche');
      assert.deepEqual(await redIn($('.gnav li.hid .back').first(), reds), [], '« Rétablir » est calme aussi');
      await shot('rouge-volet-calme');

      // 1b. Dans la vue de table : la barre « Limité » (dépliée) et la barre flottante des droits (un droit retiré y est enfoncé, en bleu : voir barre-droits-bleu.test.mjs) sont sans rouge aussi.
      await openLimits($, 'Projets');
      assert.deepEqual(await redIn($('section[data-table="Projets"]'), reds), [], 'aucun rouge dans la table et sa barre « Limité »');
      await $('.gnav .tchip[data-table="Projets"]').first().hover();
      await $('#pp-float .fb.is-on').first().waitFor();
      assert.deepEqual(await redIn($('#pp-float'), reds), [], 'la barre flottante : un droit retiré est en bleu, sans rouge');
      await shot('rouge-barre-flottante');
      await $('#pp-open-lint').hover();

      // 2. Un point « à vérifier » : gris et pointillé ; la structure ouverte devant des règles de lecture : l'icône d'alerte seule est rouge.
      const lint = $('#pp-open-lint');
      assert.match(await lint.getAttribute('class'), /lv-warn/);
      assert.match(await lint.innerText(), /Points à vérifier \(1\)/);
      assert.equal(await lint.evaluate(el => getComputedStyle(el).borderTopStyle), 'dashed', 'un point à vérifier est en pointillé');
      assert.deepEqual(await redIn(lint, reds), [], 'et sans rouge');
      const structure = $('#pp-structure');
      assert.match(await structure.getAttribute('class'), /is-risk/);
      assert.ok(await structure.locator('b svg').count(), "l'icône d'alerte dit le risque sans la couleur");
      assert.ok(!reds.includes(await borderOf(structure)), 'le contour de la pastille Structure reste neutre');
      assert.ok((await redIn(structure, reds)).length, "l'icône d'alerte garde le rouge");
      assert.ok(
        (await redIn(structure, reds)).every(f => !f.startsWith('button')),
        'le bouton lui-même (contour, texte, fond) reste neutre',
      );
      await shot('rouge-a-verifier');
      // La relecture en plein écran : le point « à vérifier » (liste, détail, bouclier, source fermée) est calme aussi.
      await $('#pp-open-lint').click();
      const point = $('.lintpt.lv-warn').first();
      await point.waitFor();
      assert.deepEqual(await redIn($('#pp-lint'), reds), [], 'la relecture d’un point à vérifier est sans rouge');
      await $('#pp-lint-close').click();
      await $('#pp-lint').waitFor({ state: 'detached' });

      // 3. Un point « Danger » garde le rouge : bouton, liste et détail.
      await lab.setRules(owner, doc, DANGER_RULES);
      const again = await openWidget(browser, { server, doc, who: owner });
      const danger = again.$('#pp-open-lint');
      await danger.waitFor();
      assert.match(await danger.getAttribute('class'), /lv-danger/);
      assert.ok((await redIn(danger, reds)).length, 'un danger est en rouge');
      await danger.click();
      await again.$('.lintpt.lv-danger').first().waitFor();
      assert.ok((await redIn(again.$('#pp-lint .ls-detail'), reds)).length, 'le détail du danger aussi');
      await again.shot('rouge-danger');
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      assert.deepEqual(again.errors, [], 'ni dans la seconde');
    } finally {
      await browser.close();
      await server.close();
    }
  },
);
