// Les contrôles d'un paquet construit : rien d'oublié (fichiers requis), rien de trop (essais, prénom, ancienne adresse), rien de cassé (liens, noms que GitHub Pages ne sert pas).
// Chaque contrôle rend une liste de phrases ; une liste vide est un contrôle passé. `construire.mjs` s'arrête à la première liste non vide.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { liensCasses } from './fermeture.mjs';

const TEXTES = new Set(['.js', '.mjs', '.html', '.css', '.md', '.json']);
const REQUIS = [
  'index.html',
  'README.md',
  'LICENSE',
  'SECURITY.md',
  '.nojekyll',
  'js/main.js',
  'js/boot.js',
  'partage/index.html',
  'tuto/index.html',
];

const texteDe = (dossier, chemin) => readFileSync(join(dossier, chemin), 'utf8');
const textes = fichiers => fichiers.filter(f => TEXTES.has(extname(f)));

// Les lignes d'un fichier qui contiennent un motif : « fichier:ligne : extrait ».
function lignesAvec(dossier, fichiers, motif, permis = () => false) {
  const trouvees = [];
  for (const chemin of fichiers)
    texteDe(dossier, chemin)
      .split('\n')
      .forEach((ligne, i) => {
        if (motif.test(ligne) && !permis(ligne)) trouvees.push(`${chemin}:${i + 1} : ${ligne.trim().slice(0, 110)}`);
      });
  return trouvees;
}

export const fichiersRequis = fichiers => REQUIS.filter(r => !fichiers.includes(r)).map(r => `Fichier requis absent du paquet : ${r}`);

// Un prénom (le porteur du projet) ne doit rester nulle part dans ce qui est publié, commentaires compris.
export const prenoms = (dossier, fichiers, mots) =>
  lignesAvec(
    dossier,
    textes(fichiers).filter(f => !f.startsWith('kit/')),
    new RegExp(`\\b(?:${mots.join('|')})\\b`),
  );

// L'ancienne adresse ne doit rester que là où on la dit exprès (le bandeau des documents, la provenance du kit).
export function ancienneAdresse(dossier, fichiers, proprietaire, permis) {
  return lignesAvec(dossier, textes(fichiers), new RegExp(`\\b${proprietaire}\\b`, 'i'), ligne =>
    permis.some(p => ligne.toLowerCase().includes(p.toLowerCase())),
  );
}

// Les essais, scripts et réglages de développement ne se citent pas dans une page ni dans un document sans bandeau : le lecteur chercherait un fichier qui n'est pas là.
// (Les commentaires du code citent des essais pour dire d'où vient une mesure ; les documents à bandeau le disent en tête.)
export function citationsEssais(dossier, fichiers, avecBandeau) {
  const motif = /(?:^|[^\w./-])(?:test|outils)\/|essais\.mjs|\.github\/|eslint|prettier/i;
  const cibles = textes(fichiers).filter(f => !['js/', 'css/', 'partage/', 'kit/'].some(d => f.startsWith(d)) && !avecBandeau.includes(f));
  return lignesAvec(dossier, cibles, motif);
}

// Pas de `console.log` dans le code publié (avertissements et erreurs seulement).
export const journaux = (dossier, fichiers) =>
  lignesAvec(
    dossier,
    fichiers.filter(f => f.endsWith('.js') && !f.startsWith('kit/')),
    /console\.(?:log|debug|info)\(/,
  );

// Aucun nom de fichier ou de dossier qui commence par « _ » ou « . » (GitHub Pages ne les sert pas : 404 en ligne alors que cela marche en local), sauf `.nojekyll`.
export function nomsNonServis(fichiers) {
  return fichiers
    .filter(f => f !== '.nojekyll' && f.split('/').some(part => part.startsWith('_') || part.startsWith('.')))
    .map(f => `GitHub Pages ne servira pas : ${f}`);
}

// Une clé ou un jeton qui traîne.
export const secrets = (dossier, fichiers) =>
  lignesAvec(
    dossier,
    textes(fichiers),
    /-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}|github_pat_|AKIA[0-9A-Z]{16}|xox[bp]-[0-9A-Za-z-]{10}/,
  );

export const liens = (dossier, fichiers) => liensCasses(dossier, fichiers);

// Les contrôles dans l'ordre, avec leur nom : [nom, problèmes].
export function tousLesControles(dossier, fichiers, options) {
  return [
    ['fichiers requis', fichiersRequis(fichiers)],
    ['liens et images', liens(dossier, fichiers)],
    ['aucun prénom', prenoms(dossier, fichiers, options.prenoms)],
    ['ancienne adresse', ancienneAdresse(dossier, fichiers, options.proprietaireDev, options.adressesPermises)],
    ['essais et outils non cités', citationsEssais(dossier, fichiers, options.avecBandeau)],
    ['pas de console.log', journaux(dossier, fichiers)],
    ['noms servis par GitHub Pages', nomsNonServis(fichiers)],
    ['aucun secret', secrets(dossier, fichiers)],
  ];
}
