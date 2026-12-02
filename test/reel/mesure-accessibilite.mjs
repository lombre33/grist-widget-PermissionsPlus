// La mesure d'accessibilité de la page du widget (voir accessibilite.test.mjs) : lue dans la page, elle rend { lowContrast, tiny, smallTargets, noName }, chaque liste d'éléments distincts.
// `.sr` (texte pour lecteurs d'écran) et `.ptile` (la lettre d'initiale d'une page, décorative : le nom est écrit à côté) ne sont pas mesurés.
export const MEASURE = () => {
  const parse = c => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map(x => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });
  const bgOf = el => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) {
        stack.push(c);
        if (c.a === 1) break;
      }
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (const c of stack.reverse()) bg = over(c, bg);
    return bg;
  };
  const opacityOf = el => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity);
    return o;
  };
  const lum = c => {
    const f = v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a),
      l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const off = e => e.disabled || e.closest('[disabled]') || e.getAttribute('aria-disabled') === 'true';
  const out = { lowContrast: [], tiny: [], smallTargets: [], noName: [] };
  const seen = new Set();
  const label = e =>
    `${e.tagName.toLowerCase()}.${e.className || ''} « ${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30)} »`;
  const hidden = e => !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden';
  for (const e of document.querySelectorAll('body *')) {
    if (hidden(e) || off(e) || e.closest('.sr, .ptile') || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; // `.sr` : du texte pour les lecteurs d'écran, qu'on ne voit pas
    const cs = getComputedStyle(e);
    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = bgOf(e);
    const eff = over({ ...fg, a: fg.a * opacityOf(e) }, bg);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight) >= 700);
    const r = ratio(eff, bg);
    const key = `${e.className}|${size}|${r.toFixed(2)}`;
    if (r < (large ? 3 : 4.5) && !seen.has(key)) {
      seen.add(key);
      out.lowContrast.push(`${label(e)} ${r.toFixed(2)}:1 à ${size}px`);
    }
    if (size < 12 && !seen.has(`t|${e.className}|${size}`)) {
      seen.add(`t|${e.className}|${size}`);
      out.tiny.push(`${label(e)} ${size}px`);
    }
  }
  const inline = e =>
    [...(e.parentElement ? e.parentElement.childNodes : [])].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
  for (const e of document.querySelectorAll('button, a[href], input, select, summary, [role=button]')) {
    if (hidden(e) || off(e) || e.closest('.sr, #pp-frames')) continue;
    let box = e.getBoundingClientRect();
    // Une case ou une pastille dont l'étiquette entière se clique : la cible est l'étiquette.
    const wrap = e.closest('label');
    if (wrap) box = wrap.getBoundingClientRect();
    const link = e.tagName === 'A' || e.classList.contains('lk') || e.classList.contains('plink'); // un lien au fil d'une phrase est exempté
    if ((box.width < 24 || box.height < 24) && !(link && (inline(e) || e.classList.contains('plink')))) {
      const key = `${e.className}|${Math.round(box.width)}x${Math.round(box.height)}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.smallTargets.push(`${label(e)} ${Math.round(box.width)}×${Math.round(box.height)}`);
      }
    }
    if (
      ['BUTTON', 'A', 'SUMMARY'].includes(e.tagName) &&
      !(e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').trim()
    )
      out.noName.push(label(e));
  }
  return out;
};
