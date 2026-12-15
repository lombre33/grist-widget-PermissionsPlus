// Les boutons de la barre flottante : un par droit à retirer (cacher, pas d'ajout, pas de modification, pas de suppression), à chaque niveau
// (table, colonne, ligne, case). Un clic pose la règle pour le type d'utilisateur regardé et le faux Grist change aussitôt ; un deuxième
// clic l'annule. Un bouton allumé (en bleu : pointillé pour une règle du document, plein pour le brouillon) dit que ce type est déjà bloqué ; grisé, que son rôle l'empêche de toute façon.
import { h } from '../../../kit/js/dom.js';
import { EFFECTS, EFFECTS_OF, ONLY_EFFECTS, ONLY_OF, effectState, findChoice } from '../../app/actions/effects.js';
import { isOnly } from '../../acl/rules/only.js';
import { lockedEffects } from '../../app/state/persona.js';
import { icon } from '../parts/icons.js';
import { askChoice } from './choice-form.js';

const GLYPH = {
  hide: 'eye',
  nocreate: 'plus',
  noupdate: 'pencil',
  nodelete: 'trash',
  onlyread: 'eye',
  onlyupdate: 'pencil',
  onlydelete: 'trash',
};
const infoOf = effect => [...EFFECTS, ...ONLY_EFFECTS].find(e => e.effect === effect);

// L'infobulle d'un bouton : le droit, puis ce que dit son état (bloqué par le rôle, choisi au brouillon, déjà imposé par une règle du document).
function tipOf(base, { locked, lock, chosen, level }) {
  if (locked) return `${base} : ${lock.why}`;
  if (chosen) return `${base} (cliquez pour annuler)`;
  if (level === 'on') return `${base} (déjà posé par une règle du document : touchez sa pastille pour la retirer)`;
  if (level === 'mixed') return `${base} (déjà imposé en partie)`;
  return base;
}

// Les classes d'un bouton : son état (grisé, allumé, en partie) et, quand il est allumé, d'où vient le droit (le brouillon ou une règle du document).
function classOf({ locked, chosen, level, only = false }) {
  const state = locked ? 'is-locked' : level === 'off' ? '' : `is-${level}`;
  const origin = level === 'on' && !locked ? (chosen ? 'is-draft' : 'is-existing') : '';
  return ['fb', only ? 'fo' : '', state, origin].filter(Boolean).join(' ');
}

// Pourquoi des boutons sont grisés, dit en toutes lettres au-dessus d'eux (l'info-bulle d'un bouton grisé ne se lit ni au toucher ni au clavier) : un propriétaire garde tous
// ses droits, un lecteur ne modifie jamais rien. Rien quand aucun bouton n'est grisé.
export function lockNote(store) {
  const lock = lockedEffects(store.state.persona);
  if (!lock.all && !lock.effects.length) return null;
  const say = lock.all ? `${lock.why} Choisissez un autre type d'utilisateur, en haut, pour poser une règle.` : lock.why;
  return h('div', { class: 'fcap fwhy', role: 'note', dataset: { why: lock.all ? 'owner' : 'role' } }, say);
}

const targetKey = spec => spec.colId ?? spec.rowId ?? (spec.condition ? 'cond' : 'table');

// `spec` : { effect, scope, tableId, colId?, rowId?, condition?, conditionText? } ; `opts.fixed` : l'état sans le demander à la simulation
// (pour une condition de lignes, dont l'état est « au brouillon ou non »).
function effectButton(store, sim, spec, opts = {}) {
  const chosen = findChoice(store.state.draft, spec, store.audience());
  const lock = lockedEffects(store.state.persona);
  const locked = lock.all || lock.effects.includes(spec.effect);
  const level = chosen ? 'on' : opts.fixed || effectState(sim, spec);
  const info = infoOf(spec.effect);
  const tip = tipOf(info.tip[spec.scope] || info.label, { locked, lock, chosen, level });
  return h(
    'button',
    {
      type: 'button',
      class: classOf({ locked, chosen, level, only: isOnly(spec.effect) }),
      title: tip,
      'aria-label': `${info.short} : ${tip}`,
      'aria-pressed': String(locked && !lock.all ? true : level === 'on'),
      disabled: locked,
      dataset: { effect: spec.effect, scope: spec.scope, key: ['fb', spec.scope, spec.tableId, targetKey(spec), spec.effect].join('|') },
      on: {
        click: ev => {
          ev.stopPropagation();
          store.toggle(spec, opts.what || '');
        },
      },
    },
    icon(GLYPH[spec.effect], isOnly(spec.effect) ? { tick: true } : { slash: true }),
    h('span', {}, info.short),
  );
}

// Les boutons d'un niveau, dans l'ordre des droits. Quand l'interrupteur « Rien sauf ça » est allumé (store.state.onlyMode), les mêmes boutons gardent le droit ici au lieu de le retirer
// (voir js/acl/rules/only.js) : Voir, Modifier, Supprimer, à la même place. Une table se règle d'un seul bloc : pas de « Rien sauf ça ».
export function effectButtons(store, sim, scope, target, opts = {}) {
  const effects = opts.only || (store.state.onlyMode && ONLY_OF[scope]) || EFFECTS_OF[scope];
  return effects.map(effect => effectButton(store, sim, { effect, scope, ...target }, opts));
}

// L'interrupteur « Rien sauf ça » de la barre : un seul bouton, qui change le sens des autres (retirer ici / ne garder que ça). Un point dit qu'un « Rien sauf ça » est déjà posé ici quand l'interrupteur est éteint.
export function onlySwitch(store, sim, scope, target) {
  const effects = ONLY_OF[scope];
  if (!effects) return null;
  const on = Boolean(store.state.onlyMode);
  const lock = lockedEffects(store.state.persona);
  const here = effects.some(
    effect =>
      findChoice(store.state.draft, { effect, scope, ...target }, store.audience()) ||
      effectState(sim, { effect, scope, ...target }) === 'on',
  );
  const tip = `Rien sauf ça : les boutons gardent le droit ici et le retirent partout ailleurs sur la table, au lieu de le retirer ici${here && !on ? ' (un « Rien sauf ça » est déjà posé ici)' : ''}`;
  return h(
    'button',
    {
      type: 'button',
      class: ['fb', 'fswitch', on ? 'is-on' : '', here && !on ? 'has-only' : ''].filter(Boolean).join(' '),
      title: tip,
      'aria-label': `Rien sauf ça : ${on ? 'allumé' : 'éteint'}. ${tip}`,
      'aria-pressed': String(on),
      disabled: lock.all,
      dataset: { switch: 'only' },
      on: {
        click: ev => {
          ev.stopPropagation();
          store.set({ onlyMode: !on });
        },
      },
    },
    icon('check', { size: 14 }),
    h('span', {}, 'Rien sauf ça'),
  );
}

// « Condition… » d'une colonne : ouvre la fenêtre des conditions, pour cacher la colonne ou interdire de la modifier seulement sur les lignes où une condition est vraie.
// Pas d'effet à retirer ici : la fenêtre pose le choix au brouillon, avec sa phrase. Grisé pour les propriétaires, à qui l'on ne retire rien (comme les autres boutons de la barre).
export function conditionButton(store, target) {
  const lock = lockedEffects(store.state.persona);
  const tip = `Poser une condition : cacher « ${target.colId} » ou interdire de la modifier seulement sur les lignes où une condition est vraie`;
  return h(
    'button',
    {
      type: 'button',
      class: ['fb', 'fcond', lock.all ? 'is-locked' : ''].filter(Boolean).join(' '),
      title: lock.all ? `Condition… : ${lock.why}` : tip,
      'aria-label': `Condition… : ${lock.all ? lock.why : tip}`,
      disabled: lock.all,
      dataset: { condition: 'column', key: ['fb', 'column', target.tableId, target.colId, 'condition'].join('|') },
      on: {
        click: ev => {
          ev.stopPropagation();
          store.closeFloat();
          askChoice(store, { scope: 'column', ...target });
        },
      },
    },
    icon('sliders', { size: 14 }),
    h('span', {}, 'Condition…'),
  );
}
