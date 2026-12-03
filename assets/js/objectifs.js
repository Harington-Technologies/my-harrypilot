// Commerce — objectifs et primes : suivi budget par commercial, objectifs annuels, ajout et retrait de commerciaux (réservé à l'admin).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { annee: new Date().getFullYear(), commerciaux: [], objectifs: {}, arretes: [], nomsVsa: [] };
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
      db.from('signatures').select('commercial'),
      db.from('realise_commercial').select('*').eq('annee', etat.annee)
    ]);
    etat.realise = r[4].data || [];
    if (r[0].error) { P.setStatus($('st-obj'), P.errText(r[0].error), 'error'); return; }
    etat.commerciaux = r[0].data || [];
    etat.objectifs = {}; (r[1].data || []).forEach(function (o) { etat.objectifs[o.hubspot_owner_id] = o; });
    etat.arretes = r[2].data || [];
    var connus = new Set(etat.commerciaux.map(function (c) { return cleNom(c.nom); })), vus = {};
    (r[3].data || []).forEach(function (x) { var k = cleNom(x.commercial); if (x.commercial && !vus[k]) vus[k] = x.commercial; });
    etat.nomsVsa = Object.keys(vus).filter(function (k) { return !connus.has(k); }).map(function (k) { return joli(vus[k]); }).sort();
    listeSuivi(); tableObjectifs(); listes();
  }

  // ======================= Suivi budget =======================
  function listeSuivi() {
    var sel = $('sb-com'), avant = sel.value;
    var avecArrete = new Set(etat.arretes.map(function (a) { return String(a.hubspot_owner_id); }));
    var l = equipe().slice().sort(function (a, b) { return (avecArrete.has(String(b.hubspot_owner_id)) - avecArrete.has(String(a.hubspot_owner_id))) || a.nom.localeCompare(b.nom); });
    sel.innerHTML = l.map(function (c) { return '<option value="' + c.hubspot_owner_id + '">' + esc(c.nom) + (avecArrete.has(String(c.hubspot_owner_id)) ? '' : ' (pas d\'arrêté)') + '</option>'; }).join('');
    if (avant && l.some(function (c) { return String(c.hubspot_owner_id) === avant; })) sel.value = avant;
    listeDates();
  }
  function listeDates() {
    var id = $('sb-com').value, sel = $('sb-date');
    var l = etat.arretes.filter(function (a) { return String(a.hubspot_owner_id) === id; });
    sel.innerHTML = l.length ? l.map(function (a) { return '<option>' + a.date_arrete + '</option>'; }).join('') : '<option value="">—</option>';
    suiviBudget();
  }
  function tuileS(nom, v, sous, cls) {
    return '<div class="tuile"><span class="nom">' + esc(nom) + '</span><span class="valeur ' + (cls || '') + '">' + v + '</span><span class="cible">' + (sous || '') + '</span></div>';
  }

  function suiviBudget() {
    var id = $('sb-com').value, c = etat.commerciaux.find(function (x) { return String(x.hubspot_owner_id) === id; });
    var o = etat.objectifs[id], a = etat.arretes.find(function (x) { return String(x.hubspot_owner_id) === id && x.date_arrete === $('sb-date').value; });
    $('saisie-qui').textContent = c ? '— ' + c.nom : '';
    prerempliSaisie(a);
    var el = $('sb');
    if (!c) { el.innerHTML = '<p class="vide">Aucun commercial dans l\'équipe.</p>'; return; }
    var vsa = realiseVsa(c, a ? P.parse(a.date_arrete).getMonth() + 1 : null);
    var sansObj = !o || (o.marge_embarque == null && o.marge_new_business == null && o.marge_annuelle == null);
    if (sansObj && !a) { el.innerHTML = '<p class="vide">Pas d\'objectif ni d\'arrêté ' + etat.annee + ' pour ' + esc(c.nom) + '.</p>' + blocVsa(c, vsa, null); return; }
    o = o || {};
    if (!a) { el.innerHTML = '<p class="vide">Pas encore d\'arrêté pour ' + esc(c.nom) + ' : créez-le depuis VSA ci-dessous ou ouvrez « Saisir un arrêté ».</p>' + blocVsa(c, vsa, null); return; }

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
    el.innerHTML = html + blocVsa(c, vsa, a);
  }

  // Réalisé d'après l'export « Rentabilité des contrats » : portefeuille propre du commercial (sans son équipe pour un directeur d'agence).
  function realiseVsa(c, jusqua) {
    var k = cleNom(c.nom), l = (etat.realise || []).filter(function (x) { return cleNom(x.commercial) === k; });
    if (!l.length) return null;
    var dm = Math.max.apply(null, (etat.realise || []).map(function (x) { return x.mois; }));
    if (jusqua && jusqua < dm) { dm = jusqua; l = l.filter(function (x) { return x.mois <= dm; }); }
    var r = { mois: dm, embarque: { ca: 0, marge: 0 }, new_business: { ca: 0, marge: 0 } };
    l.forEach(function (x) { var t = r[x.categorie]; t.ca += Number(x.ca_production) || 0; t.marge += Number(x.marge_production) || 0; });
    return r;
  }
  function dernierMois() { return Math.max.apply(null, (etat.realise || []).map(function (x) { return x.mois; }).concat([1])); }
  function blocVsa(c, v, a) {
    if (!v) return (etat.realise || []).length ? '<p class="source">Aucun contrat au nom de ' + esc(c.nom) + ' dans la rentabilité VSA importée.</p>' : '<p class="source">Importez la « Rentabilité des contrats » dans Imports VSA pour comparer avec le réalisé VSA.</p>';
    var NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    var ecart = function (x, y) { if (y == null) return ''; var d = x - y; return Math.abs(d) < 1 ? '<span class="ok">=</span>' : '<span class="' + (d > 0 ? 'ok' : 'alerte') + '">' + (d > 0 ? '+' : '') + eur(d) + '</span>'; };
    var re = a ? num(a.realise_embarque) : null, rn = a ? num(a.realise_newbiz) : null;
    var ligne = function (lib, t, f) { return '<tr><td>' + lib + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.marge) + '</td><td>' + pc2(t.ca ? t.marge / t.ca : null) + '</td><td>' + (f != null ? eur(f) : '—') + '</td><td>' + ecart(t.marge, f) + '</td></tr>'; };
    var tot = { ca: v.embarque.ca + v.new_business.ca, marge: v.embarque.marge + v.new_business.marge };
    return '<h3 style="margin: 8px 0 0">Réalisé VSA — janvier à ' + NOMS[v.mois - 1] + ' ' + etat.annee + '</h3>' +
      '<div class="tableau"><table><thead><tr><th>Contrats ' + esc(c.nom) + '</th><th>CA production</th><th>Marge production</th><th>% marge</th><th>Réalisé de l\'arrêté</th><th>Écart</th></tr></thead><tbody>' +
      ligne('Embarqué (affaires avant ' + etat.annee + ')', v.embarque, re) + ligne('New business (affaires ' + etat.annee + ')', v.new_business, rn) +
      '<tr class="total"><td>Total</td><td>' + eur(tot.ca) + '</td><td>' + eur(tot.marge) + '</td><td>' + pc2(tot.ca ? tot.marge / tot.ca : null) + '</td><td>' + (a ? eur((re || 0) + (rn || 0)) : '—') + '</td><td>' + (a ? ecart(tot.marge, (re || 0) + (rn || 0)) : '') + '</td></tr></tbody></table></div>' +
      '<div class="actions" style="justify-content: space-between"><p class="source" style="margin: 0">Portefeuille propre de ' + esc(c.nom) + (c.profil === 'directeur_agence' ? ', sans les commerciaux de son agence' : '') + '. Le réalisé de l\'arrêté vient de sa fiche (même date si possible).</p>' +
      '<button type="button" class="bouton secondaire" id="arrete-vsa" data-mois="' + dernierMois() + '">Créer l\'arrêté fin ' + NOMS[dernierMois() - 1] + ' depuis VSA</button></div>';
  }

  async function arreteDepuisVsa(b) {
    var id = Number($('sb-com').value), c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === id; }), v = c && realiseVsa(c, Number(b.dataset.mois)), st = $('st-obj');
    if (!v) return;
    var m = Number(b.dataset.mois), fin = new Date(etat.annee, m, 0), date = P.iso(fin);
    var prec = etat.arretes.filter(function (x) { return x.hubspot_owner_id === id; })[0] || {};
    var l = { hubspot_owner_id: id, annee: etat.annee, date_arrete: date, perimetre: 'contrats du commercial (VSA)', source: 'import Rentabilité des contrats',
      realise_embarque: Math.round(v.embarque.marge), realise_newbiz: Math.round(v.new_business.marge),
      ca_prod_embarque: Math.round(v.embarque.ca), ca_prod_newbiz: Math.round(v.new_business.ca),
      taux_marge_embarque: v.embarque.ca ? v.embarque.marge / v.embarque.ca : null, taux_marge_newbiz: v.new_business.ca ? v.new_business.marge / v.new_business.ca : null,
      proj_embarque: prec.proj_embarque != null ? prec.proj_embarque : null, proj_newbiz: prec.proj_newbiz != null ? prec.proj_newbiz : null,
      montant_avance: prec.montant_avance != null ? prec.montant_avance : null, montant_verse_estime: prec.montant_verse_estime != null ? prec.montant_verse_estime : null, maj_le: new Date().toISOString() };
    if (etat.arretes.some(function (x) { return x.hubspot_owner_id === id && x.date_arrete === date && !/VSA|Rentabilit/.test(x.source || '') }) && b.dataset.confirme !== '1') {
      b.dataset.confirme = '1'; b.textContent = 'Remplacer l\'arrêté du ' + fin.toLocaleDateString('fr-FR') + ' ?'; return;
    }
    var r = await db.from('suivi_budget').upsert(l, { onConflict: 'hubspot_owner_id,annee,date_arrete' });
    if (r.error) { P.setStatus(st, P.errText(r.error), 'error'); return; }
    P.setStatus(st, 'Arrêté du ' + fin.toLocaleDateString('fr-FR') + ' créé depuis VSA pour ' + c.nom + (prec.date_arrete ? ' (projection et avances reprises de l\'arrêté précédent).' : '.'), 'ok');
    await charger(); $('sb-com').value = String(id); listeDates(); $('sb-date').value = date; suiviBudget();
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
    if (b.id === 'arrete-vsa') { arreteDepuisVsa(b); return; }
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
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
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
