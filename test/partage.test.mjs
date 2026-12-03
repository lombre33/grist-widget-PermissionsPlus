// Lire le partage public du document : ce qu'on conclut de la réponse sans compte, quelle adresse on accepte d'interroger, et les gardes de la page qui fait la requête
// (test/reel/partage-public.test.mjs la fait vraiment dans un navigateur, contre un vrai Grist).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { documentBase, publicFromAnonymous } from '../js/app/actions/public-probe.js';

const root = new URL('..', import.meta.url);
const read = rel => readFileSync(new URL(rel, root), 'utf8');
const strip = code => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

test("l'état du partage public d'après la réponse sans compte", () => {
  assert.deepEqual(publicFromAnonymous(200, 'viewers'), { state: 'public', role: 'viewers' });
  assert.deepEqual(publicFromAnonymous(200, 'editors'), { state: 'public', role: 'editors' });
  assert.deepEqual(publicFromAnonymous(200, null), { state: 'public', role: 'viewers' }, 'public sans niveau lisible : lecteurs');
  assert.deepEqual(publicFromAnonymous(403, null), { state: 'private', role: null });
  for (const status of [0, 404, 429, 500])
    assert.equal(publicFromAnonymous(status, null).state, 'unknown', `${status} : on ne conclut pas`);
});

// Les serveurs dont on lit le partage : ceux de la politique de partage/index.html, de partage/sonde.js et de js/app/actions/public-probe.js (trois écritures d'une même liste).
const probeCode = read('js/app/actions/public-probe.js');
const sondeCode = read('partage/sonde.js');
const policyOf = html => html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
const listOf = code => [...code.match(/const INSTANCES = \[([\s\S]*?)\];/)[1].matchAll(/'(https:\/\/[^']+)'/g)].map(m => m[1]);
const cspHosts = policyOf(read('partage/index.html'))
  .match(/connect-src ([^;]+)/)[1]
  .split(/\s+/);
// La fonction de la page `partage/`, jouée telle qu'elle est écrite dans sonde.js.
const sondeKnows = vm.runInNewContext(
  `${sondeCode.match(/const INSTANCES = \[[\s\S]*?\];\nconst isKnownInstance = [\s\S]*?\n {2}\}\);/)[0]}\n(href => isKnownInstance(new URL(href)))`,
  { URL },
);

const LISTED = [
  'https://grist.numerique.gouv.fr/dw/dw-2/api/docs/abc',
  'https://grist.incubateur.anct.gouv.fr/api/docs/abc',
  'https://docs.getgrist.com/api/docs/abc',
  'https://equipe.getgrist.com/api/docs/abc',
  'https://docs-s.getgrist.com/dw/w1/api/docs/abc',
  'https://grist.lasuite.coop/api/docs/abc',
];
const NOT_LISTED = [
  'https://grist.exemple.fr/api/docs/abc',
  'https://numerique.gouv.fr/api/docs/abc',
  'https://autre.numerique.gouv.fr/api/docs/abc',
  'https://grist.numerique.gouv.fr.pirate.fr/api/docs/abc',
  'https://getgrist.com.pirate.fr/api/docs/abc',
  'https://pirategetgrist.com/api/docs/abc',
  'https://pirate.fr/x.getgrist.com/api/docs/abc',
  'https://docs.getgrist.com:8443/api/docs/abc',
  'http://docs.getgrist.com/api/docs/abc',
  'https://getgrist.com/api/docs/abc',
  'https://lasuite.coop/api/docs/abc',
  'http://localhost:8484/api/docs/abc',
  'http://127.0.0.1:8484/api/docs/abc',
];

test("seules les instances de la liste sont interrogées : le widget et la page de lecture disent la même chose, la politique les écrit à l'identique", () => {
  assert.deepEqual(listOf(probeCode), cspHosts, 'public-probe.js et la politique de partage/index.html : la même liste');
  assert.deepEqual(listOf(sondeCode), cspHosts, 'sonde.js et la politique de partage/index.html : la même liste');
  assert.ok(
    cspHosts.length >= 4 && cspHosts.every(h => /^https:\/\/(\*\.)?[a-z0-9.-]+\.[a-z]+$/.test(h)),
    'des hôtes en https, un joker seulement en tête de domaine',
  );
  for (const href of LISTED) {
    assert.ok(documentBase(href), `le widget lit ${href}`);
    assert.equal(sondeKnows(href), true, `la page de lecture accepte ${href}`);
  }
  for (const href of NOT_LISTED) {
    assert.equal(documentBase(href), null, `le widget ne tente pas ${href}`);
    assert.equal(sondeKnows(href), false, `la page de lecture refuse ${href}`);
  }
});

test("seule l'adresse de l'API d'un document est interrogée : https, sans identifiants ni jeton", () => {
  assert.equal(
    documentBase('https://grist.numerique.gouv.fr/dw/dw-2/api/docs/ddqgd123?auth=exemple-de-jeton'),
    'https://grist.numerique.gouv.fr/dw/dw-2/api/docs/ddqgd123',
    'le jeton éventuel est retiré',
  );
  assert.equal(documentBase('https://docs.getgrist.com/api/docs/abc'), 'https://docs.getgrist.com/api/docs/abc');
  for (const bad of [
    'http://grist.numerique.gouv.fr/api/docs/abc',
    'javascript:alert(1)',
    'https://u:p@grist.numerique.gouv.fr/api/docs/abc',
    'https://grist.numerique.gouv.fr/autre/chemin',
    'https://grist.numerique.gouv.fr/api/docs/abc/tables',
    '',
    null,
    undefined,
  ])
    assert.equal(documentBase(bad), null, String(bad));
});

test("la page de lecture : sa politique n'ouvre en sortie que les instances de la liste, elle n'écoute personne, répond à l'origine de sa page seulement, n'envoie ni cookie ni jeton", () => {
  const html = read('partage/index.html');
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self'(;|$)/, 'ses seuls scripts sont les siens');
  assert.doesNotMatch(policy, /connect-src[^;]*(\s|^)(https?:|\*)(\s|;|$)/, 'ni « https: » seul, ni « * » : des hôtes nommés');
  assert.equal(/unsafe-inline|unsafe-eval/.test(policy), false);
  assert.equal(
    /\*/.test(policy.replace(/https:\/\/\*\.[a-z0-9.-]+/g, '')),
    false,
    'un joker seulement en tête de domaine (https://*.exemple.fr)',
  );
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>|\sstyle=|<style/.test(html), false, 'ni script ni style en ligne');
  const code = strip(read('partage/sonde.js'));
  assert.equal(/addEventListener|onmessage/.test(code), false, "elle n'écoute aucun message : sa demande est dans l'ancre de son adresse");
  assert.equal(/postMessage\([^)]*['"]\*['"]\)/.test(code), false, "aucun envoi vers '*'");
  assert.match(code, /parent\.postMessage\(\{ id, status, access \}, origin\)/, "elle répond à l'origine de sa page, rien d'autre");
  assert.match(code, /if \(parent === window\) return/, 'ouverte seule, elle ne répond à personne');
  assert.match(code, /url\.origin === text/, "l'origine de la page doit être une origine, rien d'autre");
  assert.match(code, /credentials: 'omit'/, 'aucun cookie');
  assert.match(code, /!isKnownInstance\(url\)/, 'seule une instance de la liste est interrogée');
  assert.match(code, /\/api\\\/docs\\\/\[\^\/\]\+\$\/\.test\(url\.pathname\)/, "seule l'adresse d'un document est interrogée");
  assert.equal(/token|auth=|localStorage|sessionStorage|cookie/i.test(code), false, 'ni jeton, ni stockage');
  const probe = strip(read('js/app/actions/public-probe.js'));
  assert.equal((probe.match(/addEventListener\(\s*['"]message['"]/g) || []).length, 1, 'un seul écouteur de messages côté page');
  assert.match(
    probe,
    /event\.source !== frame\.contentWindow \|\| event\.origin !== 'null'/,
    "gardé par event.source et par l'origine « null » d'un cadre en bac à sable",
  );
  assert.match(probe, /sandbox: 'allow-scripts'/);
  assert.equal(/allow-same-origin/.test(probe), false);
  assert.equal(/postMessage/.test(probe), false, "la page n'envoie rien au cadre : sa demande est dans l'ancre de son adresse");
  assert.match(
    probe,
    /new URLSearchParams\(\{ id, base: target, from: location\.origin \}\)/,
    "le cadre ne reçoit que l'adresse de l'API du document, un identifiant et l'origine de la page",
  );
  assert.equal(/\bfetch\(/.test(probe), false, "la page du widget ne fait aucune requête : connect-src 'self'");
});
