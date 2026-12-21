/* Thème clair ou sombre : choix enregistré, sinon réglage de l'appareil. À charger dans <head>, sans defer, pour éviter un flash.
   Clé propre à ce site : cyprien64.github.io partage son stockage entre tous les sites. */
(function () {
  const CLE = 'debrief3d.theme', racine = document.documentElement, mq = matchMedia('(prefers-color-scheme: light)');
  const lu = () => { try { return localStorage.getItem(CLE); } catch { return null; } };
  const poser = t => {
    racine.dataset.theme = t;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = t === 'light' ? '#eef2f6' : '#0b1622';
    document.dispatchEvent(new CustomEvent('debrief-theme', { detail: t }));
  };
  const appliquer = () => poser(lu() || (mq.matches ? 'light' : 'dark'));
  appliquer();
  mq.addEventListener('change', appliquer);
  window.basculerTheme = () => {
    const t = racine.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(CLE, t); } catch { /* stockage bloqué */ }
    poser(t);
  };
})();
