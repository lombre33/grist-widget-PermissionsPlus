// Le rapport d'impact, à garder ou à coller ailleurs : un tableau (une ligne par entrée de l'impact) en texte à tabulations (pour un tableur) ou en Markdown (pour une trace de la décision).
// Aucun DOM. Les noms viennent du document (tables, groupes, adresses) : une cellule qui commencerait comme une formule de tableur (= + - @) est neutralisée, et le Markdown n'y laisse ni
// barre verticale ni balise.
import { targetText } from '../../acl/simulate/impact.js';
import { changesText } from './changes.js';

const HEADER = ['Qui', 'Où', 'Avant', 'Après', 'Effet', 'Détail', 'Règle en cause'];
const sideText = side => (side.sub ? `${side.label} (${side.sub})` : side.label);
const oneLine = text => String(text).replace(/\s+/g, ' ').trim();
// Un tableur lit « =… », « +… », « -… » et « @… » comme une formule : une apostrophe devant la neutralise.
const safe = text => {
  const t = oneLine(text);
  return /^[=+\-@]/.test(t) ? `'${t}` : t;
};

// Les phrases d'une entrée ; quand elle ouvre et ferme à la fois, chaque phrase dit lequel.
const detailOf = e => {
  const both = new Set(e.lines.map(l => l.kind)).size > 1;
  return e.lines.map(l => (both ? `${l.text} (${l.kind === 'opens' ? 'élargit' : 'réduit'})` : l.text)).join(' ; ');
};

// Les règles du brouillon qui expliquent l'entrée (« retirée : … ; ajoutée : … »).
const causesOf = e => (e.causes || []).map(c => `${c.kind === 'removed' ? 'retirée' : 'ajoutée'} : ${c.text}`).join(' ; ');

// Les lignes du rapport : [[Qui, Où, Avant, Après, Effet, Détail], …], en-tête compris.
export function reportRows(result) {
  const rows = result.entries.map(e => [
    e.who.names.length > 1 ? e.who.names.join(', ') : e.who.label,
    targetText(e.target),
    sideText(e.before),
    sideText(e.after),
    e.kind === 'opens' ? 'élargi' : 'réduit',
    detailOf(e),
    causesOf(e),
  ]);
  return [HEADER, ...rows];
}

export const toTsv = rows => rows.map(row => row.map(safe).join('\t')).join('\n');

const mdCell = text => oneLine(text).replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const mdTable = rows => [rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map(r => `| ${r.map(mdCell).join(' | ')} |`).join('\n');

function untouchedLine(result) {
  const names = [...result.types.untouched.filter(n => n !== 'Propriétaires'), ...result.people.untouched];
  return names.length ? `Rien ne change pour : ${names.map(mdCell).join(', ')}.` : '';
}

// `changes` : les phrases de changeList ; `date` : « 2026-11-30 » (le jour du rapport, donné par l'appelant : ce module ne lit pas l'horloge).
export function toMarkdown(result, { changes = [], date = '' } = {}) {
  const rows = reportRows(result).slice(1);
  const section = (title, kind) => {
    const part = rows.filter((_, i) => result.entries[i].kind === kind);
    return part.length
      ? [
          `## ${title} (${part.length})`,
          '',
          mdTable([HEADER.filter(h => h !== 'Effet'), ...part.map(r => r.filter((_, i) => i !== 4))]),
          '',
        ]
      : [];
  };
  return (
    [
      `# Impact des règles d'accès${date ? ` du ${date}` : ''}`,
      '',
      `## ${changesText(changes.length)}`,
      '',
      ...changes.map(c => `- ${mdCell(c.text)}`),
      '',
      ...(result.entries.length
        ? [...section('Accès élargis', 'opens'), ...section('Accès réduits', 'closes')]
        : ['Aucun accès ne change pour personne.', '']),
      untouchedLine(result),
    ]
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}

// ---- La grille « qui voit quoi » ----
const cellText = cell => (cell.sub ? `${cell.label} (${cell.sub})` : cell.label);
const pageText = cell => (cell.visible ? 'Visible' : `Cachée (car « ${cell.because} » est fermée)`);

// Les lignes de la grille : un en-tête (Quoi, puis chaque type d'utilisateur ou personne), une ligne par table, par page, puis la structure.
export function matrixRows(matrix) {
  return [
    ['Quoi', ...matrix.subjects.map(s => s.label)],
    ...matrix.tables.map(t => [`Table « ${t.tableId} »`, ...t.cells.map(cellText)]),
    ...matrix.pages.map(p => [`Page « ${p.name} »`, ...p.cells.map(pageText)]),
    ['Structure du document', ...matrix.structure.map(c => c.label)],
  ];
}

export function matrixMarkdown(matrix, { date = '' } = {}) {
  return [`# Qui voit quoi${date ? ` au ${date}` : ''}`, '', mdTable(matrixRows(matrix)), ''].join('\n');
}
