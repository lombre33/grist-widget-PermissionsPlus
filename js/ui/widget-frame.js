// Un widget personnalisé tel que Grist le place dans la page : un cadre qui porte le widget (son adresse, son niveau d'accès), et dedans ce qu'il reçoit du
// document pour le type d'utilisateur regardé : les colonnes et les lignes de sa table que cette personne peut lire, pas une de plus. Le widget lui-même n'est
// PAS exécuté ici : son adresse est lue dans le document, et les consignes de sécurité du kit interdisent de charger du code depuis une adresse lue. On montre donc
// exactement ce que Grist lui remet, pas son dessin.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { renderGrid } from './grid.js';

export const ACCESS = {
  none: { label: 'Aucun accès aux données', tone: 'muted' },
  'read table': { label: 'Lit cette table', tone: 'accent' },
  full: { label: 'Accès complet au document', tone: 'danger' },
};
const accessOf = def => ACCESS[def.access] ? def.access : 'none';

// Le nom du site du widget, pour le reconnaître sans afficher une adresse entière ; l'adresse complète reste dans l'infobulle (texte seulement).
export function hostOf(url) {
  try { return new URL(url).host || url; } catch (e) { return String(url || 'adresse inconnue'); }
}

// Les phrases sur ce que le widget reçoit ou peut faire, d'après son niveau d'accès et les droits du type d'utilisateur : [{ kind, text }].
export function widgetNotes({ widget, table, view, user, tables }) {
  const def = widget.customView || { access: 'none' };
  const access = accessOf(def);
  const hidden = view.hiddenColumns;
  const notes = [];
  if (access === 'none') return [{ kind: 'muted', text: 'Ce widget ne reçoit aucune donnée du document : les règles d\'accès ne changent rien à ce qu\'il affiche.' }];
  if (view.hidden) return [{ kind: 'bad', text: `La table « ${table.tableId} » est cachée pour cette personne : le widget ne reçoit rien.` }];
  const shown = (widget.fields.length ? widget.fields : table.columns.map(c => c.colId)).filter(c => !hidden.includes(c));
  notes.push({ kind: 'good', text: `Il reçoit les lignes de « ${table.tableId} » que cette personne peut lire, avec ${shown.length} colonne${shown.length > 1 ? 's' : ''}${hidden.length ? ` ; ne lui parviennent pas : ${hidden.join(', ')}` : ''}.` });
  if (access === 'read table') return notes;
  const others = tables.filter(t => t !== table.tableId);
  notes.push({ kind: 'warn', text: `Accès complet : il peut aussi lire les autres tables que cette personne lit${others.length ? ` (${others.join(', ')})` : ''}, et écrire là où ses droits l'autorisent : il agit avec les droits de la personne qui l'ouvre.` });
  if (user && user.Access === 'owners') notes.push({ kind: 'bad', text: 'Ouvert par un propriétaire, un widget à accès complet peut lire et changer les règles d\'accès du document.' });
  return notes;
}

export function renderCustomWidget(store, sim, widget, table, view, level) {
  const def = widget.customView || { url: '', access: 'none' };
  const access = accessOf(def);
  const readable = [...store.state.schema.tables.keys()].filter(t => sim.tables.get(t) && !sim.tables.get(t).hidden && !store.state.schema.tables.get(t).summary);
  const notes = widgetNotes({ widget, table, view, user: sim.user, tables: readable });
  const cols = (widget.fields.length ? widget.fields : table.columns.map(c => c.colId)).map(id => table.columns.find(c => c.colId === id)).filter(Boolean);
  const received = cols.filter(c => !view.hiddenColumns.includes(c.colId));
  const mapped = def.mapping ? Object.entries(def.mapping).map(([name, ref]) => {
    const one = [].concat(ref).map(r => table.columns.find(c => c.id === r)).filter(Boolean);
    return { name, cols: one };
  }) : [];
  return h('div', { class: 'wfr' },
    h('div', { class: 'wfh' }, icon('page', { size: 14 }),
      h('span', { class: 'wfu', title: def.url || 'Aucune adresse' }, def.url ? hostOf(def.url) : 'Widget personnalisé non configuré'),
      h('span', { class: `wfa t-${ACCESS[access].tone}`, title: 'Niveau d\'accès demandé par le widget' }, ACCESS[access].label)),
    mapped.length ? h('p', { class: 'wfm' }, 'Colonnes associées : ', mapped.map((m, i) => [i ? ' · ' : '', h('b', {}, m.name), ' → ',
      m.cols.length ? m.cols.map(c => (view.hiddenColumns.includes(c.colId) ? h('s', { title: 'Cachée pour cette personne : le widget ne la reçoit pas' }, c.label) : c.label)) : 'non associée'])) : null,
    access === 'none' || level === 'tables' ? null : h('div', { class: 'wfb' },
      h('p', { class: 'wfc' }, h('b', {}, 'Ce que le widget reçoit'), received.length ? received.map(c => h('span', { class: 'chipc' }, c.label)) : h('em', {}, 'aucune colonne')),
      level === 'data' && received.length ? renderGrid(store, sim, table, view, { columns: cols, showData: true }) : null),
    notes.map(n => h('p', { class: `fnote ${n.kind}` }, n.text)),
    h('p', { class: 'fnote muted' }, 'Le widget lui-même n\'est pas exécuté dans cet aperçu : on montre ce que Grist lui remet.'));
}
