// Un seul jeu de composants dans un vrai Grist (audit du 23/12/2026) : sur chaque écran, au plus un bouton bleu ; un bouton éteint est lisible (contraste 4,5 au moins, jamais pâli), en
// pointillé, et dit pourquoi ; les boutons ont trois hauteurs (24, 26, 30) et un arrondi ; « Fermer » est le même bouton partout, en haut à droite, et ferme. En clair et en sombre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, openWidget, skip, startLab, startOneTableLab } from './aides.mjs';

const run = newRun();

// S'exécute dans la page : les boutons à l'écran, avec ce qu'on en voit.
function readButtons() {
  const rgb = c => (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
  const lum = c => {
    const [r, g, b] = rgb(c)
      .slice(0, 3)
      .map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  // Le bleu plein de la charte, lu sur une pastille d'essai plutôt qu'écrit en dur.
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.cssText = 'color: var(--accent-solid)';
  const blue = getComputedStyle(probe).color;
  probe.remove();
  const box = document.querySelector('.pp-modal-box');
  const screen = (box && box.checkVisibility() && box) || document.querySelector('.lintscreen') || document.querySelector('.app');
  const seen = el => el.checkVisibility() && el.getBoundingClientRect().height > 0;
  return [...screen.querySelectorAll('button')].filter(seen).map(el => {
    const css = getComputedStyle(el);
    const off = el.matches(':disabled, [aria-disabled="true"], .is-locked') && !el.matches('.struct');
    return {
      name: (el.innerText || el.getAttribute('aria-label') || el.id).trim().replace(/\s+/g, ' '),
      height: Math.round(el.getBoundingClientRect().height),
      radius: css.borderTopLeftRadius,
      plain: el.matches('.btn:not(.link), .mg, .step, .pubpill, .show-btn, .bot button:not(.lk), .pp-modal-actions button'),
      blue: css.backgroundColor === blue,
      off,
      opacity: Number(css.opacity),
      border: css.borderTopStyle,
      contrast: off ? ratio(css.color, css.backgroundColor) : null,
      why: el.title,
    };
  });
}

async function assertButtons($, label) {
  const buttons = await $('body').evaluate(readButtons);
  assert.ok(buttons.length > 1, `${label} : des boutons sont dessinés`);
  const blue = buttons.filter(b => b.blue).map(b => b.name);
  assert.ok(blue.length <= 1, `${label} : un seul bouton bleu, pas ${JSON.stringify(blue)}`);
  for (const b of buttons.filter(x => x.off)) {
    assert.equal(b.opacity, 1, `${label} : « ${b.name} » éteint n'est pas pâli`);
    assert.equal(b.border, 'dashed', `${label} : « ${b.name} » éteint est en pointillé`);
    assert.ok(b.contrast >= 4.5, `${label} : « ${b.name} » éteint se lit (${b.contrast.toFixed(2)})`);
    assert.ok(b.why, `${label} : « ${b.name} » éteint dit pourquoi`);
  }
  for (const b of buttons.filter(x => x.plain)) {
    assert.ok([24, 26, 30].includes(b.height), `${label} : « ${b.name} » fait ${b.height} px`);
    assert.equal(b.radius, '7px', `${label} : « ${b.name} » a l'arrondi commun`);
  }
}

// Les panneaux : le bouton qui ouvre, puis le panneau.
const PANELS = [
  ['#pp-users', '.up'],
  ['#pp-rights', '#pp-rights-panel'],
  ['#pp-structure', '#pp-structure-panel'],
  ['#pp-open-matrix', '#pp-matrix'],
  ['#pp-open-rules', '#pp-rules'],
  ['#pp-open-lint', '#pp-lint'],
];

for (const scheme of ['light', 'dark'])
  test(
    `un bouton bleu par écran, éteint lisible, trois tailles, « Fermer » pareil partout (${scheme === 'light' ? 'clair' : 'sombre'})`,
    { skip, timeout: 240000 },
    async () => {
      const { owner, doc, server, browser } = await startLab(`co-${scheme}-${run}`, `composants-${scheme}-${run}`);
      try {
        const { ctx, page, $, errors } = await openWidget(browser, { server, doc, who: owner, viewport: { width: 1280, height: 720 } });
        await page.emulateMedia({ colorScheme: scheme });
        await assertButtons($, 'arrivée');
        await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
        await $('#pp-float .fb[data-effect="hide"]').click();
        await page.mouse.move(5, 5);
        for (const [opener, panel] of PANELS) {
          if (!(await $(opener).isVisible())) await $('#pp-more').click(); // rangé dans « Plus » quand la place manque
          await $(opener).click();
          await $(panel).waitFor();
          await assertButtons($, panel);
          const close = $(`${panel} .close`);
          assert.equal((await close.innerText()).trim(), 'Fermer', panel);
          const [c, p] = [await close.boundingBox(), await $(panel).boundingBox()];
          assert.equal(Math.round(c.height), 26, `${panel} : « Fermer » a la même taille partout`);
          assert.ok(p.x + p.width - (c.x + c.width) <= 24 && c.y - p.y <= 24, `${panel} : « Fermer » est en haut à droite`);
          await close.click();
          await $(panel).waitFor({ state: 'detached' });
        }
        // « Avant de valider » a son propre bouton bleu : « Valider » devient neutre, à la même place, et redevient bleu une fois le volet refermé.
        await $('#pp-validate').click();
        await $('#pp-impact').waitFor();
        await assertButtons($, 'avant de valider');
        const named = async () => (await $('body').evaluate(readButtons)).filter(b => b.blue).map(b => b.name);
        assert.deepEqual(await named(), ['Appliquer 1 changement']);
        await $('#pp-impact-back').click();
        await $('#pp-impact').waitFor({ state: 'detached' });
        assert.deepEqual(await named(), ['Valider (1)']);
        // Une fenêtre et la barre d'icônes d'un lecteur (des droits grisés par le rôle).
        await $('#pp-rules .close').click();
        await $('section[data-table="Projets"] .wh .btn.link').first().click();
        await $('.pp-modal-box').waitFor();
        await assertButtons($, 'fenêtre « Condition… »');
        await $('.pp-modal-actions button', { hasText: 'Annuler' }).click();
        await $('.pp-modal-box').waitFor({ state: 'hidden' });
        assert.deepEqual(await named(), ['Valider (1)'], 'une fois la fenêtre refermée, « Valider » reprend le bleu');
        await $('#pp-who-select').selectOption('role:viewers');
        await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
        await $('#pp-float .fb.is-locked').first().waitFor();
        await assertButtons($, "barre d'icônes d'un lecteur");
        assert.deepEqual(errors, []);
        await ctx.close();
      } finally {
        await browser.close();
        await server.close?.();
      }
    },
  );

test("écran vide : « Voir les lignes » les charge, « Rien n'est encore gardé » porte son bouton", { skip, timeout: 240000 }, async () => {
  const { owner, doc, server, browser } = await startOneTableLab(`vide-${run}`, `o-vide-${run}@example.com`, {
    table: 'Projets',
    column: 'Nom',
  });
  try {
    const { ctx, $, errors } = await openWidget(browser, { server, doc, who: owner, viewport: { width: 1280, height: 720 } });
    // Les lignes ne sont pas lues à l'arrivée ; le bouton dans le tableau vaut la case « Données ».
    const ask = $('section[data-table="Projets"] td button', { hasText: 'Voir les lignes' });
    assert.equal(await $('tbody tr.row:not(.newrow)').count(), 0);
    await ask.click();
    await $('section[data-table="Projets"] tbody tr.row').first().waitFor();
    assert.equal(await ask.count(), 0);
    assert.equal(await $('#pp-data').isChecked(), true, 'la case « Données » suit');
    // Aucune sauvegarde, aucun modèle : un bloc, son bouton éteint, et la raison écrite à côté.
    await $('#pp-open-rules').click();
    await $('#pp-rules [data-tab="saves"]').click();
    const block = $('#pp-rules .empty');
    await block.waitFor();
    assert.match(
      await block.innerText(),
      /Rien n'est encore gardé[\s\S]*Enregistrer le brouillon comme modèle[\s\S]*Posez d'abord un changement/,
    );
    // Un changement posé, le même bouton s'allume et enregistre un modèle.
    await $('#pp-rules .close').click();
    await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
    await $('#pp-float .fb[data-effect="hide"]').click();
    await $('#pp-open-rules').click();
    assert.equal(await $('#pp-rules .empty #pp-save-model').isDisabled(), false);
    assert.equal(await $('#pp-save-model-why').count(), 0);
    // La relecture sans point : le même bloc, un bouton neutre qui ramène aux règles.
    await $('#pp-undo').click();
    await $('#pp-open-lint').click();
    await $('#pp-lint .empty h3', { hasText: 'Rien à signaler' }).waitFor();
    await $('#pp-lint .empty button', { hasText: 'Revenir aux règles' }).click();
    await $('#pp-lint').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
});
