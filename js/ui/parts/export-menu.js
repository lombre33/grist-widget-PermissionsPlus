// Le menu « Exporter » des volets « Avant de valider » et « Qui voit quoi » : copier le tableau en texte (à coller dans un tableur) ou en Markdown (pour garder une trace).
import { h } from '../../../kit/js/dom.js';
import { icon } from './icons.js';

export const today = () => new Date().toISOString().slice(0, 10);

// `id` : le préfixe des identifiants (« pp-impact » donne pp-impact-export, pp-impact-copy-tsv…). `words` : { summary, group, titles: { tsv, md }, copied: { tsv, md }, refused }.
// `textOf(format)` : le texte à copier, pour 'tsv' ou 'md'. `fallback` : quand Grist refuse la copie, le texte s'affiche dans le volet pour qu'on le copie à la main.
export function exportMenu(store, { id, words, textOf, fallback = false }) {
  const run = format => async () => {
    const text = textOf(format);
    const ok = await copyText(text);
    store.set({
      notice: ok ? { kind: 'good', text: words.copied[format] } : { kind: 'warn', text: words.refused },
      ...(fallback ? { impactText: ok ? null : text } : {}),
    });
  };
  const copy = (format, label) =>
    h('button', { type: 'button', id: `${id}-copy-${format}`, title: words.titles[format], on: { click: run(format) } }, label);
  return h(
    'details',
    { class: 'imp-export', id: `${id}-export` },
    h('summary', { class: 'btn', title: words.summary }, icon('copy', { size: 14 }), 'Exporter'),
    h(
      'div',
      { class: 'menu', role: 'group', 'aria-label': words.group },
      copy('tsv', 'Copier pour un tableur'),
      copy('md', 'Copier en Markdown'),
    ),
  );
}

// Copier un texte dans le presse-papiers. Grist peut refuser l'accès au presse-papiers à un widget (il l'accepte dans les versions essayées, voir test/reel/impact-ui.test.mjs) :
// on essaie l'API, puis la copie par une zone de texte cachée ; rend vrai si l'une des deux a réussi.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const area = h('textarea', { 'aria-hidden': 'true', tabindex: -1, class: 'sr' }, text);
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
