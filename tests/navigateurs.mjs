// Parcours réels dans un navigateur : node tests/navigateurs.mjs webkit|chromium [dossier des captures]
// WebKit de Playwright est le moteur de Safari, pas Safari : un essai sur un vrai iPhone reste nécessaire.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { voler, avancer, enGpx } from './fabrique.js';

const [moteur = 'chromium', sortie = 'captures'] = process.argv.slice(2);
const playwright = createRequire(import.meta.url)('playwright');
const RACINE = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const serveur = http.createServer((q, r) => {
  const f = path.join(RACINE, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(RACINE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
await new Promise((ok) => serveur.listen(0, ok));
const URL_SITE = process.env.SITE || `http://localhost:${serveur.address().port}/`;
fs.mkdirSync(sortie, { recursive: true });

// Vol inventé, avec sa route, pour l'import d'un fichier.
const D = { lat: 47, lon: -1 }, N = avancer(D, 0, 15000);
const GPX = enGpx(voler({ depart: D, bruit: 1, cibles: [{ ...N, h: 500 }, { ...D, h: 0, pente: true }] }), [{ name: 'A', ...D }, { name: 'B', ...N }, { name: 'A', ...D }]);

const ecrans = [
  { nom: 'mac', options: { viewport: { width: 1440, height: 900 } } },
  { nom: 'iphone', options: { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2, ...(moteur === 'webkit' && { isMobile: true }) } },
];
const echecs = [];
const navigateur = await playwright[moteur].launch();
console.log(`${moteur} ${navigateur.version()}, ${URL_SITE}`);
for (const { nom, options } of ecrans) {
  const contexte = await navigateur.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...options }), page = await contexte.newPage();
  page.setDefaultTimeout(20000);
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (['error', 'assert'].includes(m.type()) && !/Failed to load resource/.test(m.text())) erreurs.push(m.text()); });
  const capture = (n) => page.screenshot({ path: path.join(sortie, `${moteur}-${nom}-${n}.png`) }).catch((e) => console.log(`  capture ${n} : ${e.message.split('\n')[0]}`));
  const etape = async (titre, f) => {
    try { const r = await f(); console.log(`✓ ${nom} : ${titre}${r ? ` (${r})` : ''}`); } catch (e) { echecs.push(`${nom} : ${titre}`); console.log(`✗ ${nom} : ${titre}\n    ${e.message.split('\n').slice(0, 3).join('\n    ')}`); await capture(`echec-${echecs.length}`); }
  };
  const verifier = (ok, texte) => { if (!ok) throw new Error(texte); };
  const instant = () => page.$eval('#instant', (e) => +e.value);

  await etape('accueil', async () => { await page.goto(URL_SITE); await page.waitForSelector('#btn-demo', { state: 'visible' }); await capture('1-accueil'); });
  await etape('WebGL 2 disponible', () => page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); if (!g) throw new Error('pas de WebGL 2'); const x = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER); }));
  await etape('vol inventé ouvert, vue 3D sans message de secours', async () => {
    const t0 = Date.now(); await page.click('#btn-demo'); await page.waitForSelector('#vue3d canvas', { state: 'visible' });
    await page.waitForFunction(() => +document.querySelector('#instant').max > 0);
    verifier(await page.$eval('#vue3d-secours', (e) => e.hidden), await page.textContent('#vue3d-secours')); const d = Date.now() - t0;
    await page.waitForTimeout(6000); await capture('2-ouvert'); return `${d} ms`;
  });
  await etape('lecture : le temps avance', async () => {
    const a = await instant(); await page.click('#btn-lire');
    const ips = await page.evaluate(() => new Promise((ok) => { let n = 0; const t0 = performance.now(), f = (t) => { n++; if (t - t0 < 3000) requestAnimationFrame(f); else ok(Math.round((n * 1000) / (t - t0))); }; requestAnimationFrame(f); }));
    const b = await instant(); await page.click('#btn-lire'); verifier(b > a, `${a} puis ${b}`); return `${a} s à ${b} s, ${ips} images/s`;
  });
  await etape('toucher le profil déplace l\'avion', async () => {
    const r = await page.locator('#instant').boundingBox(), x = r.x + r.width * 0.5, y = r.y + r.height / 2;
    if (options.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    const p = await instant() / await page.$eval('#instant', (e) => +e.max); verifier(Math.abs(p - 0.5) < 0.03, `position ${p.toFixed(2)}`);
  });
  for (const c of await page.$$eval('[data-camera]', (l) => l.map((e) => e.dataset.camera))) await etape(`caméra ${c}`, async () => { await page.click(`[data-camera="${c}"]`); await page.waitForTimeout(5000); await capture(`3-camera-${c}`); });
  for (const o of await page.$$eval('[role="tab"]', (l) => l.map((e) => e.id))) await etape(`rubrique ${o}`, async () => {
    await page.click(`#${o}`); const p = await page.getAttribute(`#${o}`, 'aria-controls'); verifier((await page.locator(`#${p}`).innerText()).trim().length > 20, 'rubrique vide'); await capture(`4-${o}`);
  });
  await etape('import d\'un GPX inventé', async () => {
    await page.setInputFiles('#fichier-trace', { name: 'essai.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(GPX) });
    await page.waitForFunction(() => document.querySelector('#nom-vol')?.textContent === 'essai'); await page.waitForTimeout(3000); await capture('5-import');
  });
  for (const c of ['poursuite', 'cockpit', 'orbite', 'dessus', 'libre']) await etape(`moteur 3D, ${c}`, async () => {
    if (c === 'poursuite') { await page.goto(`${URL_SITE}tests/moteur.html?t=840`); await page.waitForFunction(() => globalThis.banc?.vue.map.loaded()); }
    await page.evaluate((x) => banc.camera(x), c); await page.waitForTimeout(6000); await capture(`6-moteur-${c}`);
    const r = await page.evaluate(() => banc.mesurer(10, 4)); return `${r.ips} images/s en lecture ×10, pire image ${r.pire} ms`;
  });
  await etape('aucune erreur dans la page', () => { verifier(!erreurs.length, [...new Set(erreurs)].slice(0, 6).join('\n')); });
  await contexte.close();
}
await navigateur.close(); serveur.close();
console.log(echecs.length ? `\n${echecs.length} échec(s) : ${echecs.join(' ; ')}` : '\nTous les parcours passent.');
process.exit(echecs.length ? 1 : 0);
