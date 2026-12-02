// De quoi filmer le widget dans un vrai Grist, avec le navigateur de test (Playwright) : ouvrir le document comme une personne, un curseur et une bulle
// de légende dessinés par-dessus (Grist les voit comme du simple contenu), la souris qui glisse jusqu'à sa cible, puis les images et les GIF
// découpés dans la vidéo (ffmpeg). Rien de ceci n'est dans le widget : ce sont des outils de documentation.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync, statSync, renameSync, existsSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import * as lab from '../../test/reel/lab.mjs';

const require = createRequire(import.meta.url);
export const { chromium } = require('playwright');

export const VIEWPORT = { width: 1500, height: 960 };
// La langue de Grist pour les prises de vue : « fr » (par défaut) ou « en » (--lang en). Le widget, lui, reste en français : il n'est pas encore traduit.
export const config = { lang: 'fr' };

// Le curseur (une flèche), l'onde d'un clic et la légende, dans la page de Grist (pas dans le cadre du widget).
function installOverlay() {
  if (window.top !== window) return;
  const ARROW =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><path d="M3 2l17 9.5-7.4 1.9L9.6 21z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    );
  const mount = () => {
    if (document.getElementById('__cur')) return;
    const cur = document.createElement('div');
    cur.id = '__cur';
    Object.assign(cur.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '26px',
      height: '26px',
      zIndex: '2147483647',
      pointerEvents: 'none',
      backgroundImage: `url("${ARROW}")`,
      backgroundRepeat: 'no-repeat',
      transform: 'translate(-60px,-60px)',
      transition: 'transform .02s linear',
    });
    const cap = document.createElement('div');
    cap.id = '__cap';
    Object.assign(cap.style, {
      position: 'fixed',
      zIndex: '2147483646',
      pointerEvents: 'none',
      display: 'none',
      maxWidth: '760px',
      padding: '10px 18px',
      borderRadius: '999px',
      background: '#1b2430',
      color: '#fff',
      font: '600 17px/1.35 system-ui, sans-serif',
      boxShadow: '0 6px 20px rgba(0,0,0,.35)',
    });
    document.documentElement.append(cap, cur);
    window.__cur = (x, y) => {
      cur.style.transform = `translate(${x}px,${y}px)`;
    };
    window.__ripple = (x, y) => {
      const r = document.createElement('div');
      Object.assign(r.style, {
        position: 'fixed',
        left: `${x - 18}px`,
        top: `${y - 18}px`,
        width: '36px',
        height: '36px',
        borderRadius: '50%',
        border: '3px solid #2f6fed',
        zIndex: '2147483645',
        pointerEvents: 'none',
        opacity: '0.9',
        transform: 'scale(.3)',
        transition: 'transform .35s ease-out, opacity .35s ease-out',
      });
      document.documentElement.append(r);
      requestAnimationFrame(() => {
        r.style.transform = 'scale(1.2)';
        r.style.opacity = '0';
      });
      setTimeout(() => r.remove(), 450);
    };
    window.__caption = (text, box) => {
      if (!text) {
        cap.style.display = 'none';
        return;
      }
      cap.textContent = text;
      cap.style.display = 'block';
      const b = box || { x: 0, y: 0, w: innerWidth, h: innerHeight };
      cap.style.left = '0';
      cap.style.top = '0';
      cap.style.left = `${Math.round(b.x + 6)}px`;
      cap.style.top = `${Math.round(b.y + (b.h - cap.offsetHeight) / 2)}px`;
    };
    // Une pastille numérotée et un cadre, pour les images annotées (la légende des numéros est écrite dans la page du tutoriel).
    window.__badge = (n, x, y) => {
      const d = document.createElement('div');
      d.className = '__ann';
      d.textContent = String(n);
      Object.assign(d.style, {
        position: 'fixed',
        left: `${x - 15}px`,
        top: `${y - 15}px`,
        width: '30px',
        height: '30px',
        borderRadius: '50%',
        background: '#d84343',
        color: '#fff',
        font: '700 17px/30px system-ui, sans-serif',
        textAlign: 'center',
        zIndex: '2147483644',
        pointerEvents: 'none',
        boxShadow: '0 0 0 3px #fff, 0 2px 6px rgba(0,0,0,.4)',
      });
      document.documentElement.append(d);
    };
    window.__box = (x, y, w, h) => {
      const d = document.createElement('div');
      d.className = '__ann';
      Object.assign(d.style, {
        position: 'fixed',
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
        border: '3px solid #d84343',
        borderRadius: '8px',
        zIndex: '2147483643',
        pointerEvents: 'none',
        boxSizing: 'border-box',
      });
      document.documentElement.append(d);
    };
    window.__clearAnn = () => document.querySelectorAll('.__ann').forEach(e => e.remove());
    // Cache le bandeau « Authentication is not enforced » du Grist de test (il n'existe pas sur une vraie instance).
    const hide = () => {
      for (const e of document.querySelectorAll('div'))
        if (e.children.length === 0 && e.textContent.trim() === 'Authentication is not enforced') {
          let p = e;
          while (p.parentElement && p.parentElement.children.length === 1) p = p.parentElement;
          e.style.visibility = 'hidden';
        }
    };
    new MutationObserver(hide).observe(document.documentElement, { childList: true, subtree: true });
    hide();
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount);
  else mount();
}

// L'adresse publique du widget (GitHub Pages) : le document la porte, et le navigateur de test la sert depuis le dossier du dépôt (pas d'accès réseau).
export const PAGES = 'https://lombre33.github.io/grist-widget-PermissionsPlus';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

// Ouvre le document comme `email`, sur la page `viewRef`, avec le script d'API de Grist servi par le Grist de test.
// `film` : un dossier où Playwright enregistre la vidéo de la page. `racine` : le dossier du dépôt servi à la place de GitHub Pages.
// `attendreWidget` : false pour ouvrir une page de Grist qui n'est pas celle du widget.
export async function ouvrir(
  browser,
  {
    doc,
    viewRef = null,
    chemin = null,
    email,
    racine,
    film = null,
    viewport = VIEWPORT,
    scale = 1,
    panneauDroit = false,
    attendreWidget = true,
  },
) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    locale: config.lang === 'en' ? 'en-US' : 'fr-FR',
    ...(film ? { recordVideo: { dir: film, size: viewport } } : {}),
  });
  await ctx.addCookies(await lab.browserCookies(email));
  await ctx.addInitScript(installOverlay);
  await lab.serveWidgetApi(ctx);
  await ctx.route(`${PAGES}/**`, async route => {
    let path = decodeURIComponent(new URL(route.request().url()).pathname.slice('/grist-widget-PermissionsPlus/'.length)) || 'index.html';
    if (path.endsWith('/')) path += 'index.html';
    const file = join(racine, path);
    if (!file.startsWith(racine) || !existsSync(file)) return route.fulfill({ status: 404, body: 'introuvable' });
    let body = readFileSync(file);
    // Le Grist d'essai est en http sur cette machine : la page de lecture du partage n'appelle que https, on ajoute pour la prise son origine (et rien d'autre) à sa politique,
    // comme le fait test/reel/serveur.mjs. Sur un vrai Grist (https), rien à changer.
    if (path === 'partage/index.html')
      body = Buffer.from(
        body.toString('utf8').replace('connect-src https:;', `connect-src https: ${new URL(process.env.GRIST_URL).origin};`),
      );
    await route.fulfill({ status: 200, contentType: TYPES[extname(file)] || 'application/octet-stream', body });
  });
  // La page de lecture du partage public (partage/) interroge l'API du document sans compte ni cookie. Ici la page porte l'adresse publique du widget (GitHub Pages) et le Grist d'essai est
  // en http sur cette machine : Chromium refuse ce passage vers le réseau local. On fait donc la même requête, sans cookie, depuis ce script, et on rend sa réponse à la page.
  // Les requêtes de Grist lui-même vers l'API du document ne sont pas touchées.
  await ctx.route(new RegExp(`^${process.env.GRIST_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/api/docs/[^/]+$`), async route => {
    const request = route.request();
    if (!request.frame()?.url().includes('/partage/')) return route.continue();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const r = await fetch(request.url(), { headers: { Accept: 'application/json' } });
    await route.fulfill({ status: r.status, headers: { ...cors, 'content-type': 'application/json' }, body: await r.text() });
  });
  const page = await ctx.newPage();
  const pageCreatedAt = Date.now();
  const problems = [];
  // Une violation de la politique de sécurité du widget (ou une erreur de sa console) fait échouer la prise : une capture ne vaut que si le widget va bien.
  page.on('console', m => {
    const own = m.location().url.startsWith(PAGES);
    const isCsp =
      /Content Security Policy/i.test(m.text()) &&
      !/grist-plugin-api\.js/.test(m.location().url) &&
      !/Applying inline style/.test(m.text());
    if (m.type() === 'error' && (own || isCsp)) problems.push(`console : ${m.text().slice(0, 200)} @ ${m.location().url}`);
  });
  await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${chemin || viewRef}`);
  const frame = page.frameLocator(`iframe[src^="${PAGES}"]`).first();
  if (attendreWidget) await frame.locator('section.wg').first().waitFor({ timeout: 40000 });
  else await page.waitForTimeout(2500);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
  if (!panneauDroit) await fermerPanneauDroit(page);
  await page.waitForTimeout(600);
  return { ctx, page, frame, problems, pageCreatedAt, $: (sel, opts) => frame.locator(sel, opts) };
}

// Le panneau de droite de Grist (réglages du widget) s'ouvre avec la page du widget : on le ferme pour que le widget ait toute la place.
export async function fermerPanneauDroit(page) {
  const opener = page.locator('.test-right-opener');
  if ((await opener.count()) && (await page.locator('.test-right-panel').boundingBox())?.width > 10) await opener.click();
}

// Le centre d'un élément, en pixels de la fenêtre (même pour un élément dans le cadre du widget).
export async function centre(locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("élément introuvable à l'écran");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b };
}

// La souris glisse jusqu'à (x, y) en `steps` pas, le curseur dessiné la suit ; `pause` laisse le temps de voir l'arrivée.
export async function glisser(page, x, y, { steps = 14, pause = 250 } = {}) {
  const from = await page.evaluate(() => window.__last || { x: 80, y: 80 });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps,
      e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // départ et arrivée doux
    const px = from.x + (x - from.x) * e,
      py = from.y + (y - from.y) * e;
    await page.mouse.move(px, py);
    await page.evaluate(
      ([a, b]) => {
        window.__last = { x: a, y: b };
        window.__cur?.(a, b);
      },
      [px, py],
    );
    await page.waitForTimeout(18);
  }
  await page.waitForTimeout(pause);
}

export async function survoler(page, locator, opts = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const { x, y } = await centre(locator);
  await glisser(page, x, y, opts);
}

export async function cliquer(page, locator, { pause = 450, ...opts } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const { x, y } = await centre(locator);
  await glisser(page, x, y, opts);
  await page.evaluate(([a, b]) => window.__ripple?.(a, b), [x, y]);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
  await page.waitForTimeout(pause);
}

// La zone d'une prise : le cadre du widget et, au-dessus, la bande de 46 px où se pose la légende (sinon la légende cacherait le widget).
export async function zoneWidget(page) {
  const b = await page.locator('iframe').first().boundingBox();
  return { x: Math.round(b.x), y: Math.round(b.y) - 46, width: Math.round(b.width), height: Math.round(b.height) + 46 };
}
// Une légende dans la bande au-dessus du widget ; `null` l'efface.
export async function legende(page, text, bande = null) {
  if (!text) {
    await page.evaluate(() => window.__caption?.(null));
    return;
  }
  const z = bande || (await zoneWidget(page));
  await page.evaluate(
    ([t, box]) => window.__caption?.(t, box),
    [text, bande ? { x: z.x, y: z.y, w: z.width, h: z.height } : { x: z.x, y: z.y, w: z.width, h: 40 }],
  );
}
// Une pastille numérotée au centre-haut gauche d'un élément (ou à (dx, dy) de son coin haut gauche).
export async function pastille(page, n, locator, { dx = 0, dy = 0, droite = false } = {}) {
  const b = await locator.boundingBox();
  if (!b) throw new Error(`pastille ${n} : élément introuvable`);
  await page.evaluate(([k, x, y]) => window.__badge(k, x, y), [n, b.x + (droite ? b.width : 0) + dx, b.y + dy]);
}
export async function cadre(page, locator, { marge = 4 } = {}) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('cadre : élément introuvable');
  await page.evaluate(([x, y, w, h]) => window.__box(x, y, w, h), [b.x - marge, b.y - marge, b.width + 2 * marge, b.height + 2 * marge]);
}
export const effacerNotes = page => page.evaluate(() => window.__clearAnn?.());

export const attendre = (page, ms) => page.waitForTimeout(ms);

// Réessaie une mesure jusqu'à ce que l'interface (qui se redessine à l'image suivante) soit à jour.
export async function enfin(measure, expected, label) {
  let last;
  for (let i = 0; i < 60; i++) {
    last = await measure();
    if (last === expected) return;
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`${label || 'mesure'} : attendu ${expected}, lu ${last}`);
}

// Les prises : une image fixe (WebP) ou un GIF taillé dans la vidéo, avec une image fixe de départ (pour ne pas animer sans demande).
export function dossierSortie(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}

// Ferme le contexte (la vidéo est alors écrite), puis taille un GIF dans la vidéo : de `debut` à `fin` (ms depuis la création de la page), recadré sur `boite`.
export async function fermerEtFilmer(ctx, page, { debut, fin, sortie, boite, largeur = 1000, fps = 8, outDir }) {
  const video = page.video();
  await ctx.close();
  const src = await video.path();
  const dur = Math.max(0.5, (fin - debut) / 1000);
  const crop = boite ? `crop=${boite.width}:${boite.height}:${boite.x}:${boite.y},` : '';
  const gif = join(outDir, `${sortie}.gif`);
  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-ss',
    (debut / 1000).toFixed(2),
    '-t',
    dur.toFixed(2),
    '-i',
    src,
    '-vf',
    `fps=${fps},${crop}scale=${largeur}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=64[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    '-loop',
    '0',
    gif,
  ]);
  return { gif, taille: statSync(gif).size, duree: dur };
}

// Une image fixe de la page (ou d'une zone, `clip`), enregistrée en PNG dans `fichier`.
export async function image(page, fichier, clip = null) {
  await page.screenshot({ path: fichier, ...(clip ? { clip } : {}) });
}
export { rmSync, readdirSync, renameSync };
