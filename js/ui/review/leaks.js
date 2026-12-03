// Les colonnes calculées qui montrent à ce type d'utilisateur ce qui lui est fermé (voir js/acl/review/formula-leaks.js) : un repère sur l'en-tête de la colonne, dit en une phrase dans
// l'info-bulle, et une ligne sous la table qui mène à la relecture de sécurité. Rien n'est caché ni changé ici : la relecture propose de cacher les colonnes.
import { h } from '../../../kit/js/dom.js';
import { nameOf, sourcesOfItems } from '../../acl/review/formula-words.js';
import { plural } from '../../acl/words/wording.js';
import { icon } from '../parts/icons.js';

// Ce que montre une colonne, en une phrase : « Montre ce qui lui est fermé : « Salaires » (table fermée) ».
export const leakNote = leaks => `Montre ce qui est fermé à ce type d'utilisateur : ${sourcesOfItems(leaks)}`;

// Les colonnes de cette table qui montrent ce qui est fermé à la personne regardée, ou rien (une personne qui ne lit pas les règles ne regarde pas le document tel qu'il est).
export function renderLeaks(store, sim, table) {
  if (!store.lintAvailable()) return null;
  const items = [...sim.leaks.values()].flat().filter(leak => leak.tableId === table.tableId);
  if (!items.length) return null;
  const detail = items.map(item => `${nameOf(item)} : ${leakNote([item])}`).join(' ; ');
  const level = items.some(item => item.level === 'danger') ? 'danger' : 'warn';
  return h(
    'div',
    {
      class: `lkbar lv-${level}`,
      role: 'group',
      'aria-label': 'Colonnes calculées qui montrent ce qui est fermé',
      dataset: { leaks: String(items.length) },
      title: detail,
    },
    icon('alert', { size: 13 }),
    h(
      'span',
      {},
      `${plural(items.length, 'colonne calculée montre', 'colonnes calculées montrent')} ce qui est fermé à ce type d'utilisateur`,
    ),
    h(
      'button',
      { type: 'button', class: 'btn link', dataset: { act: 'open-lint' }, on: { click: () => store.set({ lintOpen: true }) } },
      'Voir la relecture',
    ),
  );
}
