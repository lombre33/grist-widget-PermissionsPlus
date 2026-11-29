// La sonde : elle demande l'accès que la page lui accorde, note les lignes que Grist lui remet, puis tente de lire une autre table.
const out = document.getElementById('out');
const seen = { records: null, other: null };
const finish = () => { if (seen.records && seen.other) { out.textContent = JSON.stringify(seen); out.dataset.done = '1'; } };
grist.ready({ requiredAccess: 'read table' });
grist.onRecords(records => {
  seen.records = { ids: records.map(r => r.id), fields: [...new Set(records.flatMap(r => Object.keys(r).filter(k => k !== 'id')))] };
  finish();
});
const OTHER = new URLSearchParams(location.search).get('other') || 'Autre';
setTimeout(async () => {
  try {
    const table = await grist.docApi.fetchTable(OTHER);
    seen.other = { ok: true, rows: (table.id || []).length };
  } catch (e) { seen.other = { ok: false, error: String(e && e.message || e).slice(0, 120) }; }
  finish();
}, 1500);
