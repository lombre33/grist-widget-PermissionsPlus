// Lire le partage public du document : ce qu'on conclut de la réponse sans compte, quelle adresse on accepte d'interroger, et les gardes de la page qui fait la requête
// (test/reel/partage-public.test.mjs la fait vraiment dans un navigateur, contre un vrai Grist).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test("seule l'adresse de l'API d'un document est interrogée : https, sans identifiants ni jeton", () => {
  assert.equal(
    documentBase('https://grist.numerique.gouv.fr/dw/dw-2/api/docs/ddqgd123?auth=exemple-de-jeton'),
    'https://grist.numerique.gouv.fr/dw/dw-2/api/docs/ddqgd123',
    'le jeton éventuel est retiré',
  );
  assert.equal(documentBase('https://docs.getgrist.com/api/docs/abc'), 'https://docs.getgrist.com/api/docs/abc');
  assert.equal(
    documentBase('http://localhost:8484/api/docs/abc'),
    'http://localhost:8484/api/docs/abc',
    'http, seulement sur la machine même (Grist de développement)',
  );
  for (const bad of [
    'http://exemple.fr/api/docs/abc',
    'javascript:alert(1)',
    'https://u:p@exemple.fr/api/docs/abc',
    'https://exemple.fr/autre/chemin',
    'https://exemple.fr/api/docs/abc/tables',
    '',
    null,
    undefined,
  ])
    assert.equal(documentBase(bad), null, String(bad));
});

test("la page de lecture : sa politique n'ouvre que https en sortie, elle n'écoute personne, répond à l'origine de sa page seulement, n'envoie ni cookie ni jeton", () => {
  const html = read('partage/index.html');
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self'(;|$)/, 'ses seuls scripts sont les siens');
  assert.match(policy, /connect-src https:(;|$)/, 'seule cette page peut appeler une adresse https');
  assert.equal(/unsafe-inline|unsafe-eval|\*/.test(policy), false);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>|\sstyle=|<style/.test(html), false, 'ni script ni style en ligne');
  const code = strip(read('partage/sonde.js'));
  assert.equal(/addEventListener|onmessage/.test(code), false, "elle n'écoute aucun message : sa demande est dans l'ancre de son adresse");
  assert.equal(/postMessage\([^)]*['"]\*['"]\)/.test(code), false, "aucun envoi vers '*'");
  assert.match(code, /parent\.postMessage\(\{ id, status, access \}, origin\)/, "elle répond à l'origine de sa page, rien d'autre");
  assert.match(code, /if \(parent === window\) return/, 'ouverte seule, elle ne répond à personne');
  assert.match(code, /url\.origin === text/, "l'origine de la page doit être une origine, rien d'autre");
  assert.match(code, /credentials: 'omit'/, 'aucun cookie');
  assert.match(
    code,
    /url\.protocol === 'https:' \|\| \(url\.protocol === 'http:' && LOCAL_HOSTS\.includes\(url\.hostname\)\)/,
    'https, ou http sur la machine même',
  );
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
