// Altitude du terrain depuis des tuiles « terrarium » (PNG : R*256 + G + B/256 - 32768, en mètres).
export const URL_RELIEF = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const ATTRIBUTION_RELIEF = '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Relief : Tilezen / Mapzen</a>';
export const decoder = (r, g, b) => r * 256 + g + b / 256 - 32768;

export function versTuile(la, lo, z) {
  const n = 2 ** z, s = Math.sin((la * Math.PI) / 180);
  return { x: ((lo + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

// Renvoie sol[i] (m) ou null quand la tuile manque. `charger(z, x, y)` → { data (RGBA), taille }.
export async function altitudesSol(points, charger = chargerTuile, z = 12) {
  const cache = new Map(), n = 2 ** z;
  const pos = points.map((p) => versTuile(p.lat, p.lon, z));
  for (const p of pos) { const c = `${Math.floor(p.x)}/${Math.floor(p.y)}`; if (!cache.has(c)) cache.set(c, null); }
  await Promise.all([...cache.keys()].map(async (c) => {
    const [x, y] = c.split('/').map(Number);
    try { cache.set(c, await charger(z, ((x % n) + n) % n, y)); } catch { /* tuile absente : sol inconnu */ }
  }));
  return pos.map((p) => {
    const t = cache.get(`${Math.floor(p.x)}/${Math.floor(p.y)}`);
    if (!t) return null;
    const T = t.taille, u = Math.min(T - 1.001, Math.max(0, (p.x % 1) * T - 0.5)), v = Math.min(T - 1.001, Math.max(0, (p.y % 1) * T - 0.5));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const h = (x, y) => { const k = 4 * (y * T + x); return decoder(t.data[k], t.data[k + 1], t.data[k + 2]); };
    return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
  });
}

async function chargerTuile(z, x, y) {
  const r = await fetch(URL_RELIEF.replace('{z}', z).replace('{x}', x).replace('{y}', y));
  if (!r.ok) throw new Error(`relief ${r.status}`);
  return lirePng(new Uint8Array(await r.arrayBuffer()));
}

// Décodage direct du PNG : Safari peut bruiter la lecture d'un canvas en navigation privée.
export async function lirePng(o) {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength), blocs = [];
  let l = 0, h = 0, canaux = 0;
  for (let i = 8; i + 8 <= o.length;) {
    const n = v.getUint32(i), type = String.fromCharCode(...o.subarray(i + 4, i + 8)), d = i + 8;
    if (type === 'IHDR') {
      l = v.getUint32(d); h = v.getUint32(d + 4);
      canaux = { 2: 3, 6: 4 }[o[d + 9]] || 0;
      if (o[d + 8] !== 8 || !canaux || o[d + 12] || l !== h) throw new Error('PNG de relief inattendu');
    } else if (type === 'IDAT') blocs.push(o.subarray(d, d + n));
    i = d + n + 4;
  }
  const brut = new Uint8Array(await new Response(new Blob(blocs).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const pas = l * canaux, px = new Uint8Array(pas * h), data = new Uint8ClampedArray(l * h * 4);
  for (let y = 0, k = 0; y < h; y++) {
    const filtre = brut[k++];
    for (let x = 0; x < pas; x++, k++) {
      const i = y * pas + x, a = x >= canaux ? px[i - canaux] : 0, b = y ? px[i - pas] : 0, c = x >= canaux && y ? px[i - pas - canaux] : 0;
      let p = 0;
      if (filtre === 1) p = a; else if (filtre === 2) p = b; else if (filtre === 3) p = (a + b) >> 1;
      else if (filtre === 4) { const q = a + b - c, da = Math.abs(q - a), db = Math.abs(q - b), dc = Math.abs(q - c); p = da <= db && da <= dc ? a : db <= dc ? b : c; }
      px[i] = brut[k] + p;
    }
  }
  for (let i = 0, j = 0; i < data.length; i += 4, j += canaux) { data[i] = px[j]; data[i + 1] = px[j + 1]; data[i + 2] = px[j + 2]; data[i + 3] = 255; }
  return { data, taille: l };
}
