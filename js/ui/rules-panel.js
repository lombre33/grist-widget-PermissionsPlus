// Le panneau « Règles d'accès du document » qui se déplie sous le faux Grist, sur le modèle de la page des règles d'accès de Grist (et de la
// maquette d'Antoine) : les propriétés de l'utilisateur, puis un bloc par table (colonnes, condition en code avec un bouton pour la copier, droits
// R U C D, état), les règles par défaut à la fin. Chaque règle dit par son état si elle est nouvelle (posée par le brouillon), existante (déjà dans
// le document), modifiée (droits changés) ou supprimée (retirée par le brouillon).
import { h } from '../../kit/js/dom.js';
import { RIGHTS } from '../acl/rules-view.js';
import { emptySet, permissionsToText } from '../acl/permissions.js';
import { audienceOf, viewFor } from '../app/persona.js';
import { icon } from './icons.js';
import { renderStorage } from './storage-tab.js';
import { helpLink } from './help.js';

export const STATUS = { new: 'Nouveau', keep: 'Existant', mod: 'Modifié', del: 'Supprimé' };
const MARK = { new: '+', keep: '+', mod: '~', del: '−' };
const RIGHT_SAYS = { allow: 'autorisé', deny: 'refusé', '': 'non défini' };
const NEXT_RIGHT = { '': 'deny', deny: 'allow', allow: '' };
const DEFAULTS = [
  ['user.Access in [EDITOR, OWNER]', 'Owners et Editors : tout est permis', { read: 'allow', create: 'allow', update: 'allow', delete: 'allow' }],
  ['user.Access in [VIEWER]', 'Viewers : lecture seule', { read: 'allow', create: 'deny', update: 'deny', delete: 'deny' }],
  ['', 'Tous les autres : rien', { read: 'deny', create: 'deny', update: 'deny', delete: 'deny' }],
];

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
export function summaryText(counts) {
  const parts = [];
  if (counts.new) parts.push(plural(counts.new, 'nouvelle', 'nouvelles'));
  if (counts.mod) parts.push(plural(counts.mod, 'modifiée', 'modifiées'));
  if (counts.del) parts.push(plural(counts.del, 'supprimée', 'supprimées'));
  return parts.length ? parts.join(', ') : counts.keep ? plural(counts.keep, 'existante', 'existantes') : '';
}

const pill = status => h('span', { class: `bub b-${status}` }, STATUS[status]);
const sameAudience = (a, b) => Boolean(a && b) && JSON.stringify(a) === JSON.stringify(b);

// Une condition en code, colorée comme dans Grist : mots-clés en gras, propriétés en bleu penché, textes en vert.
const TOKEN = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(and|or|not|in|is|None|True|False)\b|\.([A-Za-z_]\w*)|\b(OWNER|EDITOR|VIEWER)\b|(\$[A-Za-z_]\w*)|([\s\S])/g;
export function highlight(formula) {
  const out = [];
  let text = '';
  const flush = () => { if (text) { out.push(text); text = ''; } };
  for (const m of String(formula).matchAll(TOKEN)) {
    const [all, str, kw, attr, constant, field] = m;
    if (str) { flush(); out.push(h('span', { class: 'tk-str' }, str)); }
    else if (kw) { flush(); out.push(h('span', { class: 'tk-kw' }, kw)); }
    else if (attr) { flush(); out.push('.', h('span', { class: 'tk-attr' }, attr)); }
    else if (constant) { flush(); out.push(h('span', { class: 'tk-const' }, constant)); }
    else if (field) { flush(); out.push(h('span', { class: 'tk-attr' }, field)); }
    else text += all;
  }
  flush();
  return out;
}

// Copier une condition pour ne pas la retaper. Grist peut refuser l'accès au presse-papiers à un widget : on essaie, puis on le dit.
async function copyText(store, text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
    const area = h('textarea', { 'aria-hidden': 'true', tabindex: -1, class: 'sr' }, text);
    document.body.append(area);
    area.select();
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    area.remove();
  }
  store.set({ notice: ok ? { kind: 'good', text: 'Condition copiée.' } : { kind: 'warn', text: 'Grist n\'a pas permis de copier : sélectionnez la condition et copiez-la à la main.' } });
}

// Les quatre droits en icônes, les mêmes que dans le faux Grist (œil : voir, crayon : modifier, plus : ajouter, corbeille : supprimer) : vert = autorisé, barré rouge =
// refusé, pointillé = non défini ; la lettre de Grist (R, U, C, D) est dans l'infobulle. Sur une règle du document, un clic fait tourner « non défini, refusé, autorisé »
// (c'est ce qui la rend « Modifié »).
const RIGHT_ICON = { read: 'eye', update: 'pencil', create: 'plus', delete: 'trash' };
function rightChips(store, row) {
  const editable = ['keep', 'mod'].includes(row.status) && row.ruleId;
  return h('span', { class: 'rights', role: 'group', 'aria-label': 'Droits' }, RIGHTS.map(([key, label, letter]) => {
    const value = row.rights[key] || '';
    const say = `${label} (${letter}) : ${RIGHT_SAYS[value]}`;
    const cls = `rt-chip ${value === 'allow' ? 'yes' : value === 'deny' ? 'no' : 'undef'}`;
    const glyph = icon(RIGHT_ICON[key], { size: 14, slash: value === 'deny' });
    if (!editable) return h('span', { class: cls, title: say, 'aria-label': say, role: 'img' }, glyph);
    return h('button', {
      type: 'button', class: `${cls} pmb`, title: `${say}. Cliquez pour changer.`, 'aria-label': `${say}. Cliquez pour changer.`, dataset: { right: key },
      on: { click: () => store.editRule(row.ruleId, permissionsToText({ ...emptySet(), ...row.rights, [key]: NEXT_RIGHT[value] })) },
    }, glyph);
  }));
}

// Un mot par geste : « Retirer » une règle qu'on vient de poser (elle n'existe pas encore dans le document), « Supprimer » une règle du document (elle part à
// « Valider »), « Remettre » une règle modifiée ou supprimée dans son état du document.
function rowAction(store, row) {
  const act = (label, title, fn) => h('button', { type: 'button', class: 'lk', title, dataset: { act: label }, on: { click: fn } }, label);
  if (row.status === 'new' && row.choiceId) return act('Retirer', 'Retire cette règle du brouillon', () => store.removeChoice(row.choiceId));
  if (row.status === 'keep' && row.ruleId) return act('Supprimer', 'Supprime cette règle du document (à « Valider »)', () => store.removeExisting(row.ruleId));
  if (row.status === 'mod' && row.ruleId) return act('Remettre', 'Remet cette règle comme elle est dans le document', () => store.revertRule(row.ruleId));
  if (row.status === 'del' && row.ruleId) return act('Remettre', 'Garde cette règle dans le document', () => store.revertRule(row.ruleId));
  return null;
}

// Le texte d'une règle : la phrase d'abord, puis (repliée derrière « voir la formule », avec son bouton « copier ») la formule telle que Grist la lit. Une règle qu'on ne sait
// pas dire garde sa formule dépliée : c'est tout ce qu'on a. `note` : ce que l'auteur de la règle y a écrit.
function ruleText(store, { key, sentence, understood = true, formula = '', note = '', was = '' }) {
  const open = !understood || store.state.formulaOpen.has(key);
  return h('div', { class: 'cond' },
    h('div', { class: `sent ${understood ? '' : 'unk'}` }, sentence),
    note ? h('div', { class: 'why' }, icon('note', { size: 13 }), note) : null,
    was ? h('div', { class: 'why was' }, icon('note', { size: 13 }), was) : null,
    formula ? h('div', { class: 'fx' },
      understood ? h('button', { type: 'button', class: 'lk fx-toggle', 'aria-expanded': String(open), dataset: { formula: key }, on: { click: () => store.toggleFormula(key) } }, open ? 'masquer la formule' : 'voir la formule') : null,
      open ? h('div', { class: 'cond-line' }, h('code', {}, highlight(formula)),
        h('button', { type: 'button', class: 'copy', title: 'Copier la condition', 'aria-label': 'Copier la condition', on: { click: () => copyText(store, formula) } }, icon('copy', { size: 13 }))) : null) : null);
}

// La note de l'auteur d'une règle : son commentaire dans Grist, sauf ceux que le widget écrit lui-même (la phrase les dit déjà).
const noteOf = row => (row.memo && !row.memo.startsWith('Permissions+') ? row.memo : '');

// La ligne d'une règle : repère, phrase (formule repliée), droits en icônes, état.
function ruleLine(store, row, mine) {
  return h('div', { class: `rr st-${row.status} ${mine ? 'me' : ''}`, role: 'row', dataset: { status: row.status, rule: row.ruleId || row.choiceId || '' } },
    h('span', { class: 'mk', 'aria-hidden': 'true' }, MARK[row.status]),
    ruleText(store, { key: row.key, sentence: row.sentence, understood: row.understood, formula: row.formula, note: noteOf(row), was: row.was }),
    rightChips(store, row),
    h('div', { class: 'state' }, pill(row.status), rowAction(store, row)));
}

// « Propriétés de l'utilisateur » : la ligne qui relie la personne connectée à la table des personnes.
function attributesBlock(store) {
  const { state } = store;
  const link = state.draft.link;
  // Une propriété du document dont le brouillon change la table des personnes : « Modifié », avec l'ancienne table en dessous.
  const list = state.model.userAttributes.map(u => {
    const del = state.draft.removed.includes(u.id);
    const changed = !del && link && link.attrName === u.name && (link.tableId !== u.tableId || link.lookupColId !== u.lookupColId);
    return changed ? { ...u, tableId: link.tableId, lookupColId: link.lookupColId, status: 'mod', was: `${u.tableId} · ${u.lookupColId}` } : { ...u, status: del ? 'del' : 'keep' };
  });
  if (link && !list.some(u => u.name === link.attrName)) list.push({ ...link, name: link.attrName, status: 'new' });
  if (!list.length) return null;
  return h('div', { class: 'rsec' }, h('h4', { title: 'Sert à reconnaître les personnes de la table des personnes : les groupes en dépendent.' }, 'Propriétés de l\'utilisateur'),
    h('div', { class: 'rblock attrs' },
      h('div', { class: 'rh attrs-h', role: 'row' }, ['Nom', 'Propriété d\'appariement', 'Table d\'appariement', 'Colonne cible', 'Statut'].map(t => h('span', {}, t))),
      ...list.map(u => h('div', { class: `rr st-${u.status} attr`, role: 'row', dataset: { status: u.status } },
        h('b', {}, u.name), h('code', {}, highlight(`user.${u.charId || 'Email'}`)), h('span', {}, u.tableId, u.was ? h('small', { class: 'was-attr' }, ` (avant : ${u.was})`) : null), h('span', {}, u.lookupColId),
        h('div', { class: 'state' }, pill(u.status), u.status === 'mod' ? h('button', { type: 'button', class: 'lk', on: { click: () => store.setLink(null) } }, 'Remettre')
          : u.id && u.status === 'keep' ? h('button', { type: 'button', class: 'lk', on: { click: () => store.removeExisting(u.id) } }, 'Supprimer') : u.id ? h('button', { type: 'button', class: 'lk', on: { click: () => store.keepExisting(u.id) } }, 'Remettre') : null)))));
}

function tableBlocks(store, view, mineOf, keep) {
  const out = [];
  for (const section of view.sections) {
    const blocks = section.blocks.map(b => ({ ...b, rows: b.rows.filter(keep) })).filter(b => b.rows.length);
    if (!blocks.length) continue;
    out.push(h('div', { class: 'rsec', dataset: { section: section.tableId } }, h('h4', {}, section.tableId === '*' || section.tableId === '*SPECIAL' ? section.title : `Règles pour la table ${section.tableId}`),
      ...blocks.map(block => h('div', { class: 'rblock' },
        h('div', { class: 'rh', role: 'row' }, h('span', {}, 'Colonnes'), h('span', {}, 'Règle'), h('span', { class: 'ctr' }, 'Droits'), h('span', { class: 'ctr' }, 'Statut')),
        h('div', { class: 'rbody' }, h('div', { class: 'cols' }, block.wide ? 'Toutes' : block.rows[0].colIds.join(', ')),
          h('div', { class: 'rows' }, block.rows.map(row => ruleLine(store, row, mineOf(row)))))))));
  }
  return out;
}

function defaultsBlock(store) {
  return h('div', { class: 'rsec', dataset: { defaults: 'true' } }, h('h4', {}, 'Règles par défaut de Grist'),
    h('p', { class: 'rpn' }, 'Appliquées en dernier, si aucune règle ci-dessus ne dit le droit.'),
    h('div', { class: 'rblock' }, h('div', { class: 'rbody' }, h('div', { class: 'cols' }, 'Toutes'),
      h('div', { class: 'rows' }, DEFAULTS.map(([formula, text, rights], i) => h('div', { class: 'rr st-keep', role: 'row' },
        h('span', { class: 'mk', 'aria-hidden': 'true' }, '+'),
        ruleText(store, { key: `default${i}`, sentence: text, formula }),
        h('span', { class: 'rights', role: 'group', 'aria-label': 'Droits' }, RIGHTS.map(([key, label, letter]) => {
          const say = `${label} (${letter}) : ${RIGHT_SAYS[rights[key]]}`;
          return h('span', { class: `rt-chip ${rights[key] === 'allow' ? 'yes' : 'no'}`, role: 'img', 'aria-label': say, title: say }, icon(RIGHT_ICON[key], { size: 14, slash: rights[key] !== 'allow' }));
        })),
        h('div', { class: 'state' }, pill('keep'))))))));
}

function rulesBody(store, view, check) {
  const { state } = store;
  const people = store.people();
  const me = audienceOf(state.persona, people);
  const filter = state.rulesFilter === 'me' && me ? 'me' : 'all';
  const mineOf = row => sameAudience(row.audience, me);
  const blocks = tableBlocks(store, view, mineOf, row => filter === 'all' || mineOf(row));
  return [
    state.draft.restore ? h('p', { class: 'banner' }, `Retour à la sauvegarde « ${state.draft.restore.name} » en attente. `, h('button', { type: 'button', class: 'btn link', on: { click: () => store.discard() } }, 'Abandonner le retour')) : null,
    ...check.errors.map(e => h('p', { class: 'banner warn', role: 'alert' }, e)),
    state.problems.length ? h('p', { class: 'banner warn' }, 'Des règles du document visent une table ou une colonne qui n\'existe plus. ', h('button', { type: 'button', class: 'btn', on: { click: () => state.problems.forEach(p => p.resource.rules.forEach(r => r.id && store.removeExisting(r.id))) } }, 'Réparer les règles cassées')) : null,
    h('div', { class: 'rpb' },
      store.rulesReadable() ? null : h('p', { class: 'banner warn', id: 'pp-unreadable' }, 'Grist ne montre pas les règles d\'accès à un éditeur : celles qui existent dans le document ne sont pas listées ici (il peut y en avoir). Seul ce que vous préparez l\'est.'),
      attributesBlock(store),
      blocks.length ? blocks : h('p', { class: 'rpn pad', id: 'pp-no-rules' }, !store.rulesReadable()
        ? 'Rien de préparé pour l\'instant.'
        : filter === 'me' ? `Aucune règle pour ${viewFor(state.persona, people)}.` : 'Aucune règle d\'accès dans ce document : Grist applique ses règles par défaut.'),
      store.storage.exists && store.storage.isProtected ? h('p', { class: 'rpn tech', id: 'pp-tech-note' }, icon('lock', { size: 12 }), ' La table « PermissionsPlus » (sauvegardes et modèles) est réservée aux propriétaires : règle posée et gardée par Permissions+.') : null,
      defaultsBlock(store)),
  ];
}

export function renderRulesPanel(store, actions, check) {
  const { state } = store;
  const view = store.rulesView();
  const tally = view.counts;
  const me = audienceOf(state.persona, store.people());
  const filter = state.rulesFilter === 'me' && me ? 'me' : 'all';
  const tab = ([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(state.panelTab === id), dataset: { tab: id }, on: { click: () => store.set({ panelTab: id }) } }, label);
  return h('section', { class: 'rp', id: 'pp-rules', 'aria-label': 'Règles d\'accès du document' },
    h('header', { class: 'rph' }, h('h3', {}, 'Règles d\'accès du document'),
      h('span', { class: 'sum' }, tally.new ? h('span', { class: 'bub b-new' }, plural(tally.new, 'nouvelle', 'nouvelles')) : null, tally.mod ? h('span', { class: 'bub b-mod' }, plural(tally.mod, 'modifiée', 'modifiées')) : null,
        store.rulesReadable() ? (tally.keep || !(tally.new || tally.mod || tally.del) ? h('span', { class: 'bub b-keep' }, tally.keep ? plural(tally.keep, 'existante', 'existantes') : 'aucune règle') : null) : h('span', { class: 'bub b-keep', title: 'Grist ne montre pas les règles d\'accès à un éditeur' }, 'règles existantes non lisibles'),
        tally.del ? h('span', { class: 'bub b-del' }, plural(tally.del, 'supprimée', 'supprimées')) : null),
      h('div', { class: 'tabs', role: 'tablist' }, [['rules', 'Règles'], ['saves', 'Sauvegardes et modèles']].map(tab)),
      state.panelTab === 'rules' ? h('div', { class: 'flt', role: 'group', 'aria-label': 'Types affichés' },
        h('button', { type: 'button', 'aria-pressed': String(filter === 'all'), on: { click: () => store.set({ rulesFilter: 'all' }) } }, 'Tous les types'),
        h('button', { type: 'button', 'aria-pressed': String(filter === 'me'), disabled: !me, on: { click: () => store.set({ rulesFilter: 'me' }) } }, `Seulement ${me ? viewFor(state.persona, store.people()) : 'ce type'}`)) : null,
      h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ rulesOpen: false }) }, 'aria-label': 'Replier le panneau des règles' }, icon('chevron', { size: 14 }), 'Replier')),
    state.panelTab === 'rules'
      ? [h('p', { class: 'rpn legend', title: 'Dans chaque bloc, l\'ordre compte : Grist lit les règles de haut en bas. Vert = autorisé, barré rouge = refusé, pointillé = non défini. Les lettres de Grist : R lire, U modifier, C créer, D supprimer. Les règles « Nouveau », « Modifié » et « Supprimé » ne s\'appliquent qu\'au clic sur « Valider », après une sauvegarde.' },
        'Lues de haut en bas. ', icon('eye', { size: 13 }), ' voir · ', icon('pencil', { size: 13 }), ' modifier · ', icon('plus', { size: 13 }), ' ajouter · ', icon('trash', { size: 13 }), ' supprimer (barré : refusé). Rien ne s\'applique avant « Valider ». ', helpLink('Tutoriel', 'widget.html#valider')), ...rulesBody(store, view, check)]
      : [h('div', { class: 'rpb pad' }, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', disabled: !state.draft.choices.length, on: { click: () => actions.saveModel() } }, 'Enregistrer le brouillon comme modèle')), ...renderStorage(store, actions))]);
}
