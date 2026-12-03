// Ce qu'un fichier nomme : les imports d'un module, les liens et images d'une page ou d'un document, les adresses d'une feuille de style.
// Sert à deux choses : savoir quels fichiers du kit la page charge (pour ne copier que ceux-là), et vérifier qu'aucun lien du paquet ne mène nulle part.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, posix } from 'node:path';

const SANS_FICHIER = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

// Les références brutes d'un texte, selon le type du fichier.
export function reference(chemin, texte) {
  const type = extname(chemin);
  const trouvees = [];
  const prendre = (motif, groupe = 1) => {
    for (const m of texte.matchAll(motif)) trouvees.push(m[groupe]);
  };
  if (type === '.js' || type === '.mjs') {
    prendre(/(?:import|export)\s+(?:[^'"`;]*?from\s*)?['"]([^'"]+)['"]/g);
    prendre(/import\(\s*['"]([^'"]+)['"]\s*\)/g);
    prendre(/new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g);
  } else if (type === '.html') {
    prendre(/\s(?:src|href)=["']([^"']+)["']/g);
  } else if (type === '.css') {
    prendre(/@import\s+(?:url\()?['"]([^'"]+)['"]/g);
    prendre(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g);
  } else if (type === '.md') {
    prendre(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g);
    prendre(/\s(?:src|href)=["']([^"']+)["']/g);
  }
  return trouvees;
}

// La cible d'une référence, comme chemin depuis la racine du dépôt, ou null quand elle ne désigne pas un fichier du dépôt (adresse en ligne, ancre, module nu).
// `absolue` dit qu'elle commence par « / » : sur un site de projet GitHub Pages, elle sortirait du dépôt.
export function cible(depuis, brut) {
  let ref = brut.trim().split('#')[0].split('?')[0];
  if (!ref || SANS_FICHIER.test(brut.trim())) return null;
  if (extname(depuis) === '.js' || extname(depuis) === '.mjs') if (!ref.startsWith('.')) return null;
  try {
    ref = decodeURIComponent(ref);
  } catch (e) {
    /* on garde le texte tel quel */
  }
  if (ref.startsWith('/')) return { chemin: posix.normalize(ref.slice(1)), absolue: true };
  return {
    chemin: normalize(join(dirname(depuis), ref))
      .split('\\')
      .join('/'),
    absolue: false,
  };
}

// Le fichier que la cible désigne vraiment : un dossier désigne son index.html.
export function fichierDe(racine, chemin) {
  const abs = join(racine, chemin);
  if (!existsSync(abs)) return null;
  return statSync(abs).isDirectory() ? (existsSync(join(abs, 'index.html')) ? posix.join(chemin, 'index.html') : null) : chemin;
}

const LIT = new Set(['.js', '.mjs', '.html', '.css', '.md']);

// Tous les fichiers qu'on atteint en partant des fichiers d'entrée et en suivant les références ; `manquants` : ce qui est nommé et n'existe pas.
export function fermeture(racine, entrees) {
  const vus = new Set();
  const manquants = [];
  const file = [...entrees];
  while (file.length) {
    const chemin = file.pop();
    if (vus.has(chemin)) continue;
    vus.add(chemin);
    if (!LIT.has(extname(chemin))) continue;
    for (const brut of reference(chemin, readFileSync(join(racine, chemin), 'utf8'))) {
      const c = cible(chemin, brut);
      if (!c) continue;
      const fichier = fichierDe(racine, c.chemin);
      if (fichier) file.push(fichier);
      else manquants.push({ depuis: chemin, brut, cible: c.chemin });
    }
  }
  return { fichiers: vus, manquants };
}

// Les liens cassés de tout un dossier : chaque fichier de texte, ses références, et celles qui mènent hors du dossier ou nulle part.
export function liensCasses(racine, fichiers) {
  const problemes = [];
  for (const chemin of fichiers.filter(f => LIT.has(extname(f)))) {
    for (const brut of reference(chemin, readFileSync(join(racine, chemin), 'utf8'))) {
      const c = cible(chemin, brut);
      if (!c) continue;
      if (c.absolue && extname(chemin) !== '.md')
        problemes.push(`${chemin} : « ${brut} » commence par « / » (sur un site de projet, il sortirait du dépôt)`);
      else if (!fichierDe(racine, c.chemin)) problemes.push(`${chemin} : « ${brut} » ne mène à aucun fichier du paquet`);
    }
  }
  return problemes;
}
