// Les deux barres dans un vrai Grist, aux trois tailles de l'audit du 23/12/2026 (panneau de 700 × 400, portable, grand écran) : une rangée en haut (deux en grand : les outils, puis les pastilles),
// une ligne en bas, avec ou sans brouillon ; ce qui ne tient pas est dans « Plus » et y marche ; un message s'ouvre dans une bulle et ne pousse rien.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();
const SIZES = [
  { name: '700 × 400', frame: [700, 400], top: 44, folded: ['pp-rights', 'show', 'pp-public', 'pp-help'] },
  { name: 'portable', viewport: { width: 1280, height: 720 }, top: 44, folded: ['pp-public', 'pp-help'] },
  { name: 'grand écran', viewport: { width: 1500, height: 960 }, top: 76, folded: [] },
];

// Le cadre du widget mis à une taille exacte dans la page de Grist (le panneau de référence n'est pas une taille de fenêtre).
const sizeFrame = (page, server, [w, h]) =>
  page
    .locator(`iframe[src^="${server.url}"]`)
    .first()
    .evaluate(
      (el, [width, height]) => {
        Object.assign(el.style, { position: 'fixed', left: '0', top: '0', width: `${width}px`, height: `${height}px`, zIndex: '9999' });
      },
      [w, h],
    );

const read = $ =>
  $('.app').evaluate(app => {
    const box = sel => app.querySelector(sel).getBoundingClientRect();
    const over = sel => app.querySelector(sel).scrollWidth - app.querySelector(sel).clientWidth;
    return {
      top: box('header.top').height,
      bot: box('footer.bot').height,
      over: [over('.tools'), over('footer.bot'), over('.pending')],
      scroll: document.documentElement.scrollHeight - innerHeight,
      folded: [...app.querySelectorAll('.plus-pop > *')].map(el => el.id || el.classList[0]),
    };
  });

function assertBars(seen, size, when) {
  const label = `${size.name}, ${when} (${JSON.stringify(seen)})`;
  assert.ok(seen.top <= size.top, `la barre du haut garde sa hauteur : ${label}`);
  assert.ok(seen.bot <= 46, `la barre du bas tient sur une ligne : ${label}`);
  assert.deepEqual(seen.over, [0, 0, 0], `rien ne déborde : ${label}`);
  assert.ok(seen.scroll <= 0, `la page ne défile pas : ${label}`);
}

test(
  'les barres tiennent sur leur rangée aux trois tailles, « Plus » marche, les messages ne poussent rien',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, doc, server, browser } = await startLab(`ba-${run}`, `barres-${run}`);
    try {
      for (const size of SIZES) {
        const { ctx, page, $, errors } = await openWidget(browser, {
          server,
          doc,
          who: owner,
          viewport: size.viewport || { width: 1280, height: 720 },
        });
        if (size.frame) await sizeFrame(page, server, size.frame);
        await $('.app').waitFor();
        await page.waitForTimeout(300);
        const before = await read($);
        assertBars(before, size, 'sans brouillon');
        assert.deepEqual(before.folded, size.folded, `ce qui passe dans « Plus » : ${size.name}`);
        assert.equal(await $('#pp-more').isVisible(), size.folded.length > 0);
        if (size.folded.length) {
          // Les outils repliés sont les mêmes boutons : « Document privé » ouvre son panneau, la liste se referme et le focus reste sur « Plus ».
          await $('#pp-more').click();
          await $('#pp-help').waitFor();
          await $('#pp-public').click();
          await $('.drawer .up').waitFor();
          assert.equal(await $('#pp-public').isVisible(), false, 'la liste est refermée');
          assert.equal(await $('body').evaluate(() => document.activeElement.id), 'pp-more');
          await $('#pp-users').click();
          await $('.drawer').waitFor({ state: 'detached' });
          await $('#pp-more').click();
          await page.keyboard.press('Escape');
          await $('#pp-help').waitFor({ state: 'hidden' });
        }
        await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
        await $('#pp-float .fb[data-effect="hide"]').click();
        await $('#pp-discard').waitFor();
        await page.mouse.move(5, 5);
        assertBars(await read($), size, 'avec un brouillon');
        assert.deepEqual(errors, []);
        await ctx.close();
      }

      // Une personne qui ne peut pas appliquer : la raison est à l'écran ou derrière « Pourquoi », et le clic sur « Valider » ouvre une bulle qui ne change la hauteur de rien.
      for (const size of SIZES.slice(0, 2)) {
        const { ctx, page, $, errors } = await openWidget(browser, { server, doc, who: stag, viewport: { width: 1280, height: 720 } });
        if (size.frame) await sizeFrame(page, server, size.frame);
        await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
        await $('#pp-float .fb[data-effect="hide"]').click();
        await $('#pp-blocked-ask').waitFor();
        await page.mouse.move(5, 5);
        const quiet = await read($);
        assertBars(quiet, size, 'bloqué');
        await $('#pp-blocked-ask').click();
        const bubble = $('footer.bot .status');
        await bubble.waitFor();
        assert.match(
          await bubble.innerText(),
          /« Valider » est éteint\s+Seul un propriétaire peut appliquer des règles\. Demandez-lui de valider/,
        );
        const loud = await read($);
        assert.deepEqual([loud.top, loud.bot], [quiet.top, quiet.bot], 'la bulle ne pousse pas les barres');
        const [b, f] = [await bubble.boundingBox(), await $('footer.bot').boundingBox()];
        assert.ok(b.y + b.height <= f.y, 'la bulle est au-dessus de la barre');
        await bubble.locator('button', { hasText: 'Fermer' }).click();
        await bubble.waitFor({ state: 'detached' });
        assert.deepEqual(errors, []);
        await ctx.close();
      }
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
