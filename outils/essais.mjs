// Lance les essais par fonction : voir test/features.json.
//   node outils/essais.mjs                  tout
//   node outils/essais.mjs --feature <id>   une fonction
//   node outils/essais.mjs --changes        les fonctions touchées par les fichiers modifiés (git, non commités ou depuis origin/main)
//   node outils/essais.mjs --orphelins      liste les fichiers de js/ qu'aucune fonction ne nomme (échoue s'il y en a)
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const registry = JSON.parse(readFileSync(join(root, 'test/features.json'), 'utf8')).features;
const args = process.argv.slice(2);

function listJs(dir) {
  return readdirSync(join(root, dir)).flatMap(name => {
    const rel = `${dir}/${name}`;
    return statSync(join(root, rel)).isDirectory() ? listJs(rel) : rel.endsWith('.js') ? [rel] : [];
  });
}

function changedFiles() {
  const git = a => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  let base = [];
  try {
    base = git(['diff', '--name-only', 'origin/main...HEAD']);
  } catch (e) {
    /* pas de référence distante */
  }
  return new Set([...base, ...git(['diff', '--name-only', 'HEAD']), ...git(['ls-files', '--others', '--exclude-standard'])]);
}

function run(files) {
  if (!files.length) {
    console.log('Aucun essai à lancer.');
    return 0;
  }
  console.log(`Essais : ${files.join(', ')}`);
  return spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' }).status;
}

const covered = new Set(Object.values(registry).flatMap(f => f.code));
const orphans = listJs('js').filter(f => !covered.has(f));

if (args.includes('--orphelins')) {
  if (orphans.length) {
    console.error(`Fichiers sans fonction dans test/features.json :\n${orphans.join('\n')}`);
    process.exit(1);
  }
  console.log('Tous les fichiers de js/ sont référencés.');
  process.exit(0);
}
if (orphans.length) {
  console.error(`Fichiers sans fonction dans test/features.json :\n${orphans.join('\n')}`);
  process.exit(1);
}

if (args[0] === '--feature') {
  const f = registry[args[1]];
  if (!f) {
    console.error(`Fonction inconnue : ${args[1]}`);
    process.exit(1);
  }
  process.exit(run(f.essais));
}
if (args.includes('--changes')) {
  const changed = changedFiles();
  const tests = new Set();
  for (const f of Object.values(registry)) {
    if (f.toujours || f.code.some(c => changed.has(c)) || f.essais.some(t => changed.has(t))) f.essais.forEach(t => tests.add(t));
  }
  process.exit(run([...tests]));
}
const all = ['test', 'test/reel'].flatMap(d =>
  readdirSync(join(root, d))
    .filter(n => n.endsWith('.test.mjs'))
    .map(n => `${d}/${n}`),
);
if (!process.env.GRIST_URL) console.log('GRIST_URL absent : les essais « vrai Grist » (test/reel) sont sautés.');
process.exit(run(all));
