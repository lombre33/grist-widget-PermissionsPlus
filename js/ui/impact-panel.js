// L'impact avant validation : ce que « Valider » change, et pour qui. Un volet à droite du faux Grist, qui remplace l'ancienne fenêtre de confirmation : les changements en phrases,
// ce qui s'ouvre (à relire avant d'appliquer), ce qui se ferme, qui n'est pas touché, un export, et le bouton qui applique (avec sauvegarde ; « Autres options… » mène au choix sans sauvegarde).
// Les lignes sont courtes : le détail (les phrases de l'entrée, les noms des personnes) est dans l'info-bulle et lu par les lecteurs d'écran.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { withTip } from './tips.js';
import { isDerived, targetText } from '../acl/impact.js';
import { changeLines, changesText } from '../app/changes.js';
import { reportRows, toMarkdown, toTsv } from '../app/impact-report.js';
import { copyText } from './clipboard.js';

const TONE_ICON = { none: ['eye', true], read: ['eye', false], edit: ['pencil', false] };

const today = () => new Date().toISOString().slice(0, 10);

function chip(side) {
  const [glyph, slash] = TONE_ICON[side.tone] || TONE_ICON.read;
  return h(
    'span',
    { class: 'imp-side' },
    h('span', { class: `imp-chip tone-${side.tone}` }, icon(glyph, { size: 12, slash }), side.label),
    side.sub ? h('small', {}, side.sub) : null,
  );
}

function entryRow(e) {
  const who = e.who.names.length > 1 ? `${e.who.label} : ${e.who.names.join(', ')}` : e.who.label;
  const detail = `${who} · ${targetText(e.target)} : ${e.lines.map(l => l.text).join(' ; ')}.`;
  const tag = e.kind === 'opens' ? (e.public ? 'Ouvre · public' : 'Ouvre') : 'Ferme';
  const derived = isDerived(e);
  return h(
    'li',
    {
      class: `imp-row ${e.kind}${e.public ? ' public' : ''}${derived ? ' derived' : ''}`,
      dataset: { kind: e.kind, who: e.who.names.join('|'), target: e.target.kind },
      title: detail,
    },
    h('div', { class: 'who' }, h('b', {}, e.who.label), h('span', { class: 'where' }, targetText(e.target))),
    h('div', { class: 'flow' }, chip(e.before), h('span', { class: 'arrow', 'aria-label': 'devient' }, '→'), chip(e.after)),
    derived ? null : h('span', { class: 'tag' }, tag),
    h(
      'ul',
      { class: 'lines' },
      e.lines.map(l => h('li', { class: l.kind }, l.text)),
    ),
    e.who.names.length > 1 ? h('p', { class: 'names' }, e.who.names.join(', ')) : null,
  );
}

function group(title, kind, entries) {
  return entries.length
    ? h(
        'section',
        { class: `imp-group ${kind}`, dataset: { group: kind } },
        h('h4', {}, `${title} (${entries.filter(e => !isDerived(e)).length})`),
        h('ul', { class: 'imp-list' }, entries.map(entryRow)),
      )
    : null;
}

function untouchedNote(impact) {
  const names = [...impact.types.untouched.filter(n => n !== 'Propriétaires'), ...impact.people.untouched];
  if (!names.length) return null;
  const shown = names.slice(0, 6).join(', ') + (names.length > 6 ? ` et ${names.length - 6} autre${names.length > 7 ? 's' : ''}` : '');
  return h('p', { class: 'fnote muted', id: 'pp-impact-untouched', title: names.join(', ') }, `Rien ne change pour : ${shown}.`);
}

function strip(impact, count) {
  const people = impact.people.total ? impact.people : null;
  const touched = people || impact.types;
  const tile = (value, label, cls = '') => h('div', { class: `imp-tile ${cls}`.trim() }, h('b', {}, value), h('span', {}, label));
  return h(
    'div',
    { class: 'imp-strip', role: 'group', 'aria-label': 'En chiffres' },
    tile(String(count), count > 1 ? 'changements' : 'changement'),
    tile(`${touched.touched.length} sur ${touched.total}`, people ? 'personnes touchées' : 'types touchés'),
    tile(String(impact.opens), impact.opens > 1 ? 'accès élargis' : 'accès élargi', impact.opens ? 'warn' : ''),
  );
}

// Le menu d'export : copier le rapport en texte (à coller dans un tableur) ou en Markdown (pour garder une trace). `copy` dit si la copie a réussi.
function exportMenu(store, impact, list) {
  const run = format => async () => {
    const rows = reportRows(impact);
    const text = format === 'md' ? toMarkdown(impact, { changes: list, date: today() }) : toTsv(rows);
    const ok = await copyText(text);
    store.set({
      notice: ok
        ? { kind: 'good', text: format === 'md' ? 'Rapport copié en Markdown.' : 'Rapport copié : collez-le dans un tableur.' }
        : {
            kind: 'warn',
            text: "Grist n'a pas permis de copier : le rapport est affiché plus bas, sélectionnez-le et copiez-le à la main.",
          },
      impactText: ok ? null : text,
    });
  };
  return h(
    'details',
    { class: 'imp-export', id: 'pp-impact-export' },
    h(
      'summary',
      { class: 'btn', title: 'Garder ce rapport : copier en texte pour un tableur, ou en Markdown' },
      icon('copy', { size: 14 }),
      'Exporter',
    ),
    h(
      'div',
      { class: 'menu', role: 'group', 'aria-label': 'Exporter le rapport' },
      h(
        'button',
        {
          type: 'button',
          id: 'pp-impact-copy-tsv',
          title: "Une ligne par changement d'accès, séparée par des tabulations",
          on: { click: run('tsv') },
        },
        'Copier pour un tableur',
      ),
      h(
        'button',
        { type: 'button', id: 'pp-impact-copy-md', title: 'Un compte rendu lisible, à garder avec la décision', on: { click: run('md') } },
        'Copier en Markdown',
      ),
    ),
  );
}

// `list` : les changements (changeList) ; `check` : { errors, warnings } de checkBeforeApply ; `toCheck` : le nombre de points de la relecture de sécurité à relire.
export function renderImpactPanel(store, actions, { impact, list, check, toCheck }) {
  const { state } = store;
  const dirty = store.isDirty();
  const ready = store.impactAcknowledged(impact);
  const blocked = !dirty || check.errors.length > 0 || state.busy || !store.canApply();
  const n = list.length;
  const apply = h(
    'button',
    {
      type: 'button',
      class: 'btn primary',
      id: 'pp-impact-apply',
      disabled: blocked || !ready,
      title: !ready ? "Cochez « J'ai relu » : un accès s'élargit." : null,
      on: { click: () => actions.apply(true) },
    },
    n ? `Appliquer ${changesText(n)}` : 'Appliquer',
  );
  const opens = impact.entries.filter(e => e.kind === 'opens');
  const closes = impact.entries.filter(e => e.kind === 'closes');
  return h(
    'section',
    { class: 'spanel impactp', id: 'pp-impact', 'aria-label': 'Impact avant validation' },
    h(
      'div',
      { class: 'uph' },
      h(
        'h3',
        { title: "Ce que les règles du brouillon changent par rapport à celles du document, pour chaque type d'utilisateur" },
        'Avant de valider : ce qui change pour qui',
      ),
      exportMenu(store, impact, list),
    ),
    h(
      'p',
      {
        class: 'imp-sub',
        ...withTip(
          {},
          "Vos règles actuelles sont sauvegardées avant d'appliquer : vous pourrez revenir en arrière. Grist rechargera ensuite le document.",
        ),
      },
      "Une sauvegarde est faite avant d'appliquer.",
    ),
    strip(impact, n),
    n
      ? h(
          'details',
          { class: 'imp-changes', id: 'pp-impact-changes' },
          h('summary', {}, `Voir les ${changesText(n)}`),
          h('pre', {}, changeLines(list, 20)),
        )
      : null,
    check.errors.length ? h('p', { class: 'fnote bad', role: 'alert' }, check.errors[0]) : null,
    impact.failed
      ? h(
          'p',
          { class: 'fnote warn', role: 'alert' },
          `L'impact n'a pas pu être calculé (${impact.failed}). Les changements restent ceux de la liste ci-dessus.`,
        )
      : null,
    !impact.entries.length && dirty && !impact.failed
      ? h('p', { class: 'fnote good', id: 'pp-impact-none' }, 'Aucun accès ne change pour personne.')
      : null,
    group("Ce qui s'ouvre", 'opens', opens),
    group('Ce qui se ferme', 'closes', closes),
    impact.rowsUnknown && !store.rowsCounted()
      ? h(
          'p',
          { class: 'fnote muted', id: 'pp-impact-rows' },
          'Un accès dépend des lignes. ',
          h(
            'button',
            {
              type: 'button',
              class: 'lk',
              id: 'pp-impact-count',
              disabled: state.loading,
              title:
                'Lit les lignes de chaque table pour dire combien de lignes chacun voit en plus ou en moins (peut ralentir sur un gros document).',
              on: { click: () => actions.countRows() },
            },
            state.loading ? 'Lecture…' : 'Compter les lignes',
          ),
        )
      : null,
    untouchedNote(impact),
    impact.people.capped
      ? h(
          'p',
          { class: 'fnote muted' },
          `Les ${impact.people.total - impact.people.untouched.length - impact.people.touched.length} dernières personnes de la table ne sont pas comparées une à une.`,
        )
      : null,
    state.impactText
      ? h('textarea', { class: 'imp-fallback', readonly: true, rows: 5, 'aria-label': 'Le rapport, à copier à la main' }, state.impactText)
      : null,
    toCheck
      ? h(
          'p',
          { class: 'fnote warn' },
          `${toCheck} point${toCheck > 1 ? 's' : ''} à vérifier. `,
          h(
            'button',
            { type: 'button', class: 'lk', id: 'pp-impact-lint', on: { click: () => store.set({ lintOpen: true }) } },
            'Voir la relecture',
          ),
        )
      : null,
    h(
      'div',
      { class: 'imp-foot' },
      impact.opens
        ? h(
            'label',
            { class: 'imp-ack' },
            h('input', {
              type: 'checkbox',
              id: 'pp-impact-ack',
              checked: ready,
              on: { change: e => store.acknowledgeImpact(impact, e.target.checked) },
            }),
            h('span', {}, impact.opens > 1 ? `J'ai relu les ${impact.opens} accès élargis` : "J'ai relu l'accès élargi"),
          )
        : null,
      h('span', { class: 'sp' }),
      h(
        'button',
        { type: 'button', class: 'btn', id: 'pp-impact-back', on: { click: () => store.set({ impactOpen: false, rulesOpen: true }) } },
        'Revenir aux règles',
      ),
      h(
        'button',
        { type: 'button', class: 'lk', id: 'pp-impact-options', disabled: blocked || !ready, on: { click: () => actions.applyOptions() } },
        'Autres options…',
      ),
      apply,
    ),
  );
}
