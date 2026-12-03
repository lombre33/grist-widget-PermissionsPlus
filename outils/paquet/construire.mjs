// Construit le paquet à publier dans un dépôt Grist Factory : le widget, le kit copié, les tutoriels, les documents ; ni essais, ni outils, ni documents de travail.
//   node outils/paquet/construire.mjs                       construit dans un dossier temporaire, contrôle, résume
//   node outils/paquet/construire.mjs --sortie <dossier>    construit là (dossier absent ou vide)
//   node outils/paquet/construire.mjs --depot <proprio/nom> le dépôt publié, pour changer les adresses (par défaut : manifeste.json)
//   node outils/paquet/construire.mjs --liste               dit, entrée par entrée, ce qui part et ce qui reste, avec la raison
//   node outils/paquet/construire.mjs --branche release     range le paquet en un commit de la branche locale `release` (la copie de travail ne bouge pas)
//   node outils/paquet/construire.mjs --branche release --pousser   et la pousse vers origin, sans force
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assembler } from './assembler.mjs';
import { parentDe, pousser, rangerSurBranche } from './branche.mjs';
import { tousLesControles } from './controles.mjs';
import { entreesSansFichier } from './regles.mjs';

const racine = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
const manifeste = JSON.parse(readFileSync(join(racine, 'outils/paquet/manifeste.json'), 'utf8'));
const args = process.argv.slice(2);
const valeur = nom => (args.includes(nom) ? args[args.indexOf(nom) + 1] : null);
const mo = octets => `${(octets / 1048576).toFixed(1)} Mo`;

// Ce qui est dit sur le paquet : combien, quoi de réécrit, ce que le kit apporte.
function resume(dossier, resultat) {
  const taille = resultat.fichiers.reduce((t, f) => t + statSync(join(dossier, f)).size, 0);
  console.log(`Paquet : ${resultat.fichiers.length} fichiers, ${mo(taille)} (${dossier})`);
  console.log(
    `Kit copié sans changement : ${resultat.duKit.length - 1} fichiers + sa licence (version ${resultat.kit.version}, commit ${resultat.kit.commit.slice(0, 7)}).`,
  );
  for (const { chemin, notes } of resultat.reecritures) console.log(`  réécrit : ${chemin} — ${notes.join(', ')}`);
  console.log(`Laissés dans le dépôt de développement : ${resultat.rangement.exclus.length} fichiers.`);
  const gros = resultat.fichiers
    .map(f => [f, statSync(join(dossier, f)).size])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  console.log(`Les plus lourds : ${gros.map(([f, t]) => `${f} (${mo(t)})`).join(', ')}`);
}

// Le tableau « entrée du manifeste → nombre de fichiers, raison », en Markdown.
function liste(resultat) {
  const ligne = (e, n) => `| \`${e.chemin}\` | ${n} | ${e.raison} |`;
  const comptes = (entrees, fichiers) =>
    entrees.map(e => ligne(e, fichiers.filter(f => (e.chemin.endsWith('/') ? f.startsWith(e.chemin) : f === e.chemin)).length));
  const dans = resultat.rangement.inclus.map(f => f.chemin);
  const hors = resultat.rangement.exclus.map(f => f.chemin);
  const tete = ['| Chemin | Fichiers | Pourquoi |', '|---|---|---|'];
  return [
    '### Dans le paquet',
    '',
    ...tete,
    ...comptes(manifeste.inclus, dans),
    `| \`kit/\` | ${resultat.duKit.length} | ${manifeste.kit.raison} |`,
    '',
    '### Laissés dans le dépôt de développement',
    '',
    ...tete,
    ...comptes(manifeste.exclus, hors),
  ].join('\n');
}

function controler(dossier, resultat) {
  const options = {
    prenoms: ['Antoine'],
    proprietaireDev: manifeste.depot_dev.split('/')[0],
    adressesPermises: [manifeste.depot_dev, manifeste.kit.depot],
    avecBandeau: manifeste.bandeau_essais.fichiers,
  };
  const tous = tousLesControles(dossier, resultat.fichiers, options);
  for (const [nom, problemes] of tous) console.log(`${problemes.length ? '✗' : '✓'} ${nom}`);
  const echecs = tous.filter(([, problemes]) => problemes.length);
  if (!echecs.length) return;
  for (const [nom, problemes] of echecs)
    console.error(
      `\n${nom} :\n${problemes
        .slice(0, 12)
        .map(p => `  ${p}`)
        .join('\n')}${problemes.length > 12 ? `\n  … et ${problemes.length - 12} autres` : ''}`,
    );
  throw new Error("Le paquet ne passe pas ses contrôles : rien n'est rangé.");
}

function message(resultat, sha) {
  const pied = process.env.PAQUET_PIED ? `\n\n${process.env.PAQUET_PIED}` : '';
  return `Paquet de Permissions+ construit depuis ${manifeste.depot_dev}@${sha.slice(0, 7)}\n\n${resultat.fichiers.length} fichiers : le widget, le kit copié (version ${resultat.kit.version}), les tutoriels et les documents. Ni essais ni outils.${pied}`;
}

function main() {
  const depotPublie = valeur('--depot') || manifeste.depot_publie_par_defaut;
  const dossier = valeur('--sortie') || join(mkdtempSync(join(tmpdir(), 'pp-paquet-')), 'paquet');
  const resultat = assembler({ racine, manifeste, depotPublie, dossier });
  if (args.includes('--liste')) console.log(`${liste(resultat)}\n`);
  resume(dossier, resultat);
  for (const e of entreesSansFichier(
    resultat.rangement.inclus.concat(resultat.rangement.exclus).map(f => f.chemin),
    manifeste,
  ))
    console.log(`(entrée sans fichier pour l'instant : ${e.chemin})`);
  controler(dossier, resultat);
  const branche = valeur('--branche');
  if (!branche) return;
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: racine, encoding: 'utf8' }).trim();
  const dernier = parentDe(racine, branche);
  const rangement = rangerSurBranche({ racine, dossier, branche, message: message(resultat, sha) });
  console.log(
    rangement.change
      ? `Branche ${branche} avancée : ${rangement.commit.slice(0, 7)} (parent ${dernier ? dernier.slice(0, 7) : 'aucun'}).`
      : `Branche ${branche} : rien à changer (${rangement.commit.slice(0, 7)}).`,
  );
  if (args.includes('--pousser')) {
    pousser(racine, branche);
    console.log(`Branche ${branche} poussée vers origin.`);
  }
}

try {
  main();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
