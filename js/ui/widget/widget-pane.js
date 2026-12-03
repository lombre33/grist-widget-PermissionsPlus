// La place d'un widget personnalisé dans la page, comme Grist la dessine : un cadre bordé qui porte le widget (le cadre isolé de widget-host.js se pose sur lui) ; quand le
// widget ne peut rien recevoir, Grist le cache et dit pourquoi à sa place, avec ses mots (CustomView.js) : colonnes obligatoires pas associées, ou cachées faute d'accès.
// Tant qu'on ne l'a pas lancé, la place reste calme avec le seul geste utile : « Exécuter ce widget ».
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';

// Les deux messages de Grist quand le widget n'a pas toutes ses colonnes obligatoires (traduits comme Grist les traduit).
const MESSAGES = {
  hidden: [
    "Certaines colonnes obligatoires sont cachées faute d'accès",
    'Pour utiliser ce widget, toutes les colonnes utilisées doivent être visibles. Veuillez contacter le propriétaire du document ou modifier les accès.',
  ],
  unmapped: [
    'Certaines colonnes obligatoires ne sont pas utilisées',
    'Pour utiliser cette vue, utilisez toutes les colonnes obligatoires à partir du panneau du créateur sur la droite.',
  ],
};

// Un widget sans adresse : Grist montre la page d'accueil du widget personnalisé (custom-widget.html), écrite en anglais dans Grist quelle que soit la langue ; le faux Grist la
// recopie mot pour mot.
const notConfigured = () =>
  h(
    'div',
    { class: 'wfpane is-blank' },
    h('p', { class: 'wf-title' }, h('b', {}, 'Custom widget'), h('span', {}, ' (not configured)')),
    h(
      'p',
      {},
      'The Custom widget allows a user to insert almost anything in their document. Creating a custom widget currently requires knowledge of web development, and access to a public web server (for example, GitHub Pages).',
    ),
    h('p', {}, 'To configure this widget, open the right panel by clicking ', h('i', {}, 'Widget options'), ' in the section menu.'),
    h(
      'p',
      {},
      'Learn more about Custom Widgets at: ',
      h(
        'a',
        { href: 'https://support.getgrist.com/widget-custom', target: '_blank', rel: 'noopener noreferrer' },
        'https://support.getgrist.com/widget-custom',
      ),
    ),
  );

// « Exécuter ce widget » (la seule action qui charge du code lu dans le document : un geste, jamais automatique).
function runButton(store, key, url) {
  return h(
    'button',
    {
      type: 'button',
      class: 'btn primary',
      id: 'pp-widget-run',
      disabled: !url,
      title: url
        ? `Charge ${url} dans un cadre isolé, avec les données que cette personne lit`
        : 'Seules les adresses en https sont exécutées',
      on: { click: () => store.runWidget(key) },
    },
    'Exécuter ce widget',
  );
}

export const stopButton = (store, key) =>
  h('button', { type: 'button', class: 'btn', id: 'pp-widget-stop', on: { click: () => store.stopWidget(key) } }, 'Arrêter');

// Le message de Grist : une illustration calme, un titre, une phrase.
export const widgetMessage = kind =>
  h(
    'div',
    { class: 'wfmsg', dataset: { why: kind } },
    icon('custom', { size: 40 }),
    h('h2', {}, MESSAGES[kind][0]),
    h('p', {}, MESSAGES[kind][1]),
  );

// Ce que le widget lancé a tenté d'écrire (jugé par les règles, jamais écrit dans le document).
export function writesList(run) {
  if (!run || !run.running || !run.writes || !run.writes.length) return null;
  return h(
    'div',
    { class: 'wfw' },
    h('p', { class: 'wfc' }, h('b', {}, 'Écritures tentées'), ' (jugées, jamais écrites)'),
    h(
      'ul',
      {},
      run.writes.map(w => h('li', { class: w.ok ? 'ok' : 'no' }, w.text)),
    ),
  );
}

// La place : le cadre du widget lancé (sa place reste dans la page, cachée si Grist dirait « colonnes cachées »), ou la place calme avant le lancement.
export function widgetPane(store, { key, def, run, url, host }) {
  const running = Boolean(run && run.running);
  if (!def.url) return notConfigured();
  if (!running)
    return h(
      'div',
      { class: 'wfpane is-idle' },
      h('span', { class: 'muted' }, host),
      runButton(store, key, url),
      url ? null : h('span', { class: 'muted' }, "Il n'a pas d'adresse en https : non exécutable ici."),
    );
  const why = run.missing && run.missing.length ? (run.hiddenMapped ? 'hidden' : 'unmapped') : null;
  const slot = h('div', {
    class: 'wfslot',
    hidden: Boolean(why),
    dataset: { wkey: key },
    role: 'region',
    'aria-label': `Widget personnalisé : ${host}`,
  });
  return h('div', { class: 'wfpane' }, slot, why ? widgetMessage(why) : null);
}
