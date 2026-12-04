// Les pages de tutoriel (tuto/) : elles obéissent aux mêmes consignes de sécurité que le widget (politique fermée, aucun script ni style en ligne, rien chargé hors du dépôt),
// et leurs médias sont ceux que le texte annonce (fichiers présents, tailles dites exactes, textes alternatifs, ancres qui mènent quelque part).
// Sans navigateur, les contrôles lisent les fichiers ; avec Playwright, les pages sont ouvertes pour de vrai (console, requêtes, animation, thème, petit écran).
// Les recettes de règles que la page « permissions » donne sont essayées dans un vrai Grist par test/reel/tuto-cas.test.mjs.
// Chaque page existe en français (tuto/) et en anglais (tuto/en/) : mêmes ancres, mêmes images, mêmes formules, et chacune renvoie à son double dans l'autre langue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { serve } from './reel/serveur.mjs';

const require = createRequire(import.meta.url);
let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  /* pas de Playwright : les essais du navigateur sont sautés */
}

const root = new URL('..', import.meta.url).pathname;
const read = rel => readFileSync(join(root, rel), 'utf8');
const htmlIn = dir =>
  readdirSync(join(root, 'tuto', dir))
    .filter(n => n.endsWith('.html'))
    .sort()
    .map(n => posix.join(dir, n));
const PAGES = [...htmlIn('.'), ...htmlIn('en')]; // chemins relatifs à tuto/ : « index.html », « en/index.html »…
const pages = Object.fromEntries(PAGES.map(name => [name, read(`tuto/${name}`)]));
const langOf = name => (name.startsWith('en/') ? 'en' : 'fr');
const twin = name => (langOf(name) === 'en' ? name.slice(3) : `en/${name}`);
const here = name => posix.dirname(name); // le dossier de la page, pour ses liens relatifs
const resolve = (name, ref) => posix.normalize(posix.join(here(name), ref));
const mbOf = (lang, bytes) => (lang === 'en' ? `${(bytes / 1048576).toFixed(1)} MB` : mo(bytes));

// Les seuls liens qui sortent : la vidéo de la DINUM (adresse vérifiée) et la documentation de Grist.
const VIDEO = 'https://tube.numerique.gouv.fr/w/3u3QfzMv66euFsa4zQDMhm';
const DOC_GRIST = /^https:\/\/support\.getgrist\.com\/access-rules\/(#[a-z-]+)?$/;
const ANCRES_GRIST = [
  'user-attribute-tables',
  'row-level-access-control',
  'access-rule-conditions',
  'view-as-another-user',
  'lock-down-structure',
]; // lues sur la page de Grist le 29/11/2026

const attrs = tag => Object.fromEntries([...tag.matchAll(/([a-zA-Z:-]+)(?:="([^"]*)")?/g)].slice(1).map(m => [m[1], m[2] ?? '']));
const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map(m => attrs(`x ${m[1]}`));

function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4) + buf.toString('ascii', 8, 12), 'RIFFWEBP', 'un fichier WebP');
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8X') return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1 };
  throw new Error(`WebP inconnu : ${kind}`);
}
const gifSize = buf => {
  assert.equal(buf.toString('ascii', 0, 3), 'GIF');
  return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
};
const mo = bytes => `${(bytes / 1048576).toFixed(1).replace('.', ',')} Mo`;

test('tutoriel : trois pages en français et leurs trois doubles en anglais, chacune avec sa politique de sécurité fermée et rien en ligne', () => {
  assert.deepEqual(PAGES, ['index.html', 'permissions.html', 'widget.html', 'en/index.html', 'en/permissions.html', 'en/widget.html']);
  for (const [name, html] of Object.entries(pages)) {
    const csp = html.match(/Content-Security-Policy" content="([^"]+)"/);
    assert.ok(csp, `${name} : politique de sécurité`);
    const policy = Object.fromEntries(
      csp[1]
        .split(';')
        .map(d => d.trim().split(/\s+/))
        .filter(d => d[0])
        .map(([k, ...v]) => [k, v]),
    );
    assert.deepEqual(policy['default-src'], ["'none'"], name);
    assert.deepEqual(policy['script-src'], ["'self'"], `${name} : seulement les scripts du dépôt`);
    assert.deepEqual(policy['style-src'], ["'self'"], name);
    assert.deepEqual(policy['img-src'], ["'self'", 'data:'], name);
    for (const d of ['connect-src', 'frame-src', 'worker-src', 'object-src', 'base-uri', 'form-action'])
      assert.deepEqual(policy[d], ["'none'"], `${name} ${d}`);
    assert.equal(/unsafe-|\*/.test(csp[1]), false, `${name} : ni unsafe-*, ni joker`);
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, `${name} : aucun script en ligne`);
    assert.equal(/<style|\sstyle=/i.test(html), false, `${name} : aucun style en ligne`);
    assert.equal(/\son[a-z]+\s*=/i.test(html), false, `${name} : aucun gestionnaire en ligne`);
    assert.equal(
      /<(iframe|object|embed|form|input|video|audio|base)\b/i.test(html),
      false,
      `${name} : ni cadre, ni formulaire, ni lecteur intégré`,
    );
    assert.match(html, new RegExp(`<html lang="${langOf(name)}">`), name);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, `${name} : un seul titre de page`);
    assert.ok(html.match(/<title>([^<]{4,})<\/title>/), `${name} : un titre`);
  }
});

test("tutoriel : le code et la feuille de style n'appellent rien dehors", () => {
  const js = read('tuto/tuto.js')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  for (const banned of [
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /insertAdjacentHTML/,
    /\beval\s*\(/,
    /new Function/,
    /\bfetch\s*\(/,
    /XMLHttpRequest/,
    /sendBeacon/,
    /WebSocket/,
    /document\.write/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /https?:\/\//,
  ]) {
    assert.equal(banned.test(js), false, `tuto.js : ${banned}`);
  }
  for (const m of js.matchAll(/import\s[^'"]*['"]([^'"]+)['"]/g)) assert.match(m[1], /^\.\.?\//, `import relatif : ${m[1]}`);
  const css = read('tuto/tuto.css');
  assert.equal(/@import|url\s*\(|https?:\/\//.test(css), false, 'tuto.css : ni @import, ni url(), ni adresse');
});

test('tutoriel : liens, ressources et ancres', () => {
  for (const [name, html] of Object.entries(pages)) {
    for (const t of [...tags(html, 'link'), ...tags(html, 'script'), ...tags(html, 'img')]) {
      const ref = t.href || t.src;
      if (!ref) continue;
      if (t.rel === 'alternate') {
        assert.equal(resolve(name, ref), twin(name), `${name} : la version dans l'autre langue`);
        assert.equal(t.hreflang, langOf(twin(name)), name);
      }
      assert.equal(/^[a-z]+:|^\/\//i.test(ref), false, `${name} : ressource locale seulement (${ref})`);
      assert.ok(existsSync(join(root, 'tuto', resolve(name, ref))), `${name} : ${ref} existe`);
    }
    for (const a of tags(html, 'a')) {
      if (!a.href) continue;
      if (/^https?:/.test(a.href)) {
        assert.ok(a.href === VIDEO || DOC_GRIST.test(a.href), `${name} : lien sortant non prévu (${a.href})`);
        assert.equal(a.target, '_blank', `${name} : ${a.href} s'ouvre dans un autre onglet`);
        assert.equal(a.rel, 'noopener noreferrer', `${name} : ${a.href} sans fuite du référent`);
        const anchor = a.href.split('#')[1];
        if (anchor) assert.ok(ANCRES_GRIST.includes(anchor), `${name} : ancre de la documentation de Grist lue sur la page (${anchor})`);
        continue;
      }
      const [file, anchor] = a.href.split('#');
      const target = file ? resolve(name, file) : name;
      assert.ok(existsSync(join(root, 'tuto', target)), `${name} : ${a.href} mène à un fichier`);
      if (anchor)
        assert.ok(
          new RegExp(`\\sid="${anchor}"`).test(pages[target] || read(`tuto/${target}`)),
          `${name} : l'ancre #${anchor} existe dans ${target}`,
        );
      if (a.class === 'lang') {
        assert.equal(target, twin(name), `${name} : le lien de langue mène au même tutoriel dans l'autre langue`);
        assert.equal(a.hreflang, langOf(twin(name)), name);
      }
    }
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${name} : identifiants uniques`);
  }
  for (const name of ['permissions.html', 'en/permissions.html'])
    assert.ok(pages[name].includes(`href="${VIDEO}"`), `${name} : la vidéo de la DINUM est liée`);
  for (const name of PAGES) assert.ok(/<a class="lang"/.test(pages[name]), `${name} : un lien vers l'autre langue`);
});

test("tutoriel : le français et l'anglais disent la même chose (mêmes ancres, mêmes images, mêmes formules)", () => {
  const ids = html => [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const imgs = html => tags(html, 'img').map(i => i.src);
  const gifs = html => [...html.matchAll(/data-gif="([^"]+)"/g)].map(m => m[1]);
  const formulas = html =>
    [
      ...new Set([...html.matchAll(/<code>([^<]+)<\/code>/g)].map(m => m[1].replace(/&quot;/g, '"')).filter(c => /[=!]=| in /.test(c))),
    ].sort();
  for (const name of PAGES.filter(n => langOf(n) === 'fr')) {
    const fr = pages[name];
    const en = pages[twin(name)];
    assert.deepEqual(ids(en), ids(fr), `${name} : les ancres de la version anglaise sont celles de la française (le widget y renvoie)`);
    assert.deepEqual(imgs(en), imgs(fr), `${name} : les mêmes images, dans le même ordre`);
    assert.deepEqual(gifs(en), gifs(fr), `${name} : les mêmes animations`);
    assert.deepEqual(formulas(en), formulas(fr), `${name} : les mêmes formules`);
    assert.deepEqual(
      tags(en, 'a')
        .filter(a => /^https?:/.test(a.href))
        .map(a => a.href),
      tags(fr, 'a')
        .filter(a => /^https?:/.test(a.href))
        .map(a => a.href),
      `${name} : les mêmes liens qui sortent`,
    );
  }
  // Les libellés du widget (en français : il n'a pas encore d'interface anglaise) sont cités tels quels dans la page anglaise du widget.
  for (const label of [
    'Relier cette table',
    "Types d'utilisateurs",
    'Simuler',
    'Revenir à ces règles',
    'Décrire ce changement',
    'Appliquer',
    'Autres options…',
    'Annuler le dernier',
    'Refaire',
    'Abandonner',
    'Réserver la structure aux propriétaires',
    'Sauvegardes et modèles',
    'Ajouter au brouillon',
    'Valider',
    'Tout rétablir',
    "Règles d'accès",
  ]) {
    assert.ok(pages['en/widget.html'].includes(label), `en/widget.html cite le libellé du widget « ${label} »`);
  }
});

test("widget : chaque lien d'aide du widget mène à un tutoriel et à une ancre qui existent, dans les deux langues", () => {
  const listJs = dir =>
    readdirSync(join(root, dir)).flatMap(n =>
      statSync(join(root, dir, n)).isDirectory() ? listJs(`${dir}/${n}`) : n.endsWith('.js') ? [`${dir}/${n}`] : [],
    );
  const calls = listJs('js').flatMap(f =>
    [...read(f).matchAll(/helpLink\(\s*'(?:[^'\\]|\\.)*',\s*'([a-z]+\.html)(?:#([a-z-]+))?'/g)].map(m => ({ f, page: m[1], anchor: m[2] })),
  );
  assert.ok(calls.length >= 5, `le widget a ses liens d'aide (${calls.length})`);
  for (const { f, page, anchor } of calls) {
    for (const name of [page, `en/${page}`]) {
      assert.ok(pages[name], `${f} : le tutoriel ${name} existe`);
      if (anchor) assert.ok(new RegExp(`\\sid="${anchor}"`).test(pages[name]), `${f} : l'ancre #${anchor} existe dans ${name}`);
    }
  }
  const help = read('js/ui/parts/basics.js');
  assert.match(help, /target: '_blank'/);
  assert.match(help, /rel: 'noopener noreferrer'/);
  assert.match(help, /href: `tuto\/\$\{page\}`/, "le lien est relatif au widget : il suit le widget, où qu'il soit servi");
});

test('tutoriel : des pages courtes : le détail est dans des dépliants natifs, et les ancres que le widget vise restent visibles sans rien déplier', () => {
  const body = html => html.match(/<main id="contenu">([\s\S]*?)<\/main>/)[1];
  // Ce qu'on lit sans rien déplier : le texte de la page sans le corps des dépliants ni les légendes d'images (on garde le résumé de chaque dépliant).
  const visibleWords = html =>
    body(html)
      .replace(/<div class="body">[\s\S]*?<\/div>\s*<\/details>/g, '</details>')
      .replace(/<figure[\s\S]*?<\/figure>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .split(/\s+/)
      .filter(Boolean).length;
  const BUDGET = { 'index.html': 350, 'widget.html': 800, 'permissions.html': 1150 };
  for (const [name, html] of Object.entries(pages)) {
    const words = visibleWords(html);
    assert.ok(
      words <= BUDGET[posix.basename(name)],
      `${name} : ${words} mots lus sans rien déplier (au plus ${BUDGET[posix.basename(name)]} : le reste va dans un dépliant)`,
    );
    const details = html.match(/<details class="more">[\s\S]*?<\/details>/g) || [];
    for (const d of details)
      assert.match(
        d,
        /^<details class="more">\s*<summary>[^<]{3,}<\/summary>\s*<div class="body">/,
        `${name} : un dépliant a son résumé d'une ligne puis son corps`,
      );
    assert.equal(
      (html.match(/<details\b/g) || []).length,
      details.length,
      `${name} : tous les dépliants sont de la même sorte (details.more)`,
    );
  }
  for (const name of PAGES.filter(n => langOf(n) === 'fr')) {
    const count = html => (html.match(/<details class="more">/g) || []).length;
    assert.equal(count(pages[twin(name)]), count(pages[name]), `${name} : autant de dépliants en français et en anglais`);
  }
  // Une ancre dans un dépliant fermé serait invisible : celles du widget et des liens entre pages sont toutes hors de tout dépliant.
  const listJs = dir =>
    readdirSync(join(root, dir)).flatMap(n =>
      statSync(join(root, dir, n)).isDirectory() ? listJs(`${dir}/${n}`) : n.endsWith('.js') ? [`${dir}/${n}`] : [],
    );
  const wanted = new Set();
  for (const f of listJs('js'))
    for (const m of read(f).matchAll(/helpLink\(\s*'(?:[^'\\]|\\.)*',\s*'([a-z]+\.html)#([a-z-]+)'/g)) wanted.add(`${m[1]}#${m[2]}`);
  for (const [name, html] of Object.entries(pages))
    for (const a of tags(html, 'a')) {
      const m = /^([a-z]*\.?html)?#([a-z-]+)$/.exec(a.href || '');
      if (m) wanted.add(`${m[1] || posix.basename(name)}#${m[2]}`);
    }
  for (const target of wanted) {
    const [file, anchor] = target.split('#');
    for (const name of [file, `en/${file}`]) {
      const html = pages[name];
      const at = html.search(new RegExp(`\\sid="${anchor}"`));
      assert.ok(at >= 0, `${name} : l'ancre #${anchor} existe`);
      const before = html.slice(0, at);
      const depth = (before.match(/<details\b/g) || []).length - (before.match(/<\/details>/g) || []).length;
      assert.equal(depth, 0, `${name} : l'ancre #${anchor} n'est pas dans un dépliant`);
    }
  }
});

test("tutoriel : chaque image dit ce qu'elle montre, avec sa vraie taille ; chaque animation a son image fixe et sa taille exacte", () => {
  const used = new Set();
  for (const [name, html] of Object.entries(pages)) {
    const lang = langOf(name);
    for (const img of tags(html, 'img')) {
      assert.ok(img.alt && img.alt.length > 20, `${name} : ${img.src} a un texte alternatif qui décrit`);
      const file = join(root, 'tuto', resolve(name, img.src));
      const size = img.src.endsWith('.webp') ? webpSize(readFileSync(file)) : gifSize(readFileSync(file));
      assert.equal(`${img.width}x${img.height}`, `${size.w}x${size.h}`, `${name} : width et height de ${img.src}`);
      used.add(resolve(name, img.src));
    }
    for (const fig of html.matchAll(/<figure class="anim" data-gif="([^"]+)" data-size="([^"]+)">([\s\S]*?)<\/figure>/g)) {
      const [, gif, dit, inner] = fig;
      const bytes = statSync(join(root, 'tuto', resolve(name, gif))).size;
      assert.equal(
        dit,
        mbOf(lang, bytes),
        `${name} : la taille de ${gif} est ${mbOf(lang, bytes)} (mettre data-size et le lien à jour si l'animation a été refaite)`,
      );
      assert.ok(inner.includes(`href="${gif}"`) && inner.includes(`(${dit})`), `${name} : le lien direct vers ${gif} dit sa taille`);
      const poster = inner.match(/<img src="([^"]+)"/)[1];
      const p = webpSize(readFileSync(join(root, 'tuto', resolve(name, poster))));
      const g = gifSize(readFileSync(join(root, 'tuto', resolve(name, gif))));
      assert.ok(Math.abs(p.w / p.h - g.w / g.h) < 0.01, `${name} : l'image fixe et l'animation ${gif} ont la même proportion`);
      used.add(resolve(name, gif));
    }
  }
  let total = 0;
  for (const dir of ['img', 'en/img']) {
    const files = readdirSync(join(root, 'tuto', dir));
    assert.deepEqual(
      files.filter(f => !used.has(`${dir}/${f}`)),
      [],
      `aucune image orpheline dans tuto/${dir}`,
    );
    for (const f of files) {
      const bytes = statSync(join(root, 'tuto', dir, f)).size;
      total += bytes;
      assert.ok(bytes < (f.endsWith('.gif') ? 4.5 : 0.5) * 1048576, `${dir}/${f} reste dans le budget de poids (${mo(bytes)})`);
    }
  }
  assert.ok(total < 32 * 1048576, `les deux dossiers d'images restent sous 32 Mo (${mo(total)})`);
});

test('tutoriel : une personne qui suit le tutoriel peut le faire avec les libellés de Grist et du widget', () => {
  // Les mots que le texte met entre « » ou en gras pour désigner un bouton du widget doivent exister dans son code : si l'interface change, le tutoriel le dit.
  const listJs = dir =>
    readdirSync(join(root, dir)).flatMap(n =>
      statSync(join(root, dir, n)).isDirectory() ? listJs(`${dir}/${n}`) : n.endsWith('.js') ? [`${dir}/${n}`] : [],
    );
  const widget = listJs('js').map(read).join('\n');
  for (const label of [
    'Relier cette table',
    "Types d'utilisateurs",
    'Simuler',
    'Revenir à ces règles',
    'Décrire ce changement',
    'Appliquer',
    'Autres options…',
    'Annuler le dernier',
    'Refaire',
    'Abandonner',
    'Réserver la structure aux propriétaires',
    'Sauvegardes et modèles',
    'Ajouter au brouillon',
    'Valider',
    'Tout rétablir',
  ]) {
    assert.ok(widget.includes(label), `le widget a toujours le libellé « ${label} »`);
  }
});

const run = !chromium ? { skip: 'Playwright absent' } : {};

test(
  "tutoriel : les pages s'ouvrent sans erreur, ne demandent rien hors du dépôt, lancent leur animation sur demande et tiennent sur un petit écran",
  run,
  async () => {
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      for (const name of PAGES) {
        const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
        const page = await ctx.newPage();
        const problems = [];
        const outside = [];
        page.on('pageerror', e => problems.push(String(e)));
        page.on('console', m => {
          if (m.type() === 'error') problems.push(`console : ${m.text()}`);
        });
        page.on('request', r => {
          if (!r.url().startsWith(server.url) && !r.url().startsWith('data:')) outside.push(r.url());
        });
        await page.goto(`${server.url}/tuto/${name}`);
        await page.waitForLoadState('networkidle');
        assert.deepEqual(problems, [], `${name} : pas d'erreur ni de violation de la politique`);
        assert.match(
          await page.locator('#theme-slot button').textContent(),
          langOf(name) === 'en' ? /^Theme/ : /^Thème/,
          `${name} : le bouton de thème parle la langue de la page`,
        );
        assert.deepEqual(outside, [], `${name} : aucune requête hors du dépôt`);
        assert.equal(await page.locator('#theme-slot button').count(), 1, `${name} : le bouton de thème est posé`);
        const broken = await page.evaluate(() =>
          [...document.images].filter(i => !(i.complete && i.naturalWidth > 0)).map(i => i.getAttribute('src')),
        );
        assert.deepEqual(broken, [], `${name} : toutes les images se chargent`);

        // Le thème : un clic passe de « système » à « clair » puis « sombre », et seul `pp_theme` est gardé.
        const bouton = page.locator('#theme-slot button');
        await bouton.click();
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
        await bouton.click();
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
        const stored = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
        assert.deepEqual(stored, { local: ['pp_theme'], session: [] }, `${name} : seul le thème est gardé dans le navigateur`);
        await bouton.click(); // retour à « système »

        // Les animations : l'image fixe d'abord, le GIF au clic, l'image fixe de nouveau au second clic.
        const play = page.locator('figure.anim .play').first();
        if (await play.count()) {
          const img = page.locator('figure.anim img').first();
          assert.match(
            await play.textContent(),
            langOf(name) === 'en' ? /Play/ : /Lancer/,
            `${name} : le bouton d'animation parle la langue de la page`,
          );
          const poster = await img.getAttribute('src');
          assert.match(poster, /\.webp$/, `${name} : l'image fixe d'abord`);
          await play.click();
          await page.waitForFunction(
            () =>
              document.querySelector('figure.anim img').src.endsWith('.gif') && document.querySelector('figure.anim img').naturalWidth > 0,
          );
          assert.equal(await play.getAttribute('aria-pressed'), 'true');
          await play.click();
          assert.equal(await img.getAttribute('src'), poster, `${name} : le second clic remet l'image fixe`);
        }
        await ctx.close();

        // Un téléphone : rien ne déborde de la page.
        const phone = await browser.newContext({ viewport: { width: 375, height: 800 } });
        const small = await phone.newPage();
        await small.goto(`${server.url}/tuto/${name}`);
        await small.waitForLoadState('networkidle');
        const overflow = await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 0, `${name} : pas de défilement horizontal sur 375 px (dépasse de ${overflow} px)`);
        await phone.close();
      }
    } finally {
      await browser.close();
      server.close();
    }
  },
);
