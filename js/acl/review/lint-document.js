// Les contrôles de la relecture qui portent sur le document plus que sur une règle : les propriétaires, la table des personnes, les sauvegardes du widget, le public.
// Chacun s'appuie sur un fait mesuré dans un vrai Grist (test/reel/relecture.test.mjs) ; lint.js les rassemble.
import { readsUserAttribute } from '../formula/formula-patterns.js';
import { hideTable, lookOf, ownersContext, point, rulesOf, tableContext, writable } from './lint-context.js';
import { lenientPermissions } from '../rules/permissions.js';
import { plural, quote } from '../words/wording.js';

// Ce que les propriétaires ne voient pas d'une table, dit pour le titre du point.
function ownersLimit(read, context) {
  if (read === 'deny') return 'ne lisent pas la table';
  if (read === 'mixedColumns') return 'ne voient pas toutes les colonnes de';
  // Seules des cases sont vides (une règle de colonne qui lit la ligne) : aucune ligne n'est retirée.
  const cellsOnly = read === 'mixed' && context.hides.length > 0 && context.hides.every(h => h.kind === 'cells');
  return cellsOnly ? 'ne voient pas toutes les cases de' : 'ne voient pas toutes les lignes de';
}

export function ownersCheck(ruler, schema, userOf, { people, words, rowsOf, rowsComplete }) {
  const owner = userOf({ kind: 'owner' });
  const out = [];
  for (const table of schema.tables.values()) {
    if (table.summary) continue;
    const { tableId } = table;
    const read = ruler.tableAccess(tableId, { user: owner }).read;
    if (read === 'allow') continue;
    const context = ownersContext({ ruler, table, user: owner, words, people, rows: rowsOf(tableId), complete: rowsComplete(tableId) });
    out.push(
      point({
        code: 'owners-limited',
        level: read === 'deny' ? 'danger' : 'warn',
        target: tableId,
        title: `Les propriétaires ${ownersLimit(read, context)} ${quote(tableId)}`,
        why: 'Grist ne met pas les propriétaires à part : une règle de lecture sans « user.Access != OWNER » les cache aussi.',
        advice: "Ajoutez cette condition si ce n'est pas voulu.",
        tableId,
        who: ['les propriétaires'],
        context,
        ...lookOf('owners'),
      }),
    );
  }
  return out;
}

// Une table fermée aux propriétaires perd même son nom dans les tables de Grist (mesuré : `tableId` vide) : le widget ne peut plus la relire.
export function censoredCheck(schema) {
  if (!schema.tables.has('')) return [];
  return [
    point({
      code: 'owners-censored',
      level: 'danger',
      target: 'nom',
      title: "Une table est fermée aux propriétaires : son nom n'est même plus lisible",
      why: "Une règle de lecture sans « user.Access == OWNER » en tête ferme la table aux propriétaires aussi : Grist en cache jusqu'au nom.",
      advice: "Retirez cette règle dans la page « Règles d'accès » de Grist.",
      who: ['les propriétaires'],
    }),
  ];
}

// La table des personnes décide des groupes : qui peut la modifier peut s'ajouter à un groupe (mesuré : un éditeur s'est ajouté à « RH » et a lu ce qui lui était fermé).
export function peopleCheck(ruler, model, people, userOf) {
  const usesGroups = people && rulesOf(model).some(({ rule }) => readsUserAttribute(rule.tree, people.attrName));
  if (!usesGroups) return [];
  const editor = userOf({ kind: 'role', value: 'editors', role: 'editors' });
  const table = ruler.tableAccess(people.tableId, { user: editor });
  const columns = [people.groupsColId, people.lookupColId].filter(Boolean);
  const locked = columns.every(colId => ruler.columnAccess(people.tableId, colId, { user: editor }).update === 'deny');
  if (!writable(table) && locked) return [];
  return [
    point({
      code: 'people-open',
      level: 'danger',
      target: people.tableId,
      title: `Les éditeurs peuvent s'ajouter à un groupe (${quote(people.tableId)})`,
      why: `Les groupes viennent de la table ${quote(people.tableId)} : un éditeur qui peut la modifier choisit ses propres droits.`,
      advice: 'Réservez-la aux propriétaires (les règles par groupe continuent de marcher : mesuré).',
      tableId: people.tableId,
      fix: hideTable(people.tableId),
      who: ['les éditeurs'],
      context: tableContext(people.tableId),
      ...lookOf('editors'),
    }),
  ];
}

export function storageCheck(ruler, schema, userOf, storage) {
  if (!storage || !schema.tables.has(storage)) return [];
  const exposed = [
    ['editors', 'les éditeurs'],
    ['viewers', 'les lecteurs'],
  ].filter(([role]) => {
    const access = ruler.tableAccess(storage, { user: userOf({ kind: 'role', value: role, role }) });
    return access.read !== 'deny' || writable(access);
  });
  if (!exposed.length) return [];
  return [
    point({
      code: 'backup-open',
      level: 'danger',
      target: storage,
      title: `Les sauvegardes de règles sont ouvertes (${quote(storage)})`,
      why: 'Cette table garde les règles, les modèles et les sauvegardes : elle ne doit être lisible et modifiable que par les propriétaires.',
      tableId: storage,
      fix: hideTable(storage),
      who: exposed.map(([, word]) => word),
      context: tableContext(storage),
      ...lookOf('editors'),
    }),
  ];
}

// Un document public : un visiteur lit en entier une table que des règles limitent pour d'autres.
export function publicCheck(ruler, model, schema, userOf, { publicAccess, storage }) {
  if (!publicAccess || publicAccess === 'none') return [];
  const visitor = userOf({ kind: 'anon', role: publicAccess });
  const hides = res => res.rules.some(rule => !rule.disabled && lenientPermissions(rule.permissionsText).read === 'deny');
  const limited = new Set(model.resources.filter(r => r.tableId !== '*' && r.tableId !== '*SPECIAL' && hides(r)).map(r => r.tableId));
  return [...limited]
    .filter(t => schema.tables.has(t) && t !== storage && ruler.tableAccess(t, { user: visitor }).read === 'allow')
    .map(t =>
      point({
        code: 'open-public',
        level: 'warn',
        target: t,
        title: `Le document est public : les visiteurs lisent ${quote(t)} en entier`,
        why: `Des règles limitent ${quote(t)} pour d'autres personnes, mais aucune ne vise les visiteurs sans compte : ils la lisent entièrement.`,
        advice: 'Cachez-la ou limitez-la pour « une personne non connectée ».',
        tableId: t,
        context: tableContext(t),
        who: ['les visiteurs sans compte'],
        look: { persona: { kind: 'anon', role: publicAccess }, label: 'un visiteur sans compte' },
      }),
    );
}

// L'ordre des règles : Grist lit une liste de haut en bas et, pour chaque droit, la première règle qui vise la personne décide (mesuré dans Grist 1.7.22, test/reel/ordre.test.mjs). Deux cas
// se disent : une règle qui accorde un droit que celle du dessus retire d'abord à une partie de ceux qu'elle vise (« groupe RH : lecture » sous « éditeurs : pas de lecture » : l'éditeur du groupe RH
// ne lit pas), et un refus qu'une règle du dessus accorde déjà à tous ceux qu'il vise (il ne retire rien). Une exception placée au-dessus d'un refus, elle, est voulue : on n'en dit rien.

// « « a », « b », « c » et 2 autres » : les trois premières adresses d'une liste, nettoyées.
const firstThree = items => {
  const more = items.length > 3 ? ` et ${plural(items.length - 3, 'autre', 'autres')}` : '';
  return (
    items
      .slice(0, 3)
      .map(item => quote(item.trim()))
      .join(', ') + more
  );
};

// Les données de la table des personnes : une adresse deux fois (seule la première ligne compte), une adresse avec une espace (jamais reconnue). Mesuré dans Grist.
export function dataCheck(people) {
  if (!people) return [];
  const counts = new Map(); // adresse (minuscules, sans espaces autour) -> nombre de lignes
  const spaced = [];
  for (const row of people.rows) {
    const raw = String(row.values[people.lookupColId] ?? '');
    if (raw && raw !== raw.trim()) spaced.push(raw);
    const key = raw.trim().toLowerCase();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const twice = [...counts].filter(([, n]) => n > 1).map(([address]) => address);
  const out = [];
  if (twice.length) {
    out.push(
      point({
        code: 'people-duplicates',
        level: 'warn',
        target: people.tableId,
        title: `Adresse en double dans ${quote(people.tableId)} : ${firstThree(twice)}`,
        why: 'Grist ne lit que la première ligne trouvée (sans tenir compte de la casse) : les groupes des autres lignes sont ignorés.',
        tableId: people.tableId,
      }),
    );
  }
  if (spaced.length) {
    out.push(
      point({
        code: 'people-spaces',
        level: 'warn',
        target: people.tableId,
        title: `Adresse avec une espace dans ${quote(people.tableId)} : ${firstThree(spaced)}`,
        why: 'Une espace au début ou à la fin empêche Grist de reconnaître la personne : elle est traitée comme absente de la table.',
        tableId: people.tableId,
      }),
    );
  }
  return out;
}

// Les points à vérifier, du plus grave au moins grave. `ctx` : { model, schema, people, userOf(persona), publicAccess, storageTable, rowsOf(tableId) } (`storageTable` : la table des
