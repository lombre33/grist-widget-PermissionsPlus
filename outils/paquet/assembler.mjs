// Assemble le paquet : les fichiers du dépôt que le manifeste garde, réécrits (blocs « dev », adresses, prénoms, phrases), plus la copie des fichiers du kit que la page charge.
// Ne touche ni à git ni au dépôt : il lit, il écrit dans un dossier neuf. Les contrôles du résultat sont dans controles.mjs.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fermeture } from './fermeture.mjs';
import { changerAdresses, classer, poserBandeau, remplacerPhrases, retirerBlocsDev, retirerPrenoms } from './regles.mjs';

const TEXTES = new Set(['.js', '.mjs', '.css', '.html', '.md', '.json', '.txt']);

const git = (racine, ...args) => execFileSync('git', args, { cwd: racine, encoding: 'utf8' });

// Les fichiers suivis par git, sans le kit (un sous-module : son contenu est traité à part).
export function fichiersSuivis(racine) {
  return git(racine, 'ls-files', '-z')
    .split('\0')
    .filter(f => f && f !== 'kit');
}

// La copie de travail du kit doit être celle que le dépôt épingle : sinon on copierait un kit que personne n'a relu.
export function verifierKit(racine) {
  if (!existsSync(join(racine, 'kit/package.json')))
    throw new Error('Le dossier kit/ est vide : lancer `git submodule update --init` (le paquet en copie des fichiers).');
  const epingle = git(racine, 'ls-tree', 'HEAD', 'kit').split(/\s+/)[2];
  const present = git(join(racine, 'kit'), 'rev-parse', 'HEAD').trim();
  if (epingle !== present)
    throw new Error(
      `Le kit de la copie de travail (${present.slice(0, 7)}) n'est pas celui que le dépôt épingle (${epingle.slice(0, 7)}) : \`git submodule update --init\`.`,
    );
  if (git(join(racine, 'kit'), 'status', '--porcelain').trim())
    throw new Error("Le kit a des changements non commités : le paquet n'en copie que des fichiers inchangés.");
  const { version } = JSON.parse(readFileSync(join(racine, 'kit/package.json'), 'utf8'));
  return { commit: present, version };
}

function ecrire(dossier, chemin, contenu) {
  mkdirSync(dirname(join(dossier, chemin)), { recursive: true });
  writeFileSync(join(dossier, chemin), contenu);
}

// Ce que chaque règle fait à un texte, dans l'ordre : blocs « dev » (documents), phrases du manifeste, prénoms, adresses, bandeau.
function reecrire(chemin, texte, { manifeste, depotPublie }) {
  const notes = [];
  let sortie = texte;
  if (chemin.endsWith('.md')) sortie = retirerBlocsDev(sortie, chemin);
  const phrases = remplacerPhrases(chemin, sortie, manifeste.reecritures);
  sortie = phrases.texte;
  for (const f of phrases.faites) notes.push(`phrase remplacée (${f.nombre})`);
  const prenoms = retirerPrenoms(sortie, manifeste.prenoms);
  sortie = prenoms.texte;
  if (prenoms.remplacements) notes.push(`prénom retiré (${prenoms.remplacements})`);
  const adresses = changerAdresses(sortie, manifeste.depot_dev, depotPublie);
  sortie = adresses.texte;
  if (adresses.remplacements) notes.push(`adresse changée (${adresses.remplacements})`);
  if (manifeste.bandeau_essais.fichiers.includes(chemin)) {
    const lien = `[${manifeste.depot_dev}](https://github.com/${manifeste.depot_dev})`;
    sortie = poserBandeau(sortie, manifeste.bandeau_essais.texte.replace('{DEPOT_DEV_LIEN}', lien));
    notes.push('bandeau « essais » posé');
  }
  return { texte: sortie, notes };
}

// Copie, sans les changer, les fichiers du kit que la page charge, avec sa licence et une note de provenance.
function copierKit(racine, dossier, manifeste, kit) {
  const entrees = ['index.html', 'partage/index.html', ...fichiersSuivis(racine).filter(f => f.startsWith('tuto/') && f.endsWith('.html'))];
  const { fichiers, manquants } = fermeture(racine, entrees);
  if (manquants.length)
    throw new Error(`Fichiers nommés et absents du dépôt :\n${manquants.map(m => `  ${m.depuis} → ${m.cible}`).join('\n')}`);
  const copies = [...fichiers]
    .filter(f => f.startsWith('kit/'))
    .concat(manifeste.kit.licence)
    .sort();
  for (const f of copies) {
    mkdirSync(dirname(join(dossier, f)), { recursive: true });
    copyFileSync(join(racine, f), join(dossier, f));
  }
  const liste = copies.map(f => `- \`${f}\``).join('\n');
  ecrire(
    dossier,
    'kit/SOURCE.md',
    [
      '# Kit commun Grist Factory (copie)',
      '',
      'Ces fichiers sont une copie, **sans aucun changement**, des fichiers du kit commun Grist Factory que la page du widget charge.',
      '',
      `- Source : https://github.com/${manifeste.kit.depot}`,
      `- Version : ${kit.version} (commit \`${kit.commit}\`)`,
      '- Licence : GNU GPL 3.0 (`LICENSE`, dans ce dossier)',
      '',
      'Fichiers copiés :',
      '',
      liste,
      '',
      "Le kit ne se modifie pas ici : un changement s'écrit dans le kit, puis la copie se refait.",
      '',
    ].join('\n'),
  );
  return [...copies, 'kit/SOURCE.md'];
}

// Les fichiers d'un dossier, comme chemins relatifs, triés.
export function listerDossier(dossier, base = '') {
  return readdirSync(join(dossier, base))
    .flatMap(nom => {
      const chemin = base ? `${base}/${nom}` : nom;
      return statSync(join(dossier, chemin)).isDirectory() ? listerDossier(dossier, chemin) : [chemin];
    })
    .sort();
}

// Construit le paquet dans `dossier` (vide ou absent). Rend ce qui a été fait ; échoue si un fichier n'est pas classé.
export function assembler({ racine, manifeste, depotPublie, dossier }) {
  if (existsSync(dossier) && readdirSync(dossier).length) throw new Error(`${dossier} n'est pas vide : choisir un dossier neuf.`);
  const suivis = fichiersSuivis(racine);
  const rangement = classer(suivis, manifeste);
  if (rangement.inconnus.length || rangement.ambigus.length) {
    const lignes = [
      ...rangement.inconnus.map(f => `  non classé : ${f}`),
      ...rangement.ambigus.map(a => `  classé deux fois : ${a.chemin} (${a.entrees.join(', ')})`),
    ];
    throw new Error(`Des fichiers ne sont pas classés une seule fois dans outils/paquet/manifeste.json :\n${lignes.join('\n')}`);
  }
  const kit = verifierKit(racine);
  const reecritures = [];
  for (const { chemin } of rangement.inclus) {
    const source = join(racine, chemin);
    if (!TEXTES.has(extname(chemin))) {
      mkdirSync(dirname(join(dossier, chemin)), { recursive: true });
      copyFileSync(source, join(dossier, chemin));
      continue;
    }
    const { texte, notes } = reecrire(chemin, readFileSync(source, 'utf8'), { manifeste, depotPublie });
    ecrire(dossier, chemin, texte);
    if (notes.length) reecritures.push({ chemin, notes });
  }
  const duKit = copierKit(racine, dossier, manifeste, kit);
  return { rangement, kit, duKit, reecritures, fichiers: listerDossier(dossier) };
}
