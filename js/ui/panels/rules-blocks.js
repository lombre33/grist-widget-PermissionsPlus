// Les blocs du panneau « Règles d'accès », dans l'ordre de la page des règles de Grist : les propriétés de l'utilisateur, un bloc par table (colonnes, condition, droits, état),
// puis les règles par défaut de Grist.
import { h } from '../../../kit/js/dom.js';
import { highlight } from '../parts/basics.js';
import { fixedRights, pill, ruleLine, ruleText } from './rule-line.js';

const DEFAULTS = [
  [
    'user.Access in [EDITOR, OWNER]',
    'Propriétaires et éditeurs : tout est permis',
    { read: 'allow', create: 'allow', update: 'allow', delete: 'allow' },
  ],
  ['user.Access in [VIEWER]', 'Lecteurs : lecture seule', { read: 'allow', create: 'deny', update: 'deny', delete: 'deny' }],
  ['', 'Tous les autres : rien', { read: 'deny', create: 'deny', update: 'deny', delete: 'deny' }],
];

const BLOCK_HEAD = ['Colonnes', 'Condition', 'Droits', 'Statut'];
const ATTRS_HEAD = ['Nom', "Propriété d'appariement", "Table d'appariement", 'Colonne cible', 'Statut'];

// Les propriétés du document, avec ce que le brouillon en change : une propriété dont on change la table des personnes est « Modifiée » (avec l'ancienne table en dessous),
// une propriété qu'on retire est « Supprimée », et la table qu'on vient de relier en ajoute une « Nouvelle ».
function attributesOf(state) {
  const { link } = state.draft;
  const list = state.model.userAttributes.map(u => {
    const removed = state.draft.removed.includes(u.id);
    const changed = !removed && link && link.attrName === u.name && (link.tableId !== u.tableId || link.lookupColId !== u.lookupColId);
    return changed
      ? { ...u, tableId: link.tableId, lookupColId: link.lookupColId, status: 'mod', was: `${u.tableId} · ${u.lookupColId}` }
      : { ...u, status: removed ? 'del' : 'keep' };
  });
  if (link && !list.some(u => u.name === link.attrName)) list.push({ ...link, name: link.attrName, status: 'new' });
  return list;
}

// Le geste d'une propriété : remettre celle qu'on a changée ou retirée, supprimer celle du document.
function attributeAction(store, u) {
  const act = (label, run) => h('button', { type: 'button', class: 'lk', on: { click: run } }, label);
  if (u.status === 'mod') return act('Remettre', () => store.setLink(null));
  if (u.status === 'new' && !u.id) return act('Retirer', () => store.setLink(null)); // le lien posé au brouillon : « Ne pas relier » du panneau « Types d'utilisateurs », ici aussi
  if (!u.id) return null;
  return u.status === 'keep' ? act('Supprimer', () => store.removeExisting(u.id)) : act('Remettre', () => store.keepExisting(u.id));
}

function attributeRow(store, u) {
  return h(
    'div',
    { class: `rr st-${u.status} attr`, role: 'row', dataset: { status: u.status } },
    h('b', {}, u.name),
    h('code', {}, highlight(`user.${u.charId || 'Email'}`)),
    h('span', {}, u.tableId, u.was ? h('small', { class: 'was-attr' }, ` (avant : ${u.was})`) : null),
    h('span', {}, u.lookupColId),
    h('div', { class: 'state' }, pill(u.status), attributeAction(store, u)),
  );
}

// « Propriétés de l'utilisateur » : la ligne qui relie la personne connectée à la table des personnes. `status` : ne garde que les propriétés de cet état.
export function attributesBlock(store, status) {
  const list = attributesOf(store.state);
  const shown = status ? list.filter(u => u.status === status) : list;
  if (!shown.length) return null;
  return h(
    'div',
    { class: 'rsec' },
    h(
      'h4',
      { title: 'Sert à reconnaître les personnes de la table des personnes : les groupes en dépendent.' },
      "Propriétés de l'utilisateur",
    ),
    h(
      'div',
      { class: 'rblock attrs' },
      h(
        'div',
        { class: 'rh attrs-h', role: 'row' },
        ATTRS_HEAD.map(t => h('span', {}, t)),
      ),
      ...shown.map(u => attributeRow(store, u)),
    ),
  );
}

const sectionTitle = section =>
  section.tableId === '*' || section.tableId === '*SPECIAL' ? section.title : `Règles pour la table ${section.tableId}`;

function ruleBlock(store, block, mineOf) {
  const head = BLOCK_HEAD.map((t, i) => h('span', { class: i > 1 ? 'ctr' : null }, t));
  return h(
    'div',
    { class: 'rblock' },
    h('div', { class: 'rh', role: 'row' }, head),
    h(
      'div',
      { class: 'rbody' },
      h('div', { class: 'cols' }, block.wide ? 'Toutes' : block.rows[0].colIds.join(', ')),
      h(
        'div',
        { class: 'rows' },
        block.rows.map(row => ruleLine(store, row, mineOf(row))),
      ),
    ),
  );
}

// Un bloc par table : ses règles, groupées par colonnes. `keep(row)` dit si la règle est montrée (filtre de personne et d'état) ; une table sans règle montrée disparaît.
export function tableBlocks(store, view, mineOf, keep) {
  const sections = view.sections.map(section => ({
    section,
    blocks: section.blocks.map(b => ({ ...b, rows: b.rows.filter(keep) })).filter(b => b.rows.length),
  }));
  return sections
    .filter(({ blocks }) => blocks.length)
    .map(({ section, blocks }) =>
      h(
        'div',
        { class: 'rsec', dataset: { section: section.tableId } },
        h('h4', {}, sectionTitle(section)),
        ...blocks.map(block => ruleBlock(store, block, mineOf)),
      ),
    );
}

// Les règles par défaut de Grist, appliquées en dernier : on les lit mais on ne les change pas.
export function defaultsBlock(store) {
  const lines = DEFAULTS.map(([formula, sentence, rights]) =>
    h(
      'div',
      { class: 'rr st-keep', role: 'row' },
      h('span', { class: 'mk', 'aria-hidden': 'true' }, '+'),
      ruleText(store, { sentence, formula }),
      fixedRights(rights),
      h('div', { class: 'state' }, pill('keep')),
    ),
  );
  return h(
    'div',
    { class: 'rsec', dataset: { defaults: 'true' } },
    h('h4', {}, 'Règles par défaut de Grist'),
    h('p', { class: 'rpn' }, 'Appliquées en dernier, si aucune règle ci-dessus ne dit le droit.'),
    h('div', { class: 'rblock' }, h('div', { class: 'rbody' }, h('div', { class: 'cols' }, 'Toutes'), h('div', { class: 'rows' }, lines))),
  );
}
