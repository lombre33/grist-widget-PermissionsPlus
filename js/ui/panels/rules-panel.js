// Le panneau « Règles d'accès du document », sur le modèle de la page des règles d'accès de Grist (et de la maquette du porteur du projet) : les propriétés de
// l'utilisateur, puis un bloc par table (colonnes, condition en code avec un bouton pour la copier, droits R U C D comme dans Grist, état), les règles par
// défaut à la fin (rules-blocks.js, rule-line.js). Sous la condition, une phrase la dit en mots. Chaque règle dit par son état si elle est nouvelle (posée par le brouillon),
// existante (déjà dans le document), modifiée (droits changés) ou supprimée (retirée par le brouillon) ; un clic sur le décompte de l'en-tête (« 1 nouvelle ») ne garde que celles-là.
import { h } from '../../../kit/js/dom.js';
import { certainlyMissing, problemSettled } from '../../acl/rules/model.js';
import { plural } from '../../acl/words/wording.js';
import { audienceOf, viewFor } from '../../app/state/persona.js';
import { NO_DESCRIPTION } from '../../app/actions/backups.js';
import { dateText, helpLink } from '../parts/basics.js';
import { icon } from '../parts/icons.js';
import { tipMark } from '../parts/tips.js';
import { attributesBlock, defaultsBlock, tableBlocks } from './rules-blocks.js';
import { renderStorage } from './storage-tab.js';

const PLURALS = {
  new: ['nouvelle', 'nouvelles'],
  mod: ['modifiée', 'modifiées'],
  del: ['supprimée', 'supprimées'],
  keep: ['existante', 'existantes'],
};
const countText = (status, n) => plural(n, ...PLURALS[status]);
const LEGEND_TIP =
  "Dans chaque bloc, l'ordre compte : Grist lit les règles de haut en bas. Vert = autorisé, barré rouge = refusé, pointillé = non défini. Les règles « Nouveau », « Modifié » et « Supprimé » ne s'appliquent qu'au clic sur « Valider », après une sauvegarde.";
const UNREADABLE_TIP = "Grist ne montre pas les règles d'accès à un éditeur";
const PICK_TYPE_WHY =
  "Choisissez d'abord, en haut, un type d'utilisateur à regarder (pas « Propriétaire ») : « Seulement » ne garde que ses règles.";
const NO_DRAFT_WHY =
  "Posez d'abord au moins un changement au brouillon (survolez un élément du faux Grist) : un modèle est un brouillon qu'on garde pour le rejouer.";
const OWNERS_ONLY_WHY = 'Les modèles sont réservés aux propriétaires : seuls eux peuvent écrire dans la table « PermissionsPlus ».';
const sameAudience = (a, b) => Boolean(a && b) && JSON.stringify(a) === JSON.stringify(b);

// « 1 nouvelle, 2 supprimées » ; à défaut, les règles existantes.
function summaryText(counts) {
  const parts = ['new', 'mod', 'del'].filter(status => counts[status]).map(status => countText(status, counts[status]));
  return parts.length ? parts.join(', ') : counts.keep ? countText('keep', counts.keep) : '';
}

// Le décompte de l'en-tête (« 1 nouvelle ») est aussi un filtre : un clic ne garde que les règles de cet état, un second clic les montre toutes.
function statusBubble(store, status, text) {
  const on = store.state.rulesStatus === status;
  return h(
    'button',
    {
      type: 'button',
      class: `bub b-${status}`,
      'aria-pressed': String(on),
      dataset: { status },
      title: on ? 'Cliquez pour voir toutes les règles' : `Cliquez pour ne voir que : ${text}`,
      on: { click: () => store.set({ rulesStatus: on ? null : status }) },
    },
    text,
  );
}

// L'état gardé par le filtre : aucun si plus aucune règle n'a cet état (la dernière nouvelle vient d'être retirée).
const statusFilter = (state, counts) => (state.rulesStatus && counts[state.rulesStatus] ? state.rulesStatus : null);

// Le décompte des règles par état. Les règles existantes se disent « non lisibles » quand Grist ne les montre pas à un éditeur.
function existingBubble(store, tally) {
  if (!store.rulesReadable()) return h('span', { class: 'bub b-keep', title: UNREADABLE_TIP }, 'règles existantes non lisibles');
  if (tally.keep) return statusBubble(store, 'keep', countText('keep', tally.keep));
  return tally.new || tally.mod || tally.del ? null : h('span', { class: 'bub b-keep' }, 'aucune règle');
}

function summaryBubbles(store, tally) {
  const bubble = status => (tally[status] ? statusBubble(store, status, countText(status, tally[status])) : null);
  return h(
    'span',
    { class: 'sum', role: 'group', 'aria-label': 'Ne voir que les règles…' },
    bubble('new'),
    bubble('mod'),
    existingBubble(store, tally),
    bubble('del'),
  );
}

const TABS = [
  ['rules', 'Règles'],
  ['saves', 'Sauvegardes et modèles'],
];

function tabs(store) {
  const tab = ([id, label]) =>
    h(
      'button',
      {
        type: 'button',
        role: 'tab',
        'aria-selected': String(store.state.panelTab === id),
        dataset: { tab: id },
        on: { click: () => store.set({ panelTab: id }) },
      },
      label,
    );
  return h('div', { class: 'tabs', role: 'tablist' }, TABS.map(tab));
}

// « Tous les types » ou « Seulement <la personne regardée> ».
function typeFilter(store, { me, filter }) {
  const pick = rulesFilter => () => store.set({ rulesFilter });
  const only = me ? viewFor(store.state.persona, store.people()) : 'ce type';
  return h(
    'div',
    { class: 'flt', role: 'group', 'aria-label': 'Types affichés' },
    h('button', { type: 'button', 'aria-pressed': String(filter === 'all'), on: { click: pick('all') } }, 'Tous les types'),
    h(
      'button',
      {
        type: 'button',
        'aria-pressed': String(filter === 'me'),
        disabled: !me,
        title: me ? null : PICK_TYPE_WHY,
        on: { click: pick('me') },
      },
      `Seulement ${only}`,
    ),
  );
}

// Le personnage regardé (`me`, ou null sans table des personnes) et le filtre de types qui en découle.
function audienceFilter(store) {
  const me = audienceOf(store.state.persona, store.people());
  return { me, filter: store.state.rulesFilter === 'me' && me ? 'me' : 'all' };
}

function header(store, { tally, me, filter }) {
  const { state } = store;
  const fold = {
    type: 'button',
    class: 'lk',
    on: { click: () => store.set({ rulesOpen: false }) },
    'aria-label': 'Replier le panneau des règles',
  };
  return h(
    'header',
    { class: 'rph' },
    h('h3', {}, "Règles d'accès du document"),
    summaryBubbles(store, tally),
    tabs(store),
    state.panelTab === 'rules' ? typeFilter(store, { me, filter }) : null,
    h('button', fold, icon('chevron', { size: 14 }), 'Replier'),
  );
}

// La légende : les quatre lettres de Grist, le tutoriel, et derrière un « ? » le reste (l'ordre compte, ce que veulent dire les couleurs, quand rien ne s'applique).
const legend = () =>
  h(
    'p',
    { class: 'rpn legend' },
    h('b', {}, 'R'),
    ' lire · ',
    h('b', {}, 'U'),
    ' modifier · ',
    h('b', {}, 'C'),
    ' créer · ',
    h('b', {}, 'D'),
    ' supprimer ',
    tipMark(LEGEND_TIP),
    ' ',
    helpLink('Tutoriel', 'widget.html#valider'),
  );

// La sauvegarde qu'on simule, dite par sa description ; sans description, par sa date.
const restoreLabel = ({ name, date }) => (name === NO_DESCRIPTION && date ? `la sauvegarde du ${dateText(date)}` : `« ${name} »`);

const banner = (cls, ...children) => h('p', { class: cls ? `banner ${cls}` : 'banner' }, ...children);

// Ce qui précède les règles : un retour à une sauvegarde en attente, les erreurs de la vérification, les règles cassées, le filtre d'état en cours.
function notices(store, actions, { check, view, status }) {
  const { state } = store;
  const broken = state.problems.filter(p => certainlyMissing(p, state.schema) && !problemSettled(p, state.draft));
  return [
    state.draft.restore
      ? banner(
          '',
          h('span', { id: 'pp-restore-note' }, `Simulation de ${restoreLabel(state.draft.restore)} : rien n'est appliqué.`),
          h(
            'button',
            { type: 'button', class: 'btn', id: 'pp-restore-go', on: { click: () => actions.validate() } },
            'Revenir à ces règles',
          ),
          h(
            'button',
            { type: 'button', class: 'btn link', id: 'pp-restore-abandon', on: { click: () => store.discard() } },
            'Abandonner la simulation',
          ),
        )
      : null,
    ...check.errors.map(e => h('p', { class: 'banner bad', role: 'alert' }, e)),
    broken.length
      ? banner(
          'warn',
          "Des règles du document visent une table ou une colonne qui n'existe plus. ",
          h(
            'button',
            { type: 'button', class: 'btn', id: 'pp-repair', on: { click: () => store.repairBroken() } },
            'Réparer les règles cassées',
          ),
        )
      : null,
    status
      ? h(
          'p',
          { class: 'rpn only', id: 'pp-only-status' },
          `Seulement : ${summaryText({ [status]: view.counts[status] })}. `,
          h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ rulesStatus: null }) } }, 'Tout afficher'),
        )
      : null,
  ];
}

// Ce que dit la page quand aucune règle n'est montrée.
function emptyText(store, filter) {
  if (!store.rulesReadable()) return "Rien de préparé pour l'instant.";
  if (filter === 'me') return `Aucune règle pour ${viewFor(store.state.persona, store.people())}.`;
  return 'Aucune règle : Grist applique ses règles par défaut.';
}

function rulesBody(store, actions, { view, check, me, filter }) {
  const mineOf = row => sameAudience(row.audience, me);
  const status = statusFilter(store.state, view.counts);
  const blocks = tableBlocks(store, view, mineOf, row => (filter === 'all' || mineOf(row)) && (!status || row.status === status));
  const unreadable = h(
    'p',
    { class: 'banner warn', id: 'pp-unreadable' },
    "Grist ne montre pas les règles d'accès à un éditeur : celles qui existent dans le document ne sont pas listées ici (il peut y en avoir). Seul ce que vous préparez l'est.",
  );
  const protectedNote = h(
    'p',
    { class: 'rpn tech', id: 'pp-tech-note' },
    icon('lock', { size: 12 }),
    ' La table « PermissionsPlus » (sauvegardes et modèles) est réservée aux propriétaires : règle posée et gardée par Permissions+.',
  );
  return [
    ...notices(store, actions, { check, view, status }),
    h(
      'div',
      { class: 'rpb' },
      store.rulesReadable() ? null : unreadable,
      attributesBlock(store, status),
      blocks.length ? blocks : h('p', { class: 'rpn pad', id: 'pp-no-rules' }, emptyText(store, filter)),
      store.storage.exists && store.storage.isProtected ? protectedNote : null,
      status ? null : defaultsBlock(store),
    ),
  ];
}

// L'onglet « Sauvegardes et modèles » : enregistrer le brouillon comme modèle, puis les sauvegardes et les modèles du document.
function savesBody(store, actions) {
  // Éteint, il dit pourquoi à côté de lui (une info-bulle ne se lit ni au toucher ni au clavier) : pas de brouillon, ou pas propriétaire.
  const why = !store.canApply() ? OWNERS_ONLY_WHY : store.state.draft.choices.length ? '' : NO_DRAFT_WHY;
  const saveModel = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      id: 'pp-save-model',
      disabled: Boolean(why),
      title: why || null,
      on: { click: () => actions.saveModel() },
    },
    'Enregistrer le brouillon comme modèle',
  );
  return h(
    'div',
    { class: 'rpb pad' },
    h('div', { class: 'actions' }, saveModel),
    why ? h('p', { class: 'hint', id: 'pp-save-model-why' }, why) : null,
    ...renderStorage(store, actions),
  );
}

export function renderRulesPanel(store, actions, check) {
  const view = store.rulesView();
  const { me, filter } = audienceFilter(store);
  return h(
    'section',
    { class: 'rp', id: 'pp-rules', 'aria-label': "Règles d'accès du document" },
    header(store, { tally: view.counts, me, filter }),
    store.state.panelTab === 'rules' ? [legend(), ...rulesBody(store, actions, { view, check, me, filter })] : savesBody(store, actions),
  );
}

// « Voir la règle » (relecture de sécurité) : le panneau des règles défile jusqu'à la règle en cause et la met en évidence un instant ; sans elle, jusqu'aux règles de sa
// table, puis aux règles par défaut de Grist (celles qui s'appliquent quand aucune règle ne dit le droit). Le focus y entre : un lecteur d'écran lit la règle.
const SHOWN_FOR = 2500;
export function showRule(root, target) {
  const found =
    (target.rule && root.querySelector(`[data-rule="${CSS.escape(target.rule)}"]`)) ||
    (target.tableId && root.querySelector(`[data-section="${CSS.escape(target.tableId)}"]`)) ||
    root.querySelector('[data-defaults]');
  if (!found) return;
  found.setAttribute('tabindex', '-1');
  found.scrollIntoView({ block: 'center', inline: 'nearest' });
  found.focus({ preventScroll: true });
  found.classList.add('is-shown');
  setTimeout(() => found.classList.remove('is-shown'), SHOWN_FOR);
}
