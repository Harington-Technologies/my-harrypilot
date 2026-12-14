// Commerce › Bilan : pour un commercial ou une agence, point de départ (janvier) et atterrissage (mois du bilan),
// tendance, mouvements de clients / affaires / collaborateurs, objectif, activité commerciale et performance de l'équipe.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, n0 = P.n0, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var MC = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var etat = { annee: new Date().getFullYear(), qui: '', mois: 0, lignes: [], agences: [], membres: [], parAffaire: {}, commerciaux: [], objectifs: {}, signatures: [], activite: [] };

  function jetons(n) { return String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z]+/).filter(function (t) { return t.length >= 3; }); }
  function cleNom(n) { return jetons(n).sort().join(' '); }
  function memeNom(a, b) { var ja = jetons(a), jb = jetons(b); return ja.length && ja.every(function (t) { return jb.indexOf(t) >= 0; }); }
  function agenceDe(nom) { var m = etat.membres.find(function (x) { return memeNom(x.nom, nom); }); return m ? m.agence : ''; }
  function joli(s) { return String(s || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
  function tx(a, b) { var p = P.pct(a, b); return p == null ? '—' : p + ' %'; }
  function signe(v, f) { return (v > 0 ? '+' : v < 0 ? '−' : '') + (f || n0)(Math.abs(v)); }
  function classe(v) { return v > 0 ? 'ok' : v < 0 ? 'alerte' : ''; }
  function categorie(l) { var m = /PRJ[A-Z]*(\d{2})\d{2}/.exec(l.affaire || ''); return m && m[1] === String(etat.annee).slice(2) && !/MECALUX/i.test(l.client || '') ? 'nb' : 'emb'; }

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    var r = await Promise.all([
      db.from('agences').select('*').order('ordre'), db.from('agence_membres').select('agence, nom'), db.from('affaire_agence').select('affaire, agence'),
      db.from('commerciaux').select('*'), db.from('objectifs_commerciaux').select('*').eq('annee', etat.annee),
      db.from('signatures_vsa').select('*').eq('annee', etat.annee),
      db.from('activite_hebdo').select('*').gte('semaine', etat.annee + '-01-01')
    ]);
    etat.agences = r[0].data || []; etat.membres = r[1].data || [];
    etat.parAffaire = {}; (r[2].data || []).forEach(function (x) { etat.parAffaire[x.affaire] = x.agence; });
    etat.commerciaux = r[3].data || []; etat.objectifs = {}; (r[4].data || []).forEach(function (o) { etat.objectifs[o.hubspot_owner_id] = o; });
    etat.signatures = (r[5].data || []).map(function (x) { x.cle = cleNom(x.commercial); x.agence = etat.parAffaire[x.code] || agenceDe(x.commercial); x.marge_produite = Number(x.marge_produite) || 0; x.ca_produit = Number(x.ca_produit) || 0; return x; }); etat.activite = r[6].data || [];
    var tout = [];
    for (var de = 0; ; de += 1000) {
      var b = await db.from('bp_lignes').select('*').eq('annee', etat.annee).order('affaire').order('mois').range(de, de + 999);
      if (b.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(b.error)) + '</div>'; return; }
      tout = tout.concat(b.data || []);
      if (!b.data || b.data.length < 1000) break;
    }
    tout.forEach(function (l) { ['jours', 'ca', 'cout', 'marge'].forEach(function (k) { l[k] = Number(l[k]) || 0; }); l.cle = cleNom(l.commercial); l.agence = etat.parAffaire[l.affaire] || agenceDe(l.commercial); l.cat = categorie(l); });
    etat.lignes = tout;
    listes();
    afficher();
  }

  function listes() {
    var dm = Math.max.apply(null, etat.lignes.map(function (l) { return l.mois; }).concat([1]));
    if (!etat.mois || etat.mois > dm) etat.mois = dm;
    $('mois').innerHTML = MOIS.slice(0, dm).map(function (m, i) { return '<option value="' + (i + 1) + '"' + (i + 1 === etat.mois ? ' selected' : '') + '>fin ' + m + '</option>'; }).reverse().join('');
    var noms = {};
    etat.lignes.forEach(function (l) { if (l.nature_ligne === 'collaborateur' && l.commercial) noms[l.cle] = l.commercial; });
    var ags = etat.agences.filter(function (a) { return etat.lignes.some(function (l) { return l.agence === a.code; }); });
    var po = P.portee();
    if (!po.total) ags = ags.filter(function (a) { return a.code === po.agence; });
    var h = (po.total ? '<option value="S:">Toute la société</option>' : '') + (ags.length ? '<optgroup label="Agences (objectif global du directeur)">' : '') + ags.map(function (a) { return '<option value="A:' + esc(a.code) + '">' + esc(a.nom) + (a.directeur ? ' — ' + esc(a.directeur) : '') + '</option>'; }).join('') + (ags.length ? '</optgroup>' : '') +
      '<optgroup label="Commerciaux (portefeuille propre)">' + Object.keys(noms).sort().map(function (k) { return '<option value="C:' + esc(k) + '">' + esc(joli(noms[k])) + '</option>'; }).join('') + '</optgroup>';
    $('qui').innerHTML = h;
    if (!etat.qui && !po.total) {
      // Un responsable d'agence arrive sur son agence, un commercial sur son portefeuille.
      if (po.agence && ags.length) etat.qui = 'A:' + po.agence;
      else { var moi = Object.keys(noms).find(function (k) { return po.commercial && memeNom(po.commercial, noms[k]); }); if (moi) etat.qui = 'C:' + moi; }
    }
    if (etat.qui && $('qui').querySelector('option[value="' + CSS.escape(etat.qui) + '"]')) $('qui').value = etat.qui; else etat.qui = $('qui').value;
  }

  // ---------- Périmètre et indicateurs ----------
  function perimetre() {
    var t = etat.qui.slice(0, 1), v = etat.qui.slice(2);
    if (t === 'S') return { type: 'societe', nom: 'Toute la société', filtre: function () { return true; } };
    if (t === 'A') {
      var a = etat.agences.find(function (x) { return x.code === v; }) || {};
      return { type: 'agence', code: v, nom: a.nom || v, directeur: a.directeur, filtre: function (l) { return l.agence === v; } };
    }
    var l0 = etat.lignes.find(function (l) { return l.cle === v; });
    return { type: 'commercial', cle: v, nom: joli(l0 ? l0.commercial : v), filtre: function (l) { return l.cle === v; } };
  }
  function photo(l, m) {
    var x = l.filter(function (y) { return y.mois === m; }), prod = x.filter(function (y) { return y.nature_ligne === 'collaborateur' && y.jours > 0; });
    var s = { ca: 0, marge: 0, jours: 0, nb: 0, emb: 0, affaires: {}, clients: {}, collabs: {} };
    x.forEach(function (y) { s.ca += y.ca; s.marge += y.marge; s[y.cat] += y.marge; });
    prod.forEach(function (y) { s.jours += y.jours; s.affaires[y.affaire] = 1; if (y.client) s.clients[y.client] = 1; s.collabs[y.libelle] = 1; });
    s.nAff = Object.keys(s.affaires).length; s.nCli = Object.keys(s.clients).length; s.nCol = Object.keys(s.collabs).length;
    return s;
  }
  function cumul(l, m) {
    var s = { ca: 0, marge: 0, jours: 0, emb: 0, nb: 0, clients: {}, affaires: {} };
    l.forEach(function (y) { if (y.mois > m) return; s.ca += y.ca; s.marge += y.marge; s[y.cat] += y.marge; if (y.nature_ligne === 'collaborateur') { s.jours += y.jours; if (y.jours > 0) { if (y.client) s.clients[y.client] = Math.min(s.clients[y.client] || 99, y.mois); s.affaires[y.affaire] = 1; } } });
    return s;
  }
  function tendance(vals) {
    var n = vals.length, sx = 0, sy = 0, sxy = 0, sxx = 0;
    vals.forEach(function (v, i) { sx += i; sy += v; sxy += i * v; sxx += i * i; });
    return n > 1 ? (n * sxy - sx * sy) / (n * sxx - sx * sx || 1) : 0;
  }
  function objectifDe(per) {
    var nom = per.type === 'agence' ? per.directeur : per.nom;
    if (!nom) return null;
    var c = etat.commerciaux.find(function (x) { return memeNom(x.nom, nom) || memeNom(nom, x.nom); });
    if (!c) return null;
    if (per.type === 'commercial' && c.profil === 'directeur_agence') return { c: c, o: null };
    return { c: c, o: etat.objectifs[c.hubspot_owner_id] || null };
  }

  // ---------- Affichage ----------
  function afficher() {
    if (!etat.lignes.length) { $('contenu').innerHTML = '<div class="carte"><p class="vide">Aucune donnée de production. Importez la production mensuelle VSA.</p></div>'; return; }
    var per = perimetre(), m = etat.mois, l = etat.lignes.filter(per.filtre);
    var mDebut = Math.min.apply(null, l.filter(function (y) { return y.nature_ligne === 'collaborateur'; }).map(function (y) { return y.mois; }).concat([1]));
    var d = photo(l, mDebut), f = photo(l, m), cu = cumul(l, m);
    var serieM = [], serieE = [], serieN = [], serieCA = [];
    for (var i = 1; i <= m; i++) { var p = photo(l, i); serieM.push(p.marge); serieE.push(p.emb); serieN.push(p.nb); serieCA.push(p.ca); }
    var pente = tendance(serieM);
    var projection = P.projeter(cu.marge, function (i) { return serieM[i - 1]; }, etat.annee, m);
    var projCA = P.projeter(cu.ca, function (i) { return serieCA[i - 1]; }, etat.annee, m);
    var projE = P.projeter(cu.emb, function (i) { return serieE[i - 1]; }, etat.annee, m), projN = P.projeter(cu.nb, function (i) { return serieN[i - 1]; }, etat.annee, m);

    // Objectif
    var ob = per.type === 'societe' ? null : objectifDe(per), o = ob && ob.o, ot = per.type === 'societe' ? objectifSociete() : o ? objTotal(o) : 0;

    // Mouvements
    var cliD = Object.keys(d.clients), cliF = Object.keys(f.clients);
    var nouveaux = Object.keys(cu.clients).filter(function (c) { return cu.clients[c] > mDebut; });
    var perdus = Object.keys(cumul(l, m).clients).filter(function (c) { return !f.clients[c]; });
    var affNB = {}; l.forEach(function (y) { if (y.mois <= m && y.cat === 'nb' && y.nature_ligne === 'collaborateur') affNB[y.affaire] = 1; });
    var affArret = Object.keys(d.affaires).filter(function (a) { return !f.affaires[a]; });
    var colEntres = Object.keys(f.collabs).filter(function (c) { return !d.collabs[c]; }), colSortis = Object.keys(d.collabs).filter(function (c) { return !f.collabs[c]; });

    var titre = per.type === 'agence' ? per.nom + (per.directeur ? ' — ' + per.directeur : '') : per.nom;
    var portee = per.type === 'societe' ? 'toutes les agences et tous les commerciaux' : per.type === 'agence' ? 'toute l\'agence' : 'portefeuille propre';
    var html = '<p class="small muted" style="margin: 0">' + esc(titre) + ' · bilan à fin ' + MOIS[m - 1] + ' ' + etat.annee + ' · ' + portee + '</p>';

    html += '<div class="grille">' +
      tuile('Marge cumulée', eur(cu.marge), tx(cu.marge, cu.ca) + ' du CA · ' + eur(cu.ca) + ' de CA') +
      tuile('Objectif', ot ? eur(ot) : '—', ot ? 'atteinte ' + tx(cu.marge, ot) : (ob && ob.c && ob.c.profil === 'directeur_agence' && per.type === 'commercial' ? 'objectif global : voir son agence' : 'pas d\'objectif ' + etat.annee), ot && cu.marge >= ot ? 'ok' : '') +
      tuile('Atterrissage CA ' + etat.annee, eur(projCA), 'CA à date ' + eur(cu.ca) + ' · reste ' + eur(projCA - cu.ca) + ' · marge ' + tx(projection, projCA)) +
      tuile('Atterrissage marge ' + etat.annee, eur(projection), ot ? tx(projection, ot) + ' de l\'objectif' : 'marge par jour ouvré des 3 derniers mois, décembre à 15 jours', ot ? (projection >= ot ? 'ok' : 'alerte') : '') +
      tuile('Tendance', signe(pente, eur) + ' / mois', 'pente de la marge mensuelle', classe(pente)) +
      tuile('New business', eur(cu.nb), n0(Object.keys(affNB).length) + ' affaires ' + etat.annee + ' · ' + tx(cu.nb, cu.marge) + ' de la marge') +
      '</div>';

    // Départ → atterrissage
    var ligne = function (lib, a, b, f2, pctOk) {
      var dv = b - a;
      return '<tr><td>' + lib + '</td><td>' + f2(a) + '</td><td>' + f2(b) + '</td><td><span class="' + classe(dv) + '">' + signe(dv, f2) + '</span></td><td>' + (pctOk && a ? '<span class="' + classe(dv) + '">' + signe(Math.round(dv / Math.abs(a) * 100), function (v) { return v + ' %'; }) + '</span>' : '') + '</td></tr>';
    };
    // Atterrissage de l'année : réalisé à date + reste projeté jusqu'à décembre.
    var lAt = function (lib, r, p, obj, fmt) {
      fmt = fmt || eur;
      return '<tr><td>' + lib + '</td><td>' + fmt(r) + '</td><td>' + fmt(p - r) + '</td><td><strong>' + fmt(p) + '</strong></td>' +
        (obj !== undefined ? '<td>' + (obj ? eur(obj) : '—') + '</td><td>' + (obj ? '<span class="' + (p >= obj ? 'ok' : 'alerte') + '">' + tx(p, obj) + ' · ' + signe(p - obj, eur) + '</span>' : '—') + '</td>' : '<td></td><td></td>') + '</tr>';
    };
    html += '<div class="carte"><h2>Atterrissage ' + etat.annee + '</h2><div class="tableau"><table><thead><tr><th></th><th>Réalisé à fin ' + MOIS[m - 1] + '</th><th>Reste projeté' + (m < 12 ? ' (' + MC[m] + (m < 11 ? ' – déc.' : '') + ')' : '') + '</th><th>Atterrissage ' + etat.annee + '</th><th>Objectif</th><th>Atterrissage / objectif</th></tr></thead><tbody>' +
      lAt('CA', cu.ca, projCA) +
      lAt('Marge', cu.marge, projection, ot) +
      lAt('dont embarqué', cu.emb, projE) +
      lAt('dont new business', cu.nb, projN) +
      '<tr><td>% de marge</td><td>' + tx(cu.marge, cu.ca) + '</td><td>' + tx(projection - cu.marge, projCA - cu.ca) + '</td><td><strong>' + tx(projection, projCA) + '</strong></td><td></td><td></td></tr>' +
      '</tbody></table></div><p class="source">Reste projeté : CA et marge par jour ouvré des trois derniers mois × jours ouvrés restants (décembre compté à 15 jours). Marge après achats rattachés et RFA.</p></div>';
    html += '<div class="carte"><h2>Point de départ et situation à fin ' + MOIS[m - 1] + '</h2><div class="tableau"><table><thead><tr><th></th><th>Départ (' + MOIS[mDebut - 1] + ')</th><th>Situation (' + MOIS[m - 1] + ')</th><th>Évolution</th><th>%</th></tr></thead><tbody>' +
      ligne('Affaires en production', d.nAff, f.nAff, n0, true) +
      ligne('Clients actifs', d.nCli, f.nCli, n0, true) +
      ligne('Collaborateurs en mission', d.nCol, f.nCol, n0, true) +
      ligne('Jours produits dans le mois', d.jours, f.jours, n0, true) +
      ligne('CA du mois', d.ca, f.ca, eur, true) +
      ligne('Marge du mois', d.marge, f.marge, eur, true) +
      ligne('dont embarqué', d.emb, f.emb, eur, true) +
      ligne('dont new business', d.nb, f.nb, eur, false) +
      '<tr><td>% de marge</td><td>' + tx(d.marge, d.ca) + '</td><td>' + tx(f.marge, f.ca) + '</td><td></td><td></td></tr>' +
      '<tr><td>Marge par jour</td><td>' + (d.jours ? eur(d.marge / d.jours) : '—') + '</td><td>' + (f.jours ? eur(f.marge / f.jours) : '—') + '</td><td></td><td></td></tr>' +
      '</tbody></table></div><p class="source">Un client, une affaire ou un collaborateur compte s\'il a des jours produits dans le mois (CRA). Marge après achats rattachés et RFA.</p></div>';

    // Tendance
    html += '<div class="carte"><div class="ligne-titre"><h2>Tendance de la marge mensuelle</h2><span class="legende"><span><i style="background: var(--bleu)"></i>Embarqué</span><span><i style="background: var(--rose)"></i>New business</span><span><i style="background: var(--texte)"></i>Total</span></span></div>' + courbes(serieE, serieN, serieM) + '</div>';

    // Mouvements
    var liste = function (t) { return t.length ? '<p class="small" style="margin: 4px 0 0">' + t.slice(0, 40).map(esc).join(' · ') + (t.length > 40 ? ' …' : '') + '</p>' : ''; };
    html += '<div class="carte"><h2>Mouvements depuis ' + MOIS[mDebut - 1] + '</h2><div class="grille">' +
      tuile('Nouveaux clients', n0(nouveaux.length), 'première production après ' + MOIS[mDebut - 1], nouveaux.length ? 'ok' : '') +
      tuile('Clients perdus', n0(perdus.length), 'sans production en ' + MOIS[m - 1], perdus.length ? 'alerte' : '') +
      tuile('Affaires arrêtées', n0(affArret.length), 'en production en ' + MOIS[mDebut - 1] + ', plus en ' + MOIS[m - 1]) +
      tuile('Collaborateurs', signe(colEntres.length - colSortis.length), n0(colEntres.length) + ' arrivés · ' + n0(colSortis.length) + ' sortis', classe(colEntres.length - colSortis.length)) +
      '</div>' +
      (nouveaux.length ? '<h3>Nouveaux clients</h3>' + liste(nouveaux.sort()) : '') +
      (perdus.length ? '<h3>Clients sans production en ' + MOIS[m - 1] + '</h3>' + liste(perdus.sort()) : '') +
      '<p class="source">Nouveau client : aucune production avant le mois indiqué dans l\'année (l\'historique des années précédentes n\'est pas importé). Client perdu : a produit dans l\'année mais plus au mois du bilan.</p></div>';

    // Activité commerciale
    html += activite(per, m);

    // Équipe
    if (per.type === 'agence') html += equipe(l, mDebut, m);
    if (per.type === 'societe') html += agences(l, mDebut, m);

    $('contenu').innerHTML = html;
  }

  function tuile(nom, v, sous, cls) {
    return '<div class="tuile"><span class="nom">' + esc(nom) + '</span><span class="valeur' + (cls ? ' ' + cls : '') + '">' + v + '</span><span class="cible">' + (sous || '') + '</span></div>';
  }

  function signaturesDe(filtre, m) { return etat.signatures.filter(function (x) { return x.mois <= m && filtre(x); }); }
  function activite(per, m) {
    var sig = signaturesDe(per.type === 'societe' ? function () { return true; } : per.type === 'agence' ? function (x) { return x.agence === per.code; } : function (x) { return x.cle === per.cle; }, m);
    var prod = sig.filter(function (x) { return x.premier_mois; }), ca = 0, marge = 0;
    prod.forEach(function (x) { ca += x.ca_produit; marge += x.marge_produite; });
    var parMois = []; for (var i = 1; i <= m; i++) parMois.push(sig.filter(function (x) { return x.mois === i; }).length);
    var noms = per.type === 'societe' ? etat.commerciaux.map(function (c) { return c.nom; }) : per.type === 'agence' ? etat.membres.filter(function (x) { return x.agence === per.code; }).map(function (x) { return x.nom; }) : [per.nom];
    var ids = etat.commerciaux.filter(function (c) { return noms.some(function (n) { return memeNom(n, c.nom) || memeNom(c.nom, n); }); }).map(function (c) { return c.hubspot_owner_id; });
    var act = etat.activite.filter(function (a) { return ids.indexOf(a.hubspot_owner_id) >= 0 && Number(String(a.semaine).slice(5, 7)) <= m; });
    var rdv = 0, app = 0, sem = {}; act.forEach(function (a) { rdv += Number(a.rdv) || 0; app += Number(a.appels) || 0; sem[a.semaine] = 1; });
    var ns = Object.keys(sem).length;
    var html = '<div class="carte"><h2>Activité commerciale</h2><div class="grille">' +
      tuile('Signatures', n0(sig.length), 'nouvelles affaires VSA depuis janvier · ' + (m ? (sig.length / m).toFixed(1).replace('.', ',') : 0) + ' par mois') +
      tuile('En production', n0(prod.length), tx(prod.length, sig.length) + ' des signatures ont démarré') +
      tuile('CA produit', eur(ca), 'sur les signatures de l\'année') +
      tuile('Marge produite', eur(marge), tx(marge, ca) + ' de marge') +
      tuile('RDV / appels', ns ? n0(rdv) + ' / ' + n0(app) : '—', ns ? 'HubSpot, sur ' + ns + ' semaines' : 'activité HubSpot non synchronisée') +
      '</div>';
    html += '<p class="small muted" style="margin: 0">Signatures par mois : ' + parMois.map(function (n, i) { return MC[i] + ' ' + n; }).join(' · ') + '</p>';
    if (sig.length) {
      html += '<details><summary class="small">Voir les ' + sig.length + ' signatures</summary><div class="tableau"><table><thead><tr><th>Affaire</th><th>Mois</th><th>Client</th><th>Objet</th>' + (per.type !== 'commercial' ? '<th>Commercial</th>' : '') + '<th>État VSA</th><th>Jours</th><th>CA produit</th><th>Marge produite</th></tr></thead><tbody>' +
        sig.sort(function (a, b) { return a.mois - b.mois || a.code.localeCompare(b.code); }).map(function (x) {
          return '<tr><td>' + esc(x.code) + '</td><td>' + MC[x.mois - 1] + '</td><td>' + esc(x.client || '') + '</td><td>' + esc(x.objet || '') + '</td>' + (per.type !== 'commercial' ? '<td>' + esc(joli(x.commercial)) + '</td>' : '') +
            '<td>' + esc((x.etat || '').toLowerCase()) + '</td><td>' + n0(x.jours_produits) + '</td><td>' + eur(x.ca_produit) + '</td><td>' + eur(x.marge_produite) + '</td></tr>';
        }).join('') + '</tbody></table></div></details>';
    }
    return html + '<p class="source">Signatures : affaires créées dans VSA dans l\'année (numéro PRJ…' + String(etat.annee).slice(2) + 'MM…, mois tiré du numéro), hors affaires Mecalux recréées par projet, attribuées au commercial du BP (reports compris). CA et marge : production à date de ces affaires.</p></div>';
  }

  function objTotal(o) { return o ? (((Number(o.marge_embarque) || 0) + (Number(o.marge_new_business) || 0)) || Number(o.marge_annuelle) || 0) : 0; }
  // Objectif de la société : objectifs globaux des directeurs d'agence + objectifs des commerciaux hors de ces agences (sans double compte).
  function objectifSociete() {
    var dirigees = {}, total = 0;
    etat.agences.forEach(function (a) {
      var c = a.directeur && etat.commerciaux.find(function (x) { return x.profil === 'directeur_agence' && (memeNom(x.nom, a.directeur) || memeNom(a.directeur, x.nom)); });
      var v = c ? objTotal(etat.objectifs[c.hubspot_owner_id]) : 0;
      if (v) { dirigees[a.code] = 1; total += v; }
    });
    etat.commerciaux.forEach(function (c) {
      if (c.profil === 'directeur_agence' || c.retire) return;
      var ag = agenceDe(c.nom);
      if (!dirigees[ag]) total += objTotal(etat.objectifs[c.hubspot_owner_id]);
    });
    return total;
  }
  // Société : performance de chaque agence.
  function agences(l, mDebut, m) {
    var g = {};
    l.forEach(function (y) { var k = y.agence || '-'; (g[k] = g[k] || []).push(y); });
    var ordre = etat.agences.map(function (a) { return a.code; }).concat(['-']).filter(function (k) { return g[k]; });
    var rangs = ordre.map(function (k) {
      var x = g[k], a = etat.agences.find(function (y) { return y.code === k; }) || {}, d = photo(x, mDebut), f = photo(x, m), cu = cumul(x, m);
      var c = a.directeur && etat.commerciaux.find(function (y) { return y.profil === 'directeur_agence' && (memeNom(y.nom, a.directeur) || memeNom(a.directeur, y.nom)); });
      var serie = []; for (var i = 1; i <= m; i++) serie.push(photo(x, i).marge);
      var sca = []; for (var j = 1; j <= m; j++) sca.push(photo(x, j).ca);
      return { projCA: P.projeter(cu.ca, function (i) { return sca[i - 1]; }, etat.annee, m), projM: P.projeter(cu.marge, function (i) { return serie[i - 1]; }, etat.annee, m), nom: k === '-' ? 'Sans agence' : (a.nom || k) + (a.directeur ? ' — ' + a.directeur : ''), sig: signaturesDe(function (y) { return (y.agence || '-') === k; }, m).length, d: d, f: f, cu: cu,
        ot: c ? objTotal(etat.objectifs[c.hubspot_owner_id]) : 0, pente: tendance(serie), nouv: Object.keys(cu.clients).filter(function (cl) { return cu.clients[cl] > mDebut; }).length };
    });
    return '<div class="carte"><h2>Performance des agences</h2><div class="tableau"><table><thead><tr><th>Agence</th><th>CA cumulé</th><th>Atterrissage CA</th><th>Marge cumulée</th><th>Atterrissage marge</th><th>dont new business</th><th>Objectif global</th><th>Atterrissage / objectif</th><th>Marge ' + MC[mDebut - 1] + '</th><th>Marge ' + MC[m - 1] + '</th><th>Tendance / mois</th><th>Clients ' + MC[mDebut - 1] + ' → ' + MC[m - 1] + '</th><th>Signatures</th><th>Nouveaux clients</th><th>Collab. ' + MC[mDebut - 1] + ' → ' + MC[m - 1] + '</th></tr></thead><tbody>' +
      rangs.map(function (r) {
        return '<tr><td>' + esc(r.nom) + '</td><td>' + eur(r.cu.ca) + '</td><td>' + eur(r.projCA) + '</td><td>' + eur(r.cu.marge) + '</td><td><strong>' + eur(r.projM) + '</strong> <span class="muted small">' + tx(r.projM, r.projCA) + '</span></td><td>' + eur(r.cu.nb) + '</td><td>' + (r.ot ? eur(r.ot) : '—') + '</td><td>' + (r.ot ? tx(r.projM, r.ot) : '—') + '</td>' +
          '<td>' + eur(r.d.marge) + '</td><td>' + eur(r.f.marge) + '</td><td><span class="' + classe(r.pente) + '">' + signe(r.pente, eur) + '</span></td>' +
          '<td>' + n0(r.d.nCli) + ' → ' + n0(r.f.nCli) + '</td><td>' + n0(r.sig) + '</td><td>' + n0(r.nouv) + '</td><td>' + n0(r.d.nCol) + ' → ' + n0(r.f.nCol) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="source">Atteinte : atterrissage de marge rapporté à l\'objectif global. Atterrissage CA et marge : cumul à date + rythme par jour ouvré des 3 derniers mois sur les jours restants (décembre à 15 jours). Objectif global : celui du directeur d\'agence quand il en a un. Objectif de la société (en haut) : objectifs globaux des directeurs plus objectifs des commerciaux hors de ces agences.</p></div>';
  }

  function equipe(l, mDebut, m) {
    var g = {};
    l.forEach(function (y) { (g[y.cle] = g[y.cle] || []).push(y); });
    var rangs = Object.keys(g).map(function (k) {
      var x = g[k], d = photo(x, mDebut), f = photo(x, m), cu = cumul(x, m), nom = joli(x[0].commercial);
      var ob = etat.commerciaux.find(function (c) { return memeNom(c.nom, nom) || memeNom(nom, c.nom); }), o = ob && ob.profil !== 'directeur_agence' && etat.objectifs[ob.hubspot_owner_id];
      var ot = o ? (((Number(o.marge_embarque) || 0) + (Number(o.marge_new_business) || 0)) || Number(o.marge_annuelle) || 0) : 0;
      var serie = []; for (var i = 1; i <= m; i++) serie.push(photo(x, i).marge);
      return { nom: nom, sig: signaturesDe(function (y) { return y.cle === k; }, m).length, d: d, f: f, cu: cu, ot: ot, pente: tendance(serie), nouv: Object.keys(cu.clients).filter(function (c) { return cu.clients[c] > mDebut; }).length };
    }).sort(function (a, b) { return b.cu.marge - a.cu.marge; });
    return '<div class="carte"><h2>Performance de l\'équipe</h2><div class="tableau"><table><thead><tr><th>Commercial</th><th>Marge cumulée</th><th>dont new business</th><th>Objectif</th><th>Atteinte</th><th>Marge ' + MC[mDebut - 1] + '</th><th>Marge ' + MC[m - 1] + '</th><th>Tendance / mois</th><th>Clients ' + MC[mDebut - 1] + ' → ' + MC[m - 1] + '</th><th>Signatures</th><th>Nouveaux clients</th><th>Collab. ' + MC[mDebut - 1] + ' → ' + MC[m - 1] + '</th></tr></thead><tbody>' +
      rangs.map(function (r) {
        return '<tr><td>' + esc(r.nom) + '</td><td>' + eur(r.cu.marge) + '</td><td>' + eur(r.cu.nb) + '</td><td>' + (r.ot ? eur(r.ot) : '—') + '</td><td>' + (r.ot ? tx(r.cu.marge, r.ot) : '—') + '</td>' +
          '<td>' + eur(r.d.marge) + '</td><td>' + eur(r.f.marge) + '</td><td><span class="' + classe(r.pente) + '">' + signe(r.pente, eur) + '</span></td>' +
          '<td>' + n0(r.d.nCli) + ' → ' + n0(r.f.nCli) + '</td><td>' + n0(r.sig) + '</td><td>' + n0(r.nouv) + '</td><td>' + n0(r.d.nCol) + ' → ' + n0(r.f.nCol) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="source">Objectif individuel des commerciaux ; celui du directeur est l\'objectif global de l\'agence (en haut).</p></div>';
  }

  function courbes(e, n, t) {
    var ms = t.length; if (ms < 2) return '<p class="muted">Pas assez de mois.</p>';
    var tous = e.concat(n, t), max = Math.max.apply(null, tous.concat([1])), min = Math.min.apply(null, tous.concat([0]));
    var L = 760, H = 240, g0 = 40, d0 = 20, haut = 20, bas = 200;
    var X = function (i) { return g0 + i * (L - g0 - d0) / (ms - 1); }, Y = function (v) { return bas - (v - min) / (max - min || 1) * (bas - haut); };
    var serie = function (v, coul, lab) {
      var b = tendance(v), a = (v.reduce(function (s, x) { return s + x; }, 0) - b * (ms - 1) * ms / 2) / ms;
      return '<polyline points="' + v.map(function (y, i) { return X(i).toFixed(1) + ',' + Y(y).toFixed(1); }).join(' ') + '" fill="none" stroke="' + coul + '" stroke-width="2.5"></polyline>' +
        '<line x1="' + X(0) + '" y1="' + Y(a) + '" x2="' + X(ms - 1) + '" y2="' + Y(a + b * (ms - 1)) + '" stroke="' + coul + '" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.7"></line>' +
        v.map(function (y, i) { return '<circle cx="' + X(i) + '" cy="' + Y(y) + '" r="3" fill="' + coul + '"><title>' + MOIS[i] + ' : ' + eur(y) + '</title></circle>' + (lab ? '<text x="' + X(i) + '" y="' + (Y(y) - 8) + '" text-anchor="middle">' + Math.round(y / 1000) + ' k</text>' : ''); }).join('');
    };
    var svg = '<svg viewBox="0 0 ' + L + ' ' + H + '" role="img" aria-label="Tendance de la marge"><line x1="' + g0 + '" x2="' + (L - d0) + '" y1="' + bas + '" y2="' + bas + '" stroke="var(--bord)"></line>' +
      (min < 0 ? '<line x1="' + g0 + '" x2="' + (L - d0) + '" y1="' + Y(0) + '" y2="' + Y(0) + '" stroke="var(--bord)"></line>' : '') +
      t.map(function (y, i) { return '<text x="' + X(i) + '" y="' + (bas + 20) + '" text-anchor="middle">' + MC[i] + '</text>'; }).join('') +
      serie(e, 'var(--bleu)') + serie(n, 'var(--rose)') + serie(t, 'var(--texte)', true) + '</svg>';
    var s = function (v) { return signe(tendance(v), eur) + ' / mois'; };
    return '<div class="graphe">' + svg + '</div><p class="source">Pointillés : droites de tendance. Total ' + s(t) + ' · embarqué ' + s(e) + ' · new business ' + s(n) + '.</p>';
  }

  async function demarrer() {
    var a = await P.acces('commerce/bilan.html');
    if (!P.peutVoir('commerce.bilan')) { P.refus(); return; }
    var an = new Date().getFullYear(), sel = $('annee');
    for (var y = an - 1; y <= an + 1; y++) sel.insertAdjacentHTML('beforeend', '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>');
    sel.addEventListener('change', function () { etat.annee = Number(sel.value); etat.mois = 0; charger(); });
    $('qui').addEventListener('change', function () { etat.qui = $('qui').value; afficher(); });
    $('mois').addEventListener('change', function () { etat.mois = Number($('mois').value); afficher(); });
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
