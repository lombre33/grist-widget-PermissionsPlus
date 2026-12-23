// Les actions de la personne que l'interface déclenche : valider et appliquer, enregistrer un modèle, revenir à une sauvegarde, lire le partage public…
// Chacune parle au store (l'état), au port de Grist (les écritures) et, quand il faut une confirmation, aux fenêtres du kit.
import { newChoiceId } from '../../acl/rules/draft.js';
import { shortOf } from '../../acl/words/details.js';
import { plural } from '../../acl/words/wording.js';
import { checkBeforeApply, saveItem, usableChoices, validate, verifyApplied } from './apply.js';
import { changeList, changesText } from './changes.js';
import { noteTitle } from './backups.js';
import { draftIsDirty } from './draft-actions.js';
import { keep } from '../boot/persist.js';
import { readPublicAccess } from './public-probe.js';
import { blockedBy, friendlyGristError } from '../state/role.js';

const ONLY_OWNERS = 'Seul un propriétaire peut appliquer des règles.';
// Les gestes qui lèvent un obstacle à « Valider » (apply.js, `issue`) : le libellé du bouton et ce qu'il fait au brouillon.
export const FIXES = {
  repair: { label: 'Réparer', run: store => store.repairBroken() },
  undo: { label: 'Annuler le dernier', run: store => store.undo() },
  lint: { label: 'Points à vérifier', run: store => store.set({ lintOpen: true }) },
  unlink: { label: 'Ne pas relier', run: store => store.setLink(null) },
};
const PUBLIC_UNREADABLE = 'Lecture impossible depuis ce navigateur : indiquez le partage vous-même.';
const PUBLIC_UNLISTED =
  "Ce serveur Grist n'est pas dans la liste de ceux que le widget interroge (voir le README) : indiquez le partage vous-même.";
const VERIFY_MAX_AGE = 10 * 60 * 1000; // une application dont la page a été rechargée n'est reprise que si elle date de moins de dix minutes

// Le nombre de changements d'un ancien enregistrement : un nombre, ou { new, mod, del } (ou { added, changed, removed }).
const countChanges = saved => {
  if (typeof saved === 'number') return saved;
  const counts = saved || {};
  return (counts.new || counts.added || 0) + (counts.mod || counts.changed || 0) + (counts.del || counts.removed || 0);
};

// Le message de la bulle du bas, à poser avec store.set ; `extra` : un titre, des gestes ({ label, run }).
const say = (kind, text, extra = {}) => ({ notice: { kind, text, ...extra } });

// Le message d'un « Valider » éteint : la raison en une phrase entière et, quand il existe, le geste qui la lève (le message se ferme avec le geste).
export function explainBlocked(store, why) {
  const fix = FIXES[why.fix];
  const actions = fix ? [{ label: fix.label, run: () => (store.set({ notice: null }), fix.run(store)) }] : [];
  store.set(say('warn', why.text, { title: '« Valider » est éteint', actions }));
}

// « Valider » ouvre l'impact avant validation (ce qui change pour qui) ; c'est son bouton « Appliquer » qui applique. Quand quelque chose l'empêche, le clic le dit (et propose le geste).
function openImpact(store, warn) {
  const why = blockedBy(store, store.isDirty() ? checkBeforeApply(store) : { issues: [] });
  if (why) return explainBlocked(store, why);
  if (!store.canApply()) return warn(ONLY_OWNERS);
  store.set({ impactOpen: true, impactText: null });
}

// Le message quand l'application a réussi mais que le document ne se relit pas : l'écran est périmé, donc « Valider » reste éteint (un deuxième envoi doublerait les règles) ;
// la vérification en attente est gardée, une page rechargée la reprend.
const unreadAfterApply = e => ({
  busy: true,
  ...say(
    'warn',
    `Les règles ont été envoyées à Grist, mais le widget n'a pas pu relire le document (${shortOf(friendlyGristError(String((e && e.message) || e)))}). Rechargez la page avant de continuer.`,
    { actions: [{ label: 'Recharger', run: () => window.location.reload() }] },
  ),
});

// Valider, appliquer, et reprendre une application que le rechargement de la page a interrompue.
function applyActions({ store, port, warn, windows }) {
  // Après l'application : Grist a rechargé le document, on relit ce qu'il a rangé, puis une ligne courte avec le geste « revenir en arrière ».
  async function finishApply(expected, saved, backup = true) {
    let check;
    try {
      check = await verifyApplied(port, expected);
      keep('verify', null);
      store.discard({ settle: false });
      keep('draft', null);
      await store.load();
      store.settlePersona(); // un retour à une sauvegarde sans le lien vers la table des personnes laisse un groupe regardé sans pastille
    } catch (e) {
      return store.set(unreadAfterApply(e));
    }
    const total = countChanges(saved);
    const actions = backup
      ? [{ label: 'Revenir en arrière', run: () => store.set({ panelTab: 'saves', rulesOpen: true, notice: null }) }]
      : [];
    const missing = `${check.missing.length} manquante${check.missing.length > 1 ? 's' : ''}`;
    store.set(
      check.ok
        ? say('good', `Appliqué${total ? ` (${changesText(total)})` : ''}.`, { actions })
        : say('warn', `Grist n'a pas rangé toutes les règles attendues (${missing}).`, { actions }),
    );
  }

  // Grist recharge la page après « Valider » : si l'application n'avait pas fini d'être vérifiée, on la reprend (et « Données » est remise si elle était cochée).
  // Rend vrai quand une application récente a été reprise.
  async function resumePendingApply(pending) {
    if (!pending || Date.now() - pending.at >= VERIFY_MAX_AGE) return false;
    if (pending.data) store.state.detail = 'data';
    await finishApply(pending.expected, pending.counts ?? pending.summary, pending.backup !== false);
    return true;
  }

  // Applique le brouillon, avec ou sans sauvegarde des règles actuelles.
  async function apply(backup = true) {
    if (!store.canApply()) return warn(ONLY_OWNERS);
    if (store.state.busy) return; // un clic de plus pendant l'application : rien à renvoyer
    const list = changeList(store);
    store.set({ busy: true });
    let result;
    try {
      result = await validate(store, port, {
        backup,
        label: noteTitle(store.state.saveNote),
        changes: list,
        persist: v => keep('verify', v && { ...v, counts: list.length, backup, data: store.state.detail === 'data' }),
      });
    } finally {
      store.set({ busy: false }); // même si la validation a échoué de façon imprévue : « Valider » ne reste pas éteint
    }
    // Des règles changées ailleurs depuis la lecture : seule une page rechargée repart des règles actuelles (le brouillon est gardé, voir persist.js).
    if (result.reload)
      return store.set(
        say('warn', `Rien n'a été appliqué : ${result.error}`, { actions: [{ label: 'Recharger', run: () => window.location.reload() }] }),
      );
    if (!result.ok) return warn(`Rien n'a été appliqué : ${result.error}`);
    store.set({ impactOpen: false, impactText: null, saveNote: '' });
    await finishApply(result.expected, list.length, backup);
  }

  return {
    resumePendingApply,
    apply,

    validate: () => openImpact(store, warn),

    // « Autres options… » : appliquer sans sauvegarde, après une confirmation qui dit ce qu'on perd.
    async applyOptions() {
      const ok = await windows.confirm({
        title: 'Appliquer sans sauvegarde ?',
        message: "Vous ne pourrez pas revenir en arrière d'un clic. Une sauvegarde reste recommandée.",
        okLabel: 'Appliquer sans sauvegarde',
        danger: true,
      });
      if (ok) await apply(false);
    },
  };
}

// Les modèles et les sauvegardes que le widget range dans le document.
function itemActions({ store, port, fail, windows }) {
  return {
    async saveModel() {
      const name = await windows.prompt({ title: 'Enregistrer comme modèle', label: 'Nom du modèle', okLabel: 'Enregistrer' });
      if (name === null || name === undefined) return; // « Annuler » : rien à dire
      if (!name.trim())
        return store.set(
          say(
            'warn',
            "Le modèle n'a pas de nom : rien n'a été enregistré. Recommencez en lui donnant un nom (« Enregistrer le brouillon comme modèle »).",
          ),
        );
      const content = {
        choices: store.state.draft.choices.map(({ id, ...choice }) => choice),
        people: store.people() ? { attrName: store.people().attrName } : null,
      };
      try {
        await saveItem(store, port, { type: 'modele', name: name.trim(), content });
      } catch (e) {
        return fail(e);
      }
      await store.load();
      // Un modèle ne garde que les choix : les droits donnés ou retirés sur tout le document et les copies de droits (« Droits ») dépendent de ce document, on le dit.
      const apart = store.state.draft.rules.length
        ? ' Les droits réglés sur tout le document et les droits copiés ne sont pas dans un modèle : ils restent dans ce brouillon.'
        : '';
      store.set({
        panelTab: 'saves',
        rulesOpen: true,
        ...say(apart ? 'warn' : 'good', `Modèle « ${name.trim()} » enregistré.${apart}`),
      });
    },

    applyModel(item) {
      const { keep: usable, skipped } = usableChoices(store.state, item.content.choices);
      usable.forEach(choice => store.addChoice({ ...choice, id: newChoiceId() }));
      const ignored = skipped.length ? `, ${skipped.length} ignoré(s) (table ou colonne absente)` : '';
      store.set({
        panelTab: 'rules',
        ...say(
          skipped.length ? 'warn' : 'good',
          `${plural(usable.length, 'changement ajouté', 'changements ajoutés')} au brouillon${ignored}.`,
        ),
      });
    },

    // « Simuler » : le document est montré avec les règles de la sauvegarde, rien n'est appliqué ; « Valider » (ou « Revenir à ces règles ») les applique, « Abandonner » les laisse.
    // Un brouillon en cours serait remplacé : on le demande d'abord.
    async simulateBackup(item) {
      if (draftIsDirty({ ...store.state.draft, restore: null })) {
        const ok = await windows.confirm({
          title: 'Remplacer le brouillon ?',
          message: 'Simuler cette sauvegarde remplace votre brouillon en cours.',
          okLabel: 'Remplacer',
        });
        if (!ok) return;
      }
      store.setRestore({ name: item.name, date: item.date, resources: item.content.resources, rules: item.content.rules });
      store.set({ panelTab: 'rules', rulesOpen: true });
    },

    async removeItem(item) {
      const ok = await windows.confirm({
        title: item.type === 'modele' ? 'Supprimer ce modèle ?' : 'Supprimer cette sauvegarde ?',
        message: `« ${item.name} » : suppression définitive.`,
        okLabel: 'Supprimer',
        danger: true,
      });
      if (!ok) return;
      try {
        await store.storage.remove(item.id);
      } catch (e) {
        return fail(e);
      }
      await store.load();
    },
  };
}

// Le partage public, la colonne des groupes, les écritures de données et le décompte des lignes.
function documentActions({ store, port, fail }) {
  return {
    // Le partage public du document, lu comme le voit un visiteur sans compte (js/app/actions/public-probe.js, page partage/) : ce qui est lu remplace ce qui avait été dit ;
    // si rien ne peut être lu (réseau, serveur qui refuse), on garde ce que la personne a indiqué et on le dit.
    async readSharing() {
      store.state.publicNote = 'Lecture en cours…';
      store.emit();
      const found = await readPublicAccess(await port.docBase());
      if (found.state === 'public') store.setPublicAccess(found.role, 'lu');
      else if (found.state === 'private') store.setPublicAccess('none', 'lu');
      else {
        store.state.publicNote = found.unlisted ? PUBLIC_UNLISTED : PUBLIC_UNREADABLE;
        store.emit();
      }
      return found.state;
    },

    async setGroupsColumn(colId) {
      store.state.groupsColId = colId;
      await port.setOption('groupsColId', colId);
      store.emit();
    },

    // Des changements de données (jamais de règles) : on les applique, on relit, le brouillon reste. Rend vrai si Grist les a pris ; sinon la raison est dite à l'écran
    // (avec `failed` devant : ce qui n'a pas été fait), et l'appelant ne dit rien de plus : un message de réussite ne doit jamais recouvrir un refus.
    async data(list, { link = null, failed = '' } = {}) {
      try {
        await port.apply(list);
      } catch (e) {
        fail(e, failed);
        return false;
      }
      await store.load();
      if (link) await store.setLink(link);
      store.emit();
      return true;
    },

    async countRows() {
      try {
        await store.countRows();
      } catch (e) {
        fail(e);
      }
    },
  };
}

// `windows` : les fenêtres que l'écran sait ouvrir ({ confirm, prompt }, js/ui/parts/window.js) ; ce dossier ne connaît pas l'écran, il les reçoit.
export function createActions({ store, port, windows }) {
  const warn = text => store.set(say('warn', text));
  const fail = (e, before = '') =>
    warn(`${before ? `${before} ` : ''}Grist a refusé : ${friendlyGristError(String((e && e.message) || e))}`);
  // Une erreur que personne n'avait prévue (promesse perdue) : dite en une ligne, au lieu de disparaître dans la console.
  // Le même message n'est pas redit tant qu'il est à l'écran : une erreur qui se répète ne redessine pas sans fin.
  const report = e => {
    const text = `Quelque chose n'a pas fonctionné : ${friendlyGristError(String((e && e.message) || e))}`;
    if (!(store.state.notice && store.state.notice.text === text)) warn(text);
  };
  const { resumePendingApply, ...applying } = applyActions({ store, port, warn, windows });
  const actions = {
    discard: () => store.discard(),
    ...documentActions({ store, port, fail }),
    ...applying,
    explainBlocked: why => explainBlocked(store, why),
    ...itemActions({ store, port, fail, windows }),
  };
  return { actions, fail, report, resumePendingApply, publicUnreadable: PUBLIC_UNREADABLE };
}
