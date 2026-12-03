// Les règles du paquet, sans fichier ni git : classer les fichiers, retirer les blocs « dev », changer les adresses, poser un bandeau, remplacer des phrases.
// `construire.mjs` les applique ; `test/paquet.test.mjs` les essaie une à une.

// Le dossier ou le fichier d'une entrée du manifeste : « css/ » vaut pour tout le dossier, « LICENSE » pour ce seul fichier.
const couvre = (entree, chemin) => (entree.chemin.endsWith('/') ? chemin.startsWith(entree.chemin) : chemin === entree.chemin);

// Range chaque fichier dans « inclus » ou « exclus » d'après le manifeste. Un fichier qu'aucune entrée ne couvre est « inconnu » ; un fichier couvert par deux entrées est « ambigu ».
export function classer(fichiers, manifeste) {
  const resultat = { inclus: [], exclus: [], inconnus: [], ambigus: [] };
  for (const chemin of fichiers) {
    const dans = manifeste.inclus.filter(e => couvre(e, chemin));
    const hors = manifeste.exclus.filter(e => couvre(e, chemin));
    if (dans.length + hors.length === 0) resultat.inconnus.push(chemin);
    else if (dans.length + hors.length > 1) resultat.ambigus.push({ chemin, entrees: [...dans, ...hors].map(e => e.chemin) });
    else if (dans.length) resultat.inclus.push({ chemin, raison: dans[0].raison });
    else resultat.exclus.push({ chemin, raison: hors[0].raison });
  }
  return resultat;
}

// Les entrées du manifeste qu'aucun fichier ne couvre (une entrée facultative, comme le README anglais avant qu'il existe, n'est pas une erreur : on la dit seulement).
export const entreesSansFichier = (fichiers, manifeste) =>
  [...manifeste.inclus, ...manifeste.exclus].filter(e => !fichiers.some(f => couvre(e, f)));

const DEBUT = '<!-- dev:debut -->';
const FIN = '<!-- dev:fin -->';

// Retire d'un texte les blocs écrits entre `<!-- dev:debut -->` et `<!-- dev:fin -->` (clone, essais : ce qui n'a de sens que dans le dépôt de développement).
// Un bloc qu'on ouvre sans le fermer, ou l'inverse, est une erreur : on ne devine pas ce qu'il fallait garder.
export function retirerBlocsDev(texte, nom = 'texte') {
  let reste = texte;
  let sortie = '';
  for (;;) {
    const debut = reste.indexOf(DEBUT);
    const fin = reste.indexOf(FIN);
    if (debut === -1 && fin === -1) return sortie + reste;
    if (debut === -1 || fin === -1 || fin < debut) throw new Error(`${nom} : bloc « dev » mal fermé (${DEBUT} … ${FIN})`);
    if (reste.indexOf(DEBUT, debut + DEBUT.length) !== -1 && reste.indexOf(DEBUT, debut + DEBUT.length) < fin)
      throw new Error(`${nom} : blocs « dev » imbriqués`);
    sortie += reste.slice(0, debut).replace(/[ \t]*$/, '');
    reste = reste.slice(fin + FIN.length).replace(/^[ \t]*\n/, '');
  }
}

// Les adresses du dépôt de développement et celles du dépôt publié, pour un dépôt « propriétaire/nom ».
export function adresses(depot) {
  const [proprietaire, nom] = depot.split('/');
  if (!proprietaire || !nom) throw new Error(`Dépôt « ${depot} » : attendu « propriétaire/nom »`);
  return { depot, pages: `https://${proprietaire.toLowerCase()}.github.io/${nom}`, depotUrl: `https://github.com/${depot}` };
}

// Remplace, dans un texte, les adresses du dépôt de développement par celles du dépôt publié. Rend le texte et le nombre de remplacements.
export function changerAdresses(texte, depotDev, depotPublie) {
  const dev = adresses(depotDev);
  const publie = adresses(depotPublie);
  const motifs = [
    [new RegExp(echapper(dev.pages), 'gi'), publie.pages],
    [new RegExp(echapper(dev.depotUrl), 'gi'), publie.depotUrl],
    [new RegExp(echapper(dev.depot), 'gi'), publie.depot],
  ];
  let total = 0;
  let sortie = texte;
  for (const [motif, vers] of motifs)
    sortie = sortie.replace(motif, () => {
      total++;
      return vers;
    });
  return { texte: sortie, remplacements: total };
}

function echapper(texte) {
  return texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Pose, sous le titre (première ligne), une phrase en citation. Sans titre en première ligne, la pose en tête.
export function poserBandeau(texte, phrase) {
  const lignes = texte.split('\n');
  if (!lignes[0].startsWith('#')) return `> ${phrase}\n\n${texte}`;
  return [lignes[0], '', `> ${phrase}`, ...lignes.slice(1)].join('\n');
}

// Remplace chaque phrase du manifeste qui vise ce fichier. Une phrase absente est une erreur (le texte a changé : relire la règle), sauf si elle est « facultative ».
// Rend le texte et la liste de ce qui a été fait.
export function remplacerPhrases(chemin, texte, regles) {
  let sortie = texte;
  const faites = [];
  for (const regle of regles.filter(r => r.fichier === chemin)) {
    const nombre = sortie.split(regle.de).length - 1;
    if (nombre === 0 && !regle.facultatif)
      throw new Error(
        `${chemin} : la phrase à remplacer n'est plus là — « ${regle.de.slice(0, 70)}… » (corriger outils/paquet/manifeste.json)`,
      );
    if (nombre > 0) {
      sortie = sortie.split(regle.de).join(regle.vers);
      faites.push({ de: regle.de, nombre });
    }
  }
  return { texte: sortie, faites };
}

// Remplace les prénoms par « le porteur du projet » (dans l'ordre du manifeste : le plus précis d'abord). Rend le texte et le nombre de remplacements.
export function retirerPrenoms(texte, regles) {
  let sortie = texte;
  let total = 0;
  for (const regle of regles) {
    const nombre = sortie.split(regle.de).length - 1;
    total += nombre;
    sortie = sortie.split(regle.de).join(regle.vers);
  }
  return { texte: sortie, remplacements: total };
}
