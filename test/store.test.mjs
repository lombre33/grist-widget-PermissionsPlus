// Les morceaux de l'état du widget (js/app/) : l'historique du brouillon, les lignes à la demande, les gestes de l'interface, la personne que les règles voient.
// Le parcours entier dans un vrai Grist est dans test/reel/store.test.mjs ; le store lui-même, avec un faux port, dans test/regles-vue.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../js/app/state/store.js';
import { createRowLoader } from '../js/app/state/store-load.js';
import { createUiActions } from '../js/app/actions/ui-actions.js';
import { userForPersona } from '../js/app/state/people-view.js';
import { emptyDraft } from '../js/acl/rules/draft.js';
import { DEFAULT_PERSONA } from '../js/app/state/persona.js';

test('historique du brouillon : annuler, rétablir, un nouveau changement efface le rétablissement, soixante pas au plus', () => {
  const state = { draft: emptyDraft() };
  let emitted = 0;
  const history = createHistory(state, () => emitted++);
  assert.deepEqual([history.canUndo(), history.canRedo(), history.undo(), history.redo()], [false, false, false, false]);
  const change = value => {
    history.record();
    state.draft = { ...state.draft, removed: [value] };
  };
  change(1);
  change(2);
  assert.equal(history.undo(), true);
  assert.deepEqual(state.draft.removed, [1]);
  assert.equal(history.canRedo(), true);
  assert.equal(history.redo(), true);
  assert.deepEqual(state.draft.removed, [2]);
  history.undo();
  change(3);
  assert.equal(history.canRedo(), false, 'un nouveau changement efface ce qui pouvait être rétabli');
  assert.equal(emitted, 3, 'chaque annulation ou rétablissement redessine');
  for (let i = 0; i < 100; i++) change(i);
  let steps = 0;
  while (history.undo()) steps++;
  assert.equal(steps, 60, 'au plus soixante pas en arrière');
  assert.deepEqual(state.draft.choices, [], 'un brouillon restauré a toutes ses listes');
});

test('lignes à la demande : une lecture par table, deux mille lignes au plus, et une demande faite pendant une autre lecture reçoit quand même ses lignes', async () => {
  const state = {
    rows: new Map(),
    rowTotals: new Map(),
    schema: {
      tables: new Map([
        ['A', {}],
        ['B', {}],
        ['C', {}],
        ['D', {}],
      ]),
    },
    loading: false,
  };
  const reads = [];
  let emitted = 0;
  const port = {
    fetchRows: async id => {
      reads.push(id);
      await new Promise(r => setTimeout(r, 5));
      return Array.from({ length: id === 'A' ? 2500 : 3 }, (_, i) => ({ id: i + 1 }));
    },
  };
  const loader = createRowLoader(state, port, () => emitted++);
  assert.deepEqual(loader.rowsOf('A'), [], "rien n'est lu tant qu'on ne le demande pas");
  assert.equal((await loader.loadRows('A')).length, 2000, 'deux mille lignes au plus');
  assert.equal(state.rowTotals.get('A'), 2500, 'le vrai nombre de lignes est gardé pour le dire');
  await loader.loadRows('A');
  assert.deepEqual(reads, ['A'], "une table déjà lue n'est pas relue");
  const first = loader.wantRows(['A', 'B', 'Inconnue']);
  // Une demande faite pendant la lecture de B ne repart pas « sans rien » : elle attend B, qui n\'est lue qu\'une fois.
  assert.equal(await loader.wantRows(['B']), true, 'la table demandée pendant sa lecture est attendue, pas ignorée');
  assert.equal(loader.rowsOf('B').length, 3, 'et ses lignes sont là quand la demande rend la main');
  assert.equal(state.rowTotals.has('B'), false, "une table lue en entier n'a pas de total à dire");
  assert.equal(await first, true);
  assert.deepEqual([state.loading, loader.rowsOf('B').length, emitted >= 2], [false, 3, true]);
  assert.equal(await loader.wantRows(['A', 'B']), false, 'tout est déjà là');
  assert.deepEqual(reads, ['A', 'B'], "chaque table n'a été lue qu'une fois");
  // Un widget lancé dans l\'aperçu demande toutes ses tables d\'un coup : chacune arrive avec ses lignes, lue une seule fois.
  const burst = await Promise.all(['C', 'D', 'C', 'D'].map(async t => [await loader.wantRows([t]), loader.rowsOf(t).length]));
  assert.deepEqual(
    burst,
    [
      [true, 3],
      [true, 3],
      [true, 3],
      [true, 3],
    ],
    'chaque demande rend la main avec les lignes de sa table',
  );
  assert.deepEqual(reads, ['A', 'B', 'C', 'D']);
  assert.equal(state.loading, false, "plus rien à attendre : l'interface n'est plus en « Lecture… »");
  await loader.loadAllRows();
  assert.deepEqual(reads, ['A', 'B', 'C', 'D'], 'tout lire ne relit rien');
});

test("lignes à la demande : une lecture qui échoue le dit à qui l'attendait, ne laisse pas l'interface en « Lecture… », et pourra être refaite", async () => {
  const state = {
    rows: new Map(),
    rowTotals: new Map(),
    schema: {
      tables: new Map([
        ['A', {}],
        ['B', {}],
      ]),
    },
    loading: false,
  };
  let broken = true;
  const reads = [];
  const port = {
    fetchRows: async id => {
      reads.push(id);
      await new Promise(r => setTimeout(r, 5));
      if (id === 'A' && broken) throw new Error('refusée');
      return [{ id: 1 }];
    },
  };
  const loader = createRowLoader(state, port, () => {});
  const both = await Promise.allSettled([loader.wantRows(['A']), loader.wantRows(['A', 'B'])]);
  assert.deepEqual(
    both.map(r => r.status),
    ['rejected', 'rejected'],
    'les deux qui attendaient A le savent',
  );
  assert.equal(state.loading, false);
  assert.equal(state.rows.has('A'), false, "rien n'est gardé pour une table non lue");
  broken = false;
  assert.equal(await loader.wantRows(['A']), true, 'la table sera relue à la prochaine demande');
  assert.equal(loader.rowsOf('A').length, 1);
});

test("gestes de l'interface : la barre épinglée, la cellule, le partage dit, les widgets exécutés", () => {
  const state = {
    pin: null,
    cell: null,
    selected: { kind: 'raw' },
    collapsed: new Set(),
    widgetRuns: new Map(),
    persona: { kind: 'anon', role: 'viewers' },
    publicAccess: 'viewers',
    publicSource: null,
    publicNote: 'x',
    detail: 'columns',
  };
  let emitted = 0;
  const ui = createUiActions(state, () => emitted++);
  ui.togglePin('a');
  assert.equal(state.pin, 'a');
  ui.togglePin('a');
  assert.equal(state.pin, null, 'un deuxième geste ferme la barre');
  const cell = { tableId: 'T', colId: 'C', rowId: 1 };
  ui.selectCell(cell);
  assert.deepEqual(state.cell, cell);
  ui.selectCell({ ...cell });
  assert.equal(state.cell, null, 'la même cellule une seconde fois : on la lâche');
  ui.togglePin('b');
  ui.closeFloat();
  assert.deepEqual([state.pin, state.cell], [null, null]);
  const before = emitted;
  ui.closeFloat();
  assert.equal(emitted, before, 'rien à fermer : on ne redessine pas');
  ui.toggleFold(7);
  assert.equal(state.collapsed.has(7), true);
  ui.toggleFold(7);
  assert.equal(state.collapsed.has(7), false);
  ui.setPublicAccess('editors', 'lu');
  assert.deepEqual(
    [state.publicAccess, state.publicSource, state.publicNote, state.persona],
    ['editors', 'lu', '', { kind: 'anon', role: 'editors' }],
  );
  ui.setPublicAccess('autre chose');
  assert.deepEqual(
    [state.publicAccess, state.publicSource, state.persona],
    ['none', 'dit', { ...DEFAULT_PERSONA }],
    'plus de visiteurs sans compte : on regarde comme par défaut',
  );
  ui.runWidget('w');
  assert.deepEqual(state.widgetRuns.get('w'), { running: true, status: 'starting', writes: [] });
  const changes = emitted;
  ui.noteWidget('w', { status: 'starting' });
  assert.equal(emitted, changes, 'rien de changé : on ne redessine pas');
  ui.noteWidget('w', { status: 'ready', writes: [{ ok: true }] });
  ui.noteWidget('absent', { status: 'x' });
  assert.deepEqual(
    [state.widgetRuns.get('w').status, state.widgetRuns.get('w').writes.length, state.widgetRuns.has('absent')],
    ['ready', 1, false],
  );
  const beforeReset = emitted;
  ui.resetWidget('w');
  assert.deepEqual(
    [state.widgetRuns.get('w').running, state.widgetRuns.get('w').status, state.widgetRuns.get('w').writes],
    [true, 'starting', []],
    'le widget repart de zéro : ses écritures jugées pour la personne précédente sont oubliées',
  );
  assert.equal(emitted, beforeReset, "sans redessiner : l'hôte recrée le cadre aussitôt");
  ui.resetWidget('absent');
  assert.equal(state.widgetRuns.has('absent'), false);
  ui.stopWidget('w');
  assert.deepEqual([state.widgetRuns.get('w').running, state.widgetRuns.get('w').status], [false, 'stopped']);
});

test('la personne que les règles voient : rôle, visiteur, personne de la table, adresse, groupe, inconnu', () => {
  const link = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
  const people = {
    tableId: 'Personnes',
    lookupColId: 'Email',
    rows: [{ id: 1, values: { id: 1, Email: 'a@x.fr', Nom: 'Alice', Groupes: ['L', 'RH'] } }],
    groups: [{ value: 'RH', label: 'RH' }],
    groupsColId: 'Groupes',
    groupsType: 'ChoiceList',
    column: { colId: 'Groupes', type: 'ChoiceList' },
  };
  const user = persona => userForPersona(persona, link, people);
  assert.equal(user({ kind: 'owner' }).Access, 'owners');
  assert.deepEqual(
    [user({ kind: 'anon', role: 'viewers' }).Access, user({ kind: 'anon', role: 'viewers' }).IsLoggedIn],
    ['viewers', false],
  );
  assert.deepEqual(
    [user({ kind: 'role', value: 'viewers' }).Access, user({ kind: 'role', value: 'editors' }).Access],
    ['viewers', 'editors'],
  );
  const alice = user({ kind: 'person', personId: 1, role: 'editors' });
  assert.deepEqual([alice.Email, alice.Name, alice.Access], ['a@x.fr', 'Alice', 'editors']);
  assert.equal(user({ kind: 'person', personId: 99, role: 'editors' }).Email, null, "une personne qui n'existe plus : sans adresse");
  assert.equal(user({ kind: 'email', email: 'z@x.fr', role: 'viewers' }).Email, 'z@x.fr');
  assert.equal(
    user({ kind: 'outsider', role: 'editors' }).Email,
    'inconnu@exemple.invalid',
    'connectée mais absente de la table des personnes',
  );
  assert.equal(user({ kind: "n'importe quoi" }).Email, 'inconnu@exemple.invalid');
  assert.equal(userForPersona({ kind: 'outsider' }, null, null).Access, 'editors', 'sans table de personnes non plus, rien ne casse');
});

test('panneaux de droite : un seul à la fois, le dernier ouvert ; fermer ne touche pas aux autres', async () => {
  const { onePanelAtATime } = await import('../js/app/state/store.js');
  assert.deepEqual(onePanelAtATime({ usersOpen: true }), {
    usersOpen: true,
    structureOpen: false,
    rightsOpen: false,
    lintOpen: false,
    impactOpen: false,
    matrixOpen: false,
    rulesOpen: false,
  });
  assert.deepEqual(onePanelAtATime({ rulesOpen: true, panelTab: 'saves' }), {
    usersOpen: false,
    structureOpen: false,
    rightsOpen: false,
    lintOpen: false,
    impactOpen: false,
    matrixOpen: false,
    rulesOpen: true,
    panelTab: 'saves',
  });
  assert.deepEqual(
    onePanelAtATime({ structureOpen: true, rulesOpen: true }),
    { usersOpen: false, structureOpen: false, rightsOpen: false, lintOpen: false, impactOpen: false, matrixOpen: false, rulesOpen: true },
    "deux ouverts d'un coup : un seul reste",
  );
  assert.deepEqual(onePanelAtATime({ rulesOpen: false }), { rulesOpen: false }, "fermer : rien d'autre ne bouge");
  assert.deepEqual(onePanelAtATime({ persona: 1 }), { persona: 1 });
  assert.deepEqual(
    onePanelAtATime({ matrixOpen: true }),
    { usersOpen: false, structureOpen: false, rightsOpen: false, lintOpen: false, impactOpen: false, matrixOpen: true, rulesOpen: false },
    '« Qui voit quoi » aussi',
  );
  assert.deepEqual(
    onePanelAtATime({ impactOpen: true }),
    { usersOpen: false, structureOpen: false, rightsOpen: false, lintOpen: false, impactOpen: true, matrixOpen: false, rulesOpen: false },
    "l'impact avant validation est un panneau comme les autres",
  );
});

test('relecture en plein écran : choisir un point, déplier ou replier une liste de pastilles', async () => {
  const { createLint } = await import('../js/app/state/store-lint.js');
  const state = { lintPoint: null, lintMore: new Set() };
  let emitted = 0;
  const lint = createLint({ state, set: patch => Object.assign(state, patch), emit: () => emitted++ });
  lint.pickLintPoint('a');
  assert.equal(state.lintPoint, 'a', 'un clic ouvre le point');
  lint.pickLintPoint('b');
  assert.equal(state.lintPoint, 'b', 'les flèches changent de point');
  lint.pickLintPoint(null);
  assert.equal(state.lintPoint, null, 'plus aucun point : la liste (vide)');
  lint.toggleLintMore('k');
  assert.equal(state.lintMore.has('k'), true);
  lint.toggleLintMore('k');
  assert.equal(state.lintMore.has('k'), false);
  assert.equal(emitted, 2, 'chaque pastille dépliée redessine');
});
