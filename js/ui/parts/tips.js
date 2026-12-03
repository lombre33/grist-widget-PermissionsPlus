// Les détails glissés dans une info-bulle (`title`) ne s'affichent ni au toucher ni au clavier. Un élément marqué par `withTip` les montre à un toucher, à Entrée ou à Espace,
// dans une bulle qui se referme à Échap, au toucher suivant ou au prochain dessin de l'interface.
import { h } from '../../../kit/js/dom.js';

// Les propriétés d'un élément qui porte un détail : l'info-bulle de la souris reste, le détail s'obtient aussi au toucher et au clavier.
export const withTip = (props, text) => ({
  ...props,
  class: `${props.class || ''} tip`.trim(),
  tabindex: 0,
  role: props.role || 'note',
  title: text,
  dataset: { ...(props.dataset || {}), tip: text },
});

// Le détail d'une phrase courte, derrière un « ? » : en info-bulle à la souris, et au toucher ou au clavier (Entrée, Espace). La phrase dit l'essentiel, le « ? » le reste.
export const tipMark = text => h('span', withTip({ class: 'qm', 'aria-label': 'Détail' }, text), '?');

export function installTips(root) {
  let bubble = null;
  let owner = null;
  const hide = () => {
    if (bubble) bubble.remove();
    bubble = null;
    owner = null;
  };
  function show(el) {
    hide();
    owner = el.dataset.tip;
    bubble = h('div', { class: 'tipbubble', role: 'tooltip' }, owner);
    document.body.append(bubble);
    const r = el.getBoundingClientRect();
    bubble.style.left = `${Math.max(8, Math.min(r.left, innerWidth - bubble.offsetWidth - 8))}px`;
    bubble.style.top = `${r.bottom + 6 + bubble.offsetHeight > innerHeight ? Math.max(8, r.top - bubble.offsetHeight - 6) : r.bottom + 6}px`;
  }
  const toggle = el => {
    if (bubble && owner === el.dataset.tip) hide();
    else show(el);
  };
  root.addEventListener('click', e => {
    const el = e.target.closest ? e.target.closest('[data-tip]') : null;
    if (el && !e.target.closest('button, a')) toggle(el);
    else hide();
  });
  root.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.tip) {
      e.preventDefault();
      toggle(e.target);
    } else if (e.key === 'Escape' && bubble) {
      e.preventDefault(); // Échap ne referme que la bulle, pas le panneau où elle est
      hide();
    }
  });
  document.addEventListener('pointerdown', e => {
    if (bubble && !(e.target.closest && e.target.closest('[data-tip]'))) hide();
  });
  return { hide };
}
