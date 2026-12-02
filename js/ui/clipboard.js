// Copier un texte dans le presse-papiers. Grist peut refuser l'accès au presse-papiers à un widget (il l'accepte dans les versions essayées, voir test/reel/impact-ui.test.mjs) :
// on essaie l'API, puis la copie par une zone de texte cachée ; rend vrai si l'une des deux a réussi.
import { h } from '../../kit/js/dom.js';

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
