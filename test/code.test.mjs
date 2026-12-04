// La forme du code, tenue par des essais : ce qu'une personne qui relit le code vérifie d'un coup d'œil reste vrai quand le code change.
// Le plan est dans docs/developpement.md (« Où est quoi ») et docs/architecture.md ; ces essais le gardent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const MAX_LINES = 300;
const MIN_LINES = 20;
const MAX_FUNCTION_LINES = 80;
const MAX_FILES_PER_FOLDER = 12;

// Ce que chaque dossier de js/ a le droit de connaître (le kit, hors de js/, est permis partout) : la logique des règles ne sait rien de Grist ni de l'écran.
const MAY_IMPORT = {
  'js/acl': ['js/acl'],
  'js/grist': ['js/grist'],
  'js/app': ['js/acl', 'js/grist', 'js/app'],
  'js/ui': ['js/acl', 'js/app', 'js/ui'],
};

function walk(dir, ext) {
  return readdirSync(join(ROOT, dir)).flatMap(name => {
    const path = `${dir}/${name}`;
    return statSync(join(ROOT, path)).isDirectory() ? walk(path, ext) : ext.some(e => path.endsWith(e)) ? [path] : [];
  });
}

const read = path => readFileSync(join(ROOT, path), 'utf8');
const sources = walk('js', ['.js']);
// Les chemins du dépôt s'écrivent toujours avec « / » (posix), sous Windows aussi : seuls les accès au disque passent par `join(ROOT, …)`.
const folderOf = path => posix.dirname(path);

// Les imports relatifs d'un fichier : [{ names | null, target }] ; `names` est null pour `import * as`.
function importsOf(path) {
  const found = [];
  for (const m of read(path).matchAll(/^import\s+(?:\{([^}]*)\}|\*\s+as\s+\w+)\s+from\s+'(\.[^']+)';$/gm)) {
    const names =
      m[1] === undefined
        ? null
        : m[1]
            .split(',')
            .map(n => n.split(' as ')[0].trim())
            .filter(Boolean);
    found.push({ names, target: posix.normalize(posix.join(posix.dirname(path), m[2])) });
  }
  return found;
}

const exportsOf = path =>
  new Set([
    ...[...read(path).matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+(\w+)/gm)].map(m => m[1]),
    ...[...read(path).matchAll(/^export\s*\{([^}]*)\}/gm)].flatMap(m => m[1].split(',').map(n => n.split(' as ').pop().trim())),
  ]);

test("chaque fichier de js/ fait de 20 à 300 lignes et dit ce qu'il fait dès sa première ligne", () => {
  const problems = [];
  for (const path of sources) {
    const text = read(path);
    const lines = text.split('\n').length - 1;
    if (lines > MAX_LINES) problems.push(`${path} : ${lines} lignes (au plus ${MAX_LINES}) : à couper là où il change de sujet`);
    if (lines < MIN_LINES) problems.push(`${path} : ${lines} lignes (au moins ${MIN_LINES}) : à réunir avec le module qui s'en sert`);
    if (!text.startsWith('// ')) problems.push(`${path} : la première ligne doit dire en une phrase ce que fait le fichier`);
  }
  assert.deepEqual(problems, []);
});

test(`aucun dossier de js/ ne garde plus de ${MAX_FILES_PER_FOLDER} fichiers : on les range par métier`, () => {
  const count = new Map();
  for (const path of sources) count.set(folderOf(path), (count.get(folderOf(path)) || 0) + 1);
  const crowded = [...count].filter(([, n]) => n > MAX_FILES_PER_FOLDER).map(([dir, n]) => `${dir} : ${n} fichiers`);
  assert.deepEqual(crowded, []);
});

test(`aucune fonction de js/ ne dépasse ${MAX_FUNCTION_LINES} lignes (d'après la mise en forme de Prettier : une fonction commence et finit à la marge)`, () => {
  const long = [];
  for (const path of sources) {
    const lines = read(path).split('\n');
    let start = null;
    lines.forEach((line, i) => {
      if (
        start === null &&
        /^(export\s+)?(async\s+)?function\b.*\{$|^(export\s+)?const\s+\w+\s*=\s*(async\s*)?\(?[^=]*\)?\s*=>\s*\{$/.test(line)
      )
        start = i;
      else if (start !== null && /^\};?$/.test(line)) {
        if (i - start + 1 > MAX_FUNCTION_LINES) long.push(`${path}:${start + 1} : ${i - start + 1} lignes`);
        start = null;
      }
    });
  }
  assert.deepEqual(long, []);
});

test("le sens des dépendances est tenu : la logique des règles ne connaît ni Grist ni l'écran, l'état ne connaît pas l'écran", () => {
  const problems = [];
  for (const path of sources) {
    const area = Object.keys(MAY_IMPORT).find(dir => path.startsWith(`${dir}/`));
    if (!area) continue; // js/main.js et js/boot.js assemblent le tout
    for (const { target } of importsOf(path)) {
      if (target.startsWith('kit/')) continue;
      if (!MAY_IMPORT[area].some(dir => target.startsWith(`${dir}/`)))
        problems.push(`${path} importe ${target} : ${area} ne peut importer que ${MAY_IMPORT[area].join(', ')} (et le kit)`);
    }
  }
  assert.deepEqual(problems, []);
});

test("aucun cycle d'imports entre les fichiers de js/", () => {
  const graph = new Map(
    sources.map(path => [
      path,
      importsOf(path)
        .map(i => i.target)
        .filter(t => t.startsWith('js/')),
    ]),
  );
  const state = new Map();
  const cycles = [];
  const visit = (path, stack) => {
    state.set(path, 'en cours');
    for (const next of graph.get(path) || []) {
      if (state.get(next) === 'en cours') cycles.push([...stack.slice(stack.indexOf(next)), next, path].join(' -> '));
      else if (!state.has(next)) visit(next, [...stack, path]);
    }
    state.set(path, 'fini');
  };
  for (const path of graph.keys()) if (!state.has(path)) visit(path, []);
  assert.deepEqual(cycles, []);
});

test('chaque nom importé est exporté par le fichier dont il vient (js/, essais et outils)', () => {
  const problems = [];
  for (const path of [...sources, ...walk('test', ['.mjs']), ...walk('outils', ['.mjs'])]) {
    for (const { names, target } of importsOf(path)) {
      if (!names || target.startsWith('kit/')) continue;
      let provided;
      try {
        provided = exportsOf(target);
      } catch (e) {
        problems.push(`${path} importe ${target}, qui n'existe pas`);
        continue;
      }
      for (const name of names) if (!provided.has(name)) problems.push(`${path} importe « ${name} » de ${target}, qui ne l'exporte pas`);
    }
  }
  assert.deepEqual(problems, []);
});

test("les adresses relatives qu'un fichier calcule à partir de lui-même (`new URL('…', import.meta.url)`) mènent à un fichier du dépôt", () => {
  const problems = [];
  for (const path of sources)
    for (const m of read(path).matchAll(/new URL\('(\.[^']+)',\s*import\.meta\.url\)/g)) {
      const target = posix.normalize(posix.join(posix.dirname(path), m[1]));
      try {
        statSync(join(ROOT, target));
      } catch (e) {
        problems.push(`${path} vise ${m[1]}, qui n'existe pas (${target})`);
      }
    }
  assert.deepEqual(problems, []);
});

test('toutes les fenêtres passent par js/ui/parts/window.js : seul ce fichier appelle les fenêtres du kit (qui mettent « Cancel » quand on ne donne pas de mot)', () => {
  const direct = [];
  for (const path of sources) {
    if (path === 'js/ui/parts/window.js') continue;
    for (const { target } of importsOf(path))
      if (/^kit\/js\/(dialogs|modal-base)\.js$/.test(target)) direct.push(`${path} importe ${target}`);
  }
  assert.deepEqual(direct, [], 'ouvrir une fenêtre : openWindow, confirmWindow ou promptWindow');
});
