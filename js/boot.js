// Script classique, chargé après le module d'entrée : si un des fichiers du widget ne se charge pas (le plus souvent un fichier servi en HTML pendant une mise en ligne
// de GitHub Pages, que le navigateur refuse : « type MIME interdit »), la page le dit et propose de recharger, au lieu de rester sur « Chargement… ».
// Le module d'entrée envoie `error` quand un fichier de son arbre d'imports manque ; s'il démarre, ce script ne fait rien. Du texte seulement, rien de lu ailleurs.
(() => {
  const entry = document.querySelector('script[type="module"]');
  if (!entry) return;
  entry.addEventListener('error', () => {
    const app = document.getElementById('app');
    if (!app) return;
    const note = document.createElement('p');
    note.className = 'banner warn';
    note.setAttribute('role', 'alert');
    note.textContent =
      "Un fichier du widget n'a pas pu être chargé (souvent juste après une mise en ligne, ou si un réseau le bloque). Rechargez la page sans le cache : Ctrl+Maj+R (Cmd+Maj+R sur Mac), ou le bouton ci-dessous.";
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn primary';
    reload.id = 'pp-reload';
    reload.textContent = 'Recharger';
    reload.addEventListener('click', () => location.reload());
    app.replaceChildren(note, reload);
  });
})();
