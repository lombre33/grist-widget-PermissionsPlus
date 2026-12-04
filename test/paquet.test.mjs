// Le paquet à publier dans un dépôt Grist Factory : chaque fichier du dépôt est classé une seule fois, les règles de réécriture font ce qu'elles disent,
// et le paquet construit ne contient ni essai, ni lien cassé, ni prénom, ni ancienne adresse. Le README et ses liens se contrôlent à la construction de la branche `release`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { assembler, fichiersSuivis } from '../outils/paquet/assembler.mjs';
import { messageDuPaquet, rangerSurBranche } from '../outils/paquet/branche.mjs';
import { tousLesControles } from '../outils/paquet/controles.mjs';
import { fermeture } from '../outils/paquet/fermeture.mjs';
import {
  adresses,
  changerAdresses,
  classer,
  poserBandeau,
  remplacerPhrases,
  retirerBlocsDev,
  retirerPrenoms,
} from '../outils/paquet/regles.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const manifeste = JSON.parse(readFileSync(join(ROOT, 'outils/paquet/manifeste.json'), 'utf8'));
const kitPresent = existsSync(join(ROOT, 'kit/package.json'));

test('chaque fichier du dépôt est classé une seule fois dans outils/paquet/manifeste.json', () => {
  const rangement = classer(fichiersSuivis(ROOT), manifeste);
  assert.deepEqual(rangement.inconnus, [], 'ajouter ces fichiers à « inclus » ou à « exclus »');
  assert.deepEqual(rangement.ambigus, []);
});

test('classer : un dossier vaut pour tous ses fichiers, un fichier pour lui seul, et un fichier inconnu ou classé deux fois est dit', () => {
  const m = {
    inclus: [
      { chemin: 'js/', raison: 'a' },
      { chemin: 'LICENSE', raison: 'b' },
      { chemin: 'doc/double.md', raison: 'c' },
    ],
    exclus: [
      { chemin: 'test/', raison: 'd' },
      { chemin: 'doc/', raison: 'e' },
    ],
  };
  const r = classer(['js/a.js', 'js/ui/b.js', 'LICENSE', 'LICENSE.txt', 'test/x.mjs', 'doc/double.md', 'doc/autre.md'], m);
  assert.deepEqual(
    r.inclus.map(f => f.chemin),
    ['js/a.js', 'js/ui/b.js', 'LICENSE'],
  );
  assert.deepEqual(
    r.exclus.map(f => f.chemin),
    ['test/x.mjs', 'doc/autre.md'],
  );
  assert.deepEqual(r.inconnus, ['LICENSE.txt']);
  assert.deepEqual(
    r.ambigus.map(a => a.chemin),
    ['doc/double.md'],
  );
});

test('retirerBlocsDev : retire les blocs « dev » et garde le reste ; un bloc mal fermé ou imbriqué est une erreur', () => {
  const texte =
    'Avant\n\n<!-- dev:debut -->\n## Développer\n`node outils/essais.mjs`\n<!-- dev:fin -->\nMilieu\n<!-- dev:debut --> a <!-- dev:fin -->\nAprès\n';
  assert.equal(retirerBlocsDev(texte), 'Avant\n\nMilieu\nAprès\n');
  assert.equal(retirerBlocsDev('Rien à retirer'), 'Rien à retirer');
  assert.throws(() => retirerBlocsDev('a <!-- dev:debut --> b'), /mal fermé/);
  assert.throws(() => retirerBlocsDev('a <!-- dev:fin --> b'), /mal fermé/);
  assert.throws(() => retirerBlocsDev('<!-- dev:debut --> <!-- dev:debut --> <!-- dev:fin --> <!-- dev:fin -->'), /imbriqués|mal fermé/);
});

test("changerAdresses : l'adresse de la page, celle du dépôt et le nom « propriétaire/dépôt » changent, avec ou sans barre finale, quelle que soit la casse", () => {
  const texte = [
    'https://lombre33.github.io/grist-widget-PermissionsPlus/',
    'https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/',
    'https://github.com/lombre33/grist-widget-PermissionsPlus/blob/main/README.md',
    'lombre33/grist-widget-permissionsplus',
    'https://lombre33.github.io/une-autre-page/',
  ].join('\n');
  const r = changerAdresses(texte, 'lombre33/grist-widget-PermissionsPlus', 'grist-factory/grist-widget-PermissionsPlus');
  assert.equal(r.remplacements, 4);
  assert.deepEqual(r.texte.split('\n'), [
    'https://grist-factory.github.io/grist-widget-PermissionsPlus/',
    'https://grist-factory.github.io/grist-widget-PermissionsPlus/tuto/',
    'https://github.com/grist-factory/grist-widget-PermissionsPlus/blob/main/README.md',
    'grist-factory/grist-widget-PermissionsPlus',
    'https://lombre33.github.io/une-autre-page/',
  ]);
  assert.deepEqual(adresses('Grist-Factory/x-y'), {
    depot: 'Grist-Factory/x-y',
    pages: 'https://grist-factory.github.io/x-y',
    depotUrl: 'https://github.com/Grist-Factory/x-y',
  });
  assert.throws(() => adresses('sans-barre'), /propriétaire\/nom/);
});

test("remplacerPhrases : remplace chaque phrase du fichier visé, échoue si elle n'est plus là, sauf si elle est facultative", () => {
  const regles = [
    { fichier: 'a.md', de: 'un sous-module', vers: 'une copie' },
    { fichier: 'a.md', de: 'absente', vers: 'x', facultatif: true },
    { fichier: 'b.md', de: 'autre fichier', vers: 'y' },
  ];
  const r = remplacerPhrases('a.md', 'Le kit est un sous-module. Un sous-module.', regles);
  assert.equal(r.texte, 'Le kit est une copie. Un sous-module.');
  assert.deepEqual(r.faites, [{ de: 'un sous-module', nombre: 1 }]);
  assert.throws(() => remplacerPhrases('a.md', 'rien', [regles[0]]), /n'est plus là/);
  assert.equal(remplacerPhrases('c.md', 'tel quel', regles).texte, 'tel quel');
});

test("retirerPrenoms : le plus précis d'abord, le prénom seul en dernier recours", () => {
  const r = retirerPrenoms("le choix d'Antoine, décidé par Antoine, avec Antoine", manifeste.prenoms);
  assert.equal(r.texte, 'le choix du porteur du projet, décidé par le porteur du projet, avec le porteur du projet');
  assert.equal(r.remplacements, 3);
});

test('poserBandeau : une citation sous le titre, ou en tête sans titre', () => {
  assert.equal(poserBandeau('# Titre\n\nTexte\n', 'Phrase.'), '# Titre\n\n> Phrase.\n\nTexte\n');
  assert.equal(poserBandeau('Texte', 'Phrase.'), '> Phrase.\n\nTexte');
});

test("fermeture : les imports, liens, images et adresses d'une feuille sont suivis, ceux qui mènent nulle part sont dits", () => {
  const dossier = mkdtempSync(join(tmpdir(), 'pp-fermeture-'));
  const ecrire = (chemin, texte) => {
    mkdirSync(join(dossier, chemin, '..'), { recursive: true });
    writeFileSync(join(dossier, chemin), texte);
  };
  try {
    ecrire(
      'index.html',
      '<link rel="stylesheet" href="css/a.css"><script type="module" src="js/m.js"></script><a href="docs/">d</a><a href="https://x.test/y">ext</a><a href="#haut">h</a>',
    );
    ecrire('css/a.css', 'body{background:url("../img/f.png")} @import "b.css";');
    ecrire('css/b.css', 'a{}');
    ecrire('img/f.png', 'x');
    ecrire('js/m.js', "import { a } from './a.js';\nconst u = new URL('../partage/p.html', import.meta.url);\nimport('./absent.js');\n");
    ecrire('js/a.js', 'export const a = 1;');
    ecrire('partage/p.html', '<p>ok</p>');
    ecrire('docs/index.html', '<p>docs</p>');
    const { fichiers, manquants } = fermeture(dossier, ['index.html']);
    assert.deepEqual([...fichiers].sort(), [
      'css/a.css',
      'css/b.css',
      'docs/index.html',
      'img/f.png',
      'index.html',
      'js/a.js',
      'js/m.js',
      'partage/p.html',
    ]);
    assert.deepEqual(
      manquants.map(m => m.cible),
      ['js/absent.js'],
    );
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

test(
  'le paquet construit : le widget, les tutoriels et le kit copié sans changement ; ni essai, ni outil, ni lien cassé, ni prénom, ni ancienne adresse',
  { skip: !kitPresent && 'kit/ vide : git submodule update --init' },
  () => {
    const dossier = join(mkdtempSync(join(tmpdir(), 'pp-paquet-test-')), 'paquet');
    try {
      const depotPublie = 'grist-factory/essai-de-nom';
      const resultat = assembler({ racine: ROOT, manifeste, depotPublie, dossier });
      const dedans = new Set(resultat.fichiers);
      for (const f of [
        'index.html',
        'js/main.js',
        'js/boot.js',
        'css/app.css',
        'partage/sonde.js',
        'tuto/index.html',
        'tuto/en/index.html',
        'LICENSE',
        'SECURITY.md',
        '.nojekyll',
        'kit/SOURCE.md',
        'kit/LICENSE',
      ])
        assert.ok(dedans.has(f), `${f} doit être dans le paquet`);
      for (const f of resultat.fichiers)
        assert.doesNotMatch(f, /^(?:test|outils|\.github)\/|^package\.json$|^\.gitmodules$|eslint|prettier/, `${f} ne doit pas partir`);
      for (const f of resultat.duKit.filter(k => /\.(?:js|css)$/.test(k)))
        assert.equal(
          readFileSync(join(dossier, f), 'utf8'),
          readFileSync(join(ROOT, f), 'utf8'),
          `${f} : le kit est copié sans changement`,
        );
      const options = {
        prenoms: ['Antoine'],
        proprietaireDev: manifeste.depot_dev.split('/')[0],
        adressesPermises: [manifeste.kit.depot],
        avecBandeau: manifeste.bandeau_essais.fichiers,
      };
      // Le README s'écrit à part : ses blocs « dev » et ses liens sont contrôlés à la construction de la branche `release`, pas ici.
      const problemes = tousLesControles(dossier, resultat.fichiers, options).flatMap(([nom, liste]) =>
        liste.filter(p => !/^README(?:\.en)?\.md/.test(p)).map(p => `${nom} : ${p}`),
      );
      assert.deepEqual(problemes, []);
      const tuto = readFileSync(join(dossier, 'tuto/widget.html'), 'utf8');
      assert.match(tuto, /https:\/\/grist-factory\.github\.io\/essai-de-nom\//, "l'adresse collée dans Grist est celle du dépôt publié");
      assert.doesNotMatch(tuto, /lombre33/);
      const { manquants } = fermeture(dossier, ['index.html', 'partage/index.html', 'tuto/index.html', 'tuto/en/index.html']);
      assert.deepEqual(manquants, [], 'la page, le partage et les tutoriels ne nomment que des fichiers du paquet');
    } finally {
      rmSync(join(dossier, '..'), { recursive: true, force: true });
    }
  },
);

test("la branche du paquet : le commit est signé par l'organisation qui publie (adresse « noreply » de son compte), sans nom de dépôt de développement dans le message", () => {
  const racine = mkdtempSync(join(tmpdir(), 'pp-branche-'));
  const git = (...args) => execFileSync('git', args, { cwd: racine, encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    const dossier = join(racine, 'paquet');
    mkdirSync(dossier);
    writeFileSync(join(dossier, 'index.html'), '<p>ok</p>');
    const message = messageDuPaquet(
      { fichiers: ['index.html'], kit: { version: '0.31.0' } },
      'abcdef0123456789',
      'Construit par GitHub Actions.',
    );
    assert.match(message, /^Paquet de Permissions\+ construit depuis le commit abcdef0\n\n1 fichiers : /);
    assert.ok(message.endsWith('\n\nConstruit par GitHub Actions.'));
    assert.doesNotMatch(
      message,
      new RegExp(`${manifeste.depot_dev.split('/')[0]}|${manifeste.depot_dev}`, 'i'),
      'le message ne nomme pas le dépôt de développement',
    );
    assert.doesNotMatch(messageDuPaquet({ fichiers: [], kit: { version: '1' } }, 'abcdef0', ''), /\n\n$/, 'sans pied, rien en trop');
    const { commit, change } = rangerSurBranche({ racine, dossier, branche: 'release', message });
    assert.equal(change, true);
    assert.equal(git('log', '-1', '--format=%an <%ae>', commit), 'grist-factory <328957858+grist-factory@users.noreply.github.com>');
    assert.equal(git('log', '-1', '--format=%cn <%ce>', commit), 'grist-factory <328957858+grist-factory@users.noreply.github.com>');
    assert.equal(rangerSurBranche({ racine, dossier, branche: 'release', message }).change, false, 'même contenu : pas de nouveau commit');
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
});
