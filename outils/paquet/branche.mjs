// Range un dossier (le paquet) comme un nouveau commit d'une branche, sans toucher à la copie de travail ni à l'index du dépôt : une branche « release » à l'histoire propre,
// un commit par paquet, qui ne contient que le paquet. Rien n'est écrit si le contenu est le même que celui du dernier commit.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Les commits du paquet portent le nom de l'organisation qui le publie, avec son adresse « noreply » GitHub (identifiant numérique + nom) : GitHub y reconnaît le compte, au lieu d'un inconnu.
const IDENTITE = { GIT_AUTHOR_NAME: 'grist-factory', GIT_AUTHOR_EMAIL: '328957858+grist-factory@users.noreply.github.com' };

// Le message du commit : ce qu'il y a dans le paquet, sans nom de dépôt ni de personne (le paquet se lit seul, dans le dépôt qui le publie).
export const messageDuPaquet = (resultat, sha, pied) =>
  `Paquet de Permissions+ construit depuis le commit ${sha.slice(0, 7)}\n\n${resultat.fichiers.length} fichiers : le widget, le kit copié (version ${resultat.kit.version}), les tutoriels et les documents. Ni essais ni outils.${pied ? `\n\n${pied}` : ''}`;

function git(cwd, args, env = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
}

const existe = (racine, ref) => {
  try {
    return git(racine, ['rev-parse', '--verify', '-q', ref]);
  } catch (e) {
    return null;
  }
};

// Le dernier commit de la branche : en local, sinon sur origin (pour continuer l'histoire d'un paquet déjà poussé), sinon rien.
export const parentDe = (racine, branche) => existe(racine, `refs/heads/${branche}`) || existe(racine, `refs/remotes/origin/${branche}`);

// L'arbre git d'un dossier, calculé avec un index temporaire (le dépôt ne change pas).
function arbreDe(racine, dossier) {
  const indexTemporaire = mkdtempSync(join(tmpdir(), 'pp-index-'));
  const env = {
    GIT_DIR: git(racine, ['rev-parse', '--absolute-git-dir']),
    GIT_WORK_TREE: dossier,
    GIT_INDEX_FILE: join(indexTemporaire, 'index'),
  };
  try {
    git(dossier, ['add', '-A', '-f', '.'], env);
    return git(dossier, ['write-tree'], env);
  } finally {
    rmSync(indexTemporaire, { recursive: true, force: true });
  }
}

// Crée le commit et avance la branche. Rend { commit, parent, change }.
export function rangerSurBranche({ racine, dossier, branche, message }) {
  const arbre = arbreDe(racine, dossier);
  const parent = parentDe(racine, branche);
  if (parent && git(racine, ['rev-parse', `${parent}^{tree}`]) === arbre) return { commit: parent, parent, change: false };
  const env = { ...IDENTITE, GIT_COMMITTER_NAME: IDENTITE.GIT_AUTHOR_NAME, GIT_COMMITTER_EMAIL: IDENTITE.GIT_AUTHOR_EMAIL };
  const commit = git(racine, ['commit-tree', arbre, ...(parent ? ['-p', parent] : []), '-m', message], env);
  git(racine, ['update-ref', `refs/heads/${branche}`, commit]);
  return { commit, parent, change: true };
}

// Pousse la branche vers origin, sans force : si origin a avancé de son côté, on s'arrête plutôt que d'écraser.
export const pousser = (racine, branche) => git(racine, ['push', 'origin', `refs/heads/${branche}:refs/heads/${branche}`]);
