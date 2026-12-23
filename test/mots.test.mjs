// Les mots du widget (audit du 23/12/2026) : un message long dit l'essentiel, puis « Détails » ; et la même chose porte le même nom partout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { detailed, joinTexts, shortOf, splitDetails, wholeText, withSentence } from '../js/acl/words/details.js';
import { friendlyGristError, knownRefusal, unknownRefusal } from '../js/app/state/role.js';
import { CHANGED_ELSEWHERE } from '../js/app/actions/apply.js';

const ROOT = new URL('../', import.meta.url);

test('un message en deux temps : l’essentiel et les détails se séparent, se recollent et se suivent', () => {
  const text = detailed('Le fait. Le geste.', 'Pourquoi.');
  assert.deepEqual(splitDetails(text), { said: 'Le fait. Le geste.', more: 'Pourquoi.' });
  assert.deepEqual(splitDetails(`Grist a refusé : ${text}`), { said: 'Grist a refusé : Le fait. Le geste.', more: 'Pourquoi.' });
  assert.deepEqual(splitDetails('Une seule phrase.'), { said: 'Une seule phrase.', more: '' });
  assert.deepEqual(splitDetails(undefined), { said: '', more: '' });
  assert.equal(shortOf(text), 'Le fait. Le geste', 'au milieu d’une phrase : ni détails, ni point final');
  assert.equal(wholeText(text), 'Le fait. Le geste. Pourquoi.', 'une info-bulle dit tout d’un trait');
  assert.deepEqual(splitDetails(withSentence(text, 'Une de plus.')), { said: 'Le fait. Le geste. Une de plus.', more: 'Pourquoi.' });
  assert.equal(withSentence('Seule.', 'Une de plus.'), 'Seule. Une de plus.');
  assert.deepEqual(
    splitDetails(joinTexts([text, 'Sans détails.', detailed('Autre.', 'Encore.')])),
    { said: 'Le fait. Le geste.\nSans détails.\nAutre.', more: 'Pourquoi. Encore.' },
    'plusieurs obstacles : aucun ne disparaît dans les détails d’un autre',
  );
});

// Les refus de Grist qui s'expliquent longuement (les autres tiennent déjà en une phrase).
const LONG_REFUSALS = [
  'Duplicate ACLResource 2: an ACLResource with the same tableId and colIds already exists',
  'ACLRule 2 invalid because listed after default rule',
  'Invalid rule for tableId *, colIds Nom',
  'ACLRule 1 invalid; user attributes must be on the default resource',
  'Invalid columns in User Attribute rules: Personnes.Nope',
  'ACLRule 1 refers to an invalid ACLResource 9999',
  'Invalid permissions specification "+Z"',
  'Invalid columns in rules for table Projets: Fantome',
  'Invalid tables in rules: Fantome',
  "Unknown variable 'foo'",
  '[Sandbox] SyntaxError invalid syntax on line 1 col 11',
  'Blocked by structure access rules',
];

test('chaque refus de Grist se lit en 210 signes au plus, avec le geste à faire ; le reste est dans « Détails »', () => {
  for (const raw of LONG_REFUSALS) {
    const { said, more } = splitDetails(knownRefusal(raw));
    assert.ok(said.length <= 210, `${said.length} signes : ${said}`);
    assert.match(said, /Ouvrez|Rechargez|remontez|Reliez|Corrigez|Annulez|Appliquez/, `le geste est dans la partie visible : ${said}`);
    assert.ok(more.length > 20, `des détails : ${raw}`);
  }
  assert.ok(splitDetails(CHANGED_ELSEWHERE).said.length <= 210);
  assert.match(splitDetails(CHANGED_ELSEWHERE).said, /rechargez la page/);
  assert.ok(unknownRefusal('quelque chose').length <= 210);
  assert.equal(splitDetails(friendlyGristError('Only owners can modify access rules')).more, '', 'une phrase courte n’a pas de détails');
});

// Les textes de l'écran : le code du widget sans ses commentaires.
function* appLines(dir = 'js/') {
  for (const entry of readdirSync(new URL(dir, ROOT), { withFileTypes: true })) {
    const path = `${dir}${entry.name}`;
    if (entry.isDirectory()) yield* appLines(`${path}/`);
    else if (entry.name.endsWith('.js'))
      for (const [i, line] of readFileSync(new URL(path, ROOT), 'utf8').split('\n').entries())
        if (!line.trim().startsWith('//')) yield { path, line: line.replace(/\s\/\/ .*$/, ''), at: `${path}:${i + 1}` };
  }
}

test('les mêmes mots partout : « cacher », « la table des sauvegardes », les rôles en français', () => {
  const wrong = [];
  for (const { path, line, at } of appLines()) {
    // « Règle masquée » (une règle que celle du dessus rend sans effet) est une autre notion : le mot y reste.
    if (/masqu/i.test(line.replace(/Règle masquée/g, ''))) wrong.push(`${at} : « masquer » au lieu de « cacher »`);
    // Le nom technique de la table n'est dit que là où il faut la trouver dans Grist.
    if (/« PermissionsPlus »/.test(line) && path !== 'js/ui/panels/storage-tab.js') wrong.push(`${at} : « PermissionsPlus » à l'écran`);
    if (/« (Owner|Editor|Viewer) »|[Rr]ôle (Owner|Editor|Viewer)/.test(line)) wrong.push(`${at} : un rôle en anglais`);
  }
  assert.deepEqual(wrong, []);
});
