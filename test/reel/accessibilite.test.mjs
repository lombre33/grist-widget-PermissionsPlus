// L'accessibilité mesurée dans un vrai Grist, écran par écran : aucun texte sous 12 px, aucun contraste sous 4,5:1 (3:1 pour un grand texte), aucune cible sous 24 px (WCAG 2.2, 2.5.8),
// aucun bouton sans nom ; et au clavier, la barre d'icônes s'atteint d'un geste depuis un en-tête de colonne, les cellules se focalisent.
// Sont exemptés, comme le veut WCAG : les contrôles éteints, les cases dont la ligne entière se clique, les liens au fil d'une phrase, et la lettre d'initiale d'une page (la tuile de Grist :
// purement décorative, le nom de la page est écrit à côté ; elle prend le gris du thème de Grist, qui n'atteint pas 4,5:1).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

// Mesure la page du widget telle qu'elle est : { lowContrast, tiny, smallTargets, noName }, chaque liste d'éléments distincts.
const MEASURE = () => {
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  const bgOf = el => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; } } let bg = { r: 255, g: 255, b: 255, a: 1 }; for (const c of stack.reverse()) bg = over(c, bg); return bg; };
  const opacityOf = el => { let o = 1; for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  const off = e => e.disabled || e.closest('[disabled]') || e.getAttribute('aria-disabled') === 'true';
  const out = { lowContrast: [], tiny: [], smallTargets: [], noName: [] };
  const seen = new Set();
  const label = e => `${e.tagName.toLowerCase()}.${e.className || ''} « ${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30)} »`;
  const hidden = e => !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden';
  for (const e of document.querySelectorAll('body *')) {
    if (hidden(e) || off(e) || !([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))) continue;
    const cs = getComputedStyle(e);
    const fg = parse(cs.color); if (!fg) continue;
    const bg = bgOf(e);
    const eff = over({ ...fg, a: fg.a * opacityOf(e) }, bg);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight) >= 700);
    const r = ratio(eff, bg);
    const key = `${e.className}|${size}|${r.toFixed(2)}`;
    if (r < (large ? 3 : 4.5) && !e.closest('.ptile') && !seen.has(key)) { seen.add(key); out.lowContrast.push(`${label(e)} ${r.toFixed(2)}:1 à ${size}px`); }
    if (size < 12 && !seen.has(`t|${e.className}|${size}`)) { seen.add(`t|${e.className}|${size}`); out.tiny.push(`${label(e)} ${size}px`); }
  }
  const inline = e => [...(e.parentElement ? e.parentElement.childNodes : [])].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
  for (const e of document.querySelectorAll('button, a[href], input, select, summary, [role=button]')) {
    if (hidden(e) || off(e) || e.closest('.sr, #pp-frames')) continue;
    let box = e.getBoundingClientRect();
    // Une case ou une pastille dont l'étiquette entière se clique : la cible est l'étiquette.
    const wrap = e.closest('label');
    if (wrap) box = wrap.getBoundingClientRect();
    const link = e.tagName === 'A' || e.classList.contains('lk') || e.classList.contains('plink'); // un lien au fil d'une phrase est exempté
    if ((box.width < 24 || box.height < 24) && !(link && (inline(e) || e.classList.contains('plink')))) {
      const key = `${e.className}|${Math.round(box.width)}x${Math.round(box.height)}`;
      if (!seen.has(key)) { seen.add(key); out.smallTargets.push(`${label(e)} ${Math.round(box.width)}×${Math.round(box.height)}`); }
    }
    if (['BUTTON', 'A', 'SUMMARY'].includes(e.tagName) && !(e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').trim()) out.noName.push(label(e));
  }
  return out;
};

test('accessibilité : texte, contraste, cibles et noms mesurés écran par écran, barre d\'icônes au clavier', { skip, timeout: 240000 }, async () => {
  const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, `a11y-${run}`);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
    const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
    const page = await ctx.newPage();
    await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
    const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
    const $ = (sel, opts) => frame.locator(sel, opts);
    await $('section.wg').first().waitFor({ timeout: 30000 });
    await dismissPrompts(page);
    await $('#pp-users').click();
    await $('#pp-existing-table').selectOption('Personnes');
    await $('#pp-existing-col').selectOption('Email');
    await $('button', { hasText: 'Relier cette table' }).click();
    await $('button.pc[data-persona="group:Stagiaires"]').waitFor();
    await $('#pp-users').click();
    await $('button.pc[data-persona="group:Stagiaires"]').click();
    await $('#pp-data').check();
    await $('section[data-table="Projets"] tbody tr.row').first().waitFor();

    const problems = [];
    const measure = async step => {
      await page.mouse.move(5, 5);
      // Une mesure prise pendant une transition de couleur ou un dessin en cours peut être fausse : on la reprend une fois avant de la compter.
      let found;
      for (let attempt = 0; attempt < 2; attempt++) {
        await page.waitForTimeout(400);
        found = await frame.locator('body').evaluate(MEASURE);
        if (!Object.values(found).some(list => list.length)) break;
      }
      for (const [kind, list] of Object.entries(found)) for (const item of list) problems.push(`${step} · ${kind} : ${item}`);
    };
    await measure('démarrage');
    await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
    await $('#pp-float .fb[data-effect="hide"]').click();
    await measure('colonne cachée');
    await $('#pp-open-rules').click();
    await measure('panneau des règles');
    await $('#pp-open-rules').click();
    await $('#pp-users').click();
    await measure('types d\'utilisateurs');
    await $('#pp-users').click();
    await $('#pp-structure').click();
    await measure('structure');
    await $('#pp-structure').click();
    assert.deepEqual(problems, [], `à corriger :\n${problems.join('\n')}`);

    // La barre d'icônes ne se pose jamais sous le pointeur : souris sur le bord droit de la ligne du nom de table, là où elle s'ouvre d'ordinaire.
    const wh = await $('section[data-table="Projets"] .wh').boundingBox();
    const pointer = { x: wh.x + wh.width - 60, y: wh.y + wh.height / 2 };
    await page.mouse.move(pointer.x, pointer.y);
    await $('#pp-float .fb').first().waitFor();
    await page.waitForTimeout(300);
    const bar = await $('#pp-float').boundingBox();
    assert.ok(!(pointer.x >= bar.x && pointer.x <= bar.x + bar.width && pointer.y >= bar.y && pointer.y <= bar.y + bar.height), `la barre n'est pas sous le pointeur (${JSON.stringify({ pointer, bar })})`);
    await page.mouse.move(5, 5);
    await page.keyboard.press('Escape');

    // Au clavier : Entrée sur un en-tête de colonne ouvre la barre d'icônes et le focus y entre ; les flèches passent d'un bouton à l'autre ; Échap ramène sur l'en-tête.
    const active = () => frame.locator('body').evaluate(() => { const a = document.activeElement; return { inBar: Boolean(a.closest && a.closest('#pp-float')), fk: a.dataset && a.dataset.fk, cell: a.dataset && a.dataset.cell, label: a.getAttribute && (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30) }; });
    const head = $('section[data-table="Projets"] th[data-col="Statut"]');
    await head.focus();
    await page.keyboard.press('Enter');
    await $('#pp-float button').first().waitFor();
    await page.waitForTimeout(300);
    const first = await active();
    assert.equal(first.inBar, true, 'Entrée sur un en-tête : le focus entre dans la barre d\'icônes');
    await page.keyboard.press('ArrowRight');
    const second = await active();
    assert.equal(second.inBar, true);
    assert.notEqual(second.label, first.label, 'les flèches passent au bouton suivant');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    assert.equal((await active()).fk, 'c|Projets|Statut', 'Échap ramène le focus sur l\'en-tête');

    // Les cases se focalisent (une seule dans l'ordre de tabulation) ; les flèches vont de case en case ; Entrée choisit la case.
    assert.equal(await $('section[data-table="Projets"] td.cell[tabindex="0"]').count(), 1, 'une seule case dans l\'ordre de tabulation par tableau');
    await $('section[data-table="Projets"] td.cell[tabindex="0"]').focus();
    const start = (await active()).cell;
    await page.keyboard.press('ArrowRight');
    const right = (await active()).cell;
    assert.notEqual(right, start, 'flèche droite : la case suivante');
    await page.keyboard.press('ArrowDown');
    const down = (await active()).cell;
    assert.equal(down.split('|')[1], right.split('|')[1], 'flèche bas : même colonne');
    assert.notEqual(down.split('|')[2], right.split('|')[2], 'flèche bas : la ligne suivante');
    await page.keyboard.press('Enter');
    await $('td.cell.is-selected').waitFor();
    assert.equal(await $('td.cell.is-selected').getAttribute('data-cell'), down, 'Entrée choisit la case');
    await ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
});
