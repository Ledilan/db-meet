/* db_meet — partage d'une page, d'un bloc ou d'un tableau (WhatsApp, e-mail…), en image ou en PDF.
   Le contenu est recopié dans un cadre caché avec les règles d'impression (sans menus ni boutons), puis dessiné
   sur un canvas (SVG + foreignObject). Rien ne passe par un serveur.
   • Navigateur : navigator.share, ou copie / téléchargement là où il n'existe pas.
   • Application Android : extension native « Partage » (APK ≥ 1.11.0), car la WebView ignore navigator.share. */

import { APPLICATION } from './config.js';
import { h, brut, toast, dateFr, options, formulaire, telecharger } from './ui.js';

const SANS_PARTAGE = ['parametres', 'charte', 'utilisateurs', 'profil', 'menu', 'discussion', 'admin'];
const EXCLUS = '.pas-imprime, .pas-partage'; // .pas-partage : codes d'invitation, à ne jamais diffuser
const BLOCS = '.carte, .tuiles, details.groupe';
const LARGEUR_PAGE = 703;   // A4 portrait moins 12 mm de marge, à 96 points par pouce
const LARGEUR_PAYSAGE = 1032;
const LARGEUR_BLOC = 520;   // un bloc seul reste lisible sans zoomer sur un téléphone
const MARGE = 16;
const ICONE = brut('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>');

const natif = () => !!window.Capacitor?.isNativePlatform?.();
const partageNatif = () => window.Capacitor?.Plugins?.Partage;
const contenuPage = () => document.querySelector('#app > main');

/* ───────── boutons ajoutés aux pages ───────── */
function blocs() {
  return [...(contenuPage()?.querySelectorAll(BLOCS) || [])].filter(b => !b.closest(EXCLUS));
}
function titreDe(el) {
  const t = el?.cloneNode(true);
  t?.querySelectorAll('button, .etiq, .imprime-seul').forEach(x => x.remove());
  return (t?.textContent || '').replace(/\s+/g, ' ').trim();
}
const titrePage = () => titreDe(contenuPage()?.querySelector('h1')) || 'db_meet';
const enteteBloc = b => b.matches('.carte') ? b.querySelector(':scope > h2:not(.imprime-seul), :scope > .entete h2, :scope > .groupe-entete h2') : null;
function titreBloc(b) {
  if (b.matches('.tuiles')) return 'Chiffres clés';
  if (b.matches('details')) return titreDe(b.querySelector('.groupe-titre')) || 'Groupe';
  return titreDe(enteteBloc(b)) || (b.querySelector('table') ? 'Tableau' : 'Bloc') + ' — ' + titrePage();
}

export function ajouterBoutonsPartage(vue) {
  const main = contenuPage();
  if (!main || SANS_PARTAGE.includes(vue)) return;
  const entete = main.querySelector(':scope > .entete');
  if (entete) {
    let actions = entete.querySelector('.actions');
    if (!actions) { actions = document.createElement('div'); actions.className = 'actions'; entete.append(actions); }
    actions.insertAdjacentHTML('beforeend', h`<button class="btn sec" data-action="partager">${ICONE} Partager</button>`.s);
  }
  for (const b of blocs()) {
    enteteBloc(b)?.insertAdjacentHTML('beforeend', h`<button class="partage-bloc pas-imprime" data-action="partager" data-bloc="1" title="Partager ce bloc" aria-label="Partager ce bloc">${ICONE}</button>`.s);
  }
}

/* ───────── copie propre du contenu ───────── */
let feuille; // feuille de style, avec les règles d'impression actives et sans les règles « téléphone »
async function styles() {
  if (feuille) return feuille;
  const r = await fetch(document.querySelector('link[rel=stylesheet]').href);
  if (!r.ok) throw new Error('Mise en page indisponible : vérifiez votre connexion.');
  feuille = (await r.text())
    .replace(/@media print\s*\{/g, '@media all{')
    .replace(/@media screen\s*\{/g, '@media print{')
    .replace(/@media \(max-width/g, '@media print and (max-width')
    .replace(/@page\s*\{[^}]*\}/g, '') + `
html,body{height:auto!important;overflow:visible!important;background:#fff!important}
#app>main{padding:${MARGE}px!important;max-width:none!important}
a{color:inherit!important}
*{animation:none!important;transition:none!important}
b.saisi{font-weight:400}
td.saisie{text-align:right;padding:5px 4px;font-variant-numeric:tabular-nums}
label>b.saisi:not(:empty){display:block;color:#1A1D33}
.partage-pied{margin-top:12px;font-size:11px;color:#5A6472}
.partage-titre{font-size:14px;color:#5A6472;margin-bottom:10px}`;
  return feuille;
}

function nettoyer(source, copie) {
  // Les valeurs saisies ne sont pas recopiées par cloneNode : on les écrit en texte.
  const avant = [...source.querySelectorAll('input, select, textarea')];
  [...copie.querySelectorAll('input, select, textarea')].forEach((c, i) => {
    const s = avant[i];
    if (s.type === 'hidden') { c.remove(); return; }
    const coche = s.type === 'checkbox' || s.type === 'radio';
    const t = document.createElement('b'); // pas « span » : certaines listes étirent leurs span
    t.className = 'saisi ' + (coche ? '' : c.className);
    t.textContent = coche ? (s.checked ? '☑' : '☐') : s.tagName === 'SELECT' ? (s.selectedOptions[0]?.textContent || '') : s.value;
    if (s.tagName === 'TEXTAREA') t.style.whiteSpace = 'pre-wrap';
    c.replaceWith(t);
  });
  copie.querySelectorAll('.presence .choix button.on').forEach(b => {
    const t = document.createElement('span');
    t.className = 'etiq'; t.textContent = b.title || b.getAttribute('aria-label') || b.textContent;
    b.replaceWith(t);
  });
  copie.querySelectorAll(EXCLUS + ', form[data-submit], .actions, button, a.btn, a[data-action], .onglets, .bascule, .bandeau, .groupe-lien, script, iframe').forEach(x => x.remove());
  copie.querySelectorAll('.entete p').forEach(x => { if (x.textContent.trim().startsWith('‹')) x.remove(); }); // lien « retour »
  // Colonne d'actions : il ne reste que les séparateurs des boutons retirés.
  copie.querySelectorAll('td').forEach(td => { if (/^[\s·|]+$/.test(td.textContent) && !td.children.length) td.textContent = ''; });
}

async function integrerImages(racine) {
  await Promise.all([...racine.querySelectorAll('img')].map(async img => {
    const src = img.getAttribute('src') || '';
    if (src.startsWith('data:')) return;
    try {
      const r = await fetch(new URL(src, document.baseURI));
      if (!r.ok) throw new Error();
      img.setAttribute('src', await enDataURL(await r.blob()));
    } catch { img.remove(); }
  }));
}
const enDataURL = blob => new Promise((ok, ko) => {
  const f = new FileReader();
  f.onload = () => ok(f.result); f.onerror = () => ko(f.error);
  f.readAsDataURL(blob);
});

/* Met en page la copie dans un cadre caché ; renvoie sa taille, le SVG et les endroits où une page peut être coupée. */
async function mettreEnPage(cible, pdf) {
  const css = await styles();
  const main = contenuPage();
  const app = document.createElement('div');
  app.id = 'app';
  app.setAttribute('style', document.getElementById('app').getAttribute('style') || '');
  const copie = (cible || main).cloneNode(true);
  nettoyer(cible || main, copie);
  if (cible) {
    if (copie.matches('details')) copie.open = true;
    const m = document.createElement('main');
    const tete = main.querySelector('.entete-impression')?.cloneNode(true);
    if (tete) m.append(tete);
    if (titreBloc(cible) !== titrePage()) {
      const p = document.createElement('p');
      p.className = 'partage-titre'; p.textContent = titrePage();
      m.append(p);
    }
    m.append(copie);
    app.append(m);
  } else app.append(copie);
  const pied = document.createElement('p');
  pied.className = 'partage-pied';
  pied.textContent = `Partagé depuis db_meet le ${dateFr(new Date().toISOString())}`;
  app.firstElementChild.append(pied);
  await integrerImages(app);

  const cadre = document.createElement('iframe');
  cadre.setAttribute('aria-hidden', 'true');
  cadre.tabIndex = -1;
  cadre.style.cssText = 'position:fixed;left:-10000px;top:0;border:0;visibility:hidden;height:800px';
  document.body.append(cadre);
  try {
    const doc = cadre.contentDocument;
    doc.open(); doc.write('<!doctype html><html lang="fr"><head></head><body></body></html>'); doc.close();
    const st = doc.createElement('style');
    st.textContent = css;
    doc.head.append(st);
    doc.body.append(doc.importNode(app, true));
    await Promise.all([...doc.images].map(i => i.decode().catch(() => i.remove())));

    // La plus petite largeur où aucune colonne ne dépasse.
    let largeur;
    const essais = [...(cible && !pdf ? [LARGEUR_BLOC] : []), LARGEUR_PAGE, LARGEUR_PAYSAGE].map(l => l + 2 * MARGE);
    for (largeur of essais) {
      cadre.style.width = largeur + 'px';
      if (droite(doc) <= largeur - MARGE + 1) break;
    }
    const depasse = Math.ceil(droite(doc)) + MARGE;
    if (depasse > largeur + 1) { largeur = depasse; cadre.style.width = largeur + 'px'; }

    const hauteur = Math.ceil(doc.getElementById('app').getBoundingClientRect().height);
    const finContenu = doc.querySelector('.partage-pied').getBoundingClientRect().top;
    const { atomes, tetes } = pdf ? reperes(doc) : { atomes: [], tetes: [] };
    const xml = new XMLSerializer().serializeToString(doc.documentElement).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    return { largeur, hauteur, finContenu, atomes, tetes, xml };
  } finally { cadre.remove(); }
}
function droite(doc) {
  let d = 0;
  for (const e of doc.querySelectorAll('main *')) if (!e.closest('svg')) d = Math.max(d, e.getBoundingClientRect().right);
  return d;
}

/* Ce qu'une fin de page ne doit pas couper (lignes de tableau, lignes de texte, tuiles…), et les en-têtes à répéter. */
function reperes(doc) {
  const atomes = [], tetes = [];
  const ajouter = (r, plus = 0) => { if (r.height) atomes.push([r.top, r.bottom + plus]); };
  doc.querySelectorAll('tr, .tuile, .presence, svg, img, summary, .entete, .entete-impression').forEach(e => ajouter(e.getBoundingClientRect(), e.closest('thead') || e.matches('summary, .entete, .entete-impression') ? 45 : 0));
  doc.querySelectorAll('h1, h2, h3').forEach(e => ajouter(e.getBoundingClientRect(), 45)); // un titre reste avec la suite
  doc.querySelectorAll('p, li, dd, dt').forEach(e => {
    const plage = doc.createRange();
    plage.selectNodeContents(e);
    for (const r of plage.getClientRects()) ajouter(r);
  });
  doc.querySelectorAll('table').forEach(t => {
    if (!t.tHead) return;
    const a = t.tHead.getBoundingClientRect(), b = t.getBoundingClientRect();
    if (a.height) tetes.push({ haut: a.top, bas: a.bottom, fin: b.bottom });
  });
  return { atomes, tetes };
}

/* Découpe en pages : [{ de, a, tete }], sans couper un repère, sauf s'il est plus haut qu'une page. */
export function decouper(hauteur, page, atomes, tetes) {
  const pages = [];
  let de = 0;
  while (de < hauteur - 1) {
    const tete = de ? tetes.find(t => t.bas <= de + 1 && t.fin > de + 5 && t.bas - t.haut < page / 3) : null;
    const place = page - (tete ? tete.bas - tete.haut : 0);
    let a = Math.min(hauteur, de + place);
    if (a < hauteur) {
      for (let bouge = true; bouge;) {
        bouge = false;
        for (const [h1, b1] of atomes) if (h1 < a - 0.5 && b1 > a + 0.5 && h1 > de + 1 && b1 - h1 < place) { a = h1; bouge = true; }
      }
      if (a < de + 20) a = de + place;
    }
    pages.push({ de, a, tete: tete || null });
    de = a;
  }
  return pages;
}

/* ───────── dessin ───────── */
async function chargerSVG({ largeur, hauteur, xml }, echelle) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur * echelle}" height="${hauteur * echelle}" viewBox="0 0 ${largeur} ${hauteur}"><foreignObject x="0" y="0" width="${largeur}" height="${hauteur}">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  return img;
}
function toile(l, haut) {
  const c = document.createElement('canvas');
  c.width = Math.round(l); c.height = Math.round(haut);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  return [c, x];
}
const enBlob = (c, type, q) => new Promise((ok, ko) => c.toBlob(b => (b ? ok(b) : ko(new Error('Image trop grande : choisissez PDF.'))), type, q));

async function faireImage(p) {
  // Limites des téléphones : 16 millions de points et 16 000 points de côté.
  const e = Math.min(Math.max(2, 1400 / p.largeur), Math.sqrt(16e6 / (p.largeur * p.hauteur)), 16000 / p.hauteur);
  const img = await chargerSVG(p, e);
  const [c, x] = toile(p.largeur * e, p.hauteur * e);
  x.drawImage(img, 0, 0, c.width, c.height);
  return { blob: await enBlob(c, 'image/png'), nbPages: 1 };
}

async function fairePDF(p) {
  const paysage = p.largeur > LARGEUR_PAGE + 2 * MARGE + 60;
  const [L, H] = paysage ? [842, 595] : [595, 842]; // A4 en points
  const m = 20;
  const k = (L - 2 * m) / p.largeur;
  const pages = decouper(p.hauteur, (H - 2 * m) / k, p.atomes, p.tetes);
  if (pages.length > 1 && pages.at(-1).de >= p.finContenu - 1) pages.pop(); // pas de feuille pour la seule date de partage
  const e = 1500 / p.largeur * (paysage ? 1.3 : 1);
  const img = await chargerSVG(p, e);
  const images = [];
  let apercu;
  for (const g of pages) {
    const ht = g.tete ? g.tete.bas - g.tete.haut : 0;
    const [c, x] = toile(p.largeur * e, (g.a - g.de + ht) * e);
    const morceau = (de, a, y) => {
      x.save(); x.beginPath(); x.rect(0, y * e, c.width, (a - de) * e); x.clip();
      x.drawImage(img, 0, (y - de) * e, p.largeur * e, p.hauteur * e);
      x.restore();
    };
    if (ht) morceau(g.tete.haut, g.tete.bas, 0);
    morceau(g.de, g.a, ht);
    const jpeg = await enBlob(c, 'image/jpeg', 0.9);
    apercu ||= jpeg;
    images.push({ octets: new Uint8Array(await jpeg.arrayBuffer()), w: c.width, h: c.height });
  }
  return { blob: ecrirePDF(images, L, H, m), apercu, nbPages: pages.length };
}

/* PDF minimal : une image JPEG par page, calée en haut à gauche dans les marges. */
export function ecrirePDF(images, L, H, m) {
  const enc = new TextEncoder(), morceaux = [], positions = [];
  let taille = 0;
  const ecrire = x => { const o = typeof x === 'string' ? enc.encode(x) : x; morceaux.push(o); taille += o.length; };
  const objet = (n, ...corps) => { positions[n] = taille; ecrire(`${n} 0 obj\n`); corps.forEach(ecrire); ecrire('\nendobj\n'); };
  ecrire('%PDF-1.4\n');
  objet(1, '<</Type/Catalog/Pages 2 0 R>>');
  objet(2, `<</Type/Pages/Count ${images.length}/Kids[${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  images.forEach((im, i) => {
    const n = 3 + i * 3, w = L - 2 * m, ht = w * im.h / im.w;
    const dessin = `q ${w} 0 0 ${ht.toFixed(2)} ${m} ${(H - m - ht).toFixed(2)} cm /I Do Q`;
    objet(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${L} ${H}]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    objet(n + 1, `<</Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${im.octets.length}>>\nstream\n`, im.octets, '\nendstream');
    objet(n + 2, `<</Length ${dessin.length}>>\nstream\n${dessin}\nendstream`);
  });
  const debut = taille;
  ecrire(`xref\n0 ${positions.length}\n0000000000 65535 f \n${positions.slice(1).map(x => String(x).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${positions.length}/Root 1 0 R>>\nstartxref\n${debut}\n%%EOF`);
  return new Blob(morceaux, { type: 'application/pdf' });
}

export const nomFichier = (titre, ext) => (titre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'db-meet') + '.' + ext;

/* ───────── fenêtre de partage ───────── */
export async function ouvrirPartage(bouton) {
  if (natif() && !partageNatif()) {
    if (await formulaire('Mettre à jour l’application', h`<p>Pour partager depuis le téléphone, installez la dernière version de l’application db_meet, puis touchez de nouveau « Partager ».</p><p class="petit">Si Android refuse l’installation, désinstallez d’abord l’ancienne version : les données de l’association restent en ligne.</p>`, { valider: 'Télécharger' })) window.open(APPLICATION.apk, '_blank');
    return;
  }
  const liste = blocs();
  const choisi = bouton.dataset.bloc ? liste.indexOf(bouton.closest('.carte')) : -1;
  const tactile = matchMedia('(pointer: coarse)').matches;
  const essai = new File(['x'], 'x.png', { type: 'image/png' });
  const systeme = !natif() && !!navigator.canShare?.({ files: [essai] });
  const copiable = !natif() && !tactile && !!window.ClipboardItem && !!navigator.clipboard?.write;

  const d = document.getElementById('fenetre');
  d.innerHTML = h`<form method="dialog" class="partage"><h2>Partager</h2>
    <label>Que voulez-vous partager ?<select data-quoi>${options([[-1, 'Toute la page'], ...liste.map((b, i) => [i, (b.matches('details') ? '› ' : '') + titreBloc(b)])], choisi)}</select></label>
    <div class="partage-format" role="radiogroup" aria-label="Format">
      <label class="case"><input type="radio" name="format" value="image"> Image</label>
      <label class="case"><input type="radio" name="format" value="pdf"> PDF</label></div>
    <div class="partage-apercu" aria-live="polite"></div>
    <p class="petit" data-info></p>
    <div class="boutons">
      <button class="btn sec" value="annuler">Fermer</button>
      ${natif() ? h`<button type="button" class="btn sec" data-envoi="autre">Autre…</button><button type="button" class="btn whatsapp" data-envoi="whatsapp">WhatsApp</button>`
      : h`<button type="button" class="btn sec" data-envoi="telecharger">Télécharger</button>
        ${copiable ? h`<button type="button" class="btn sec" data-envoi="copier">Copier l’image</button>` : ''}
        ${!tactile ? h`<button type="button" class="btn ${systeme ? 'sec' : 'whatsapp'}" data-envoi="web">WhatsApp Web</button>` : ''}
        ${systeme ? h`<button type="button" class="btn" data-envoi="systeme">Partager…</button>` : ''}`}
    </div></form>`.s;
  const f = d.querySelector('form'), quoi = f.querySelector('[data-quoi]'), apercu = f.querySelector('.partage-apercu'), info = f.querySelector('[data-info]');
  const envois = [...f.querySelectorAll('[data-envoi]')];
  let fichier = null, tour = 0, url = null, formatChoisi = null;
  const liberer = () => { if (url) URL.revokeObjectURL(url); url = null; };

  async function preparer() {
    const n = ++tour;
    fichier = null;
    envois.forEach(b => (b.disabled = true));
    liberer();
    apercu.innerHTML = '<div class="rond"></div>';
    info.textContent = 'Préparation…';
    try {
      const cible = +quoi.value >= 0 ? liste[+quoi.value] : null;
      let pdf = formatChoisi === 'pdf';
      let p = await mettreEnPage(cible, pdf);
      const longue = p.hauteur / p.largeur > 2.2;
      // Sans choix explicite : PDF pour une longue page, que WhatsApp rendrait illisible en image.
      if (!formatChoisi && longue) { pdf = true; p = await mettreEnPage(cible, true); }
      if (n !== tour) return;
      f.querySelector(`[value=${pdf ? 'pdf' : 'image'}]`).checked = true;
      const r = await (pdf ? fairePDF(p) : faireImage(p));
      if (n !== tour || !d.open) return;
      const titre = cible ? `${titreBloc(cible)} ${titrePage()}` : titrePage();
      fichier = new File([r.blob], nomFichier(titre, pdf ? 'pdf' : 'png'), { type: r.blob.type });
      url = URL.createObjectURL(r.apercu || r.blob);
      const img = new Image();
      img.alt = 'Aperçu de ce qui sera partagé'; img.src = url;
      apercu.replaceChildren(img);
      info.textContent = pdf ? `PDF de ${r.nbPages} page${r.nbPages > 1 ? 's' : ''}${r.nbPages > 1 ? ' (aperçu de la première)' : ''}.` : longue ? 'Image très longue : le PDF sera plus lisible dans WhatsApp.' : '';
      envois.forEach(b => (b.disabled = b.dataset.envoi === 'copier' && pdf));
    } catch (e) {
      if (n !== tour) return;
      console.error(e);
      apercu.replaceChildren();
      info.textContent = 'Préparation impossible : ' + e.message;
    }
  }

  async function envoyer(mode) {
    if (!fichier) return;
    const titre = titrePage();
    if (mode === 'telecharger') { telecharger(fichier.name, fichier, fichier.type); return; }
    if (mode === 'copier') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': fichier })]);
      toast('Image copiée : collez-la dans la conversation (Ctrl+V).');
      return;
    }
    if (mode === 'web') {
      const image = fichier.type === 'image/png' && copiable;
      if (image) await navigator.clipboard.write([new ClipboardItem({ 'image/png': fichier })]);
      else telecharger(fichier.name, fichier, fichier.type);
      window.open('https://web.whatsapp.com/', '_blank', 'noopener');
      info.textContent = image ? 'Image copiée : dans WhatsApp Web, ouvrez la conversation puis collez-la (Ctrl+V).' : `« ${fichier.name} » est téléchargé : glissez-le dans la conversation WhatsApp Web.`;
      return;
    }
    if (mode === 'systeme') { await navigator.share({ files: [fichier], title: titre }); d.close(); return; }
    const base64 = (await enDataURL(fichier)).split(',')[1];
    await partageNatif().partager({ base64, nom: fichier.name, type: fichier.type, titre, application: mode === 'whatsapp' ? 'whatsapp' : '' });
    d.close();
  }

  quoi.addEventListener('change', () => { formatChoisi = null; preparer(); });
  f.querySelectorAll('[name=format]').forEach(r => r.addEventListener('change', () => { formatChoisi = r.value; preparer(); }));
  envois.forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await envoyer(b.dataset.envoi); }
    catch (e) { if (e.name !== 'AbortError') { console.error(e); info.textContent = 'Partage impossible : ' + e.message; } }
    finally { b.disabled = !fichier; }
  }));
  d.addEventListener('close', () => { tour++; liberer(); }, { once: true });
  d.returnValue = '';
  d.showModal();
  preparer();
}
