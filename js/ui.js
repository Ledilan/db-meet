/* db_meet — petits outils d'interface (aucun HTML en ligne exécutable : CSP stricte). */

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Gabarit : ${} est échappé, sauf les valeurs marquées brut(). */
class Brut { constructor(s) { this.s = s; } toString() { return this.s; } }
export const brut = s => new Brut(s);
export function h(chaines, ...vals) {
  let r = '';
  chaines.forEach((c, i) => {
    r += c;
    if (i < vals.length) {
      const v = vals[i];
      if (v instanceof Brut) r += v.s;
      else if (Array.isArray(v)) r += v.map(x => (x instanceof Brut ? x.s : esc(x))).join('');
      else if (v === false || v === null || v === undefined) r += '';
      else r += esc(v);
    }
  });
  return brut(r);
}

export function dateFr(iso, long = false) {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
}

let minuterie;
export function toast(msg, erreur = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'vu' + (erreur ? ' err' : '');
  clearTimeout(minuterie);
  minuterie = setTimeout(() => (t.className = ''), erreur ? 5000 : 2600);
}

/* Fenêtre modale avec formulaire. champs = HTML (brut) ; renvoie un objet des valeurs ou null. */
export function formulaire(titre, champs, { valider = 'Enregistrer', danger = false } = {}) {
  const d = document.getElementById('fenetre');
  d.innerHTML = h`<form method="dialog"><h2>${titre}</h2>${champs}<p class="erreur" data-erreur></p>
    <div class="boutons"><button class="btn sec" value="annuler" formnovalidate>Annuler</button>
    <button class="btn ${danger ? 'danger' : ''}" value="ok">${valider}</button></div></form>`.s;
  return new Promise(res => {
    const f = d.querySelector('form');
    f.addEventListener('submit', e => {
      if (e.submitter?.value !== 'ok') return;
      if (!f.checkValidity()) { e.preventDefault(); f.reportValidity(); }
    });
    d.addEventListener('close', () => {
      if (d.returnValue !== 'ok') return res(null);
      const fd = new FormData(f), o = {};
      for (const [k, v] of fd.entries()) o[k] = o[k] !== undefined ? [].concat(o[k], v) : v;
      f.querySelectorAll('input[type=checkbox]').forEach(c => { if (!(c.name in o)) o[c.name] = false; else if (o[c.name] === 'on') o[c.name] = true; });
      res(o);
    }, { once: true });
    d.returnValue = '';
    d.showModal();
    d.querySelector('input,select,textarea')?.focus();
  });
}

export async function confirmer(titre, texte, valider = 'Confirmer') {
  return !!(await formulaire(titre, h`<p>${texte}</p>`, { valider, danger: true }));
}

export function options(liste, choisi, vide) {
  return brut((vide !== undefined ? h`<option value="">${vide}</option>`.s : '') +
    liste.map(([v, t]) => h`<option value="${v}" ${String(v) === String(choisi ?? '') ? brut('selected') : ''}>${t}</option>`.s).join(''));
}

export function telecharger(nom, contenu, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* Graphique à barres simple (une seule série) avec info-bulle au survol. */
export function graphiqueBarres(points, { hauteur = 180, formatV = String } = {}) {
  if (!points.length) return h`<p class="vide">Pas encore de données.</p>`;
  const L = 640, H = hauteur, m = { g: 56, d: 8, h: 10, b: 28 };
  const max = Math.max(...points.map(p => p.v), 1);
  const pas = Math.pow(10, Math.floor(Math.log10(max)));
  const haut = Math.ceil(max / pas) * pas;
  const lignes = [0, haut / 2, haut];
  const bw = (L - m.g - m.d) / points.length;
  const larg = Math.min(36, bw * 0.6);
  const y = v => m.h + (H - m.h - m.b) * (1 - v / haut);
  let s = `<svg viewBox="0 0 ${L} ${H}" role="img" aria-label="Graphique">`;
  for (const v of lignes) s += `<line class="grille-l" x1="${m.g}" x2="${L - m.d}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.g - 6}" y="${y(v) + 4}" text-anchor="end">${esc(formatV(v))}</text>`;
  points.forEach((p, i) => {
    const x = m.g + i * bw + (bw - larg) / 2, yy = y(p.v), hh = Math.max(0, y(0) - yy), r = Math.min(4, hh / 2);
    s += `<g><title>${esc(p.titre || p.l)} : ${esc(formatV(p.v))}</title><rect x="${m.g + i * bw}" y="${m.h}" width="${bw}" height="${H - m.h - m.b}" fill="transparent"/>` +
      `<path class="barre" d="M${x},${y(0)} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + larg - r} Q${x + larg},${yy} ${x + larg},${yy + r} V${y(0)} Z"/></g>` +
      `<text x="${x + larg / 2}" y="${H - 10}" text-anchor="middle">${esc(p.l)}</text>`;
  });
  return brut(`<div class="graphe">${s}</svg></div>`);
}
