// Les boutons de la barre flottante : un par droit à retirer (cacher, pas d'ajout, pas de modification, pas de suppression), à chaque niveau
// (table, colonne, ligne, case). Un clic pose la règle pour le type d'utilisateur regardé et le faux Grist change aussitôt ; un deuxième
// clic l'annule. Un bouton allumé dit que ce type est déjà bloqué ; grisé, que son rôle l'empêche de toute façon.
import { h } from '../../kit/js/dom.js';
import { EFFECTS, EFFECTS_OF, effectState, findChoice } from '../app/effects.js';
import { lockedEffects } from '../app/persona.js';
import { icon } from './icons.js';

const GLYPH = { hide: 'eye', nocreate: 'plus', noupdate: 'pencil', nodelete: 'trash' };
const infoOf = effect => EFFECTS.find(e => e.effect === effect);

// `spec` : { effect, scope, tableId, colId?, rowId?, condition?, conditionText? } ; `opts.fixed` : l'état sans le demander à la simulation
// (pour une condition de lignes, dont l'état est « au brouillon ou non »).
export function effectButton(store, sim, spec, opts = {}) {
  const chosen = findChoice(store.state.draft, spec, store.audience());
  const lock = lockedEffects(store.state.persona);
  const locked = lock.all || lock.effects.includes(spec.effect);
  const level = chosen ? 'on' : (opts.fixed || effectState(sim, spec));
  const info = infoOf(spec.effect);
  const base = info.tip[spec.scope] || info.label;
  const tip = locked ? `${base} : ${lock.why}`
    : `${base}${chosen ? ' (cliquez pour annuler)' : level === 'on' ? ' (déjà imposé par une règle du document : touchez sa pastille pour la retirer)' : level === 'mixed' ? ' (déjà imposé en partie)' : ''}`;
  const cls = ['fb', locked ? 'is-locked' : level === 'off' ? '' : `is-${level}`, level === 'on' && !locked ? (chosen ? 'is-draft' : 'is-existing') : ''].filter(Boolean).join(' ');
  return h('button', {
    type: 'button', class: cls, title: tip, 'aria-label': `${info.short} : ${tip}`, 'aria-pressed': String(locked && !lock.all ? true : level === 'on'), disabled: locked,
    dataset: { effect: spec.effect, scope: spec.scope, key: ['fb', spec.scope, spec.tableId, spec.colId ?? spec.rowId ?? (spec.condition ? 'cond' : 'table'), spec.effect].join('|') },
    on: { click: ev => { ev.stopPropagation(); store.toggle(spec, opts.what || ''); } },
  }, icon(GLYPH[spec.effect], { slash: true }), h('span', {}, info.short));
}

// Les boutons d'un niveau, dans l'ordre des droits.
export function effectButtons(store, sim, scope, target, opts = {}) {
  return (opts.only || EFFECTS_OF[scope]).map(effect => effectButton(store, sim, { effect, scope, ...target }, opts));
}
