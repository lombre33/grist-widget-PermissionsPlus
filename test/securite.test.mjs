// Gardes de sécurité, sans Grist : la politique de la page, ce que le code s'interdit, le stockage refusé, les adresses dites dans GFS-ETAT.md,
// et la page qui dit ce qui manque quand le script d'API de Grist ne se charge pas. Ce sont des gardes de code : elles prouvent que ces règles
// tiennent à chaque essai, pas que la page est « sécurisée » (la politique est appliquée par le navigateur, l'alerte informe sans protéger).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { serve } from './reel/serveur.mjs';

const root = new URL('..', import.meta.url).pathname;
const read = rel => readFileSync(join(root, rel), 'utf8');
const listJs = dir =>
  readdirSync(join(root, dir)).flatMap(name => {
    const rel = `${dir}/${name}`;
    return statSync(join(root, rel)).isDirectory() ? listJs(rel) : rel.endsWith('.js') ? [rel] : [];
  });
// Le code du widget (le kit commun a ses propres gardes) ; les commentaires sont retirés pour ne juger que ce qui s'exécute.
const widget = listJs('js').map(file => ({
  file,
  code: read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1'),
}));

const WIDGET_HOST = 'js/ui/widget/widget-host.js';
const PROBE = 'js/app/actions/public-probe.js';
const html = read('index.html');
const policy = Object.fromEntries(
  html
    .match(/Content-Security-Policy" content="([^"]+)"/)[1]
    .split(';')
    .map(d => d.trim().split(/\s+/))
    .filter(d => d[0])
    .map(([name, ...values]) => [name, values]),
);

test('la politique de sécurité de la page : fermée par défaut, aucun style ni script en ligne, aucun appel sortant', () => {
  assert.deepEqual(policy['default-src'], ["'none'"]);
  assert.deepEqual(
    policy['script-src'],
    ["'self'", "'unsafe-eval'", 'https://docs.getgrist.com/grist-plugin-api.js'],
    "le script d'API de Grist par son adresse entière (il exige 'unsafe-eval')",
  );
  assert.deepEqual(policy['connect-src'], ["'self'"]);
  for (const name of ['object-src', 'base-uri', 'form-action', 'worker-src']) assert.deepEqual(policy[name], ["'none'"], name);
  // Exception décidée par Antoine le 29/11/2026 : les widgets personnalisés du document s'exécutent dans l'aperçu, sur un geste, dans un cadre isolé (adresse lue dans le
  // document, donc inconnue d'avance : seul « https: » la borne). Voir js/ui/widget/widget-host.js et GFS-ETAT.md.
  assert.deepEqual(policy['frame-src'], ["'self'", 'https:'], 'nos propres pages (partage/) et https seulement');
  assert.deepEqual(policy['style-src'], ["'self'"]);
  assert.equal(
    /unsafe-inline|\sdata:|\*/.test(
      Object.entries(policy)
        .filter(([k]) => k !== 'img-src')
        .map(([, v]) => v.join(' '))
        .join(' '),
    ),
    false,
    "ni 'unsafe-inline', ni joker, ni data: hors des images",
  );
  assert.deepEqual(policy['img-src'], ["'self'", 'data:']);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/.test(html), false, 'aucun script en ligne dans index.html');
  assert.equal(/\sstyle=|<style/.test(html), false, 'aucun style en ligne dans index.html');
});

test("le code du widget s'interdit : HTML inséré, écoute de messages, envoi, évaluation, chargement dynamique, console.log, style en ligne", () => {
  const banned = [
    [/\b(innerHTML|outerHTML|insertAdjacentHTML)\b/, 'HTML inséré dans la page'],
    [/\bdocument\.write/, 'document.write'],
    [/\bon(message|messageerror)\s*=/, 'window.onmessage ='],
    [/\baddEventListener\(\s*['"]message['"]/, 'écoute de messages sans garde', [WIDGET_HOST, PROBE]],
    [/\bpostMessage\b/, 'postMessage', [WIDGET_HOST]],
    [/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts)\b/, 'appel sortant'],
    [/\bimport\s*\(/, 'import() dynamique'],
    [/\beval\s*\(|new\s+Function\b|\bsetTimeout\(\s*['"`]/, 'évaluation de texte'],
    [/\bconsole\.log\b/, 'console.log'],
    [/setAttribute\(\s*['"]style['"]/, 'style en ligne par setAttribute'],
    [/\bstyle\s*:\s*['"`]/, 'style en ligne par le constructeur h()'],
    [/\bcreateContextualFragment|\bDOMParser\b/, 'HTML lu comme du code'],
  ];
  for (const { file, code } of widget)
    for (const [re, what, allowedIn] of banned)
      if (![].concat(allowedIn || []).includes(file)) assert.equal(re.test(code), false, `${file} : ${what}`);
});

// Le seul fichier qui parle à un cadre : un seul écouteur gardé par `event.source`, des réponses à cette fenêtre seulement, un cadre sans `allow-same-origin`, aucun chemin d'écriture
// vers le document, aucun jeton d'accès donné au widget.
test("l'hôte des widgets : écouteur gardé par event.source, cadre en bac à sable sans allow-same-origin, aucune écriture dans le document, aucun jeton", () => {
  const code = Object.fromEntries(widget.map(w => [w.file, w.code]));
  const host = code[WIDGET_HOST];
  assert.equal((host.match(/addEventListener\(\s*['"]message['"]/g) || []).length, 1, 'un seul écouteur de messages');
  assert.match(host, /event\.source/, "l'écouteur lit event.source");
  assert.match(host, /frame\.iframe\.contentWindow === event\.source/, "il ne lit que la fenêtre d'un cadre créé");
  assert.match(host, /sandbox: 'allow-scripts'/, "le cadre n'a que le droit d'exécuter des scripts");
  assert.equal(
    Object.values(code).some(c => /allow-same-origin/.test(c)),
    false,
    'aucun cadre avec allow-same-origin',
  );
  assert.equal(/postMessage\(msg, '\*'\)/.test(host), true);
  for (const file of ['js/ui/widget/widget-host.js', 'js/ui/widget/widget-rpc.js', 'js/ui/widget/widget-data.js'])
    assert.equal(
      /port\.apply|applyUserActions\(\[|\.apply\(/.test(code[file].replace(/applyUserActions\(actions\)/g, '')),
      false,
      `${file} n'écrit jamais dans le document`,
    );
  assert.match(
    code['js/ui/widget/widget-rpc.js'],
    /getAccessToken\(\)\s*\{\s*throw new Error/,
    "aucun jeton d'accès n'est donné au widget",
  );
});

test("le stockage du navigateur n'est touché que par persist.js, et le widget marche s'il est refusé", async () => {
  for (const { file, code } of widget)
    if (file !== 'js/app/state/persist.js')
      assert.equal(
        /\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/.test(code),
        false,
        `${file} touche le stockage hors de persist.js`,
      );
  const persistCode = widget.find(w => w.file === 'js/app/state/persist.js').code;
  assert.equal(
    /\blocalStorage\b/.test(persistCode),
    false,
    "le brouillon (e-mails, valeurs de cellules) n'est jamais dans localStorage, lisible par tout le domaine",
  );
  const refused = {
    get localStorage() {
      throw new Error('refusé');
    },
    get sessionStorage() {
      throw new Error('refusé');
    },
  };
  const before = globalThis.window;
  globalThis.window = refused;
  try {
    const persist = await import('../js/app/state/persist.js');
    persist.setScope('doc');
    assert.doesNotThrow(() => persist.keep('draft', { choices: [] }));
    assert.doesNotThrow(() => persist.keep('verify', { at: 1 }));
    assert.equal(persist.recall('draft'), null);
    assert.equal(persist.recall('verify'), null);
  } finally {
    globalThis.window = before;
  }
});

test("chaque adresse du code est dite dans GFS-ETAT.md, et la politique n'en ouvre pas d'autre", () => {
  const said = read('GFS-ETAT.md');
  const found = new Set();
  for (const file of ['index.html', ...listJs('js')])
    for (const m of read(file).matchAll(/https?:\/\/[^\s'"`)<>;]+/g)) found.add(m[0].replace(/[.,]$/, ''));
  found.delete('http://www.w3.org/2000/svg'); // l'espace de noms des icônes SVG, pas une adresse appelée
  assert.ok(found.size > 0);
  for (const url of found) assert.ok(said.includes(url), `${url} n'est pas dit dans GFS-ETAT.md`);
  for (const [name, values] of Object.entries(policy))
    for (const v of values) if (/^https?:/.test(v)) assert.ok(said.includes(v), `${name} ouvre ${v} sans le dire dans GFS-ETAT.md`);
});

test('README et SECURITY.md disent ce que les consignes demandent', () => {
  const readme = read('README.md');
  assert.match(readme, /localStorage/, 'le README dit ce que le widget garde dans localStorage');
  assert.match(readme, /Accès complet|accès \*\*Complet\*\*|accès complet/i, "le README dit pourquoi l'accès complet");
  assert.match(read('SECURITY.md'), /vdp\.numerique\.gouv\.fr/, "SECURITY.md donne la politique de divulgation de l'État");
  assert.match(read('SECURITY.md'), /Report a vulnerability/, 'SECURITY.md dit où signaler en privé');
});

// Sans le script d'API de Grist (adresse bloquée) : la page le dit, avec l'adresse, au lieu de rester sur « Chargement… ».
const require = createRequire(import.meta.url);
let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  /* pas de Playwright : essai sauté */
}

test(
  "sans le script d'API de Grist, la page le dit et ne laisse aucune erreur non rattrapée",
  { skip: !chromium, timeout: 60000 },
  async () => {
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      const violations = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.addInitScript(() =>
        document.addEventListener('securitypolicyviolation', e => {
          (window.__violations = window.__violations || []).push(`${e.violatedDirective} ${e.blockedURI}`);
        }),
      );
      await page.route('https://docs.getgrist.com/grist-plugin-api.js', route => route.abort());
      await page.goto(`${server.url}/index.html`);
      await page.locator('.banner.bad').waitFor({ timeout: 10000 });
      assert.match(
        await page.locator('.banner.bad').innerText(),
        /script d'API de Grist n'a pas pu être chargé \(https:\/\/docs\.getgrist\.com\/grist-plugin-api\.js\)/,
      );
      violations.push(...(await page.evaluate(() => window.__violations || [])));
      assert.deepEqual(errors, []);
      assert.deepEqual(violations, [], 'aucune violation de la politique de sécurité au chargement');
    } finally {
      await browser.close();
      server.close();
    }
  },
);

// Du texte hostile écrit dans le document (titre de formulaire, question d'un champ, nom de page, adresse de widget) : il s'affiche comme du texte, ne crée ni élément,
// ni lien, ni cadre, et rien n'est chargé depuis l'adresse du widget (les consignes interdisent de charger du code depuis une adresse lue dans le document).
const HOSTILE = '<img src="https://pirate.invalid/x.png" onerror="window.__pwned=1"><script>window.__pwned=1</script>';
const hostileGrist = () => {
  const H = window.__HOSTILE;
  const col = (id, colId, type, pos) => ({ id, parentId: 1, colId, type, parentPos: pos, label: colId });
  const meta = {
    _grist_Tables: [{ id: 1, tableId: 'Projets' }],
    _grist_Tables_column: [col(1, 'Nom', 'Text', 1), col(2, 'Note', 'Text', 2)],
    _grist_Views: [
      { id: 10, name: H },
      { id: 11, name: 'Widget' },
    ],
    _grist_Views_section: [
      {
        id: 20,
        parentId: 10,
        tableRef: 1,
        parentKey: 'form',
        rawViewSectionRef: 90,
        layoutSpec: JSON.stringify({
          type: 'Layout',
          submitText: H,
          children: [
            { type: 'Paragraph', text: `# ${H}` },
            { type: 'Section', children: [{ type: 'Field', leaf: 301 }] },
            { type: 'Submit' },
          ],
        }),
      },
      {
        id: 21,
        parentId: 11,
        tableRef: 1,
        parentKey: 'custom',
        rawViewSectionRef: 91,
        options: JSON.stringify({
          customView: JSON.stringify({ mode: 'url', url: 'javascript:window.__pwned=1//https://pirate.invalid/' + H, access: 'full' }),
        }),
      },
    ],
    _grist_Views_section_field: [
      { id: 301, parentId: 20, colRef: 1, parentPos: 1, widgetOptions: JSON.stringify({ question: H, description: H }) },
    ],
    _grist_Pages: [
      { id: 1, viewRef: 10, pagePos: 1, indentation: 0 },
      { id: 2, viewRef: 11, pagePos: 2, indentation: 0 },
    ],
    _grist_ACLResources: [{ id: 1, tableId: '*', colIds: '*' }],
    _grist_ACLRules: [{ id: 1, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' }],
    _grist_Shares: [],
    PermissionsPlus: [],
    Projets: [{ id: 1, Nom: H, Note: H }],
  };
  const toCols = rows => {
    const out = { id: rows.map(r => r.id) };
    const names = new Set();
    rows.forEach(r => Object.keys(r).forEach(k => k !== 'id' && names.add(k)));
    for (const n of names) out[n] = rows.map(r => r[n] ?? null);
    return out;
  };
  window.grist = {
    ready() {},
    getOption: async () => undefined,
    setOption: async () => {},
    docApi: {
      fetchTable: async t => {
        if (!(t in meta)) throw new Error(`inconnue ${t}`);
        return toCols(meta[t]);
      },
      applyUserActions: async () => ({}),
      getDocName: async () => 'hostile',
    },
  };
};

test(
  'du texte hostile dans le document (formulaire, widget, page, cellule) reste du texte : aucun élément, lien, cadre ni appel créé',
  { skip: !chromium, timeout: 60000 },
  async () => {
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
      const requests = [];
      ctx.on('request', r => {
        if (!r.url().startsWith(server.url) && !r.url().startsWith('data:')) requests.push(r.url());
      });
      await ctx.route('https://docs.getgrist.com/grist-plugin-api.js', route =>
        route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          body: `window.__HOSTILE = ${JSON.stringify(HOSTILE)}; (${hostileGrist.toString()})();`,
        }),
      );
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(`${server.url}/index.html`);
      await page.locator('.gwin').waitFor({ timeout: 15000 });
      await page.locator('#pp-steps-ok').click(); // la bande « Premiers pas » est un lien de l'application (le tutoriel), pas un lien du document : on la ferme avant de compter les liens
      await page.locator('#pp-data').check();
      const look = async name => {
        await page.locator('.gnav .gp', { hasText: name }).first().click();
        await page.waitForTimeout(400);
        return page.evaluate(() => ({
          pwned: window.__pwned === 1,
          tags: [
            ...document.querySelectorAll(
              '.stage img, .stage script, .stage iframe, .stage a, .gnav img, .gnav script, .gnav a, .stage object, .stage embed',
            ),
          ].map(e => e.tagName),
          text: document.querySelector('.stage').innerText,
        }));
      };
      const form = await look('<img');
      assert.equal(form.pwned, false);
      assert.deepEqual(form.tags, [], "le formulaire n'a créé ni image, ni script, ni lien, ni cadre");
      assert.ok(form.text.includes('<img src="https://pirate.invalid/x.png"'), 'le texte hostile est lu comme du texte');
      const widget = await look('Widget');
      assert.equal(widget.pwned, false);
      assert.deepEqual(widget.tags, [], "le widget personnalisé n'a créé ni cadre ni lien : son adresse est dite, pas ouverte");
      assert.ok(widget.text.includes("n'a pas d'adresse en https"), "une adresse javascript: n'est pas exécutable");
      assert.equal(
        await page.locator('#pp-widget-run').isDisabled(),
        true,
        "le bouton « Exécuter » est éteint pour une adresse qui n'est pas en https",
      );
      assert.equal(await page.locator('#pp-frames iframe').count(), 0, "aucun cadre n'est créé");
      assert.deepEqual(
        requests.filter(u => /pirate\.invalid|javascript:/.test(u)),
        [],
        'aucun appel vers une adresse lue dans le document',
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      server.close();
    }
  },
);

// Le chargement du widget : chaque import relatif du code et chaque fichier de la page existe, avec la casse exacte (GitHub Pages distingue la casse et renvoie une page HTML
// pour un fichier absent, que le navigateur refuse pour un module : « type MIME interdit »). Et si un fichier manque quand même, la page le dit.
test('chaque import relatif et chaque fichier de la page existent (casse exacte)', () => {
  const tracked = new Set(execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean));
  // Le kit commun est un sous-module : ses fichiers ne sont pas dans la liste de git de ce dépôt, on les cherche sur le disque, nom par nom (casse exacte).
  const onDisk = rel =>
    rel
      .split('/')
      .reduce((dir, part) => (dir === null ? null : readdirSync(join(root, dir || '.')).includes(part) ? join(dir, part) : null), '') !==
    null;
  const exists = rel => (rel.startsWith('kit/') ? onDisk(rel) : tracked.has(rel));
  const missing = [];
  for (const file of listJs('js')) {
    const source = read(file);
    for (const match of source.matchAll(
      /(?:^|\n)\s*(?:import|export)\s[^;'"`]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|\n)\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/g,
    )) {
      const spec = match[1] || match[2];
      const target = join(file, '..', spec).split('\\').join('/');
      if (!exists(target)) missing.push(`${file} → ${spec}`);
    }
  }
  for (const [, ref] of html.matchAll(/(?:src|href)="((?!https?:)[^"#?]+)"/g)) if (!exists(ref)) missing.push(`index.html → ${ref}`);
  assert.deepEqual(missing, [], "un fichier importé n'est pas suivi par git (ou la casse diffère) : il serait absent en ligne");
  assert.ok(tracked.has('.nojekyll'), '.nojekyll : GitHub Pages sert les fichiers tels quels, sans passer par Jekyll');
  assert.ok(
    [...tracked].some(f => f.startsWith('js/') && f.endsWith('.js')),
    'la liste des fichiers suivis est lue',
  );
});

test(
  'si un fichier du widget ne se charge pas (servi en HTML), la page le dit et propose de recharger',
  { skip: !chromium, timeout: 60000 },
  async () => {
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.route('https://docs.getgrist.com/grist-plugin-api.js', route =>
        route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.grist = { ready() {}, docApi: {} };' }),
      );
      await page.route('**/js/acl/rules/draft.js', route =>
        route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>404</title>' }),
      );
      await page.goto(`${server.url}/index.html`);
      await page.locator('.banner.bad[role="alert"]').waitFor({ timeout: 10000 });
      assert.match(await page.locator('.banner.bad').innerText(), /Un fichier du widget n'a pas pu être chargé/);
      assert.match(await page.locator('#pp-reload').innerText(), /Recharger/);
      assert.equal(
        await page
          .locator('#app p.banner')
          .innerText()
          .then(t => /Chargement/.test(t)),
        false,
        'plus de « Chargement… » qui ne finit jamais',
      );
    } finally {
      await browser.close();
      server.close();
    }
  },
);
