// Cockpit PDG — vue de pilotage (réservée aux administrateurs du portail).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, n0 = P.n0, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };

  var METEOS = { soleil: '☀️', eclaircies: '🌤️', nuageux: '☁️', orage: '⛈️' };
  var NB_SEMAINES = 13;
  function joliNom(v) { return String(v || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
  var etat = { semaine: null, commerciaux: [], objectifs: {}, signatures: [] };

  // Rapproche un nom VSA (« CEDRIC PALSON ») d'un nom HubSpot (« Cédric Palson »).
  function cleNom(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()
      .split(' ').sort().join(' ');
  }
  function jeudi(semaine) { return P.ajoutJours(semaine, 3); }
  function moisDe(semaine) { return P.iso(jeudi(semaine)).slice(0, 7); }
  function tendance(v, ref) {
    if (ref == null || !isFinite(ref)) return '';
    var d = v - ref;
    if (Math.abs(d) < 0.5) return '<span class="tendance muted">= stable</span>';
    return '<span class="tendance ' + (d > 0 ? 'hausse' : 'baisse') + '">' + (d > 0 ? '▲ +' : '▼ ') + n0(d) + '</span>';
  }
  function tuile(nom, valeur, sous, classe) {
    return '<div class="tuile ' + (classe || '') + '"><span class="nom">' + esc(nom) + '</span><span class="valeur">' + valeur + '</span><span class="cible">' + (sous || '') + '</span></div>';
  }

  // ======================= Onglets =======================
  var charges = {};
  function onglet(nom) {
    document.querySelectorAll('.onglets button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.onglet === nom)); });
    document.querySelectorAll('.panneau').forEach(function (p) { p.classList.toggle('cache', p.id !== 'p-' + nom); });
    if (nom !== 'commerce') rubrique(nom);
    try { localStorage.setItem('cockpit-onglet', nom); } catch (e) { /* stockage indisponible */ }
  }

  // ======================= Commerce =======================
  async function chargerCommerce() {
    var s = etat.semaine, debut = P.iso(P.ajoutJours(s, -7 * (NB_SEMAINES - 1))), annee = jeudi(s).getFullYear();
    $('periode-label').textContent = P.semaineLabel(s) + ' · ' + P.moisLabel(jeudi(s));
    $('annee-sig').textContent = annee;
    if (!$('mois-sig').value || $('mois-sig').dataset.auto === '1') { $('mois-sig').value = moisDe(s); $('mois-sig').dataset.auto = '1'; }

    var r = await Promise.all([
      db.from('commerciaux').select('*').order('nom'),
      db.from('activite_hebdo').select('*').gte('semaine', debut).lte('semaine', P.iso(s)),
      db.from('objectifs_commerciaux').select('*').eq('annee', annee),
      db.from('signatures_vsa').select('*').eq('annee', annee),
      db.from('meteo_hebdo').select('*').eq('semaine', P.iso(s)),
      db.from('synchros').select('*'),
      db.from('bp_lignes').select('mois, affaire, objet, nature_ligne, libelle, jours, ca, marge').eq('annee', annee).ilike('client', '%mecalux%')
    ]);
    etat.cdc = r[6].data || [];
    var err = r.map(function (x) { return x.error; }).filter(Boolean);
    etat.commerciaux = r[0].data || [];
    etat.objectifs = {}; (r[2].data || []).forEach(function (o) { etat.objectifs[o.hubspot_owner_id] = o; });
    // Signatures = nouvelles affaires VSA de l'année (vue signatures_vsa, alimentée par les imports), au format attendu par le cockpit.
    etat.signatures = (r[3].data || []).map(function (x) {
      var j = Number(x.jours_produits) || 0, ca = Number(x.ca_produit) || 0, mg = Number(x.marge_produite) || 0;
      return { code: x.code, mois: x.annee + '-' + String(x.mois).padStart(2, '0'), commercial: joliNom(x.commercial), client: x.client, titre: x.objet, consultant: x.consultants,
        debut: x.date_debut, categorie: 'affaire', ca: ca, marge: mg, jours: j, tjm_vente: j ? ca / j : null, tjm_achat: j ? (ca - mg) / j : null, marge_jour: j ? mg / j : null, demarree: !!x.premier_mois };
    });
    var activite = r[1].data || [], meteos = r[4].data || [], synchros = r[5].data || [];
    if (r[3].error) etat.signatures = [];

    // Synchros
    $('synchros').innerHTML = synchros.map(function (x) {
      var d = x.derniere_maj ? new Date(x.derniere_maj).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais';
      return esc(x.source === 'hubspot' ? 'HubSpot' : x.source === 'vsa' ? 'VSA' : x.source) + ' : ' + esc(d) + (x.statut === 'erreur' ? ' (erreur)' : '');
    }).join(' · ');

    // Météo équipe
    var mEq = meteos.find(function (m) { return m.cible === 'equipe'; });
    document.querySelectorAll('input[name="meteo"]').forEach(function (i) { i.checked = !!mEq && i.value === mEq.meteo; });
    $('form-meteo').commentaire.value = (mEq && mEq.commentaire) || '';
    var meteoCom = {}; meteos.forEach(function (m) { meteoCom[m.cible] = m.meteo; });

    var suivis = etat.commerciaux.filter(function (c) { return c.suivi && !c.retire; });
    var ids = new Set(suivis.map(function (c) { return String(c.hubspot_owner_id); }));
    var parSemaine = {};
    activite.forEach(function (a) {
      if (!ids.has(String(a.hubspot_owner_id))) return;
      var k = a.semaine; parSemaine[k] = parSemaine[k] || { rdv: 0, rdv_pris: 0, appels: 0 };
      parSemaine[k].rdv += a.rdv || 0; parSemaine[k].rdv_pris += a.rdv_pris || 0; parSemaine[k].appels += a.appels || 0;
    });
    var semaines = []; for (var i = NB_SEMAINES - 1; i >= 0; i--) semaines.push(P.iso(P.ajoutJours(s, -7 * i)));
    var cur = parSemaine[P.iso(s)] || { rdv: 0, rdv_pris: 0, appels: 0 };
    var prev = parSemaine[P.iso(P.ajoutJours(s, -7))] || { rdv: 0, rdv_pris: 0, appels: 0 };
    var moy = function (k) {
      var l = semaines.slice(-5, -1).map(function (w) { return (parSemaine[w] || {})[k] || 0; });
      return l.reduce(function (a, b) { return a + b; }, 0) / l.length;
    };

    // Signatures (hors centre de services Mecalux et affaires internes)
    var sigs = etat.signatures.filter(function (x) { return x.categorie === 'affaire'; });
    var mois = moisDe(s);
    var sigMois = sigs.filter(function (x) { return x.mois === mois; });
    
    var somme = function (l, k) { return l.reduce(function (a, x) { return a + (Number(x[k]) || 0); }, 0); };
    var nonDemarrees = sigMois.filter(function (x) { return !x.demarree; }).length;
    var moisPrec = P.iso(new Date(jeudi(s).getFullYear(), jeudi(s).getMonth() - 1, 15)).slice(0, 7);
    var sigMoisPrec = sigs.filter(function (x) { return x.mois === moisPrec; });
    var objEquipe = suivis.reduce(function (a, c) { return a + (objNB(c, etat.objectifs[c.hubspot_owner_id]) || 0); }, 0);
    var margeAnnee = somme(sigs, 'marge');

    var cdc = cdcMois(mois);
    var cdcMarge = cdc ? cdc.marge : null;
    $('tuiles-semaine').innerHTML =
      tuile('Appels de prospection', n0(cur.appels), tendance(cur.appels, prev.appels) + ' vs sem. préc. · moy. 4 sem. ' + n0(moy('appels'))) +
      tuile('RDV pris', n0(cur.rdv_pris), tendance(cur.rdv_pris, prev.rdv_pris) + ' vs sem. préc. · moy. ' + n0(moy('rdv_pris'))) +
      tuile('RDV faits', n0(cur.rdv), tendance(cur.rdv, prev.rdv) + ' vs sem. préc. · moy. ' + n0(moy('rdv'))) +
      tuile('Signatures du mois', n0(sigMois.length), tendance(sigMois.length, sigMoisPrec.length) + ' vs ' + esc(P.moisLabel(moisPrec + '-01')) + '') +
      tuile('CA produit des signatures du mois', eur(somme(sigMois, 'ca')), 'production à date de ces affaires') +
      tuile('Marge produite des signatures du mois', eur(somme(sigMois, 'marge')), nonDemarrees ? nonDemarrees + ' affaire(s) pas encore démarrée(s)' : 'toutes démarrées') +
      tuile('Centre de services Mecalux', cdc ? eur(cdc.ca) : '—', cdc ? 'CA produit du mois · marge ' + eur(cdcMarge) + ' (' + P.pct(cdcMarge, cdc.ca) + ' %)' : 'production du mois pas encore importée') +
      tuile('Marge du mois, tout compris', eur(somme(sigMois, 'marge') + (cdcMarge || 0)), 'signatures + centre de services Mecalux') +
      tuile('Marge produite des signatures ' + jeudi(s).getFullYear(), eur(margeAnnee), (objEquipe ? 'objectif new business ' + eur(objEquipe) + ' · ' + P.pct(margeAnnee, objEquipe) + ' % · ' : 'objectifs à saisir dans « Commerce › Objectifs et primes » · ') + n0(sigs.length) + ' signatures');

    grapheActivite(semaines, parSemaine);
    grapheSignatures(sigs, jeudi(s).getFullYear());
    tableau(suivis, activite, sigs, mois, meteoCom);
    tableSignatures();
    carteCdc(mois);
    if (err.length) P.setStatus($('st-lignes'), 'Certaines données ne sont pas encore disponibles : ' + P.errText(err[0]), 'error');
  }



  function grapheActivite(semaines, parSemaine) {
    var W = 640, H = 220, g = 28, b = 34, larg = (W - g) / semaines.length;
    var max = Math.max(4, Math.max.apply(null, semaines.map(function (w) { var x = parSemaine[w] || {}; return Math.max(x.rdv || 0, x.rdv_pris || 0); })));
    var y = function (v) { return H - b - (v / max) * (H - b - 12); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + (H + 22) + '" role="img" aria-label="RDV pris et faits par semaine">';
    [0, 0.5, 1].forEach(function (t) { var v = Math.round(max * t); svg += '<line x1="' + g + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#E7ECF3"/><text x="0" y="' + (y(v) + 4) + '">' + v + '</text>'; });
    semaines.forEach(function (w, i) {
      var x = parSemaine[w] || { rdv: 0, rdv_pris: 0, appels: 0 }, x0 = g + i * larg + larg * 0.18, bw = larg * 0.3;
      svg += '<rect x="' + x0 + '" y="' + y(x.rdv_pris) + '" width="' + bw + '" height="' + (H - b - y(x.rdv_pris)) + '" rx="2" fill="#7B9FC7"><title>' + esc(P.jour(w)) + ' : ' + x.rdv_pris + ' RDV pris</title></rect>';
      svg += '<rect x="' + (x0 + bw + 2) + '" y="' + y(x.rdv) + '" width="' + bw + '" height="' + (H - b - y(x.rdv)) + '" rx="2" fill="#354866"><title>' + esc(P.jour(w)) + ' : ' + x.rdv + ' RDV faits</title></rect>';
      var d = P.parse(w);
      svg += '<text x="' + (g + i * larg + larg / 2) + '" y="' + (H - b + 16) + '" text-anchor="middle">' + d.getDate() + '/' + (d.getMonth() + 1) + '</text>';
      svg += '<text x="' + (g + i * larg + larg / 2) + '" y="' + (H + 14) + '" text-anchor="middle" style="fill:#9A5577">' + (x.appels || 0) + '</text>';
    });
    svg += '</svg>';
    $('graphe-activite').innerHTML = '<div class="graphe">' + svg + '</div><div class="legende"><span><i style="background:#7B9FC7"></i>RDV pris</span><span><i style="background:#354866"></i>RDV faits</span><span style="color:#9A5577">chiffres en rose : appels sortants</span></div>';
  }

  function grapheSignatures(sigs, annee) {
    var W = 640, H = 220, g = 28, b = 34, larg = (W - g) / 12, mois = [];
    for (var m = 1; m <= 12; m++) mois.push(annee + '-' + String(m).padStart(2, '0'));
    var nb = mois.map(function (k) { return sigs.filter(function (x) { return x.mois === k; }).length; });
    var max = Math.max(4, Math.max.apply(null, nb));
    var y = function (v) { return H - b - (v / max) * (H - b - 12); };
    var initiales = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Signatures par mois">';
    [0, 0.5, 1].forEach(function (t) { var v = Math.round(max * t); svg += '<line x1="' + g + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#E7ECF3"/><text x="0" y="' + (y(v) + 4) + '">' + v + '</text>'; });
    nb.forEach(function (v, i) {
      var x0 = g + i * larg + larg * 0.2, bw = larg * 0.6;
      svg += '<rect x="' + x0 + '" y="' + y(v) + '" width="' + bw + '" height="' + (H - b - y(v)) + '" rx="2" fill="' + (mois[i] === $('mois-sig').value ? '#C187A1' : '#354866') + '"><title>' + esc(P.moisLabel(mois[i] + '-01')) + ' : ' + v + ' signature(s)</title></rect>';
      if (v) svg += '<text x="' + (x0 + bw / 2) + '" y="' + (y(v) - 4) + '" text-anchor="middle">' + v + '</text>';
      svg += '<text x="' + (x0 + bw / 2) + '" y="' + (H - b + 16) + '" text-anchor="middle">' + initiales[i] + '</text>';
    });
    svg += '</svg>';
    $('graphe-signatures').innerHTML = sigs.length ? '<div class="graphe">' + svg + '</div><p class="source">Hors centre de services Mecalux et affaires internes. Total ' + annee + ' : ' + sigs.length + ' affaires.</p>'
      : '<p class="vide">Les signatures VSA ne sont pas encore chargées dans le cockpit.</p>';
  }

  function tableau(suivis, activite, sigs, mois, meteoCom) {
    var s = P.iso(etat.semaine), annee = jeudi(etat.semaine).getFullYear(), part = P.partAnnee(etat.semaine);
    var parNom = {};
    sigs.forEach(function (x) { var k = cleNom(x.commercial); (parNom[k] = parNom[k] || []).push(x); });
    var lignes = suivis.map(function (c) {
      var a = c.source === 'vsa' ? null : (activite.find(function (x) { return String(x.hubspot_owner_id) === String(c.hubspot_owner_id) && x.semaine === s; }) || {});
      var l = parNom[cleNom(c.nom)] || []; delete parNom[cleNom(c.nom)];
      return { c: c, a: a, l: l, o: etat.objectifs[c.hubspot_owner_id] };
    });
    // Commerciaux qui signent dans VSA sans être suivis dans HubSpot
    Object.keys(parNom).forEach(function (k) { lignes.push({ c: { nom: parNom[k][0].commercial, hubspot_owner_id: null, hors: true }, a: null, l: parNom[k], o: null }); });

    var tot = { appels: 0, pris: 0, rdv: 0, sm: 0, mm: 0, ma: 0, obj: 0 };
    var html = lignes.map(function (x) {
      var lm = x.l.filter(function (z) { return z.mois === mois; });
      var mm = lm.reduce(function (a, z) { return a + (Number(z.marge) || 0); }, 0);
      var ma = x.l.reduce(function (a, z) { return a + (Number(z.marge) || 0); }, 0);
      var connueM = lm.some(function (z) { return z.marge != null; }), connueA = x.l.some(function (z) { return z.marge != null; });
      var dir = x.c.profil === 'directeur_agence', obj = objNB(x.c, x.o);
      var emb = x.o && x.o.marge_embarque != null ? Number(x.o.marge_embarque) : null;
      var libObj = obj == null && emb == null ? '—'
        : (obj != null ? eur(obj) + '<span class="note">new business</span>' : '') + (emb != null ? '<span class="note">embarqué ' + eur(emb) + '</span>' : '');
      if (x.a) { tot.appels += x.a.appels || 0; tot.pris += x.a.rdv_pris || 0; tot.rdv += x.a.rdv || 0; }
      tot.sm += lm.length; tot.mm += mm; tot.ma += ma; tot.obj += obj || 0;
      var id = x.c.hubspot_owner_id, m = id ? meteoCom[String(id)] : null;
      var selMeteo = id ? '<select class="meteo-ligne" data-id="' + id + '" aria-label="Météo de ' + esc(x.c.nom) + '"><option value="">—</option>' +
        Object.keys(METEOS).map(function (k) { return '<option value="' + k + '"' + (m === k ? ' selected' : '') + '>' + METEOS[k] + '</option>'; }).join('') + '</select>' : '';
      var cible = function (v, k) { return x.o && x.o[k] ? '<span class="note">obj. ' + x.o[k] + '</span>' : ''; };
      var att = obj ? P.pct(ma, obj) : null;
      var sousNom = x.c.hors ? 'non suivi dans le cockpit' : dir ? "directeur d'agence" : x.c.source === 'vsa' ? 'sans compte HubSpot' : '';
      return '<tr><td class="nom-com">' + esc(x.c.nom) + (sousNom ? '<span class="note">' + sousNom + '</span>' : '') + '</td><td>' + selMeteo + '</td>' +
        '<td>' + (x.a ? n0(x.a.appels || 0) + cible(0, 'appels_hebdo') : '—') + '</td>' +
        '<td>' + (x.a ? n0(x.a.rdv_pris || 0) : '—') + '</td>' +
        '<td>' + (x.a ? n0(x.a.rdv || 0) + cible(0, 'rdv_hebdo') : '—') + '</td>' +
        '<td>' + n0(lm.length) + '</td><td>' + (connueM ? eur(mm) : lm.length ? '<span class="alerte">à compléter</span>' : '—') + '</td><td>' + (connueA ? eur(ma) : '—') + '</td>' +
        '<td>' + libObj + '</td>' +
        '<td>' + (att != null ? '<span class="' + (att / 100 >= part ? 'ok' : 'alerte') + '">' + att + ' %</span>' + P.barre(ma, obj, part).replace('class="barre"', 'class="barre petite"') + '<span class="note">new business</span>' : '—') + '</td></tr>';
    }).join('');
    html += '<tr class="total"><td>Équipe</td><td></td><td>' + n0(tot.appels) + '</td><td>' + n0(tot.pris) + '</td><td>' + n0(tot.rdv) + '</td><td>' + n0(tot.sm) + '</td><td>' + eur(tot.mm) + '</td><td>' + eur(tot.ma) + '</td><td>' + (tot.obj ? eur(tot.obj) : '—') + '</td><td>' + (tot.obj ? P.pct(tot.ma, tot.obj) + ' %' : '—') + '</td></tr>';
    $('lignes').innerHTML = lignes.length ? html : '<tr><td colspan="10" class="muted">Aucun commercial suivi : ajoutez-les dans « Commerce › Objectifs et primes ».</td></tr>';
    $('legende-tableau').textContent = 'Activité : ' + P.semaineLabel(etat.semaine).toLowerCase() + ' · signatures : ' + P.moisLabel(mois + '-01').toLowerCase() + ' · marge année : depuis le 1er janvier ' + annee;
  }

  // Objectif de marge comparable aux signatures : global pour un directeur d'agence, new business pour un commercial.
  function objNB(c, o) {
    if (!o) return null;
    var v = o.marge_new_business;
    return v != null && v !== '' ? Number(v) : null;
  }

  function tableSignatures() {
    var m = $('mois-sig').value;
    var tout = $('sig-tout').checked;
    var cachees = etat.signatures.filter(function (x) { return x.mois === m && x.categorie !== 'affaire'; }).length;
    $('sig-tout-nb').textContent = cachees ? '(' + cachees + ')' : '';
    var l = etat.signatures.filter(function (x) { return x.mois === m && (tout || x.categorie === 'affaire'); }).sort(function (a, b) { return a.code < b.code ? 1 : -1; });
    var cat = { cdc_mecalux: 'CDC Mecalux', interne: 'interne' };
    $('sig-lignes').innerHTML = l.length ? l.map(function (x) {
      return '<tr><td>' + esc(x.code) + (cat[x.categorie] ? '<span class="note">' + cat[x.categorie] + '</span>' : '') + '</td><td>' + esc(x.commercial) + '</td><td>' + esc(x.client) + '</td>' +
        '<td style="white-space: normal; min-width: 180px">' + esc(x.titre) + '</td><td>' + esc(x.consultant || '—') + '</td>' +
        '<td>' + (x.debut ? esc(P.parse(x.debut).toLocaleDateString('fr-FR')) : '—') + '</td><td>' + eur(x.tjm_vente) + '</td><td>' + eur(x.tjm_achat) + '</td><td>' + eur(x.marge_jour) + '</td>' +
        '<td>' + n0(x.jours) + '</td><td>' + eur(x.ca) + '</td><td>' + (x.demarree ? eur(x.marge) : '<span class="note">pas démarrée</span>') + '</td></tr>';
    }).join('') : '<tr><td colspan="12" class="muted">Aucune signature chargée pour ce mois.</td></tr>';
  }

  // Centre de services Mecalux (BP) : affaires recréées par projet pour la facturation, comptées en production et non en signatures.
  function cdcMois(mois) {
    var m = Number(mois.slice(5, 7)), l = etat.cdc.filter(function (x) { return x.mois === m; });
    if (!l.length) return null;
    var r = { ca: 0, marge: 0, jf: 0, javv: 0, aff: {} };
    l.forEach(function (x) {
      var ca = Number(x.ca) || 0, mg = Number(x.marge) || 0, j = Number(x.jours) || 0;
      r.ca += ca; r.marge += mg;
      if (x.nature_ligne === 'collaborateur') { if (ca > 0) r.jf += j; else r.javv += j; }
      var a = r.aff[x.affaire] = r.aff[x.affaire] || { objet: x.objet, jours: 0, ca: 0, marge: 0 };
      a.ca += ca; a.marge += mg; if (x.nature_ligne === 'collaborateur') a.jours += j;
    });
    return r;
  }
  function carteCdc(mois) {
    var el = $('cdc'), x = cdcMois(mois);
    if (!x) { el.innerHTML = '<p class="vide">Pas encore de production Mecalux pour ' + esc(P.moisLabel(mois + '-01').toLowerCase()) + ' : importez la production mensuelle VSA.</p>'; return; }
    var prec = cdcMois(P.iso(new Date(+mois.slice(0, 4), +mois.slice(5, 7) - 2, 15)).slice(0, 7));
    el.innerHTML = '<div class="grille">' +
      tuile('CA produit', eur(x.ca), prec ? tendance(x.ca, prec.ca).replace('</span>', ' €</span>') + ' vs mois préc.' : '') +
      tuile('Marge', eur(x.marge), P.pct(x.marge, x.ca) + ' % du CA' + (prec ? ' · ' + P.pct(prec.marge, prec.ca) + ' % le mois préc.' : '')) +
      tuile('Jours facturables', n0(x.jf), 'CRA du mois') +
      tuile('Jours AVV & R&D', n0(x.javv), '<span class="' + (prec && x.javv > prec.javv ? 'alerte' : '') + '">non facturés, au coût</span>' + (prec ? ' · ' + n0(prec.javv) + ' le mois préc.' : '')) +
      '</div><div class="tableau"><table><thead><tr><th>Projet</th><th>Affaire</th><th>Jours</th><th>CA</th><th>Marge</th></tr></thead><tbody>' +
      Object.keys(x.aff).sort(function (a, b) { return x.aff[b].ca - x.aff[a].ca; }).map(function (k) {
        var a = x.aff[k];
        return '<tr><td>' + esc(a.objet || '') + '</td><td>' + esc(k) + '</td><td>' + n0(a.jours) + '</td><td>' + eur(a.ca) + '</td><td>' + eur(a.marge) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="source">Depuis le BP (production mensuelle VSA, achats et RFA) : toutes les affaires Mecalux du mois. Les affaires CDC ne comptent pas comme nouvelles signatures.</p>';
  }

  async function enregistrerMeteo(e) {
    e.preventDefault();
    var f = $('form-meteo'), choix = f.querySelector('input[name="meteo"]:checked'), st = $('st-meteo');
    if (!choix) { P.setStatus(st, 'Choisissez une météo.', 'error'); return; }
    var r = await db.from('meteo_hebdo').upsert({ semaine: P.iso(etat.semaine), cible: 'equipe', meteo: choix.value, commentaire: f.commentaire.value.trim() || null, maj_le: new Date().toISOString() }, { onConflict: 'semaine,cible' });
    P.setStatus(st, r.error ? P.errText(r.error) : 'Météo enregistrée.', r.error ? 'error' : 'ok');
  }

  async function meteoLigne(sel) {
    var st = $('st-lignes'), cible = sel.dataset.id, s = P.iso(etat.semaine), r;
    if (!sel.value) r = await db.from('meteo_hebdo').delete().eq('semaine', s).eq('cible', cible);
    else r = await db.from('meteo_hebdo').upsert({ semaine: s, cible: cible, meteo: sel.value, maj_le: new Date().toISOString() }, { onConflict: 'semaine,cible' });
    P.setStatus(st, r.error ? P.errText(r.error) : 'Météo enregistrée.', r.error ? 'error' : 'ok');
  }

  async function majHubspot() {
    var b = $('maj-hubspot'), st = $('st-meteo');
    b.disabled = true; P.setStatus(st, 'Mise à jour HubSpot en cours (une à deux minutes)…');
    try {
      var r = await db.functions.invoke('sync-hubspot', { body: { semaines: 6 } });
      if (r.error) {
        var msg = r.error.message;
        try { var corps = await r.error.context.json(); msg = corps.erreur || msg; } catch (e2) { /* réponse non JSON */ }
        throw new Error(msg);
      }
      P.setStatus(st, 'HubSpot à jour : ' + ((r.data && r.data.message) || 'ok') + '.', 'ok');
      chargerCommerce();
    } catch (err) { P.setStatus(st, err.message || P.errText(err), 'error'); }
    b.disabled = false;
  }

  // ======================= Autres rubriques =======================
  // Chaque indicateur est lu dans la table « indicateurs » (domaine, clé, période). Sans donnée : tuile « à brancher ».
  var RUBRIQUES = {
    rh: { titre: 'Bilan RH de la semaine', source: 'Boond (jeton à déposer sur le MCP Harington)', periode: 'semaine', indicateurs: [
      { cle: 'entretiens_rh', nom: "Entretiens RH" },
      { cle: 'recrutements', nom: 'Recrutements' },
      { cle: 'besoins_travailles', nom: 'Besoins travaillés' },
      { cle: 'cv_qualifies', nom: 'CV qualifiés' },
      { cle: 'presentes_clients', nom: 'Présentés chez des clients' },
      { cle: 'signatures_candidats', nom: 'Signatures de candidats sourcés', note: 'affaires internes et externes' }
    ] },
    production: { titre: 'Production du mois', source: 'VSA (activité, CRA)', periode: 'mois', indicateurs: [
      { cle: 'intercontrat_jours', nom: 'Jours d’intercontrat (internes)', unite: 'j' },
      { cle: 'intercontrat_consultants', nom: 'Internes en intercontrat' },
      { cle: 'consultants_mission', nom: 'Consultants en mission' },
      { cle: 'cra_valides', nom: 'CRA validés', unite: '%' }
    ] },
    finance: { titre: 'Finance du mois', source: 'VSA (facturation) — importez la « Rentabilité des contrats » dans Imports VSA pour le détail', periode: 'mois', indicateurs: [
      { cle: 'ca_facture', nom: 'CA facturé', unite: '€' },
      { cle: 'encours_clients', nom: 'Encours clients', unite: '€' },
      { cle: 'factures_retard', nom: 'Factures échues non réglées' },
      { cle: 'montant_retard', nom: 'Montant échu', unite: '€' }
    ] },
    achats: { titre: 'Achats du mois', source: 'VSA (achats)', periode: 'mois', indicateurs: [
      { cle: 'sous_traitants_actifs', nom: 'Sous-traitants en mission' },
      { cle: 'achats_stt', nom: 'Achats de sous-traitance', unite: '€' },
      { cle: 'factures_fournisseurs_attente', nom: 'Factures fournisseurs en attente' }
    ] },
    adv: { titre: 'ADV', source: 'VSA (affaires, bons de commande)', periode: 'mois', indicateurs: [
      { cle: 'affaires_creees', nom: 'Affaires créées' },
      { cle: 'bdc_manquants', nom: 'Affaires sans bon de commande' },
      { cle: 'affaires_a_renouveler', nom: 'Affaires à renouveler (fin < 60 j)' }
    ] },
    direction_technique: { titre: 'Direction technique', source: 'VSA (forfaits) et suivi des chefs de projet', periode: 'mois', indicateurs: [
      { cle: 'forfaits_en_cours', nom: 'Forfaits en cours' },
      { cle: 'forfaits_ca', nom: 'CA forfaits en cours', unite: '€' },
      { cle: 'jalons_retard', nom: 'Jalons en retard' }
    ] }
  };
  function fmt(v, u) { return u === '€' ? eur(v) : u === '%' ? n0(v) + ' %' : u === 'j' ? n0(v) + ' j' : n0(v); }

  // Finance : rentabilité des contrats importée depuis VSA (Imports VSA).
  async function finance(el, cle) {
    var annee = jeudi(etat.semaine).getFullYear();
    var r = await Promise.all([
      db.from('finance_mensuel').select('*').eq('annee', annee).order('mois'),
      db.from('finance_clients').select('*').eq('annee', annee).order('ca_production', { ascending: false }).limit(12),
      db.from('finance_contrats').select('*').eq('annee', annee).lt('marge_production', 0).order('marge_production').limit(12),
      db.from('imports').select('fichier, importe_le').eq('type', 'rentabilite').eq('statut', 'ok').order('importe_le', { ascending: false }).limit(1)
    ]);
    if (charges.finance !== cle) return;
    var mois = r[0].data || [];
    if (!mois.length) return false;
    var S = function (k) { return mois.reduce(function (a, x) { return a + (Number(x[k]) || 0); }, 0); };
    var pc = function (a, b) { return b ? (a / b * 100).toFixed(1).replace('.', ',') + ' %' : '—'; };
    var NOMS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    var imp = (r[3].data || [])[0];
    var html = '<div class="carte"><div class="ligne-titre"><h2>Finance ' + annee + '</h2><span class="muted small">cumul janvier → ' + NOMS[mois[mois.length - 1].mois - 1] + (imp ? ' · import du ' + esc(new Date(imp.importe_le).toLocaleDateString('fr-FR')) : '') + '</span></div>' +
      '<div class="grille">' +
      tuile('CA de production', eur(S('ca_production')), n0(Math.max.apply(null, mois.map(function (x) { return x.contrats; }))) + ' contrats actifs au plus') +
      tuile('Marge de production', eur(S('marge_production')), 'rentabilité ' + pc(S('marge_production'), S('ca_production'))) +
      tuile('CA facturé', eur(S('ca_facture')), 'marge ' + eur(S('marge')) + ' · ' + pc(S('marge'), S('ca_facture'))) +
      tuile('PCA / FAE', eur(S('pca_fae')), S('pca_fae') < 0 ? 'factures à établir (produit non facturé)' : 'produits constatés d\'avance') +
      '</div>';
    // Graphe : CA de production et CA facturé par mois, rentabilité en texte
    var W = 640, H = 230, g = 40, b = 34, larg = (W - g) / mois.length;
    var max = Math.max.apply(null, mois.map(function (x) { return Math.max(Number(x.ca_production) || 0, Number(x.ca_facture) || 0); })) || 1;
    var y = function (v) { return H - b - (Math.max(0, v) / max) * (H - b - 14); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + (H + 22) + '" role="img" aria-label="CA de production et CA facturé par mois">';
    [0, 0.5, 1].forEach(function (t) { var v = max * t; svg += '<line x1="' + g + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#E7ECF3"/><text x="0" y="' + (y(v) + 4) + '">' + n0(v / 1000) + ' k€</text>'; });
    mois.forEach(function (x, i) {
      var x0 = g + i * larg + larg * 0.16, bw = larg * 0.32, cp = Number(x.ca_production) || 0, cf = Number(x.ca_facture) || 0;
      svg += '<rect x="' + x0 + '" y="' + y(cp) + '" width="' + bw + '" height="' + (H - b - y(cp)) + '" rx="2" fill="#354866"><title>' + NOMS[x.mois - 1] + ' : CA de production ' + eur(cp) + '</title></rect>';
      svg += '<rect x="' + (x0 + bw + 2) + '" y="' + y(cf) + '" width="' + bw + '" height="' + (H - b - y(cf)) + '" rx="2" fill="#7B9FC7"><title>' + NOMS[x.mois - 1] + ' : CA facturé ' + eur(cf) + '</title></rect>';
      svg += '<text x="' + (g + i * larg + larg / 2) + '" y="' + (H - b + 16) + '" text-anchor="middle">' + NOMS[x.mois - 1] + '</text>';
      svg += '<text x="' + (g + i * larg + larg / 2) + '" y="' + (H + 14) + '" text-anchor="middle" style="fill:#9A5577">' + (cp ? Math.round((Number(x.marge_production) || 0) / cp * 100) + ' %' : '') + '</text>';
    });
    svg += '</svg>';
    html += '<div class="graphe">' + svg + '</div><div class="legende"><span><i style="background:#354866"></i>CA de production</span><span><i style="background:#7B9FC7"></i>CA facturé</span><span style="color:#9A5577">en rose : rentabilité de production</span></div>';
    html += '<div class="tableau"><table><thead><tr><th>Mois</th><th>CA production</th><th>Marge production</th><th>Rentabilité</th><th>CA facturé</th><th>Marge</th><th>PCA / FAE</th></tr></thead><tbody>' +
      mois.map(function (x) { return '<tr><td>' + NOMS[x.mois - 1] + '</td><td>' + eur(x.ca_production) + '</td><td>' + eur(x.marge_production) + '</td><td>' + pc(Number(x.marge_production), Number(x.ca_production)) + '</td><td>' + eur(x.ca_facture) + '</td><td>' + eur(x.marge) + '</td><td>' + eur(x.pca_fae) + '</td></tr>'; }).join('') +
      '<tr class="total"><td>Total</td><td>' + eur(S('ca_production')) + '</td><td>' + eur(S('marge_production')) + '</td><td>' + pc(S('marge_production'), S('ca_production')) + '</td><td>' + eur(S('ca_facture')) + '</td><td>' + eur(S('marge')) + '</td><td>' + eur(S('pca_fae')) + '</td></tr></tbody></table></div>' +
      '<p class="source">Source : export VSA « Rentabilité des contrats », importé dans Imports VSA. Le dernier mois peut être incomplet (CRA en cours).</p></div>';
    var cl = r[1].data || [], neg = r[2].data || [];
    html += '<div class="colonnes"><div class="carte"><h2>Premiers clients</h2><div class="tableau"><table><thead><tr><th>Client</th><th>CA production</th><th>Marge</th><th>Rentab.</th></tr></thead><tbody>' +
      cl.map(function (x) { return '<tr><td>' + esc(x.client) + '<span class="note">' + n0(x.contrats) + ' contrat(s)</span></td><td>' + eur(x.ca_production) + '</td><td>' + eur(x.marge_production) + '</td><td>' + pc(Number(x.marge_production), Number(x.ca_production)) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="carte"><h2>Contrats en perte</h2><div class="tableau"><table><thead><tr><th>Contrat</th><th>Commercial</th><th>CA production</th><th>Marge</th></tr></thead><tbody>' +
      (neg.length ? neg.map(function (x) { return '<tr><td>' + esc(x.affaire) + '<span class="note">' + esc((x.client || '') + ' · ' + (x.libelle || '')) + '</span></td><td>' + esc(x.commercial || '') + '</td><td>' + eur(x.ca_production) + '</td><td><span class="alerte">' + eur(x.marge_production) + '</span></td></tr>'; }).join('') : '<tr><td colspan="4" class="muted">Aucun.</td></tr>') +
      '</tbody></table></div></div></div>';
    el.innerHTML = html;
    return true;
  }

  // Production : rentabilité des collaborateurs importée depuis VSA (Indicateurs sur activité).
  async function production(el, cle) {
    var r = await Promise.all([
      db.from('activite_collaborateurs').select('*').limit(2000),
      db.from('imports').select('fichier, importe_le, periode_debut, periode_fin').eq('type', 'activite').eq('statut', 'ok').order('importe_le', { ascending: false }).limit(1)
    ]);
    if (charges.production !== cle) return;
    var l = r[0].data || [], imp = (r[1].data || [])[0];
    if (!l.length) return false;
    var nb = function (v) { return Number(v) || 0; }, S = function (a, k) { return a.reduce(function (t, x) { return t + nb(x[k]); }, 0); };
    var pc = function (a, b) { return b ? (a / b * 100).toFixed(1).replace('.', ',') + ' %' : '—'; };
    var stt = l.filter(function (x) { return x.sous_traitant; });
    var sal = l.filter(function (x) { return !x.sous_traitant && x.statut !== 'non_productif'; });
    var np = l.filter(function (x) { return !x.sous_traitant && x.statut === 'non_productif'; });
    var jc = S(sal, 'jours_client'), jh = S(sal, 'jours_hors_activite'), ji = S(sal, 'jours_interne');
    var periode = imp && imp.periode_debut ? 'du ' + P.parse(imp.periode_debut).toLocaleDateString('fr-FR') + ' au ' + P.parse(imp.periode_fin).toLocaleDateString('fr-FR') : '';
    var html = '<div class="carte"><div class="ligne-titre"><h2>Production et rentabilité des collaborateurs</h2><span class="muted small">' + esc(periode) + (imp ? ' · import du ' + esc(new Date(imp.importe_le).toLocaleDateString('fr-FR')) : '') + '</span></div>' +
      '<h3 style="margin: 0">Productifs : ' + n0(sal.length) + ' salariés et ' + n0(stt.length) + ' sous-traitants</h3><div class="grille">' +
      tuile('Taux d\'activité des salariés productifs', pc(jc, jc + ji + jh), n0(jc) + ' j client · ' + n0(ji) + ' j projets internes · ' + n0(jh) + ' j intercontrat') +
      tuile('Coût de l\'intercontrat', eur(S(sal, 'cout_hors_activite')), n0(sal.filter(function (x) { return nb(x.jours_hors_activite) > 0; }).length) + ' salariés concernés') +
      tuile('Marge des salariés productifs', eur(S(sal, 'mb')), 'CA ' + eur(S(sal, 'ca')) + ' · ' + pc(S(sal, 'mb'), S(sal, 'ca'))) +
      tuile('Marge des sous-traitants', eur(S(stt, 'mb')), pc(S(stt, 'mb'), S(stt, 'ca')) + ' du CA') +
      '</div><h3 style="margin: 8px 0 0">Non productifs : ' + n0(np.length) + ' salariés</h3><div class="grille">' +
      tuile('Coût des non productifs', eur(S(np, 'cout')), np.length ? 'fonctions support et siège' : 'aucun collaborateur classé non productif') +
      tuile('Marge totale', eur(S(l, 'mb')), 'productifs + sous-traitants − non productifs · ' + pc(S(l, 'mb'), S(l, 'ca'))) +
      '</div><p class="source">Source : export VSA « Indicateurs sur activité ». Taux d\'activité = jours client / (jours client + projets internes + intercontrat), congés exclus. Classement productif / non productif : <a href="collaborateurs.html">Pilotage › Collaborateurs</a>.</p></div>';
    // Par entité
    var ent = {};
    l.forEach(function (x) { if (x.statut === 'non_productif' && !x.sous_traitant) return; var k = x.entite || '—', e = ent[k] = ent[k] || { n: 0, jc: 0, jh: 0, ca: 0, mb: 0, ch: 0 }; e.n++; e.jc += nb(x.jours_client); if (!x.sous_traitant) e.jh += nb(x.jours_hors_activite) + nb(x.jours_interne); e.ca += nb(x.ca); e.mb += nb(x.mb); e.ch += nb(x.cout_hors_activite); });
    html += '<div class="carte"><h2>Par entité (productifs)</h2><div class="tableau"><table><thead><tr><th>Entité</th><th>Collaborateurs</th><th>Jours client</th><th>Jours internes et intercontrat</th><th>Taux d\'activité</th><th>CA</th><th>Marge</th><th>% marge</th><th>Coût intercontrat</th></tr></thead><tbody>' +
      Object.keys(ent).sort(function (a, b) { return ent[b].ca - ent[a].ca; }).map(function (k) { var e = ent[k]; return '<tr><td>' + esc(k) + '</td><td>' + n0(e.n) + '</td><td>' + n0(e.jc) + '</td><td>' + n0(e.jh) + '</td><td>' + pc(e.jc, e.jc + e.jh) + '</td><td>' + eur(e.ca) + '</td><td>' + eur(e.mb) + '</td><td>' + pc(e.mb, e.ca) + '</td><td>' + eur(e.ch) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
    // Intercontrat et collaborateurs en perte
    var inter = sal.filter(function (x) { return nb(x.jours_hors_activite) > 0; }).sort(function (a, b) { return nb(b.cout_hors_activite) - nb(a.cout_hors_activite); }).slice(0, 15);
    var perte = l.filter(function (x) { return nb(x.mb) < 0 && x.statut !== 'non_productif'; }).sort(function (a, b) { return nb(a.mb) - nb(b.mb); }).slice(0, 15);
    html += '<div class="colonnes"><div class="carte"><h2>Intercontrat (salariés productifs)</h2><div class="tableau"><table><thead><tr><th>Collaborateur</th><th>Jours d\'intercontrat</th><th>Jours client</th><th>Coût</th></tr></thead><tbody>' +
      inter.map(function (x) { return '<tr><td>' + esc(x.collaborateur) + '<span class="note">' + esc(x.entite || '') + '</span></td><td>' + n0(x.jours_hors_activite) + '</td><td>' + n0(x.jours_client) + '</td><td><span class="alerte">' + eur(x.cout_hors_activite) + '</span></td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="carte"><h2>Productifs à marge négative</h2><div class="tableau"><table><thead><tr><th>Collaborateur</th><th>CA</th><th>Marge</th></tr></thead><tbody>' +
      perte.map(function (x) { return '<tr><td>' + esc(x.collaborateur) + '<span class="note">' + esc((x.sous_traitant ? 'sous-traitant · ' : '') + (x.clients || 'sans client')) + '</span></td><td>' + eur(x.ca) + '</td><td><span class="alerte">' + eur(x.mb) + '</span></td></tr>'; }).join('') + '</tbody></table></div></div></div>';
    html += '<div class="carte"><div class="ligne-titre"><h2>Non productifs</h2><a class="small" href="collaborateurs.html">Modifier le classement</a></div><div class="tableau"><table><thead><tr><th>Collaborateur</th><th>Fonction</th><th>Entité</th><th>Coût</th><th>Classement</th></tr></thead><tbody>' +
      (np.length ? np.sort(function (a, b) { return nb(b.cout) - nb(a.cout); }).map(function (x) { return '<tr><td>' + esc(x.collaborateur) + '</td><td>' + esc(x.fonction || '—') + '</td><td>' + esc(x.entite || '') + '</td><td>' + eur(x.cout) + '</td><td>' + (x.statut_source === 'auto' ? '<span class="alerte">proposé, à valider</span>' : 'validé') + '</td></tr>'; }).join('') : '<tr><td colspan="5" class="muted">Aucun.</td></tr>') +
      '</tbody></table></div></div>';
    el.innerHTML = html;
    return true;
  }

  async function rubrique(nom) {
    var R = RUBRIQUES[nom], el = $('p-' + nom);
    var periode = R.periode === 'semaine' ? P.iso(etat.semaine) : moisDe(etat.semaine) + '-01';
    var cle = nom + '|' + periode;
    if (charges[nom] === cle) return;
    charges[nom] = cle;
    el.innerHTML = '<div class="carte"><p class="muted">Chargement…</p></div>';
    if (nom === 'finance' && await finance(el, cle)) return;
    if (nom === 'production' && await production(el, cle)) return;
    var r = await db.from('indicateurs').select('*').eq('domaine', nom).lte('periode', periode).order('periode', { ascending: false }).limit(200);
    var rows = r.data || [];
    var tuiles = R.indicateurs.map(function (ind) {
      var x = rows.find(function (z) { return z.cle === ind.cle; });
      if (!x) return tuile(ind.nom, '—', 'à brancher' + (ind.note ? ' · ' + esc(ind.note) : ''), 'a-brancher');
      var ancien = x.periode !== periode;
      var prec = rows.find(function (z) { return z.cle === ind.cle && z.periode < x.periode; });
      return tuile(ind.nom, fmt(x.valeur, ind.unite || x.unite), (prec ? tendance(Number(x.valeur), Number(prec.valeur)) + ' vs période préc. · ' : '') +
        (ancien ? '<span class="alerte">au ' + esc(P.parse(x.periode).toLocaleDateString('fr-FR')) + '</span>' : esc(ind.note || '')));
    }).join('');
    var details = rows.filter(function (z) { return z.periode === periode && z.detail && Array.isArray(z.detail.lignes); });
    var lib = R.periode === 'semaine' ? P.semaineLabel(etat.semaine) : P.moisLabel(periode);
    var majs = rows.filter(function (z) { return z.periode === periode; }).map(function (z) { return z.maj_le; }).sort().pop();
    el.innerHTML = '<div class="carte"><div class="ligne-titre"><h2>' + esc(R.titre) + '</h2><span class="muted small">' + esc(lib) + '</span></div>' +
      '<div class="grille">' + tuiles + '</div>' +
      '<p class="source">Source : ' + esc(R.source) + (majs ? ' · mis à jour le ' + esc(new Date(majs).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })) : ' · pas encore de chargement pour cette période') + '</p></div>' +
      details.map(function (z) {
        var cols = Object.keys(z.detail.lignes[0] || {});
        return '<div class="carte"><h3>' + esc(z.libelle) + '</h3><div class="tableau"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          z.detail.lignes.map(function (l) { return '<tr>' + cols.map(function (c) { return '<td>' + esc(typeof l[c] === 'number' ? n0(l[c]) : l[c]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></div>';
      }).join('') +
      (nom === 'rh' && !rows.length ? '<div class="bandeau">Le bilan RH sera alimenté depuis Boond (entretiens, recrutements, besoins, CV qualifiés, présentations clients, signatures de candidats sourcés). Il reste à déposer le jeton Boond sur le MCP Harington pour brancher ces chiffres.</div>' : '');
  }

  // ======================= Démarrage =======================
  async function demarrer() {
    var a = await P.acces('pilotage/index.html', { admin: true });
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    var q = new URLSearchParams(location.search).get('semaine');
    etat.semaine = P.lundi(q || new Date());
    $('semaine').value = P.iso(etat.semaine);
    var changer = function (d) {
      etat.semaine = P.lundi(d); $('semaine').value = P.iso(etat.semaine);
      charges = {}; chargerCommerce();
      var actif = document.querySelector('.onglets button[aria-selected="true"]').dataset.onglet;
      if (actif !== 'commerce') rubrique(actif);
    };
    $('semaine').addEventListener('change', function () { if (this.value) changer(this.value); });
    $('prec').addEventListener('click', function () { changer(P.ajoutJours(etat.semaine, -7)); });
    $('suiv').addEventListener('click', function () { changer(P.ajoutJours(etat.semaine, 7)); });
    $('mois-sig').addEventListener('change', function () { this.dataset.auto = '0'; tableSignatures(); grapheSignatures(etat.signatures.filter(function (x) { return x.categorie === 'affaire'; }), jeudi(etat.semaine).getFullYear()); });
    $('sig-tout').addEventListener('change', tableSignatures);
    $('form-meteo').addEventListener('submit', enregistrerMeteo);
    $('maj-hubspot').addEventListener('click', majHubspot);
    $('lignes').addEventListener('change', function (e) { if (e.target.matches('select.meteo-ligne')) meteoLigne(e.target); });
    document.querySelectorAll('.onglets button').forEach(function (b) { b.addEventListener('click', function () { onglet(b.dataset.onglet); }); });
    await chargerCommerce();
    var dernier = new URLSearchParams(location.search).get('onglet');
    if (!dernier) { try { dernier = localStorage.getItem('cockpit-onglet'); } catch (e) { /* stockage indisponible */ } }
    if (dernier && RUBRIQUES[dernier]) onglet(dernier);
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
