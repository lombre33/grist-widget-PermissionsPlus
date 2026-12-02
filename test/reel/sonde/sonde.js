// La sonde : elle demande l'accès que la page lui accorde, note les lignes que Grist lui remet, puis tente de lire une autre table.
// Avec `?write=1` elle tente aussi d'ajouter une ligne (l'accès complet est alors nécessaire) et note la réponse de Grist ; si la page lui accorde moins que « lit cette table », elle le dit.
// Avec `?many=A,B,C` elle fait ce que font beaucoup de widgets au démarrage : lire toutes ces tables d'un coup (une seule vague de lectures, sans attendre) et noter, pour chacune, les lignes reçues.
const out = document.getElementById('out');
const params = new URLSearchParams(location.search);
const WRITE = params.get('write') === '1';
const MANY = (params.get('many') || '').split(',').filter(Boolean);
const seen = MANY.length ? { many: null } : { records: null, other: null, write: WRITE ? null : undefined };
// Un affichage lisible (du texte seulement) pour qui regarde la sonde ; le test lit `#out`.
function paint() {
  const view = document.getElementById('view');
  view.replaceChildren();
  const line = (text, cls) => {
    const li = document.createElement('li');
    li.textContent = text;
    if (cls) li.className = cls;
    return li;
  };
  const ul = document.createElement('ul');
  if (seen.many)
    for (const [name, read] of Object.entries(seen.many))
      ul.append(
        line(
          read.ok ? `${name} : lignes ${read.ids.length ? read.ids.join(', ') : 'aucune'}` : `${name} refusée : ${read.error}`,
          read.ok ? 'ok' : 'no',
        ),
      );
  if (seen.records) {
    ul.append(
      line(`Lignes reçues : ${seen.records.ids.length ? seen.records.ids.join(', ') : 'aucune'}`),
      line(`Colonnes reçues : ${seen.records.fields.length ? seen.records.fields.join(', ') : 'aucune'}`),
    );
  }
  if (seen.other)
    ul.append(
      line(
        seen.other.ok ? `Autre table lue : ${seen.other.rows} ligne(s)` : `Autre table refusée : ${seen.other.error}`,
        seen.other.ok ? 'ok' : 'no',
      ),
    );
  if (seen.write)
    ul.append(line(seen.write.ok ? 'Écriture acceptée' : `Écriture refusée : ${seen.write.error}`, seen.write.ok ? 'ok' : 'no'));
  view.append(ul);
}
const finish = () => {
  paint();
  if (MANY.length ? seen.many : seen.records && seen.other && (!WRITE || seen.write)) {
    out.textContent = JSON.stringify(seen);
    out.dataset.done = '1';
  }
};
// Le niveau demandé est écrit en clair : « lit cette table ». Ce que la page lui accorde (aucun, cette table, accès complet) change dans le document, pas ici.
grist.ready({ requiredAccess: 'read table' });
grist.onRecords(records => {
  seen.records = { ids: records.map(r => r.id), fields: [...new Set(records.flatMap(r => Object.keys(r).filter(k => k !== 'id')))] };
  finish();
});
if (MANY.length) {
  Promise.allSettled(MANY.map(name => grist.docApi.fetchTable(name))).then(results => {
    seen.many = Object.fromEntries(
      MANY.map((name, i) => [
        name,
        results[i].status === 'fulfilled'
          ? { ok: true, ids: results[i].value.id || [] }
          : { ok: false, error: String((results[i].reason && results[i].reason.message) || results[i].reason).slice(0, 120) },
      ]),
    );
    finish();
  });
}
const OTHER = params.get('other') || 'Autre';
if (!MANY.length)
  setTimeout(async () => {
    try {
      const table = await grist.docApi.fetchTable(OTHER);
      seen.other = { ok: true, rows: (table.id || []).length };
    } catch (e) {
      seen.other = { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
    if (WRITE) {
      try {
        await grist.docApi.applyUserActions([['AddRecord', 'Projets', null, { Nom: 'ajout-sonde' }]]);
        seen.write = { ok: true };
      } catch (e) {
        seen.write = { ok: false, error: String((e && e.message) || e).slice(0, 160) };
      }
    }
    finish();
  }, 1500);
