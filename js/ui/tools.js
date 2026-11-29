// Les icônes qui posent les règles : une par droit à retirer, à chaque niveau (table, colonne, ligne). Un clic pose la règle pour le type
// d'utilisateur regardé et l'aperçu change aussitôt ; un deuxième clic l'annule. Une icône allumée dit que la personne regardée est bloquée.
import { h } from '../../kit/js/dom.js';
import { EFFECTS, EFFECTS_OF, effectState, findChoice } from '../app/effects.js';
import { icon } from './icons.js';

const GLYPH = { hide: 'eye', nocreate: 'plus', noupdate: 'pencil', nodelete: 'trash' };
const infoOf = effect => EFFECTS.find(e => e.effect === effect);

// `spec` : { effect, scope, tableId, colId?, rowId?, condition?, conditionText? } ; `opts.fixed` : l'état sans le demander à la simulation
// (pour une condition de lignes, dont l'état est « au brouillon ou non »).
export function effectButton(store, sim, spec, opts = {}) {
  const chosen = findChoice(store.state.draft, spec, store.audience());
  const level = chosen ? 'on' : (opts.fixed || effectState(sim, spec));
  const info = infoOf(spec.effect);
  const base = info.tip[spec.scope] || info.label;
  const tip = `${base}${chosen ? ' (cliquez pour annuler)' : level === 'on' ? ' (déjà imposé par une règle existante)' : level === 'mixed' ? ' (déjà imposé en partie)' : ''}`;
  const cls = ['tool', level === 'off' ? '' : `is-${level}`, level === 'on' ? (chosen ? 'is-draft' : 'is-existing') : ''].filter(Boolean).join(' ');
  return h('button', {
    type: 'button', class: cls, title: tip, 'aria-label': tip, 'aria-pressed': String(level === 'on'), dataset: { effect: spec.effect, scope: spec.scope, key: ['tool', spec.scope, spec.tableId, spec.colId ?? spec.rowId ?? (spec.condition ? 'cond' : 'table'), spec.effect].join('|') },
    on: { click: ev => { ev.stopPropagation(); store.toggle(spec, opts.what || ''); } },
  }, icon(GLYPH[spec.effect], { slash: true }));
}

// Le groupe d'icônes d'un niveau.
export function effectGroup(store, sim, scope, target, opts = {}) {
  const only = opts.only || EFFECTS_OF[scope];
  return h('span', { class: `tools tools-${scope}`, role: 'group', 'aria-label': opts.label || 'Droits' },
    only.map(effect => effectButton(store, sim, { effect, scope, ...target }, opts)));
}
