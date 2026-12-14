// Commerce — objectifs et primes : suivi budget par commercial, objectifs annuels, ajout et retrait de commerciaux (réservé à l'admin).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { annee: new Date().getFullYear(), commerciaux: [], objectifs: {}, arretes: [], nomsVsa: [] };
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var CHAMPS_ARRETE = ['realise_embarque', 'realise_newbiz', 'proj_embarque', 'proj_newbiz', 'ca_prod_embarque', 'ca_prod_newbiz', 'montant_avance', 'montant_verse_estime'];

  function cleNom(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').sort().join(' ');
  }
  function joli(s) { return String(s || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
  function pc(a, b) { return b ? Math.round(a / b * 100) + ' %' : '—'; }
  function pc2(v) { return v == null ? '—' : (Number(v) * 100).toFixed(2).replace('.', ',') + ' %'; }
  function num(v) { return v === '' || v == null ? null : Number(v); }
  function equipe() { return etat.commerciaux.filter(function (c) { return c.suivi && !c.retire; }); }

  async function charger() {
    $('t-annee').textContent = etat.annee;
    var r = await Promise.all([
      db.from('commerciaux').select('*').order('nom'),
      db.from('objectifs_commerciaux').select('*').eq('annee', etat.annee),
      db.from('suivi_budget').select('*').eq('annee', etat.annee).order('date_arrete', { ascending: false }),
      db.from('signatures_vsa').select('commercial').eq('annee', etat.annee),
      db.from('bp_commercial_mois').select('*').eq('annee', etat.annee),
      db.from('agences').select('*'),
      db.from('agence_membres').select('agence, nom')
    ]);
    etat.agences = r[5].data || []; etat.membres = r[6].data || [];
    etat.bp = (r[4].data || []).map(function (x) { x.cle = cleNom(x.commercial); x.agence = agenceDe(x.commercial); x.ca = Number(x.ca) || 0; x.marge = Number(x.marge) || 0; return x; });
    etat.moisBp = Math.max.apply(null, etat.bp.map(function (x) { return x.mois; }).concat([0]));
    if (r[0].error) { P.setStatus($('st-obj'), P.errText(r[0].error), 'error'); return; }
    etat.commerciaux = r[0].data || [];
    etat.objectifs = {}; (r[1].data || []).forEach(function (o) { etat.objectifs[o.hubspot_owner_id] = o; });
    etat.arretes = r[2].data || [];
    var connus = new Set(etat.commerciaux.map(function (c) { return cleNom(c.nom); })), vus = {};
    (r[3].data || []).forEach(function (x) { var k = cleNom(x.commercial); if (x.commercial && !vus[k]) vus[k] = x.commercial; });
    etat.nomsVsa = Object.keys(vus).filter(function (k) { return !connus.has(k); }).map(function (k) { return joli(vus[k]); }).sort();
    listeSuivi(); vueEquipe(); tableObjectifs(); listes();
  }

  // ======================= Suivi budget =======================
  function listeSuivi() {
    var sel = $('sb-com'), avant = sel.value;
    var l = equipe().slice().sort(function (a, b) { return a.nom.localeCompare(b.nom); });
    sel.innerHTML = l.map(function (c) { return '<option value="' + c.hubspot_owner_id + '">' + esc(c.nom) + '</option>'; }).join('');
    if (avant && l.some(function (c) { return String(c.hubspot_owner_id) === avant; })) sel.value = avant;
    listeDates();
  }
  function listeDates() {
    var id = $('sb-com').value, sel = $('sb-date');
    var l = etat.arretes.filter(function (a) { return String(a.hubspot_owner_id) === id; }), h = '';
    for (var m = etat.moisBp; m >= 1; m--) h += '<option value="auto-' + m + '">fin ' + MOIS[m - 1] + ' (calculé)</option>';
    h += l.map(function (a) { return '<option value="' + a.date_arrete + '">' + P.parse(a.date_arrete).toLocaleDateString('fr-FR') + ' (saisi)</option>'; }).join('');
    sel.innerHTML = h || '<option value="">—</option>';
    suiviBudget();
  }
  function tuileS(nom, v, sous, cls) {
    return '<div class="tuile"><span class="nom">' + esc(nom) + '</span><span class="valeur ' + (cls || '') + '">' + v + '</span><span class="cible">' + (sous || '') + '</span></div>';
  }

  function suiviBudget() {
    var id = $('sb-com').value, c = etat.commerciaux.find(function (x) { return String(x.hubspot_owner_id) === id; });
    var choix = $('sb-date').value, auto = /^auto-/.test(choix);
    var o = etat.objectifs[id], a = auto ? (c && arreteAuto(c, Number(choix.slice(5)))) : etat.arretes.find(function (x) { return String(x.hubspot_owner_id) === id && x.date_arrete === choix; });
    $('saisie-qui').textContent = c ? '— ' + c.nom : '';
    prerempliSaisie(auto ? null : a);
    var el = $('sb');
    if (!c) { el.innerHTML = '<p class="vide">Aucun commercial dans l\'équipe.</p>'; return; }
    var sansObj = !o || (o.marge_embarque == null && o.marge_new_business == null && o.marge_annuelle == null);
    if (sansObj && !a) { el.innerHTML = '<p class="vide">Pas d\'objectif ni de production ' + etat.annee + ' pour ' + esc(c.nom) + '.</p>'; return; }
    o = o || {};
    if (!a) { el.innerHTML = '<p class="vide">Aucune production ' + etat.annee + ' au nom de ' + esc(c.nom) + ' dans le BP. Importez la production mensuelle, ou ouvrez « Saisir un arrêté ».</p>'; return; }

    var oe = Number(o.marge_embarque) || 0, on = Number(o.marge_new_business) || 0, ot = (oe + on) || Number(o.marge_annuelle) || 0;
    var re = Number(a.realise_embarque) || 0, rn = Number(a.realise_newbiz) || 0, rt = re + rn;
    var pe = Number(a.proj_embarque) || 0, pn = Number(a.proj_newbiz) || 0, pt = pe + pn;
    var html = '<p class="small muted" style="margin: 0">' + esc(c.nom) + (c.profil === 'directeur_agence' ? " · directeur d'agence" : '') + ' · arrêté au ' + esc(P.parse(a.date_arrete).toLocaleDateString('fr-FR')) +
      (a.perimetre ? ' · ' + esc(a.perimetre) : '') + (a.source ? ' · ' + esc(a.source) : '') + (sansObj ? ' · <span class="alerte">pas d\'objectif ' + etat.annee + '</span>' : '') + '</p>', ligne;

    if (o.mode_remuneration === 'commission') {
      var te = num(o.taux_commission_embarque), tn = num(o.taux_commission_newbiz), sansTaux = te == null && tn == null;
      te = te || 0; tn = tn || 0;
      var ce = re * te, cn = rn * tn, pce = pe * te, pcn = pn * tn;
      ligne = function (lib, ob, r, t, m, p, pp, cls) {
        return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + lib + '</td><td>' + eur(ob) + '</td><td>' + eur(r) + '</td><td>' + pc(r, ob) + '</td><td>' + (t != null && !sansTaux ? pc2(t) : '') + '</td><td>' + (sansTaux ? '—' : eur(m)) + '</td><td>' + eur(p) + '</td><td>' + pc(p, ob) + '</td><td>' + (sansTaux ? '—' : eur(pp)) + '</td></tr>';
      };
      var avM = Number(o.avance_mensuelle) || 0, av = Number(a.montant_avance) || 0, vs = Number(a.montant_verse_estime) || 0;
      html += '<div class="tableau"><table><thead><tr><th>Affaires</th><th>Objectif</th><th>Réalisé</th><th>% réalisé</th><th>Commission</th><th>Montant atteint YTD</th><th>Proj. réalisé 12 mois</th><th>Proj. % réalisé</th><th>Proj. commission</th></tr></thead><tbody>' +
        ligne('Embarqué', num(o.marge_embarque), re, te, ce, pe, pce) + ligne('New business', num(o.marge_new_business), rn, tn, cn, pn, pcn) + ligne('Total', ot, rt, null, ce + cn, pt, pce + pcn, 'total') + '</tbody></table></div>';
      html += sansTaux ? '<p class="vide">Pas de taux de commission défini : la rémunération variable n\'est pas calculée.</p>' :
        '<div class="grille">' +
        tuileS('Commission atteinte à date', eur(ce + cn), 'avancé ' + eur(av) + (avM ? ' (' + eur(avM) + ' / mois)' : '')) +
        tuileS('Écart à date', eur(ce + cn - av), (ce + cn - av) >= 0 ? 'à verser' : 'avancé en trop', (ce + cn - av) >= 0 ? '' : 'alerte') +
        tuileS('Commission projetée 12 mois', eur(pce + pcn), 'versé estimé ' + eur(vs)) +
        tuileS('Écart projeté', eur(pce + pcn - vs), (pce + pcn - vs) >= 0 ? 'à verser en fin d\'année' : 'avancé en trop', (pce + pcn - vs) >= 0 ? '' : 'alerte') +
        '</div>';
    } else {
      var seuil = o.seuil_atteinte != null ? Number(o.seuil_atteinte) : 0.7, cible = ot * seuil, ok = pt >= cible;
      ligne = function (lib, ob, r, p, cls) {
        return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + lib + '</td><td>' + eur(ob) + '</td><td>' + eur(r) + '</td><td>' + pc(r, ob) + '</td><td>' + eur(p) + '</td><td>' + pc(p, ob) + '</td></tr>';
      };
      var prime = Number(o.prime_annuelle) || 0, avM2 = Number(o.avance_mensuelle) || 0, av2 = Number(a.montant_avance) || 0, vs2 = Number(a.montant_verse_estime) || 0;
      var temporis = o.calcul_prime === 'temporis', mois = P.parse(a.date_arrete).getMonth() + 1;
      var du = ot ? prime * (temporis ? mois / 12 : 1) * rt / ot : 0, est = ot ? prime * pt / ot : 0;
      html += '<div class="tableau"><table><thead><tr><th>Affaires</th><th>Objectif</th><th>Réalisé</th><th>Atteinte YTD</th><th>Proj. réalisé 12 mois</th><th>Proj. % réalisé</th></tr></thead><tbody>' +
        ligne('Embarqué', num(o.marge_embarque), re, pe) + ligne('New business', num(o.marge_new_business), rn, pn) + ligne('Total', ot, rt, pt, 'total') +
        (ot ? '<tr><td>Seuil d\'atteinte (' + Math.round(seuil * 100) + ' %)</td><td>' + eur(cible) + '</td><td></td><td></td><td><span class="' + (ok ? 'ok' : 'alerte') + '">' + (ok ? 'Atteint' : 'Non atteint') + '</span></td><td></td></tr>' : '') +
        '</tbody></table></div>' + (!ot || !prime ? '<p class="vide">Pas d\'objectif ou de prime ' + etat.annee + ' : la rémunération variable n\'est pas calculée.</p>' :
        '<div class="grille">' +
        tuileS('Prime annuelle', eur(prime), eur(prime / 12) + ' / mois · avance ' + eur(avM2) + ' / mois') +
        tuileS('Dû à date', eur(du), (temporis ? 'prorata ' + mois + '/12 · ' : '') + 'avancé ' + eur(av2)) +
        tuileS('Solde à date', eur(du - av2), (du - av2) >= 0 ? 'à verser' : 'avancé en trop', (du - av2) >= 0 ? '' : 'alerte') +
        tuileS('Estimé ' + etat.annee, eur(est), 'versé estimé ' + eur(vs2)) +
        tuileS('Solde estimé', eur(est - vs2), (est - vs2) >= 0 ? 'à verser en fin d\'année' : 'avancé en trop', (est - vs2) >= 0 ? '' : 'alerte') +
        '</div>');
    }
    var cpe = Number(a.ca_prod_embarque) || 0, cpn = Number(a.ca_prod_newbiz) || 0, tme = num(a.taux_marge_embarque), tmn = num(a.taux_marge_newbiz);
    if (cpe || cpn) {
      var tmt = ((cpe * (tme || 0)) + (cpn * (tmn || 0))) / (cpe + cpn);
      html += '<div class="tableau"><table><thead><tr><th>CA de production</th><th>CA prod</th><th>% marge</th></tr></thead><tbody>' +
        '<tr><td>Embarqué</td><td>' + eur(cpe) + '</td><td>' + pc2(tme) + '</td></tr><tr><td>New business</td><td>' + eur(cpn) + '</td><td>' + pc2(tmn) + '</td></tr>' +
        '<tr class="total"><td>Total</td><td>' + eur(cpe + cpn) + '</td><td>' + pc2(tmt) + '</td></tr></tbody></table></div>';
    }
    if (a.detail && Array.isArray(a.detail.lignes) && a.detail.lignes.length) {
      var cols = Object.keys(a.detail.lignes[0]);
      var cell = function (k, v) { return v == null ? '' : /%/.test(k) ? pc2(v) : typeof v === 'number' ? eur(v) : esc(v); };
      html += '<div class="tableau"><table><thead><tr>' + cols.map(function (k) { return '<th>' + esc(k) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        a.detail.lignes.map(function (l) { return '<tr>' + cols.map(function (k) { return '<td>' + cell(k, l[k]) + '</td>'; }).join('') + '</tr>'; }).join('') +
        Object.keys(a.detail.totaux || {}).map(function (t) { var x = a.detail.totaux[t]; return '<tr class="total"><td>' + esc(t) + '</td>' + cols.slice(1).map(function (k) { return '<td>' + cell(k, x[k]) + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div>' + (a.detail.titre ? '<p class="source">' + esc(a.detail.titre) + '</p>' : '');
    }
    el.innerHTML = html + (auto ? detailMensuel(c, Number(choix.slice(5))) : '');
  }

  // ======================= Réalisé automatique (BP) =======================
  // Portefeuille propre du commercial dans le BP : production VSA, achats rattachés et RFA, après reports et exclusions.
  // Rattachement d'un nom VSA à une agence : tous les mots du nom du membre doivent s'y retrouver (comme dans le BP).
  function jetons(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(function (t) { return t.length >= 3; }); }
  function agenceDe(nom) {
    var j = jetons(nom);
    var m = (etat.membres || []).find(function (x) { var t = jetons(x.nom); return t.length && t.every(function (y) { return j.indexOf(y) >= 0; }); });
    return m ? m.agence : '';
  }
  // Agence dirigée par un directeur d'agence (objectif global = toute son agence).
  function agenceDirigee(c) {
    if (c.profil !== 'directeur_agence') return null;
    return (etat.agences || []).find(function (a) { return a.directeur && cleNom(a.directeur) === cleNom(c.nom); }) || null;
  }
  function realise(c, jusqua) {
    var ag = agenceDirigee(c), k = cleNom(c.nom), r = { embarque: { ca: 0, marge: 0 }, new_business: { ca: 0, marge: 0 }, mois: {} };
    etat.bp.forEach(function (x) {
      if ((ag ? x.agence !== ag.code : x.cle !== k) || x.mois > jusqua) return;
      r[x.categorie].ca += x.ca; r[x.categorie].marge += x.marge;
      var m = r.mois[x.mois] = r.mois[x.mois] || { embarque: 0, new_business: 0 };
      m[x.categorie] += x.marge;
    });
    r.vide = !etat.bp.some(function (x) { return ag ? x.agence === ag.code : x.cle === k; });
    r.agence = ag;
    return r;
  }
  // Projection 12 mois : réalisé à date + rythme moyen des 3 derniers mois sur les mois restants.
  function projection(r, cat, mois) {
    return P.projeter(r[cat].marge, function (m) { return (r.mois[m] || {})[cat] || 0; }, etat.annee, mois);
  }
  function arreteAuto(c, mois) {
    var r = realise(c, mois);
    if (r.vide) return null;
    var o = etat.objectifs[c.hubspot_owner_id] || {}, av = Number(o.avance_mensuelle) || 0;
    return { date_arrete: P.iso(new Date(etat.annee, mois, 0)), perimetre: r.agence ? 'réalisé de toute l\'' + r.agence.nom.replace(/^Agence /, 'agence ') + ' (objectif global)' : 'portefeuille propre du commercial', source: 'calculé automatiquement',
      realise_embarque: r.embarque.marge, realise_newbiz: r.new_business.marge,
      proj_embarque: projection(r, 'embarque', mois), proj_newbiz: projection(r, 'new_business', mois),
      ca_prod_embarque: r.embarque.ca, ca_prod_newbiz: r.new_business.ca,
      taux_marge_embarque: r.embarque.ca ? r.embarque.marge / r.embarque.ca : null, taux_marge_newbiz: r.new_business.ca ? r.new_business.marge / r.new_business.ca : null,
      montant_avance: av * mois, montant_verse_estime: av * 12 };
  }
  // Pour un directeur : contribution de chaque commercial de l'agence.
  function contributions(r, mois) {
    if (!r.agence) return '';
    var g = {};
    etat.bp.forEach(function (x) {
      if (x.agence !== r.agence.code || x.mois > mois) return;
      var t = g[x.cle] = g[x.cle] || { nom: joli(x.commercial), embarque: 0, new_business: 0 };
      t[x.categorie] += x.marge;
    });
    var l = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return (b.embarque + b.new_business) - (a.embarque + a.new_business); });
    var tot = r.embarque.marge + r.new_business.marge;
    return '<h3 style="margin: 8px 0 0">Contribution par commercial — ' + esc(r.agence.nom) + '</h3><div class="tableau"><table><thead><tr><th>Commercial</th><th>Embarqué</th><th>New business</th><th>Total</th><th>Part</th></tr></thead><tbody>' +
      l.map(function (x) { var t = x.embarque + x.new_business; return '<tr><td>' + esc(x.nom) + '</td><td>' + eur(x.embarque) + '</td><td>' + eur(x.new_business) + '</td><td>' + eur(t) + '</td><td>' + pc(t, tot) + '</td></tr>'; }).join('') +
      '<tr class="total"><td>Agence</td><td>' + eur(r.embarque.marge) + '</td><td>' + eur(r.new_business.marge) + '</td><td>' + eur(tot) + '</td><td>100 %</td></tr></tbody></table></div>';
  }
  function detailMensuel(c, mois) {
    var r = realise(c, mois), ce = 0, cn = 0, h = '';
    var contrib = contributions(r, mois);
    for (var m = 1; m <= mois; m++) {
      var x = r.mois[m] || { embarque: 0, new_business: 0 };
      ce += x.embarque; cn += x.new_business;
      h += '<tr><td>' + MOIS[m - 1] + '</td><td>' + eur(x.embarque) + '</td><td>' + eur(x.new_business) + '</td><td>' + eur(x.embarque + x.new_business) + '</td><td>' + eur(ce + cn) + '</td></tr>';
    }
    return contrib + '<h3 style="margin: 8px 0 0">Marge mois par mois</h3><div class="tableau"><table><thead><tr><th>Mois de production</th><th>Embarqué</th><th>New business</th><th>Total du mois</th><th>Cumul</th></tr></thead><tbody>' + h + '</tbody></table></div>' +
      '<p class="source">Réalisé calculé depuis le BP : ' + (r.agence ? 'toute l\'agence ' + esc(r.agence.nom) + ' (objectif global du directeur)' : 'portefeuille propre de ' + esc(c.nom)) +
      ', marge de production moins les achats rattachés et les RFA, après les reports d\'affaires. Projection 12 mois : réalisé à date plus la marge par jour ouvré des trois derniers mois, appliquée aux jours ouvrés restants (décembre compté à 15 jours travaillés). Avancé à date : avance mensuelle × mois écoulés.</p>';
  }

  // Rémunération variable d'un commercial pour un arrêté donné.
  function variable(o, a, mois) {
    o = o || {};
    var oe = Number(o.marge_embarque) || 0, on = Number(o.marge_new_business) || 0, ot = (oe + on) || Number(o.marge_annuelle) || 0;
    var re = Number(a.realise_embarque) || 0, rn = Number(a.realise_newbiz) || 0, pe = Number(a.proj_embarque) || 0, pn = Number(a.proj_newbiz) || 0;
    var v = { ot: ot, rt: re + rn, pt: pe + pn, du: null, est: null };
    if (o.mode_remuneration === 'commission') {
      var te = num(o.taux_commission_embarque), tn = num(o.taux_commission_newbiz);
      if (te != null || tn != null) { v.du = re * (te || 0) + rn * (tn || 0); v.est = pe * (te || 0) + pn * (tn || 0); }
    } else {
      var prime = Number(o.prime_annuelle) || 0;
      if (ot && prime) { v.du = prime * (o.calcul_prime === 'temporis' ? mois / 12 : 1) * v.rt / ot; v.est = prime * v.pt / ot; }
    }
    v.avance = Number(a.montant_avance) || 0;
    return v;
  }

  // Vue d'équipe : atteinte de chaque commercial au dernier mois produit.
  function vueEquipe() {
    var el = $('vue-equipe'), m = etat.moisBp;
    if (!m) { el.innerHTML = '<p class="vide">Importez la production mensuelle VSA pour calculer le réalisé.</p>'; return; }
    $('vue-mois').textContent = 'fin ' + MOIS[m - 1] + ' ' + etat.annee;
    var tot = { ot: 0, re: 0, rn: 0, pt: 0, du: 0, av: 0, rObj: 0, pObj: 0 };
    var lignes = equipe().map(function (c) {
      var o = etat.objectifs[c.hubspot_owner_id], a = arreteAuto(c, m) || { realise_embarque: 0, realise_newbiz: 0, proj_embarque: 0, proj_newbiz: 0, montant_avance: (Number((o || {}).avance_mensuelle) || 0) * m };
      var v = variable(o, a, m);
      return { c: c, o: o, a: a, v: v };
    }).sort(function (x, y) { return y.v.rt - x.v.rt; });
    var html = '<div class="tableau"><table><thead><tr><th>Commercial</th><th>Objectif</th><th>Réalisé embarqué</th><th>Réalisé new business</th><th>Réalisé total</th><th>Atteinte</th><th>Projection 12 mois</th><th>Proj. %</th><th>Variable dû à date</th><th>Avancé à date</th><th>Solde</th></tr></thead><tbody>' +
      lignes.map(function (x) {
        var v = x.v, solde = v.du == null ? null : v.du - v.avance, pr = v.ot ? v.pt / v.ot : null, seuil = x.o && x.o.seuil_atteinte != null ? Number(x.o.seuil_atteinte) : 0.7;
        if (v.ot) { tot.rObj += v.rt; tot.pObj += v.pt; }
        tot.ot += v.ot; tot.re += Number(x.a.realise_embarque) || 0; tot.rn += Number(x.a.realise_newbiz) || 0; tot.pt += v.pt; tot.du += v.du || 0; tot.av += v.avance;
        return '<tr><td><button type="button" class="lien" data-voir="' + x.c.hubspot_owner_id + '">' + esc(x.c.nom) + '</button>' + (agenceDirigee(x.c) ? ' <span class="etiquette">' + esc(agenceDirigee(x.c).code) + ' · global</span>' : '') + '</td>' +
          '<td>' + (v.ot ? eur(v.ot) : '—') + '</td><td>' + eur(x.a.realise_embarque) + '</td><td>' + eur(x.a.realise_newbiz) + '</td><td><strong>' + eur(v.rt) + '</strong></td>' +
          '<td>' + pc(v.rt, v.ot) + '</td><td>' + eur(v.pt) + '</td><td>' + (pr == null ? '—' : '<span class="' + (x.o && x.o.mode_remuneration !== 'commission' && pr < seuil ? 'alerte' : 'ok') + '">' + Math.round(pr * 100) + ' %</span>') + '</td>' +
          '<td>' + (v.du == null ? '—' : eur(v.du)) + '</td><td>' + eur(v.avance) + '</td><td>' + (solde == null ? '—' : '<span class="' + (solde >= 0 ? '' : 'alerte') + '">' + eur(solde) + '</span>') + '</td></tr>';
      }).join('') +
      '<tr class="total"><td>Équipe</td><td colspan="7" class="muted small">Pas de total de réalisé : l\'objectif global d\'un directeur couvre déjà ses commerciaux.</td><td>' + eur(tot.du) + '</td><td>' + eur(tot.av) + '</td><td>' + eur(tot.du - tot.av) + '</td></tr>' +
      '</tbody></table></div><p class="source">Réalisé = marge du portefeuille propre de chaque commercial dans le BP ; pour un directeur d\'agence, marge de toute son agence (objectif global) (production, achats rattachés, RFA, reports d\'affaires), embarqué = affaires antérieures à ' + etat.annee + '. Proj. % en rouge : sous le seuil d\'atteinte de la prime. Cliquez sur un nom pour le détail.</p>';
    el.innerHTML = html;
  }

  function prerempliSaisie(a) {
    var f = $('form-arrete');
    CHAMPS_ARRETE.forEach(function (k) { f[k].value = a && a[k] != null ? a[k] : ''; });
    f.taux_marge_embarque.value = a && a.taux_marge_embarque != null ? (a.taux_marge_embarque * 100).toFixed(2) : '';
    f.taux_marge_newbiz.value = a && a.taux_marge_newbiz != null ? (a.taux_marge_newbiz * 100).toFixed(2) : '';
    f.perimetre.value = (a && a.perimetre) || 'hors forfaits';
    f.date_arrete.value = a ? a.date_arrete : '';
  }

  async function enregistrerArrete(e) {
    e.preventDefault();
    var f = $('form-arrete'), st = $('st-arrete'), id = Number($('sb-com').value);
    if (!id) { P.setStatus(st, 'Choisissez d\'abord un commercial.', 'error'); return; }
    if (!f.date_arrete.value) { P.setStatus(st, 'Indiquez la date d\'arrêté.', 'error'); return; }
    var l = { hubspot_owner_id: id, annee: etat.annee, date_arrete: f.date_arrete.value, perimetre: f.perimetre.value.trim() || null, source: 'saisie', maj_le: new Date().toISOString() };
    CHAMPS_ARRETE.forEach(function (k) { l[k] = num(f[k].value); });
    l.taux_marge_embarque = f.taux_marge_embarque.value === '' ? null : Number(f.taux_marge_embarque.value) / 100;
    l.taux_marge_newbiz = f.taux_marge_newbiz.value === '' ? null : Number(f.taux_marge_newbiz.value) / 100;
    var r = await db.from('suivi_budget').upsert(l, { onConflict: 'hubspot_owner_id,annee,date_arrete' });
    if (r.error) { P.setStatus(st, P.errText(r.error), 'error'); return; }
    P.setStatus(st, 'Arrêté enregistré.', 'ok');
    var date = l.date_arrete; await charger(); $('sb-date').value = date; suiviBudget();
  }

  // ======================= Objectifs =======================
  function champ(o, nom, lib, c, opts) {
    opts = opts || {};
    var v = o[nom]; if (v != null && opts.pct) v = +(Number(v) * 100).toFixed(2);
    return '<td><input type="number" min="0"' + (opts.pct ? ' max="100" step="0.5"' : ' step="' + (opts.pas || 1) + '"') + ' name="' + nom + '" value="' + (v != null ? v : '') +
      '" aria-label="' + lib + ' de ' + esc(c.nom) + '"' + (opts.off ? ' disabled' : '') + (opts.petit ? ' class="petit"' : '') + '></td>';
  }
  function tableObjectifs() {
    var tot = { e: 0, n: 0 }, l = equipe();
    $('equipe').innerHTML = l.length ? l.map(function (c) {
      var o = etat.objectifs[c.hubspot_owner_id] || {}, dir = c.profil === 'directeur_agence', com = o.mode_remuneration === 'commission';
      tot.e += Number(o.marge_embarque) || 0; tot.n += Number(o.marge_new_business) || 0; tot.t = (tot.t || 0) + (Number(o.marge_annuelle) || (Number(o.marge_embarque) || 0) + (Number(o.marge_new_business) || 0));
      return '<tr data-id="' + c.hubspot_owner_id + '"><td class="nom-com">' + esc(c.nom) + '<span class="note">' + (c.source === 'vsa' ? 'VSA, sans HubSpot' : 'HubSpot') + '</span></td>' +
        '<td><select name="profil" aria-label="Profil de ' + esc(c.nom) + '"><option value="commercial"' + (dir ? '' : ' selected') + '>Commercial</option><option value="directeur_agence"' + (dir ? ' selected' : '') + ">Dir. d'agence</option></select></td>" +
        champ(o, 'marge_embarque', 'Objectif embarqué', c, { pas: 1000 }) + champ(o, 'marge_new_business', 'Objectif new business', c, { pas: 1000 }) +
        champ(o, 'marge_annuelle', 'Objectif total', c, { pas: 1000, off: o.marge_embarque != null || o.marge_new_business != null }) +
        '<td><select name="mode_remuneration" aria-label="Rémunération de ' + esc(c.nom) + '"><option value="prime"' + (com ? '' : ' selected') + '>Prime</option><option value="commission"' + (com ? ' selected' : '') + '>Commission</option></select></td>' +
        champ(o, 'prime_annuelle', 'Prime annuelle', c, { pas: 1000, off: com }) +
        '<td><select name="calcul_prime" aria-label="Calcul de la prime de ' + esc(c.nom) + '"' + (com ? ' disabled' : '') + '><option value="realise"' + (o.calcul_prime === 'temporis' ? '' : ' selected') + '>Au réalisé</option><option value="temporis"' + (o.calcul_prime === 'temporis' ? ' selected' : '') + '>Au prorata du temps</option></select></td>' + champ(o, 'seuil_atteinte', 'Seuil d\'atteinte', c, { pct: true, off: com, petit: true }) +
        champ(o, 'taux_commission_embarque', 'Commission embarqué', c, { pct: true, off: !com, petit: true }) + champ(o, 'taux_commission_newbiz', 'Commission new business', c, { pct: true, off: !com, petit: true }) +
        champ(o, 'avance_mensuelle', 'Avance mensuelle', c, { pas: 100 }) + champ(o, 'rdv_hebdo', 'RDV par semaine', c, { petit: true }) + champ(o, 'appels_hebdo', 'Appels par semaine', c, { petit: true }) +
        '<td><button type="button" class="bouton secondaire" data-retirer="' + c.hubspot_owner_id + '">Retirer</button></td></tr>';
    }).join('') : '<tr><td colspan="15" class="muted">Aucun commercial dans l\'équipe : ajoutez-en ci-dessous.</td></tr>';
    $('totaux').textContent = 'Embarqué ' + eur(tot.e) + ' · new business ' + eur(tot.n) + ' · total ' + eur(tot.t || 0);
  }

  function listes() {
    var retires = etat.commerciaux.filter(function (c) { return !c.suivi || c.retire; });
    $('nb-retires').textContent = retires.length ? '(' + retires.length + ')' : '';
    $('retires').innerHTML = retires.length ? retires.map(function (c) {
      return '<tr><td>' + esc(c.nom) + (c.source !== 'vsa' && !c.actif_hubspot ? '<span class="note">désactivé dans HubSpot</span>' : '') + '</td><td>' + (c.source === 'vsa' ? 'VSA' : 'HubSpot') + '</td>' +
        '<td><div class="actions" style="justify-content: flex-end"><button type="button" class="bouton secondaire" data-reintegrer="' + c.hubspot_owner_id + '">Réintégrer</button>' +
        (c.source === 'vsa' ? '<button type="button" class="bouton secondaire" data-supprimer="' + c.hubspot_owner_id + '">Supprimer</button>' : '') + '</div></td></tr>';
    }).join('') : '<tr><td colspan="3" class="muted">Aucun.</td></tr>';
    var dispo = retires.filter(function (c) { return c.source !== 'vsa'; });
    $('choix').innerHTML = '<option value="">Autre : saisir le nom</option>' +
      (dispo.length ? '<optgroup label="Comptes HubSpot">' + dispo.map(function (c) { return '<option value="' + c.hubspot_owner_id + '">' + esc(c.nom) + '</option>'; }).join('') + '</optgroup>' : '');
    $('noms-vsa').innerHTML = etat.nomsVsa.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    basculeNom();
  }
  function basculeNom() { $('champ-nom').classList.toggle('cache', $('choix').value !== ''); }

  async function enregistrer(e) {
    e.preventDefault();
    var st = $('st-obj'), objs = [], profils = [];
    var ent = function (v) { return v === '' || v == null ? null : Math.max(0, Math.round(Number(v))); };
    var taux = function (v) { return v === '' || v == null ? null : Math.min(1, Math.max(0, Number(v) / 100)); };
    document.querySelectorAll('#equipe tr[data-id]').forEach(function (tr) {
      var id = Number(tr.dataset.id), q = function (n) { return tr.querySelector('[name="' + n + '"]'); }, com = q('mode_remuneration').value === 'commission';
      profils.push({ id: id, profil: q('profil').value });
      var emb = ent(q('marge_embarque').value), nb = ent(q('marge_new_business').value);
      var o = { hubspot_owner_id: id, annee: etat.annee, marge_embarque: emb, marge_new_business: nb,
        marge_annuelle: emb == null && nb == null ? ent(q('marge_annuelle').value) : (emb || 0) + (nb || 0), mode_remuneration: com ? 'commission' : 'prime',
        calcul_prime: q('calcul_prime').value,
        prime_annuelle: com ? null : ent(q('prime_annuelle').value), seuil_atteinte: com ? null : taux(q('seuil_atteinte').value),
        taux_commission_embarque: com ? taux(q('taux_commission_embarque').value) : null, taux_commission_newbiz: com ? taux(q('taux_commission_newbiz').value) : null,
        avance_mensuelle: ent(q('avance_mensuelle').value), rdv_hebdo: ent(q('rdv_hebdo').value), appels_hebdo: ent(q('appels_hebdo').value), maj_le: new Date().toISOString() };
      var vide = ['marge_embarque', 'marge_new_business', 'prime_annuelle', 'taux_commission_embarque', 'taux_commission_newbiz', 'avance_mensuelle', 'rdv_hebdo', 'appels_hebdo'].every(function (k) { return o[k] == null; });
      if (!vide || etat.objectifs[id]) objs.push(o);
    });
    P.setStatus(st, 'Enregistrement…');
    try {
      for (var i = 0; i < profils.length; i++) {
        var c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === profils[i].id; });
        if (c && c.profil !== profils[i].profil) {
          var r1 = await db.from('commerciaux').update({ profil: profils[i].profil, maj_le: new Date().toISOString() }).eq('hubspot_owner_id', profils[i].id);
          if (r1.error) throw r1.error;
        }
      }
      if (objs.length) { var r2 = await db.from('objectifs_commerciaux').upsert(objs, { onConflict: 'hubspot_owner_id,annee' }); if (r2.error) throw r2.error; }
      P.setStatus(st, 'Objectifs ' + etat.annee + ' enregistrés.', 'ok');
      charger();
    } catch (err) { P.setStatus(st, P.errText(err), 'error'); }
  }

  async function ajouter(e) {
    e.preventDefault();
    var f = $('form-ajout'), st = $('st-ajout'), choix = f.choix.value, profil = f.profil.value, r;
    var maj = { suivi: true, retire: false, profil: profil, maj_le: new Date().toISOString() };
    if (choix) r = await db.from('commerciaux').update(maj).eq('hubspot_owner_id', Number(choix));
    else {
      var nom = f.nom.value.trim().replace(/\s+/g, ' ');
      if (nom.length < 3) { P.setStatus(st, 'Indiquez le prénom et le nom.', 'error'); return; }
      var deja = etat.commerciaux.find(function (c) { return cleNom(c.nom) === cleNom(nom); });
      if (deja) r = await db.from('commerciaux').update(maj).eq('hubspot_owner_id', deja.hubspot_owner_id);
      else {
        var min = etat.commerciaux.reduce(function (m, c) { return Math.min(m, c.hubspot_owner_id); }, 0);
        r = await db.from('commerciaux').insert({ hubspot_owner_id: min - 1, nom: nom, actif_hubspot: false, suivi: true, source: 'vsa', profil: profil });
      }
    }
    if (r.error) { P.setStatus(st, P.errText(r.error), 'error'); return; }
    f.reset(); P.setStatus(st, 'Commercial ajouté : saisissez ses objectifs.', 'ok');
    charger();
  }

  async function action(e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.voir) { $('sb-com').value = b.dataset.voir; listeDates(); $('sb').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    var id, c, r, st = $('st-obj'), maintenant = new Date().toISOString();
    if (b.dataset.retirer) {
      id = Number(b.dataset.retirer); c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === id; });
      r = await db.from('commerciaux').update({ suivi: false, retire: true, maj_le: maintenant }).eq('hubspot_owner_id', id);
      P.setStatus(st, r.error ? P.errText(r.error) : (c ? c.nom : '') + ' est retiré de l\'équipe (voir « Commerciaux retirés »).', r.error ? 'error' : 'ok');
    } else if (b.dataset.reintegrer) {
      r = await db.from('commerciaux').update({ suivi: true, retire: false, maj_le: maintenant }).eq('hubspot_owner_id', Number(b.dataset.reintegrer));
      P.setStatus(st, r.error ? P.errText(r.error) : 'Commercial réintégré.', r.error ? 'error' : 'ok');
    } else if (b.dataset.supprimer) {
      id = Number(b.dataset.supprimer); c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === id; });
      if (!c || c.source !== 'vsa') return;
      if (b.dataset.confirme !== '1') { b.dataset.confirme = '1'; b.textContent = 'Confirmer la suppression'; return; }
      var r0 = await db.from('objectifs_commerciaux').delete().eq('hubspot_owner_id', id);
      r = r0.error ? r0 : await db.from('commerciaux').delete().eq('hubspot_owner_id', id);
      P.setStatus(st, r.error ? P.errText(r.error) : c.nom + ' est supprimé, avec ses objectifs et ses arrêtés.', r.error ? 'error' : 'ok');
    } else return;
    if (!r.error) charger();
  }

  async function demarrer() {
    var a = await P.acces('commerce/objectifs.html');
    if (!P.peutVoir('commerce.objectifs')) { P.refus(); return; }
    if (!P.portee().admin) ['bloc-saisie', 'form-obj', 'form-ajout', 'retires'].forEach(function (id) { var e = $(id); var b = e && e.closest('section, details'); if (b) b.hidden = true; });
    var an = new Date().getFullYear(), sel = $('annee');
    for (var y = an - 1; y <= an + 1; y++) sel.insertAdjacentHTML('beforeend', '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>');
    sel.addEventListener('change', function () { etat.annee = Number(sel.value); charger(); });
    $('sb-com').addEventListener('change', listeDates);
    $('sb-date').addEventListener('change', suiviBudget);
    $('form-arrete').addEventListener('submit', enregistrerArrete);
    $('form-obj').addEventListener('submit', enregistrer);
    $('form-ajout').addEventListener('submit', ajouter);
    $('choix').addEventListener('change', basculeNom);
    document.querySelector('main').addEventListener('click', action);
    $('equipe').addEventListener('input', function (e) {
      if (!/^marge_(embarque|new_business)$/.test(e.target.name)) return;
      var tr = e.target.closest('tr'), q = function (n) { return tr.querySelector('[name="' + n + '"]'); };
      var vide = q('marge_embarque').value === '' && q('marge_new_business').value === '';
      q('marge_annuelle').disabled = !vide;
      if (!vide) q('marge_annuelle').value = (Number(q('marge_embarque').value) || 0) + (Number(q('marge_new_business').value) || 0);
    });
    $('equipe').addEventListener('change', function (e) {
      if (!e.target.matches('select[name="mode_remuneration"]')) return;
      var tr = e.target.closest('tr'), com = e.target.value === 'commission';
      ['prime_annuelle', 'seuil_atteinte', 'calcul_prime'].forEach(function (n) { tr.querySelector('[name="' + n + '"]').disabled = com; });
      ['taux_commission_embarque', 'taux_commission_newbiz'].forEach(function (n) { tr.querySelector('[name="' + n + '"]').disabled = !com; });
    });
    charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
