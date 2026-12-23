// Commerce › BP 2027 : business plan de l'année suivante, construit à partir des affaires en cours.
// Chaque collaborateur d'une affaire active reprend sa marge journalière du dernier mois produit, lissée sur 218 jours par défaut.
// Le nombre de jours et l'inclusion se saisissent ligne par ligne et sont enregistrés dans bp_previsionnel.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, n0 = P.n0, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var ANNEE = 2027, SOURCE = ANNEE - 1, JOURS_DEFAUT = 218;
  var MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  var etat = { lignes: [], agences: [], membres: [], parAffaire: {}, rfa: {}, agence: '', com: '', client: '', vue: 'incluses', filtre: '', ouvertes: {}, moisSource: null, peutEcrire: false };

  function cle(nom) { return String(nom || 'Sans commercial').toUpperCase().replace(/\s+/g, ' ').trim(); }
  function jetons(n) { return String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z]+/).filter(function (t) { return t.length >= 3; }); }
  function agenceDe(nom) {
    var j = jetons(nom);
    var m = etat.membres.find(function (x) { var t = jetons(x.nom); return t.length && t.every(function (y) { return j.indexOf(y) >= 0; }); });
    return m ? m.agence : '';
  }
  function nomAgence(code) { var a = etat.agences.find(function (x) { return x.code === code; }); return a ? a.nom : 'Sans agence'; }
  function tx(m, ca) { var p = P.pct(m, ca); return p == null ? '—' : p + ' %'; }
  function grouper(l, f) { var g = {}; l.forEach(function (x) { var k = f(x); (g[k] = g[k] || []).push(x); }); return g; }
  function cleLigne(l) { return l.affaire + '|' + l.collaborateur; }

  // Remise de fin d'année estimée sur le CA prévu de chaque client, avec la grille la plus récente saisie dans la page RFA.
  function montantRfa(client, ca) {
    var r = etat.rfa[String(client || '').trim().toUpperCase()];
    if (!r) return 0;
    var b = r.paliers;
    if (!b.length) return (Number(r.taux) || 0) / 100 * ca;
    if (r.mode === 'premier_euro') { var t = 0; b.forEach(function (p) { if (p.de <= ca) t = p.taux; }); return t / 100 * ca; }
    var total = 0;
    b.forEach(function (p, i) { var haut = i + 1 < b.length ? b[i + 1].de : Infinity; total += p.taux / 100 * Math.max(0, Math.min(ca, haut) - p.de); });
    return total;
  }

  async function tout(table, requete) {
    var res = [];
    for (var de = 0; ; de += 1000) {
      var r = await requete(db.from(table)).range(de, de + 999);
      if (r.error) throw r.error;
      res = res.concat(r.data || []);
      if (!r.data || r.data.length < 1000) break;
    }
    return res;
  }

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    try {
      var ra = await db.from('agences').select('*').order('ordre'), rm = await db.from('agence_membres').select('agence, nom'), rf = await db.from('affaire_agence').select('affaire, agence');
      etat.agences = ra.data || []; etat.membres = rm.data || [];
      etat.parAffaire = {}; (rf.data || []).forEach(function (x) { etat.parAffaire[x.affaire] = x.agence; });
      var etats = {};
      (await tout('bp_affaires_etat', function (q) { return q.select('code, etat'); })).forEach(function (x) { etats[x.code] = x.etat || ''; });

      // Dernier mois de production disponible de l'année source.
      var rmx = await db.from('bp_lignes').select('mois').eq('annee', SOURCE).eq('nature_ligne', 'collaborateur').order('mois', { ascending: false }).limit(1);
      if (rmx.error) throw rmx.error;
      var mx = rmx.data && rmx.data[0] ? rmx.data[0].mois : null;
      // Commercial sans affaire en production (nouveau, portefeuille vide) : le dernier mois importé vient de toute la production.
      if (!mx) { var rdm = await db.rpc('dernier_mois_production', { p_annee: SOURCE }); if (!rdm.error && rdm.data) mx = Number(rdm.data); }
      etat.moisSource = mx;
      if (!mx) { $('contenu').innerHTML = '<div class="carte"><p class="vide">Aucune production ' + SOURCE + ' importée : le BP ' + ANNEE + ' part des affaires en cours. Importez la production mensuelle de VSA.</p><a class="bouton" href="../imports/index.html">Aller aux imports</a></div>'; return; }

      // Lignes collaborateur des deux derniers mois produits : le mois le plus récent donne les prix et coûts par jour.
      var src = await tout('bp_lignes', function (q) { return q.select('mois, affaire, commercial, client, objet, type, libelle, externe, jours, ca, cout').eq('annee', SOURCE).eq('nature_ligne', 'collaborateur').gte('mois', Math.max(1, mx - 1)).gt('jours', 0).order('affaire'); });
      var base = {};
      src.forEach(function (l) {
        var k = l.affaire + '|' + l.libelle, j = Number(l.jours) || 0, b = base[k];
        // Jours facturés (CA > 0) suivis à part : un jour offert ou non facturé ne doit pas faire baisser le prix par jour.
        var fac = (Number(l.ca) || 0) > 0;
        if (b && b.mois > l.mois) return;
        if (b && b.mois === l.mois) { b.jSrc += j; b.caSrc += Number(l.ca) || 0; b.coutSrc += Number(l.cout) || 0; if (fac) { b.jFac += j; b.caFac += Number(l.ca) || 0; b.coutFac += Number(l.cout) || 0; } return; }
        base[k] = { affaire: l.affaire, collaborateur: l.libelle, commercial: l.commercial, client: l.client, objet: l.objet, mode: l.type || 'REGIE', externe: l.externe, mois: l.mois, jSrc: j, caSrc: Number(l.ca) || 0, coutSrc: Number(l.cout) || 0,
          jFac: fac ? j : 0, caFac: fac ? Number(l.ca) || 0 : 0, coutFac: fac ? Number(l.cout) || 0 : 0 };
      });

      // Affaires signées dans VSA, en cours sur l'année cible et sans aucune production : reprises en embarqué avec PV et coût à saisir.
      var affProd = {}; Object.keys(base).forEach(function (k) { affProd[base[k].affaire] = 1; });
      etat.signees = {};
      (await tout('signatures_vsa', function (q) { return q.select('code, commercial, client, objet, etat, date_debut, date_fin, ca_produit').gte('annee', SOURCE - 1); })).forEach(function (a) {
        if (affProd[a.code] || Number(a.ca_produit) > 0 || /TERMIN/i.test(a.etat || '') || (a.date_fin && a.date_fin < ANNEE + '-01-01')) return;
        etat.signees[a.code] = { dd: a.date_debut, df: a.date_fin, debut: moisDans(a.date_debut, 1), fin: moisDans(a.date_fin, 12) };
        base[a.code + '|À staffer 1'] = { affaire: a.code, collaborateur: 'À staffer 1', commercial: a.commercial, client: a.client, objet: a.objet, mode: 'REGIE', externe: null, mois: null, jSrc: 0, pv: 0, cj: 0, signee: true };
      });

      // Saisies enregistrées : jours et inclusion. Une ligne saisie dont l'affaire a disparu de la production reste visible avec ses prix enregistrés.
      var saisies = await tout('bp_previsionnel_lecture', function (q) { return q.select('*').eq('annee', ANNEE); });
      var parCle = {}; saisies.forEach(function (s) { parCle[s.affaire + '|' + s.collaborateur] = s; });
      saisies.forEach(function (s) {
        var k = s.affaire + '|' + s.collaborateur;
        if (!base[k]) base[k] = { affaire: s.affaire, collaborateur: s.collaborateur, commercial: s.commercial, client: s.client, objet: s.libelle || '', mode: s.mode || 'REGIE', externe: null, mois: null, jSrc: 0, pv: Number(s.pv_j) || 0, cj: Number(s.cout_j) || 0, nouvelle: !!s.nouvelle };
        if (etat.signees[s.affaire]) base[k].signee = true;
        // New business et affaires signées sans production : prix et coût par jour viennent de la saisie.
        if (s.nouvelle || base[k].signee) { base[k].pv = Number(s.pv_j) || 0; base[k].cj = Number(s.cout_j) || 0; }
      });

      // Affaire signée dont les consultants du contrat VSA sont déjà enregistrés : pas de ligne « À staffer » vide en plus.
      Object.keys(etat.signees).forEach(function (code) {
        var k = code + '|À staffer 1';
        if (base[k] && !parCle[k] && saisies.some(function (x) { return x.affaire === code; })) delete base[k];
      });
      etat.lignes = Object.keys(base).map(function (k) {
        var l = base[k];
        if (l.jFac) { l.pv = l.caFac / l.jFac; l.cj = l.coutFac / l.jFac; }
        else if (l.jSrc) { l.pv = l.caSrc / l.jSrc; l.cj = l.coutSrc / l.jSrc; }
        l.etatVsa = etats[l.affaire] || '';
        l.terminee = /TERMIN/i.test(l.etatVsa);
        l.horsDernierMois = l.mois != null && l.mois < mx;
        // Ligne sans CA le dernier mois (avant-vente interne, forfait facturé au jalon, jours non facturés) : écartée par défaut.
        l.sansCa = !l.nouvelle && l.jSrc > 0 && l.caSrc <= 0;
        l.inclusDefaut = !l.terminee && !l.horsDernierMois && !l.sansCa;
        return l;
      });
      // Un collaborateur sur plusieurs affaires (ex. projets Mecalux recréés) : ses 218 jours sont répartis au prorata de ses jours du dernier mois.
      var jCol = {};
      etat.lignes.forEach(function (l) { if (l.inclusDefaut) jCol[l.collaborateur] = (jCol[l.collaborateur] || 0) + l.jSrc; });
      etat.lignes = etat.lignes.map(function (l) {
        var s = parCle[cleLigne(l)], t = jCol[l.collaborateur];
        l.joursDefaut = l.signee ? joursPeriode(etat.signees[l.affaire].dd, etat.signees[l.affaire].df) : l.inclusDefaut && t ? Math.round(JOURS_DEFAUT * l.jSrc / t * 2) / 2 : JOURS_DEFAUT;
        l.jours = s ? Number(s.jours) : l.joursDefaut;
        l.signee = !!l.signee;
        l.debut = l.signee ? etat.signees[l.affaire].debut : s ? Number(s.debut) || 1 : 1;
        l.fin = l.signee ? etat.signees[l.affaire].fin : 12;
        // Clôture prévue dans le BP : le lissage s'arrête au mois de fin.
        l.dateFin = s && s.date_fin ? s.date_fin : null;
        if (l.dateFin) l.fin = moisDans(l.dateFin, 12);
        // Affaire arrêtée au 31/12 de l'année précédente : écartée du BP.
        l.arretee = !!(l.dateFin && l.dateFin < ANNEE + '-01-01');
        l.proba = 100;
        l.nouvelle = !!l.nouvelle;
        l.cat = l.nouvelle ? 'nb' : 'emb';
        l.inclus = l.arretee ? false : l.nouvelle ? true : s ? !!s.inclus : l.inclusDefaut;
        l.saisie = !!s;
        // Prix de vente et coût par jour : ceux de VSA, sauf s'ils ont été mis à jour dans le BP.
        l.pvSrc = l.pv; l.cjSrc = l.cj;
        if (s && s.prix_saisis && !l.nouvelle && !l.signee) { l.pv = Number(s.pv_j) || 0; l.cj = Number(s.cout_j) || 0; l.prixSaisis = true; }
        l.cle = cle(l.commercial);
        l.agence = etat.parAffaire[l.affaire] || agenceDe(l.commercial);
        return l;
      });

      // Grilles RFA : l'année cible si elle est saisie, sinon la plus récente.
      var rc = await db.from('rfa_clients').select('*').lte('annee', ANNEE).order('annee', { ascending: false });
      var rp = await db.from('rfa_paliers').select('*').lte('annee', ANNEE);
      etat.rfa = {};
      (rc.data || []).forEach(function (c) {
        var k = String(c.client).trim().toUpperCase();
        if (etat.rfa[k]) return;
        etat.rfa[k] = { mode: c.mode, taux: c.taux, annee: c.annee, paliers: (rp.data || []).filter(function (p) { return p.client === c.client && p.annee === c.annee; }).map(function (p) { return { de: Number(p.de), taux: Number(p.taux) }; }).sort(function (a, b) { return a.de - b.de; }) };
      });
      await chargerValidations();
      var rr = await db.from('bp_remunerations').select('commercial, fixe').eq('annee', ANNEE);
      etat.fixes = {}; (rr.data || []).forEach(function (x) { etat.fixes[cle(x.commercial)] = Number(x.fixe); });
      var rk = await db.rpc('clients_connus', { p_annee_min: ANNEE - 1 });
      etat.clientsConnus = (rk.data || []).map(function (c) { return jetons(typeof c === 'string' ? c : c.clients_connus); }).filter(function (j) { return j.length; });
    } catch (e) {
      $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(e)) + '</div>';
      return;
    }
    listes();
    afficher();
  }

  // Calcul : CA et coût prévus par ligne, puis RFA par client répartie au prorata du CA de chaque ligne.
  function calculer() {
    var parClient = {};
    etat.lignes.forEach(function (l) {
      var j = l.inclus ? (Number(l.jours) || 0) : 0;
      l.ca = l.pv * j; l.cout = l.cj * j; l.jPrev = j;
      if (l.inclus) parClient[l.client] = (parClient[l.client] || 0) + l.ca;
    });
    var rfaClient = {};
    Object.keys(parClient).forEach(function (c) { rfaClient[c] = montantRfa(c, parClient[c]); });
    etat.lignes.forEach(function (l) {
      l.rfa = l.inclus && parClient[l.client] ? rfaClient[l.client] * l.ca / parClient[l.client] : 0;
      l.marge = l.ca - l.cout - l.rfa;
    });
    // Jours prévus par collaborateur, toutes affaires confondues, pour signaler les doublons au-delà de 218 jours.
    etat.parCollab = {};
    etat.lignes.forEach(function (l) { if (l.inclus && !l.nouvelle && !l.signee) { var c = etat.parCollab[l.collaborateur] = etat.parCollab[l.collaborateur] || { j: 0, n: 0 }; c.j += l.jPrev; c.n++; } });
  }
  function somme(l) {
    var s = { ca: 0, cout: 0, rfa: 0, marge: 0, jours: 0, caNb: 0, margeNb: 0 };
    l.forEach(function (x) { if (!x.inclus) return; s.ca += x.ca; s.cout += x.cout; s.rfa += x.rfa; s.marge += x.marge; s.jours += x.jPrev; if (x.nouvelle) { s.caNb += x.ca; s.margeNb += x.marge; } });
    return s;
  }

  function dansAgence(l) { return !etat.agence || (etat.agence === '-' ? !l.agence : l.agence === etat.agence); }
  function listes() {
    // Commercial : un seul périmètre (le sien), pas de filtre agence ni commercial. Responsable d'agence : pas de filtre agence.
    var po = P.portee();
    if (!po.total) {
      etat.agence = '';
      $('agence').closest('label').hidden = true;
      if (!po.agence) {
        var cles = {}; etat.lignes.forEach(function (l) { if (l.cle) cles[l.cle] = 1; });
        var ks = Object.keys(cles);
        if (ks.length <= 1) { etat.com = ks[0] || ''; $('com').closest('label').hidden = true; }
      }
    }
    $('agence').innerHTML = '<option value="">' + (P.portee().total ? 'Toutes les agences' : 'Mon périmètre') + '</option>' + etat.agences.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === etat.agence ? ' selected' : '') + '>' + esc(a.nom) + '</option>'; }).join('') +
      (P.portee().total && etat.lignes.some(function (l) { return !l.agence; }) ? '<option value="-"' + (etat.agence === '-' ? ' selected' : '') + '>Sans agence</option>' : '');
    listeCommerciaux();
  }
  function listeCommerciaux() {
    var noms = {};
    etat.lignes.filter(dansAgence).forEach(function (l) { noms[l.cle] = l.commercial || 'Sans commercial'; });
    if (etat.com && !noms[etat.com]) etat.com = '';
    $('com').innerHTML = '<option value="">' + (P.portee().total ? 'Tous les commerciaux' : P.portee().agence ? 'Toute l\'agence' : 'Mon périmètre') + '</option>' + Object.keys(noms).sort().map(function (k) { return '<option value="' + esc(k) + '"' + (k === etat.com ? ' selected' : '') + '>' + esc(noms[k]) + '</option>'; }).join('');
    listeClients();
  }
  function listeClients() {
    var cl = {};
    etat.lignes.filter(function (l) { return dansAgence(l) && (!etat.com || l.cle === etat.com); }).forEach(function (l) { cl[l.client || ''] = 1; });
    if (etat.client && !cl[etat.client]) etat.client = '';
    $('client').innerHTML = '<option value="">Tous les clients</option>' + Object.keys(cl).sort().map(function (c) { return '<option value="' + esc(c) + '"' + (c === etat.client ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
  }

  function tuile(nom, valeur, sous, classe) {
    return '<div class="tuile"><span class="nom">' + esc(nom) + '</span><span class="valeur' + (classe ? ' ' + classe : '') + '">' + valeur + '</span><span class="cible">' + (sous || '') + '</span></div>';
  }

  // Pages : BP 2027 (saisie), Validation des BP, Règles de rémunération (même chargement, affichage différent).
  var VUE = document.body.dataset.vue || 'bp';
  function afficher() {
    if (VUE === 'regles') { $('contenu').innerHTML = blocRegles(); return; }
    calculer();
    var perim = etat.lignes.filter(function (l) { return dansAgence(l) && (!etat.com || l.cle === etat.com) && (!etat.client || l.client === etat.client); });
    var s = somme(perim), incl = perim.filter(function (l) { return l.inclus; });
    var nbAff = Object.keys(grouper(incl, function (l) { return l.affaire; })).length;
    var nbCol = Object.keys(grouper(incl, function (l) { return l.collaborateur; })).length;
    var html = '<div class="grille">' +
      tuile('CA ' + ANNEE, eur(s.ca), n0(s.jours) + ' jours prévus') +
      tuile('Coût', eur(s.cout), 'coût / jour ' + (s.jours ? eur(s.cout / s.jours) : '—')) +
      tuile('RFA estimées', eur(s.rfa), P.portee().total ? 'grilles de la page RFA' : 'sur le CA de votre périmètre') +
      tuile('Marge ' + ANNEE, eur(s.marge), tx(s.marge, s.ca) + ' du CA', s.marge < 0 ? 'alerte' : '') +
      tuile('Marge / jour', s.jours ? eur(s.marge / s.jours) : '—', 'PV / jour ' + (s.jours ? eur(s.ca / s.jours) : '—')) +
      tuile('dont new business', eur(s.margeNb), 'marge · CA ' + eur(s.caNb)) +
      tuile('Affaires', n0(nbAff), n0(nbCol) + ' collaborateurs · ' + n0(perim.length - incl.length) + ' lignes écartées') +
      '</div>';
    if (VUE === 'validation') { $('contenu').innerHTML = blocValidation() || '<div class="carte"><p class="vide">Aucune validation à afficher.</p></div>'; brancher(); return; }
    if (!etat.com) html += tableCommerciaux(perim);
    html += tableMois(perim);
    if (etat.com) html += blocRemuneration();
    html += formulaireNb();
    html += tableAffaires(perim, true);
    html += tableAffaires(perim);
    html += '<p class="source">Base : lignes collaborateur produites en ' + MOIS[etat.moisSource - 2] .toLowerCase() + ' et ' + MOIS[etat.moisSource - 1].toLowerCase() + ' ' + SOURCE + ' (production VSA, mêmes exclusions et réaffectations que le BP). ' +
      'Le PV et le coût par jour viennent du dernier mois produit par le collaborateur sur l\'affaire ; chaque collaborateur est prérempli à ' + JOURS_DEFAUT + ' jours, répartis entre ses affaires au prorata de ses jours du dernier mois s\'il en a plusieurs. ' +
      'Les lignes sans production ou sans CA en ' + MOIS[etat.moisSource - 1].toLowerCase() + ' (avant-vente, forfait facturé au jalon) ou sur une affaire terminée dans VSA sont écartées par défaut : cochez-les pour les reprendre. ' +
      'Les affaires signées dans VSA, en cours en ' + ANNEE + ' et sans production à ce jour sont reprises en embarqué : leurs jours suivent leurs dates de début et de fin, le PV et le coût par jour sont à saisir. ' +
      'Une date de fin saisie sur une affaire (clôture) ramène les jours de chaque consultant à la période restante et arrête le lissage à ce mois. Les prix de vente et coûts par jour se modifient ligne par ligne ou par hausse en % sur les prix VSA ; le prix VSA reste rappelé sous un prix modifié. ' +
      'Le new business est saisi à la main : ses jours partent du mois de démarrage ; il compte pour son montant plein. ' +
      'Les RFA sont estimées sur le CA ' + ANNEE + ' de chaque client avec sa grille, puis réparties au prorata du CA des lignes. Les achats rattachés aux affaires ne sont pas repris. ' +
      'La répartition mensuelle suit les jours ouvrés ' + ANNEE + ' (décembre à 15 jours).</p>';
    $('contenu').innerHTML = html;
    brancher();
  }

  function tableCommerciaux(l) {
    var g = grouper(l, function (x) { return x.cle; });
    var rangs = Object.keys(g).map(function (k) { var x = g[k]; return { k: k, nom: x[0].commercial || 'Sans commercial', agence: x[0].agence, s: somme(x), aff: Object.keys(grouper(x.filter(function (y) { return y.inclus; }), function (y) { return y.affaire; })).length }; })
      .sort(function (a, b) { return b.s.marge - a.s.marge; });
    var t = somme(l);
    return '<div class="carte"><h2>Par commercial' + (etat.agence ? ' — ' + esc(etat.agence === '-' ? 'Sans agence' : nomAgence(etat.agence)) : '') + '</h2><div class="tableau"><table><thead><tr><th>Commercial</th><th>Agence</th><th>Affaires</th><th>Jours</th><th>CA ' + ANNEE + '</th><th>RFA</th><th>Marge ' + ANNEE + '</th><th>%</th><th>Marge / jour</th><th>dont new business</th></tr></thead><tbody>' +
      rangs.map(function (r) {
        return '<tr><td><button type="button" class="lien" data-com="' + esc(r.k) + '">' + esc(r.nom) + '</button></td><td>' + esc(r.agence || '—') + '</td><td>' + n0(r.aff) + '</td><td>' + n0(r.s.jours) + '</td><td>' + eur(r.s.ca) + '</td><td>' + eur(r.s.rfa) + '</td><td>' + eur(r.s.marge) + '</td><td>' + tx(r.s.marge, r.s.ca) + '</td><td>' + (r.s.jours ? eur(r.s.marge / r.s.jours) : '—') + '</td><td>' + (r.s.margeNb ? eur(r.s.margeNb) : '—') + '</td></tr>';
      }).join('') +
      '<tr class="total"><td>Total</td><td></td><td></td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.rfa) + '</td><td>' + eur(t.marge) + '</td><td>' + tx(t.marge, t.ca) + '</td><td>' + (t.jours ? eur(t.marge / t.jours) : '—') + '</td><td>' + eur(t.margeNb) + '</td></tr></tbody></table></div></div>';
  }

  // Lissage mensuel : chaque ligne est répartie au prorata des jours ouvrés, à partir de son mois de démarrage.
  function joursMois() { var jo = []; for (var m = 1; m <= 12; m++) jo.push(P.joursOuvres(ANNEE, m)); return jo; }
  function tableMois(perim) {
    var jo = joursMois(), ca = [], mg = [], nb = [], jp = [];
    for (var m = 0; m < 12; m++) { ca.push(0); mg.push(0); nb.push(0); jp.push(0); }
    perim.forEach(function (l) {
      if (!l.inclus) return;
      var d = Math.max(1, l.debut || 1), f = Math.min(12, l.fin || 12), tot = 0, m;
      for (m = d; m <= f; m++) tot += jo[m - 1];
      for (m = d; m <= f; m++) { var p = tot ? jo[m - 1] / tot : 0; ca[m - 1] += l.ca * p; mg[m - 1] += l.marge * p; jp[m - 1] += (Number(l.jPrev) || 0) * p; if (l.nouvelle) nb[m - 1] += l.marge * p; }
    });
    var somme = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); };
    var tete = '<tr><th></th>' + MOIS.map(function (m) { return '<th>' + m.slice(0, 4) + (m.length > 4 ? '.' : '') + '</th>'; }).join('') + '<th>Total</th></tr>';
    function ligne(nom, v) { return '<tr><td>' + nom + '</td>' + v.map(function (x) { return '<td>' + eur(x) + '</td>'; }).join('') + '<td><strong>' + eur(somme(v)) + '</strong></td></tr>'; }
    return '<div class="carte"><h2>Lissage mensuel ' + ANNEE + '</h2><div class="tableau"><table class="bp"><thead>' + tete + '</thead><tbody>' +
      '<tr><td>Jours prévus <span class="muted small">(saisis par consultant)</span></td>' + jp.map(function (j) { return '<td>' + n0(j) + '</td>'; }).join('') + '<td><strong>' + n0(somme(jp)) + '</strong></td></tr>' +
      ligne('CA', ca) + ligne('Marge', mg) + ligne('dont marge embarqué', mg.map(function (v, i) { return v - nb[i]; })) + ligne('dont marge new business', nb) + '</tbody></table></div><p class="source">Les jours saisis par consultant sont répartis sur ses mois d\'activité (du démarrage à la fin) au prorata des jours ouvrés de chaque mois de ' + ANNEE + ' (décembre compté 15 jours).</p></div>';
  }

  // Mois d'une date dans l'année cible ; une date hors de l'année (ou absente) donne la valeur par défaut.
  function moisDans(date, defaut) { return date && String(date).slice(0, 4) === String(ANNEE) ? Number(String(date).slice(5, 7)) : defaut; }
  // Jours d'un consultant entre deux dates sur l'année cible : 218 jours au prorata des jours ouvrés couverts (mois entamés au prorata calendaire).
  function joursPeriode(dd, df) {
    var jo = joursMois(), t = 0, r = 0, d0 = dd && dd > ANNEE + '-01-01' ? new Date(dd) : new Date(ANNEE, 0, 1), d1 = df && df < ANNEE + '-12-31' ? new Date(df) : new Date(ANNEE, 11, 31);
    for (var m = 1; m <= 12; m++) {
      t += jo[m - 1];
      var a = new Date(ANNEE, m - 1, 1), b = new Date(ANNEE, m, 0), n = b.getDate();
      var deb = d0 > a ? d0 : a, fin = d1 < b ? d1 : b;
      if (fin >= deb) r += jo[m - 1] * (Math.round((fin - deb) / 864e5) + 1) / n;
    }
    return Math.round(JOURS_DEFAUT * r / t * 2) / 2;
  }
  function dateFr(d) { return d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '—'; }

  // Jours d'un consultant démarrant au mois d : 218 jours au prorata des jours ouvrés restants de l'année.
  function joursDepuis(d) { var jo = joursMois(), t = 0, r = 0; for (var m = 1; m <= 12; m++) { t += jo[m - 1]; if (m >= d) r += jo[m - 1]; } return Math.round(JOURS_DEFAUT * r / t * 2) / 2; }
  function optionsCommerciaux(sel) {
    var noms = {};
    etat.lignes.forEach(function (l) { if (l.commercial) noms[cle(l.commercial)] = l.commercial; });
    var po = P.portee();
    etat.membres.forEach(function (m) {
      if (!po.total && !(po.agence && m.agence === po.agence) && !(po.commercial && jetons(po.commercial).every(function (t) { return jetons(m.nom).indexOf(t) >= 0; }))) return;
      if (!Object.keys(noms).some(function (k) { return agenceDe(noms[k]) === m.agence && jetons(m.nom).every(function (t) { return jetons(noms[k]).indexOf(t) >= 0; }); })) noms[cle(m.nom)] = m.nom;
    });
    return Object.keys(noms).sort().map(function (k) { return '<option value="' + esc(noms[k]) + '"' + (k === sel ? ' selected' : '') + '>' + esc(noms[k]) + '</option>'; }).join('');
  }
  function formulaireNb() {
    if (!etat.peutEcrire) return '';
    var clients = {}; etat.lignes.forEach(function (l) { if (l.client) clients[l.client] = 1; });
    return '<details class="carte" id="bloc-nb"' + (etat.nbOuvert ? ' open' : '') + '><summary><h2 style="display: inline">Ajouter du new business</h2> <span class="muted small">affaire à signer en ' + ANNEE + '</span></summary>' +
      '<form id="form-nb" class="en-ligne" style="margin-top: 12px">' +
      '<label>Commercial<select id="nb-com" required><option value="">Choisir…</option>' + optionsCommerciaux(etat.com) + '</select></label>' +
      '<label>Client<input id="nb-client" list="nb-clients" required placeholder="Client" value="' + esc(etat.client) + '"></label><datalist id="nb-clients">' + Object.keys(clients).sort().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      '<label>Intitulé<input id="nb-lib" required placeholder="Ex. TMA data, renfort Java…"></label>' +
      '<label>Consultants<input type="number" id="nb-n" min="1" max="50" step="1" value="1" style="width: 80px"></label>' +
      '<label>PV / jour<input type="number" id="nb-pv" min="0" step="10" required style="width: 100px"></label>' +
      '<label>Coût / jour<input type="number" id="nb-cj" min="0" step="10" required style="width: 100px"></label>' +
      '<label>Démarrage<select id="nb-debut">' + MOIS.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + '</option>'; }).join('') + '</select></label>' +
      '<label>Jours / consultant<input type="number" id="nb-j" min="0" max="366" step="0.5" value="' + JOURS_DEFAUT + '" style="width: 90px"></label>' +
      '<button type="submit" class="bouton">Ajouter</button></form>' +
      '<p class="source">Une ligne est créée par consultant. Les jours se recalculent quand vous changez le mois de démarrage (218 jours au prorata des jours ouvrés restants) ; vous pouvez les modifier.</p></details>';
  }

  // nbSeul : la liste du new business saisi, affichée sous le formulaire d'ajout ; sinon les affaires embarquées.
  function tableAffaires(perim, nbSeul) {
    var vis = nbSeul ? perim.filter(function (l) { return l.nouvelle; }) : perim.filter(function (l) { return !l.nouvelle; });
    if (!nbSeul) vis = etat.vue === 'toutes' ? vis : etat.vue === 'ecartees' ? vis.filter(function (l) { return !l.inclus; }) : vis.filter(function (l) { return l.inclus; });
    var f = etat.filtre.toLowerCase();
    var g = grouper(vis, function (l) { return l.affaire; });
    var aff = Object.keys(g).map(function (k) { var x = g[k]; return { ref: k, lignes: x, s: somme(x), client: x[0].client, objet: x[0].objet, commercial: x[0].commercial, mode: x[0].mode, etatVsa: x[0].etatVsa, cat: x[0].cat, debut: x[0].debut, proba: x[0].proba, signee: x[0].signee }; });
    if (f) aff = aff.filter(function (a) { return [a.ref, a.client, a.objet, a.commercial].concat(a.lignes.map(function (y) { return y.collaborateur; })).join(' ').toLowerCase().indexOf(f) >= 0; });
    // Embarqué d'abord, puis new business ; dans chaque groupe, par marge décroissante.
    aff.sort(function (a, b) { return (a.cat === 'nb') - (b.cat === 'nb') || (!a.signee) - (!b.signee) || b.s.marge - a.s.marge || (a.ref < b.ref ? -1 : 1); });
    // New business : regroupé par commercial (commerciaux par marge décroissante, puis affaires par marge).
    if (nbSeul) {
      var mc = {}; aff.forEach(function (a) { mc[a.commercial] = (mc[a.commercial] || 0) + a.s.marge; });
      aff.sort(function (a, b) { return a.commercial === b.commercial ? ((a.debut || 1) - (b.debut || 1) || b.s.marge - a.s.marge) : mc[b.commercial] - mc[a.commercial] || (a.commercial < b.commercial ? -1 : 1); });
    }
    var ro = etat.peutEcrire ? '' : ' disabled', precedent = null;
    var corps = aff.map(function (a) {
      var ouvert = !!etat.ouvertes[a.ref] || !!f || a.cat === 'nb', s = a.s, entete = '';
      if (nbSeul && a.commercial !== precedent) {
        precedent = a.commercial;
        var gc = aff.filter(function (x) { return x.commercial === a.commercial; }), sc = somme([].concat.apply([], gc.map(function (x) { return x.lignes; })));
        entete = '<tr class="groupe"><td>' + esc(a.commercial || 'Sans commercial') + ' <span class="muted small">' + n0(gc.length) + ' affaire' + (gc.length > 1 ? 's' : '') + '</span></td><td></td><td></td><td></td><td>' + n0(sc.jours) + '</td><td>' + eur(sc.ca) + '</td><td>' + eur(sc.marge) + '</td><td>' + tx(sc.marge, sc.ca) + '</td><td></td></tr>';
      }
      if (a.cat !== precedent && !nbSeul) {
        precedent = a.cat;
        var gl = aff.filter(function (x) { return x.cat === a.cat; }), gs = somme([].concat.apply([], gl.map(function (x) { return x.lignes; })));
        entete = '<tr class="groupe"><td>' + (a.cat === 'nb' ? 'New business' : 'Embarqué') + ' <span class="muted small">' + n0(gl.length) + ' affaires</span></td><td></td><td></td><td></td><td>' + n0(gs.jours) + '</td><td>' + eur(gs.ca) + '</td><td>' + eur(gs.marge) + '</td><td>' + tx(gs.marge, gs.ca) + '</td><td></td></tr>';
      }
      if (a.cat === 'nb' || a.signee) {
        var ka = esc(a.ref), sg = etat.signees[a.ref] || {};
        // New business à un seul consultant : l'affaire et le consultant tiennent sur une seule ligne.
        if (!a.signee && a.lignes.length === 1) {
          var l1 = a.lignes[0], k1 = esc(cleLigne(l1));
          return entete + '<tr class="affaire collab"><td><div class="nb-ligne"><span title="' + esc((a.client || '') + ' · ' + (a.objet || '')) + '">' + esc(a.client || 'Sans client') + ' <span class="muted">· ' + esc(a.objet || 'New business') + '</span></span>' +
            '<label class="small cloture">Démarrage <select class="mini" data-debut="' + ka + '"' + ro + ' aria-label="Mois de démarrage de ' + esc(a.objet || a.ref) + '">' + MOIS.map(function (m, i) { return '<option value="' + (i + 1) + '"' + (i + 1 === a.debut ? ' selected' : '') + '>' + m.slice(0, 4) + (m.length > 4 ? '.' : '') + '</option>'; }).join('') + '</select></label></div></td>' +
            '<td><input type="number" class="jours" min="0" step="10" value="' + Math.round(l1.pv) + '" data-pv="' + k1 + '" aria-label="PV par jour de ' + esc(a.objet || '') + '"' + ro + '></td>' +
            '<td><input type="number" class="jours" min="0" step="10" value="' + Math.round(l1.cj) + '" data-cj="' + k1 + '" aria-label="Coût par jour de ' + esc(a.objet || '') + '"' + ro + '></td><td>' + eur(l1.pv - l1.cj) + '</td>' +
            '<td><input type="number" class="jours" min="0" max="366" step="0.5" value="' + (Number(l1.jours) || 0) + '" data-jours="' + k1 + '" aria-label="Jours prévus de ' + esc(a.objet || '') + '"' + ro + '></td>' +
            '<td>' + eur(l1.ca) + '</td><td>' + eur(l1.marge) + '</td><td>' + tx(l1.marge, l1.ca) + '</td>' +
            '<td>' + (etat.peutEcrire ? '<button type="button" class="poubelle" data-suppr="' + ka + '" title="Supprimer cette affaire" aria-label="Supprimer ' + esc(a.objet || 'cette affaire') + '"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></button>' : '') + '</td></tr>';
        }
        var trn = entete + (a.signee ? '<tr class="affaire"><td><span class="etiquette">signée · sans production</span> <strong>' + esc(a.ref) + '</strong> <span class="small">' + esc(a.client || '') + '</span> <span class="muted small">' + esc(a.commercial || '') + '</span>' +
          '<span class="small" style="display: block; margin-top: 4px">' + esc(a.objet || '') + ' · du ' + dateFr(sg.dd) + ' au ' + dateFr(sg.df) +
          (a.lignes.some(function (l) { return l.inclus && (!l.pv || !l.cj); }) ? ' · <span class="etiquette alerte">' + (a.lignes.some(function (l) { return l.inclus && !l.pv; }) ? 'PV et coût à saisir' : 'coût à saisir') + '</span>' : '') +
          (etat.peutEcrire ? ' · <button type="button" class="lien" data-plus="' + ka + '">+ consultant</button>' : '') + '</span></td>' +
          '<td colspan="3" class="col-cloture">' + champCloture(a) + '</td><td>' + n0(s.jours) + '</td><td>' + eur(s.ca) + '</td><td>' + eur(s.marge) + '</td><td>' + tx(s.marge, s.ca) + '</td><td></td></tr>' :
          '<tr class="affaire"><td><div class="nb-ligne"><span title="' + esc((a.client || '') + ' · ' + (a.objet || '')) + '">' + esc(a.client || 'Sans client') + ' <span class="muted">· ' + esc(a.objet || 'New business') + '</span></span>' +
          '<label class="small cloture">Démarrage <select class="mini" data-debut="' + ka + '"' + ro + ' aria-label="Mois de démarrage de ' + esc(a.objet || a.ref) + '">' + MOIS.map(function (m, i) { return '<option value="' + (i + 1) + '"' + (i + 1 === a.debut ? ' selected' : '') + '>' + m.slice(0, 4) + (m.length > 4 ? '.' : '') + '</option>'; }).join('') + '</select></label></div></td><td></td><td></td><td></td>' +

          '<td>' + n0(s.jours) + '</td><td>' + eur(s.ca) + '</td><td>' + eur(s.marge) + '</td><td>' + tx(s.marge, s.ca) + '</td>' +
          '<td>' + (etat.peutEcrire ? '<button type="button" class="poubelle" data-suppr="' + ka + '" title="Supprimer cette affaire" aria-label="Supprimer ' + esc(a.objet || 'cette affaire') + '"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></button>' : '') + '</td></tr>');
        trn += a.lignes.sort(function (x, y) { return x.collaborateur < y.collaborateur ? -1 : 1; }).map(function (l) {
          var k = esc(cleLigne(l));
          return '<tr class="collab' + (l.inclus ? '' : ' ecartee') + '"><td style="padding-left: 32px">' + esc(l.collaborateur) + '</td>' +
            '<td><input type="number" class="jours" min="0" step="10" value="' + Math.round(l.pv) + '" data-pv="' + k + '" aria-label="PV par jour ' + esc(l.collaborateur) + '"' + ro + '></td>' +
            '<td><input type="number" class="jours" min="0" step="10" value="' + Math.round(l.cj) + '" data-cj="' + k + '" aria-label="Coût par jour ' + esc(l.collaborateur) + '"' + ro + '></td><td>' + eur(l.pv - l.cj) + '</td>' +
            '<td><input type="number" class="jours" min="0" max="366" step="0.5" value="' + (Number(l.jours) || 0) + '" data-jours="' + k + '" aria-label="Jours prévus ' + esc(l.collaborateur) + '"' + ro + (l.inclus ? '' : ' disabled') + '></td>' +
            '<td>' + (l.inclus ? eur(l.ca) : '—') + '</td><td>' + (l.inclus ? eur(l.marge) : '—') + '</td><td>' + (l.inclus ? tx(l.marge, l.ca) : '') + '</td>' +
            (l.nouvelle ? '<td>' + (etat.peutEcrire ? '<button type="button" class="poubelle" data-suppr-ligne="' + k + '" title="Supprimer ce consultant" aria-label="Supprimer ' + esc(l.collaborateur) + ' de ' + esc(l.objet || 'cette affaire') + '"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></button>' : '') + '</td></tr>'
              : '<td><input type="checkbox" data-inclus="' + k + '"' + (l.inclus ? ' checked' : '') + ro + ' aria-label="Inclure ' + esc(l.collaborateur) + ' dans le BP"></td></tr>');
        }).join('');
        return trn;
      }
      var tr = entete + '<tr class="affaire"><td><button type="button" class="deplier" aria-expanded="' + ouvert + '" data-aff="' + esc(a.ref) + '"><span class="chevron-t" aria-hidden="true"></span>' + esc(a.ref) + '</button> ' +
        (a.mode && !/REGIE/i.test(a.mode) ? '<span class="etiquette">' + esc(a.mode.toLowerCase()) + '</span> ' : '') +
        (/TERMIN/i.test(a.etatVsa) ? '<span class="etiquette">terminée</span> ' : '') +
        '<span class="small">' + esc(a.client || '') + '</span> <span class="muted small">' + esc(a.commercial || '') + '</span></td>' +
        '<td colspan="3" class="col-cloture">' + champCloture(a) + '</td><td>' + n0(s.jours) + '</td><td>' + eur(s.ca) + '</td><td>' + eur(s.marge) + '</td><td>' + tx(s.marge, s.ca) + '</td><td></td></tr>';
      if (ouvert) {
        tr += a.lignes.sort(function (x, y) { return x.collaborateur < y.collaborateur ? -1 : 1; }).map(function (l) {
          var c = etat.parCollab[l.collaborateur], dbl = l.inclus && c && c.n > 1 && c.j > JOURS_DEFAUT;
          var notes = [];
          if (l.externe) notes.push('<span class="etiquette">S/T</span>');
          if (l.sansCa) notes.push('<span class="etiquette">sans CA en ' + MOIS[etat.moisSource - 1].toLowerCase() + '</span>');
          if (l.horsDernierMois) notes.push('<span class="etiquette">pas de prod. en ' + MOIS[etat.moisSource - 1].toLowerCase() + '</span>');
          if (dbl) notes.push('<span class="etiquette alerte" title="Ce collaborateur est prévu sur ' + c.n + ' affaires">' + n0(c.j) + ' j au total</span>');
          var k = esc(cleLigne(l));
          return '<tr class="collab' + (l.inclus ? '' : ' ecartee') + '"><td style="padding-left: 32px">' + esc(l.collaborateur) + ' ' + notes.join(' ') + '</td>' +
            '<td>' + champPrix('pv', k, l) + '</td><td>' + champPrix('cj', k, l) + '</td><td>' + eur(l.pv - l.cj) + '</td>' +
            '<td><input type="number" class="jours" min="0" max="366" step="0.5" value="' + (Number(l.jours) || 0) + '" data-jours="' + k + '" aria-label="Jours prévus ' + esc(l.collaborateur) + '"' + ro + (l.inclus ? '' : ' disabled') + '></td>' +
            '<td>' + (l.inclus ? eur(l.ca) : '—') + '</td><td' + (l.marge < 0 && l.inclus ? ' class="alerte"' : '') + '>' + (l.inclus ? eur(l.marge) : '—') + '</td><td>' + (l.inclus ? tx(l.marge, l.ca) : '') + '</td>' +
            '<td><input type="checkbox" data-inclus="' + k + '"' + (l.inclus ? ' checked' : '') + ro + ' aria-label="Inclure ' + esc(l.collaborateur) + ' dans le BP"></td></tr>';
        }).join('');
      }
      return tr;
    }).join('');
    var tete = '<div class="tableau"><table class="bp"><thead><tr><th>Affaire / collaborateur</th><th>PV / jour</th><th>Coût / jour</th><th>Marge / jour</th><th>Jours ' + ANNEE + '</th><th>CA</th><th>Marge</th><th>%</th><th>' + (nbSeul ? '<span class="sr-only">Supprimer</span>' : 'Inclus') + '</th></tr></thead><tbody>';
    if (nbSeul) {
      if (!aff.length) return '';
      var tn = somme(vis);
      return '<div class="carte"><h2>New business ' + ANNEE + ' <span class="muted small">' + n0(aff.length) + ' affaire' + (aff.length > 1 ? 's' : '') + ' · CA ' + eur(tn.ca) + ' · marge ' + eur(tn.marge) + '</span></h2>' + tete + corps + '</tbody></table></div></div>';
    }
    var opt = function (v, t) { return '<option value="' + v + '"' + (etat.vue === v ? ' selected' : '') + '>' + t + '</option>'; };
    return '<div class="carte"><div class="ligne-titre"><h2>Affaires embarquées ' + ANNEE + ' <span class="muted small">' + n0(aff.length) + '</span></h2>' +
      '<label class="en-ligne">Rechercher<input type="search" id="filtre" value="' + esc(etat.filtre) + '" placeholder="Affaire, client, collaborateur…"></label></div>' +
      '<div class="barre-bp"><span class="groupe-barre"><select id="vue" class="mini" aria-label="Lignes affichées">' + opt('incluses', 'Incluses') + opt('ecartees', 'Écartées') + opt('toutes', 'Toutes') + '</select>' +
      '<button type="button" class="bouton secondaire mini" id="tout-ouvrir">Déplier</button><button type="button" class="bouton secondaire mini" id="tout-fermer">Replier</button></span>' +
      (etat.peutEcrire ? masse() : '') +
      '<span class="small muted" id="statut-saisie" role="status"></span></div>' +
      tete + (corps || '<tr><td colspan="9" class="muted">Aucune affaire.</td></tr>') + '</tbody></table></div></div>';
  }

  // Saisie en masse : un nombre de jours sur l'année pour chaque consultant embarqué d'un client (ou de toutes les lignes affichées).
  // Champ de prix d'une ligne embarquée : prérempli avec VSA ; si modifié, rappel du prix VSA et lien pour y revenir.
  function champCloture(a) {
    var d = a.lignes[0] && a.lignes[0].dateFin, ka = esc(a.ref);
    if (a.lignes.some(function (l) { return l.arretee; })) {
      return '<span class="small cloture"><span class="etiquette alerte">arrêtée au 31/12/' + (ANNEE - 1) + '</span>' + (etat.peutEcrire ? ' <button type="button" class="lien" data-reprendre="' + ka + '">reprendre</button>' : '') + '</span>';
    }
    if (!etat.peutEcrire && !d) return '';
    return (etat.peutEcrire ? '<button type="button" class="lien small" data-arreter="' + ka + '" title="Écarter toute l\'affaire du BP ' + ANNEE + '">Arrêter au 31/12/' + (ANNEE - 1) + '</button> ' : '') + '<label class="small cloture">' + (d ? '<span class="etiquette alerte">clôture</span> ' : '') + 'Fin ' + ANNEE + ' <input type="date" class="mini" min="' + ANNEE + '-01-01" max="' + ANNEE + '-12-31" value="' + esc(d || '') + '" data-cloture="' + esc(a.ref) + '"' + (etat.peutEcrire ? '' : ' disabled') + ' aria-label="Date de clôture de ' + esc(a.ref) + '"></label>';
  }
  function champPrix(q, k, l) {
    var v = q === 'pv' ? l.pv : l.cj, src = q === 'pv' ? l.pvSrc : l.cjSrc, nom = q === 'pv' ? 'PV' : 'Coût';
    var modif = l.prixSaisis && Math.round(v) !== Math.round(src);
    return '<input type="number" class="jours' + (modif ? ' modifie' : '') + '" min="0" step="5" value="' + Math.round(v) + '" data-' + q + '="' + k + '" aria-label="' + nom + ' par jour ' + esc(l.collaborateur) + '"' + (etat.peutEcrire ? '' : ' disabled') + '>' +
      (modif ? '<span class="small muted" style="display: block">VSA ' + eur(src) + (etat.peutEcrire ? ' · <button type="button" class="lien" data-reset="' + k + '">rétablir</button>' : '') + '</span>' : '');
  }

  function masse() {
    var cl = {};
    etat.lignes.filter(function (l) { return !l.nouvelle && !l.signee && l.inclus && dansAgence(l) && (!etat.com || l.cle === etat.com); }).forEach(function (l) { if (l.client) cl[l.client] = (cl[l.client] || 0) + 1; });
    return '<span class="groupe-barre"><select id="masse-client" class="mini" aria-label="Client"><option value="">Tous les clients</option>' +
      Object.keys(cl).sort().map(function (c) { return '<option value="' + esc(c) + '"' + (c === etat.client ? ' selected' : '') + '>' + esc(c) + ' (' + cl[c] + ')</option>'; }).join('') + '</select>' +
      '<label class="barre-champ">Jours<input type="number" id="jours-masse" class="mini" min="0" max="366" step="0.5" value="' + JOURS_DEFAUT + '" aria-label="Jours par consultant sur ' + ANNEE + '"></label>' +
      '<button type="button" class="bouton secondaire mini" id="appliquer">Appliquer</button></span>' +
      '<span class="groupe-barre"><label class="barre-champ">PV +<input type="number" id="hausse-pv" class="mini" step="0.5" value="0" aria-label="Hausse du PV en %">%</label>' +
      '<label class="barre-champ">Coût +<input type="number" id="hausse-cj" class="mini" step="0.5" value="0" aria-label="Hausse du coût en %">%</label>' +
      '<button type="button" class="bouton secondaire mini" id="appliquer-hausse" title="Hausse appliquée aux prix VSA">Appliquer</button></span>';
  }

  // Lignes embarquées visibles (filtres agence, commercial, client et recherche) touchées par une saisie en masse.
  function ciblesMasse() {
    var c = etat.lignes.filter(function (l) { return l.inclus && !l.nouvelle && !l.signee && dansAgence(l) && (!etat.com || l.cle === etat.com) && (!etat.client || l.client === etat.client); });
    var fl = etat.filtre.toLowerCase();
    if (fl) c = c.filter(function (l) { return [l.affaire, l.client, l.objet, l.commercial, l.collaborateur].join(' ').toLowerCase().indexOf(fl) >= 0; });
    return c;
  }

  async function enregistrer(lignes) {
    var st = $('statut-saisie');
    if (st) st.textContent = 'Enregistrement…';
    var rows = lignes.map(function (l) { return { annee: ANNEE, affaire: l.affaire, collaborateur: l.collaborateur, client: l.client, commercial: l.commercial, mode: l.mode, pv_j: Math.round(l.pv * 100) / 100, cout_j: Math.round(l.cj * 100) / 100, jours: Number(l.jours) || 0, inclus: l.inclus, nouvelle: !!l.nouvelle, libelle: l.nouvelle ? l.objet : null, debut: l.debut || 1, probabilite: l.nouvelle ? l.proba : 100, prix_saisis: !!l.prixSaisis, date_fin: l.dateFin || null, maj_le: new Date().toISOString() }; });
    var r = await db.from('bp_previsionnel').upsert(rows, { onConflict: 'annee,affaire,collaborateur' });
    st = $('statut-saisie');
    if (r.error) { if (st) st.textContent = 'Échec : ' + P.errText(r.error); return; }
    lignes.forEach(function (l) { l.saisie = true; });
    if (st) st.textContent = 'Enregistré.';
  }
  // Saisie dans un champ : la page n'est recalculée et la ligne enregistrée qu'à la sortie du champ (ou Entrée),
  // pas à chaque clic sur les flèches. Redessiner la page pendant un clic sur les flèches faisait planter Safari.
  function saisieDifferee(i, appliquer) {
    var modifie = false;
    i.addEventListener('input', function () { modifie = true; });
    i.addEventListener('change', function () { modifie = true; });
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } });
    i.addEventListener('blur', function () {
      if (!modifie) return;
      modifie = false;
      var ls = appliquer();
      setTimeout(function () {
        var a = document.activeElement, sel = null;
        if (a && a !== document.body && a.attributes) {
          for (var x = 0; x < a.attributes.length; x++) { var at = a.attributes[x]; if (at.name.indexOf('data-') === 0) { sel = '[' + at.name + '="' + CSS.escape(at.value) + '"]'; break; } }
          if (!sel && a.id) sel = '#' + CSS.escape(a.id);
        }
        afficher();
        if (ls && ls.length) enregistrer(ls);
        if (sel) { var n = document.querySelector(sel); if (n) n.focus(); }
      }, 0);
    });
  }
  function trouver(k) { return etat.lignes.find(function (l) { return cleLigne(l) === k; }); }

  // ---------- Rémunération prévisionnelle d'un ingénieur d'affaires (modèle 2027) ----------
  // 2 % de la marge embarquée ; par intervenant en new business : 10 × la marge journalière (20 × pour un nouveau compte),
  // booster 300 € au-delà de 25 % de taux de marge ; 600 € par mois comptant au moins 3 démarrages.
  function nouveauCompte(client) {
    var j = jetons(client); if (!j.length) return false;
    return !(etat.clientsConnus || []).some(function (k) { return j.every(function (t) { return k.indexOf(t) >= 0; }) || (k.length && k.every(function (t) { return j.indexOf(t) >= 0; })); });
  }
  function calculRem(lignes) {
    var emb = 0, nb = [], parMois = {};
    lignes.forEach(function (l) {
      if (!l.inclus) return;
      if (!l.nouvelle) { emb += l.marge; return; }
      if (!(Number(l.jPrev) > 0)) return;
      var m = l.pv - l.cj, nc = nouveauCompte(l.client), tx = l.pv ? m / l.pv : 0;
      nb.push({ l: l, m: m, nc: nc, tx: tx, prime: Math.max(0, m) * (nc ? 20 : 10), booster: tx > 0.25 ? 300 : 0 });
      parMois[l.debut || 1] = (parMois[l.debut || 1] || 0) + 1;
    });
    var moisVolume = Object.keys(parMois).filter(function (k) { return parMois[k] >= 3; }).map(Number);
    var r = { emb: emb, commission: 0.02 * Math.max(0, emb), nb: nb, primes: 0, boosters: 0, volume: 600 * moisVolume.length, moisVolume: moisVolume };
    nb.forEach(function (x) { r.primes += x.prime; r.boosters += x.booster; });
    r.variable = r.commission + r.primes + r.boosters + r.volume;
    return r;
  }
  function blocRegles() {
    var R = [
      ['Commission sur l\'embarqué', '2 % de la marge brute réalisée sur les affaires embarquées (en cours au 31/12/' + (ANNEE - 1) + ' et listées au BP validé). Une affaire absente de l\'embarqué au BP ne peut pas y être ajoutée ensuite.'],
      ['Prime nouvelle affaire', '10 fois la marge journalière de l\'intervenant (TJM − CJM − frais journaliers), une prime par intervenant placé.'],
      ['Ouverture de compte', '20 fois la marge journalière (au lieu de 10) quand la nouvelle affaire est signée avec un nouveau client, sans facturation sur les 12 mois précédents. Les deux primes ne se cumulent pas.'],
      ['Déclenchement', 'Prime acquise après un mois complet de prestation de l\'intervenant, sous un bon de commande client d\'au moins 3 mois. Elle reste acquise si la mission s\'arrête avant la fin du bon de commande, sauf annulation ou impayé.'],
      ['Booster taux de marge', '300 € pour un sous-traitant à plus de 25 % de taux de marge ; 600 € pour un salarié ou une embauche à plus de 40 %. Mêmes conditions de déclenchement.'],
      ['Prime de volume', '600 € pour chaque mois comptant au moins 3 démarrages d\'intervenants sur de nouvelles affaires.'],
      ['Exclusions', 'Les renouvellements, prolongations et remplacements sur une affaire embarquée ne sont pas des nouvelles affaires. Les forfaits, CDC et CDS sont traités au cas par cas.'],
      ['Versement', 'Commission calculée chaque mois sur la marge du mois précédent ; primes versées avec le salaire du mois suivant leur acquisition. Aucune avance sur variable. Pas de plafond.'],
      ['Régularisations', 'Impayés, avoirs et annulations sont déduits de la marge ; une prime déjà versée est régularisée sur les primes suivantes.']
    ];
    return '<details class="carte regles" open><summary><strong>Règles de rémunération variable ' + ANNEE + '</strong> <span class="muted small">(ingénieur d\'affaires)</span></summary><table class="chiffres regles"><tbody>' +
      R.map(function (x) { return '<tr><td><strong>' + x[0] + '</strong></td><td class="small">' + x[1] + '</td></tr>'; }).join('') +
      '</tbody></table><p class="source">La rémunération prévisionnelle de chaque commercial est calculée dans le BP ' + ANNEE + ' (choisir un commercial) : elle suppose le BP réalisé tel que saisi, boosters comptés au seuil sous-traitant (25 %). Seul l\'avenant signé fait foi.</p></details>';
  }
  function blocRemuneration() {
    var lignes = etat.lignes.filter(function (l) { return l.cle === etat.com; });
    if (!lignes.length) return '';
    var r = calculRem(lignes), fixe = etat.fixes ? etat.fixes[etat.com] : null, nom = lignes[0].commercial, admin = moi().admin && etat.peutEcrire;
    var champFixe = admin ? '<input type="number" class="jours" id="rem-fixe" min="0" step="1000" value="' + (fixe != null ? fixe : '') + '" placeholder="à saisir" style="width: 110px" aria-label="Fixe annuel brut"> €' : (fixe != null ? eur(fixe) : '<span class="muted">non renseigné</span>');
    var nbNc = r.nb.filter(function (x) { return x.nc; }).length;
    var lig = function (a, b, c, cl) { return '<tr' + (cl ? ' class="' + cl + '"' : '') + '><td>' + a + '</td><td class="small">' + b + '</td><td>' + c + '</td></tr>'; };
    var html = '<div class="carte"><h2>Rémunération prévisionnelle ' + ANNEE + ' — ' + esc(nom) + '</h2>' +
      '<div class="tableau"><table class="chiffres"><thead><tr><th>Élément</th><th>Base de calcul</th><th>Montant brut</th></tr></thead><tbody>' +
      lig('Rémunération fixe', 'Salaire annuel brut', champFixe) +
      lig('Commission sur marge embarquée', '2 % × ' + eur(r.emb) + ' de marge embarquée prévue', eur(r.commission)) +
      lig('Primes nouvelles affaires', (r.nb.length - nbNc) + ' intervenant' + (r.nb.length - nbNc > 1 ? 's' : '') + ' × 10 la marge journalière' + (nbNc ? ' et ' + nbNc + ' ouverture' + (nbNc > 1 ? 's' : '') + ' de compte × 20' : ''), eur(r.primes)) +
      lig('Boosters taux de marge', r.nb.filter(function (x) { return x.booster; }).length + ' nouvelle(s) affaire(s) au-dessus de 25 % de marge', eur(r.boosters)) +
      lig('Prime de volume mensuel', r.moisVolume.length ? r.moisVolume.map(function (m) { return MOIS[m - 1]; }).join(', ') + ' : 3 démarrages ou plus' : 'aucun mois à 3 démarrages', eur(r.volume)) +
      lig('<strong>Rémunération variable prévisionnelle</strong>', eur(r.variable / 12) + ' par mois en moyenne', '<strong>' + eur(r.variable) + '</strong>', 'total') +
      (fixe != null ? lig('<strong>Rémunération brute annuelle prévisionnelle</strong>', 'Fixe + variable, BP réalisé à 100 % · variable = ' + Math.round(100 * r.variable / (fixe + r.variable)) + ' % du total', '<strong>' + eur(fixe + r.variable) + '</strong>', 'total') : '') +
      '</tbody></table></div>';
    if (r.nb.length) {
      html += '<details style="margin-top: 10px"><summary class="small">Détail des primes new business (' + r.nb.length + ' intervenants)</summary><div class="tableau"><table class="chiffres"><thead><tr><th>Client · poste</th><th>Démarrage</th><th>Marge / jour</th><th>Taux</th><th>Jours ' + ANNEE + '</th><th>Marge prévue</th><th>Prime</th><th>Booster</th></tr></thead><tbody>' +
        r.nb.sort(function (a, b) { return (a.l.debut || 1) - (b.l.debut || 1); }).map(function (x) {
          return '<tr><td>' + esc(x.l.client || '') + ' <span class="muted">· ' + esc(x.l.objet || '') + '</span>' + (x.nc ? ' <span class="etiquette ok">nouveau compte</span>' : '') + '</td><td>' + MOIS[(x.l.debut || 1) - 1] + '</td><td>' + eur(x.m) + '</td><td>' + (100 * x.tx).toFixed(1).replace('.', ',') + ' %</td><td>' + n0(x.l.jPrev) + '</td><td>' + eur(x.l.marge) + '</td><td>' + (x.nc ? '20' : '10') + ' × = ' + eur(x.prime) + '</td><td>' + (x.booster ? eur(x.booster) : '') + '</td></tr>';
        }).join('') + '</tbody></table></div></details>';
    }
    html += '</div>';
    return html;
  }

  // ---------- Validation du BP : commercial → responsable d'agence → directeur commercial → validation finale (avenants) ----------
  async function chargerValidations() {
    var rv = await db.from('bp_validations').select('id, niveau, cible, valide_par, valide_par_nom, pour_le_compte, valide_le, totaux, commentaire').eq('annee', ANNEE).eq('actif', true);
    etat.valid = rv.error ? [] : (rv.data || []);
    var rh = await db.from('bp_validations').select('niveau, cible, annule_le, motif_annulation').eq('annee', ANNEE).eq('actif', false).order('annule_le', { ascending: false }).limit(5);
    etat.validAnnulees = rh.error ? [] : (rh.data || []).filter(function (x) { return /modifi/i.test(x.motif_annulation || ''); });
  }
  function validation(niveau, cible) { var c = String(cible || '').toUpperCase(); return (etat.valid || []).find(function (v) { return v.niveau === niveau && String(v.cible).toUpperCase() === c; }); }
  function lissage(lignes) {
    var jo = joursMois(), ca = [], mg = [], nb = [], jp = [], m;
    for (m = 0; m < 12; m++) { ca.push(0); mg.push(0); nb.push(0); jp.push(0); }
    lignes.forEach(function (l) {
      if (!l.inclus) return;
      var d = Math.max(1, l.debut || 1), f = Math.min(12, l.fin || 12), tot = 0;
      for (m = d; m <= f; m++) tot += jo[m - 1];
      for (m = d; m <= f; m++) { var p = tot ? jo[m - 1] / tot : 0; ca[m - 1] += l.ca * p; mg[m - 1] += l.marge * p; jp[m - 1] += (Number(l.jPrev) || 0) * p; if (l.nouvelle) nb[m - 1] += l.marge * p; }
    });
    var r = function (a) { return a.map(function (x) { return Math.round(x); }); };
    return { jours: r(jp), ca: r(ca), marge: r(mg), marge_nb: r(nb) };
  }
  function totaux(lignes) { var s = somme(lignes); return { ca: Math.round(s.ca), cout: Math.round(s.cout), rfa: Math.round(s.rfa), marge: Math.round(s.marge), marge_nb: Math.round(s.margeNb), marge_emb: Math.round(s.marge - s.margeNb), ca_nb: Math.round(s.caNb), jours: Math.round(s.jours * 2) / 2 }; }
  function detail(lignes) {
    return { lignes: lignes.filter(function (l) { return l.inclus; }).map(function (l) { return { affaire: l.nouvelle ? null : l.affaire, client: l.client, objet: l.objet || null, collaborateur: l.collaborateur, nouvelle: !!l.nouvelle, debut: l.debut || 1, fin: l.fin || 12, jours: Number(l.jPrev) || 0, pv_j: Math.round(l.pv), cout_j: Math.round(l.cj), ca: Math.round(l.ca), rfa: Math.round(l.rfa || 0), marge: Math.round(l.marge) }; }), mensuel: lissage(lignes) };
  }
  // Commerciaux du BP (lignes incluses), rangés par agence.
  function structureValidation() {
    var g = grouper(etat.lignes.filter(function (l) { return l.inclus; }), function (l) { return l.cle; });
    var coms = Object.keys(g).map(function (k) { return { cle: k, nom: g[k][0].commercial || 'Sans commercial', agence: g[k][0].agence || null, lignes: g[k] }; }).sort(function (a, b) { return a.nom < b.nom ? -1 : 1; });
    var ag = etat.agences.filter(function (a) { return coms.some(function (c) { return c.agence === a.code; }); });
    return { coms: coms, agences: ag, sansAgence: coms.filter(function (c) { return !c.agence; }) };
  }
  function moi() { var p = P.portee(); return { role: p.role, admin: p.admin, agence: p.agence, nom: p.commercial }; }
  function estMoi(nom) { var m = moi(), j = jetons(m.nom); return j.length > 0 && j.every(function (t) { return jetons(nom).indexOf(t) >= 0; }); }
  function badge(v) {
    if (!v) return '<span class="etiquette">à valider</span>';
    return '<span class="etiquette ok">validé</span> <span class="small muted">' + new Date(v.valide_le).toLocaleDateString('fr-FR') + ' · ' + esc(v.valide_par_nom || '') + (v.pour_le_compte ? ' (pour le compte)' : '') + '</span>';
  }
  function boutonAnnuler(v) {
    var m = moi(), uid = etat.uid;
    if (!v || !(m.admin || m.role === 'directeur' || v.valide_par === uid || (m.role === 'responsable_agence' && v.niveau === 'commercial'))) return '';
    return ' <button type="button" class="lien small" data-annuler-valid="' + v.id + '" data-cible="' + esc(v.cible) + '">annuler</button>';
  }
  function blocValidation() {
    if (!etat.peutEcrire && !(etat.valid || []).length) return '';
    var st = structureValidation(), m = moi();
    var nbCom = st.coms.filter(function (c) { return validation('commercial', c.nom); }).length;
    var nbAg = st.agences.filter(function (a) { return validation('agence', a.code); }).length;
    var vDir = validation('direction', 'TOUS'), vFin = validation('final', 'TOUS');
    var etape = function (n, nom, fait, total) { return '<span class="etape' + (fait ? ' faite' : '') + '"><strong>' + n + '</strong> ' + nom + (total != null ? ' <span class="muted small">' + total + '</span>' : '') + '</span>'; };
    var html = '<details class="carte validation"' + (etat.validOuvert || VUE === 'validation' ? ' open' : '') + ' id="bloc-validation"><summary><h2 style="display: inline">Validation du BP ' + ANNEE + '</h2> ' +
      '<span class="etapes">' + etape(1, 'Commerciaux', nbCom === st.coms.length && st.coms.length, nbCom + '/' + st.coms.length) + ' → ' + etape(2, 'Responsables d\'agence', nbAg === st.agences.length && st.agences.length, nbAg + '/' + st.agences.length) + ' → ' + etape(3, 'Directeur commercial', !!vDir) + ' → ' + etape(4, 'Validation finale et avenants', !!vFin) + '</span></summary>';
    if ((etat.validAnnulees || []).length) html += '<p class="small alerte">Validation retirée récemment : ' + esc(etat.validAnnulees[0].motif_annulation) + '. Le BP doit être revalidé.</p>';
    html += '<div class="tableau"><table class="chiffres"><thead><tr><th>Agence · commercial</th><th>Jours</th><th>CA</th><th>Marge embarqué</th><th>Marge new business</th><th>Marge</th><th>Validation</th><th></th></tr></thead><tbody>';
    var ligneCom = function (c) {
      var t = totaux(c.lignes), v = validation('commercial', c.nom);
      var peut = !v && etat.peutEcrire && (m.admin || m.role === 'directeur' || estMoi(c.nom) || (m.role === 'responsable_agence' && c.agence === m.agence));
      var ecart = v && v.totaux && Math.abs((v.totaux.marge || 0) - t.marge) > 1 ? ' <span class="etiquette alerte">chiffres modifiés depuis</span>' : '';
      return '<tr><td style="padding-left: 24px">' + esc(c.nom) + '</td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.marge_emb) + '</td><td>' + eur(t.marge_nb) + '</td><td><strong>' + eur(t.marge) + '</strong></td><td>' + badge(v) + ecart + '</td><td>' +
        (peut ? '<button type="button" class="bouton petit" data-valider="commercial" data-cible="' + esc(c.nom) + '">' + (estMoi(c.nom) ? 'Valider mon BP' : 'Valider pour le compte') + '</button>' : boutonAnnuler(v)) + '</td></tr>';
    };
    st.agences.forEach(function (a) {
      var cs = st.coms.filter(function (c) { return c.agence === a.code; }), t = totaux([].concat.apply([], cs.map(function (c) { return c.lignes; }))), v = validation('agence', a.code);
      var manque = cs.filter(function (c) { return !validation('commercial', c.nom); }).length;
      var peut = !v && etat.peutEcrire && (m.admin || m.role === 'directeur' || (m.role === 'responsable_agence' && m.agence === a.code));
      html += '<tr class="groupe"><td>' + esc(a.nom) + (a.directeur ? ' <span class="muted small">· ' + esc(a.directeur) + '</span>' : '') + '</td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.marge_emb) + '</td><td>' + eur(t.marge_nb) + '</td><td><strong>' + eur(t.marge) + '</strong></td><td>' + badge(v) + '</td><td>' +
        (peut ? (manque ? '<span class="small muted">' + manque + ' BP commercial à valider</span>' : '<button type="button" class="bouton petit" data-valider="agence" data-cible="' + esc(a.code) + '">Valider l\'agence</button>') : boutonAnnuler(v)) + '</td></tr>';
      html += cs.map(ligneCom).join('');
    });
    if (st.sansAgence.length) html += '<tr class="groupe"><td>Sans agence <span class="muted small">à rattacher à une agence avant la validation du directeur</span></td><td colspan="7"></td></tr>' + st.sansAgence.map(ligneCom).join('');
    var tt = totaux(st.coms.reduce(function (a, c) { return a.concat(c.lignes); }, []));
    var agManque = st.agences.filter(function (a) { return !validation('agence', a.code); }).length;
    var peutDir = !vDir && etat.peutEcrire && (m.admin || m.role === 'directeur');
    html += '<tr class="total"><td>Directeur commercial — tout le BP</td><td>' + n0(tt.jours) + '</td><td>' + eur(tt.ca) + '</td><td>' + eur(tt.marge_emb) + '</td><td>' + eur(tt.marge_nb) + '</td><td>' + eur(tt.marge) + '</td><td>' + badge(vDir) + '</td><td>' +
      (peutDir ? (agManque || st.sansAgence.length ? '<span class="small muted">' + (agManque ? agManque + ' agence(s) à valider' : 'commerciaux sans agence') + '</span>' : '<button type="button" class="bouton petit" data-valider="direction" data-cible="TOUS">Valider tout le BP</button>') : boutonAnnuler(vDir)) + '</td></tr>';
    html += '<tr class="total"><td>Validation finale (direction générale)</td><td colspan="5" class="small muted">' + (vFin ? 'Avenants à générer dès que les modèles seront en place.' : 'Déclenche la génération des avenants (ingénieur d\'affaires, responsable d\'agence, directeur commercial).') + '</td><td>' + badge(vFin) + '</td><td>' +
      (!vFin && m.admin && etat.peutEcrire ? (vDir ? '<button type="button" class="bouton petit" data-valider="final" data-cible="TOUS">Valider et générer</button>' : '<span class="small muted">en attente du directeur</span>') : boutonAnnuler(vFin)) + '</td></tr>';
    html += '</tbody></table></div><p class="source">Chaque niveau valide les chiffres affichés à ce moment-là ; ils sont enregistrés avec la validation. Toute modification du BP d\'un commercial après coup retire sa validation, celle de son agence et celles du directeur et de la direction : il faut revalider.</p></details>';
    return html;
  }
  async function validerNiveau(niveau, cible) {
    var st = structureValidation(), lignes, requis = [], libelle;
    if (niveau === 'commercial') { var c = st.coms.find(function (x) { return x.nom === cible; }); lignes = c ? c.lignes : []; libelle = 'le BP ' + ANNEE + ' de ' + cible; }
    else if (niveau === 'agence') { var cs = st.coms.filter(function (x) { return x.agence === cible; }); lignes = [].concat.apply([], cs.map(function (x) { return x.lignes; })); requis = cs.map(function (x) { return x.nom; }); libelle = 'le BP ' + ANNEE + ' de l\'agence ' + cible; }
    else if (niveau === 'direction') { lignes = st.coms.reduce(function (a, x) { return a.concat(x.lignes); }, []); requis = st.agences.map(function (a) { return a.code; }); libelle = 'tout le BP ' + ANNEE; }
    else { lignes = st.coms.reduce(function (a, x) { return a.concat(x.lignes); }, []); requis = ['TOUS']; libelle = 'définitivement le BP ' + ANNEE + ' (génération des avenants)'; }
    var t = totaux(lignes);
    if (!window.confirm('Valider ' + libelle + ' ?\n\nCA ' + eur(t.ca) + ' · marge ' + eur(t.marge) + ' (embarqué ' + eur(t.marge_emb) + ', new business ' + eur(t.marge_nb) + ')')) return;
    var r = await db.rpc('valider_bp', { p_annee: ANNEE, p_niveau: niveau, p_cible: cible, p_requis: requis, p_totaux: t, p_detail: niveau === 'commercial' || niveau === 'agence' ? detail(lignes) : { mensuel: lissage(lignes) }, p_commentaire: null });
    if (r.error) { window.alert('Validation refusée : ' + P.errText(r.error)); return; }
    etat.validOuvert = true;
    await chargerValidations(); afficher();
  }

  function brancher() {
    document.querySelectorAll('[data-valider]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); validerNiveau(b.dataset.valider, b.dataset.cible); }); });
    document.querySelectorAll('[data-annuler-valid]').forEach(function (b) {
      b.addEventListener('click', async function (e) {
        e.preventDefault();
        if (!window.confirm('Annuler cette validation ? Les validations des niveaux au-dessus tombent aussi.')) return;
        var r = await db.rpc('annuler_validation_bp', { p_id: Number(b.dataset.annulerValid), p_motif: 'annulée (' + b.dataset.cible + ')' });
        if (r.error) { window.alert(P.errText(r.error)); return; }
        etat.validOuvert = true; await chargerValidations(); afficher();
      });
    });
    var rf = $('rem-fixe');
    if (rf) rf.addEventListener('change', async function () {
      var v = rf.value === '' ? null : Number(rf.value), nom = (etat.lignes.find(function (l) { return l.cle === etat.com; }) || {}).commercial;
      if (!nom) return;
      var r = await db.from('bp_remunerations').upsert({ annee: ANNEE, commercial: nom, fixe: v, maj_le: new Date().toISOString() }, { onConflict: 'annee,commercial' });
      if (r.error) { window.alert(P.errText(r.error)); return; }
      etat.fixes[etat.com] = v; afficher();
    });
    var bv = $('bloc-validation'); if (bv) bv.addEventListener('toggle', function () { etat.validOuvert = bv.open; });
    document.querySelectorAll('[data-aff]').forEach(function (b) {
      b.addEventListener('click', function () { var k = b.dataset.aff; etat.ouvertes[k] = !etat.ouvertes[k]; afficher(); var n = document.querySelector('[data-aff="' + CSS.escape(k) + '"]'); if (n) n.focus(); });
    });
    document.querySelectorAll('[data-com]').forEach(function (b) { b.addEventListener('click', function () { etat.com = b.dataset.com; $('com').value = etat.com; listeClients(); afficher(); window.scrollTo(0, 0); }); });
    document.querySelectorAll('[data-jours]').forEach(function (i) {
      saisieDifferee(i, function () {
        var l = trouver(i.dataset.jours), v = Number(String(i.value).replace(',', '.'));
        if (!l || isNaN(v) || v < 0) return null;
        l.jours = v; return [l];
      });
    });
    var num = function (v) { return Number(String(v).replace(',', '.')); };
    document.querySelectorAll('[data-pv],[data-cj]').forEach(function (i) {
      saisieDifferee(i, function () {
        var k = i.dataset.pv || i.dataset.cj, l = trouver(k), v = num(i.value);
        if (!l || isNaN(v) || v < 0) return null;
        if (i.dataset.pv) l.pv = v; else l.cj = v;
        if (!l.nouvelle && !l.signee) l.prixSaisis = Math.round(l.pv) !== Math.round(l.pvSrc) || Math.round(l.cj) !== Math.round(l.cjSrc);
        return [l];
      });
    });
    document.querySelectorAll('[data-plus]').forEach(function (b) {
      b.addEventListener('click', function () {
        var ls = etat.lignes.filter(function (l) { return l.affaire === b.dataset.plus; }), m = ls[0];
        if (!m) return;
        var n = ls.length + 1;
        while (ls.some(function (l) { return l.collaborateur === 'À staffer ' + n; })) n++;
        var l = Object.assign({}, m, { collaborateur: 'À staffer ' + n, jours: m.joursDefaut, inclus: true, saisie: false });
        etat.lignes.push(l); afficher(); enregistrer([l]);
      });
    });
    var parAffaire = function (ref) { return etat.lignes.filter(function (l) { return l.affaire === ref; }); };
    // Clôture d'une affaire : les jours de chaque consultant sont ramenés à la période restante, le lissage s'arrête au mois de fin.
    // Arrêt au 31/12 de l'année précédente : toutes les lignes de l'affaire sont écartées du BP (et le restent aux prochains chargements).
    document.querySelectorAll('[data-arreter]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var ls = parAffaire(b.dataset.arreter);
        if (!ls.length) return;
        ls.forEach(function (l) { l.joursAvantCloture = l.jours; l.dateFin = (ANNEE - 1) + '-12-31'; l.arretee = true; l.inclus = false; });
        calculer(); afficher(); enregistrer(ls);
      });
    });
    document.querySelectorAll('[data-reprendre]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var ls = parAffaire(b.dataset.reprendre);
        ls.forEach(function (l) { l.dateFin = null; l.arretee = false; l.fin = l.signee ? etat.signees[l.affaire].fin : 12; l.inclus = l.inclusDefaut || l.nouvelle; if (l.joursAvantCloture != null) l.jours = l.joursAvantCloture; });
        calculer(); afficher(); enregistrer(ls);
      });
    });
    document.querySelectorAll('[data-cloture]').forEach(function (inp) {
      inp.addEventListener('click', function (e) { e.stopPropagation(); });
      inp.addEventListener('change', function () {
        var v = inp.value || null, ls = parAffaire(inp.dataset.cloture);
        if (v && (v < ANNEE + '-01-01' || v > ANNEE + '-12-31')) return;
        ls.forEach(function (l) {
          var sg = l.signee ? etat.signees[l.affaire] : null;
          var plein = sg ? joursPeriode(sg.dd, sg.df) : JOURS_DEFAUT, part = sg ? joursPeriode(sg.dd, v || sg.df) : joursPeriode(null, v);
          var base = l.dateFin ? (l.joursAvantCloture != null ? l.joursAvantCloture : l.joursDefaut) : l.jours;
          if (!l.dateFin) l.joursAvantCloture = l.jours;
          l.dateFin = v;
          l.fin = v ? moisDans(v, 12) : (sg ? sg.fin : 12);
          l.jours = v ? Math.round(base * part / plein * 2) / 2 : base;
        });
        afficher(); enregistrer(ls);
      });
    });
    document.querySelectorAll('[data-debut]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var d = Number(sel.value), ls = parAffaire(sel.dataset.debut), j = joursDepuis(d);
        ls.forEach(function (l) { l.debut = d; l.jours = j; });
        afficher(); enregistrer(ls);
      });
    });
    document.querySelectorAll('[data-suppr-ligne]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var l = trouver(b.dataset.supprLigne);
        if (!l) return;
        var reste = etat.lignes.filter(function (x) { return x.affaire === l.affaire; }).length;
        if (!window.confirm('Supprimer ' + l.collaborateur + ' de « ' + (l.objet || l.affaire) + ' » ?' + (reste === 1 ? ' C\'est le dernier consultant : l\'affaire disparaît du BP.' : ''))) return;
        var r = await db.from('bp_previsionnel').delete().eq('annee', ANNEE).eq('affaire', l.affaire).eq('collaborateur', l.collaborateur);
        if (r.error) { window.alert('Suppression impossible : ' + P.errText(r.error)); return; }
        etat.lignes = etat.lignes.filter(function (x) { return x !== l; });
        afficher();
      });
    });
    document.querySelectorAll('[data-suppr]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var ref = b.dataset.suppr, ls = parAffaire(ref);
        if (!window.confirm('Supprimer « ' + (ls[0] && ls[0].objet || ref) + ' » (' + ls.length + ' ligne' + (ls.length > 1 ? 's' : '') + ') du BP ' + ANNEE + ' ?')) return;
        var r = await db.from('bp_previsionnel').delete().eq('annee', ANNEE).eq('affaire', ref);
        if (r.error) { var st = $('statut-saisie'); if (st) st.textContent = 'Échec : ' + P.errText(r.error); return; }
        etat.lignes = etat.lignes.filter(function (l) { return l.affaire !== ref; });
        afficher();
      });
    });
    var fsb = $('fin-simulation-bp');
    if (fsb) fsb.addEventListener('click', async function () { await db.from('simulations').delete().eq('admin_id', etat.simulation.admin_id); location.reload(); });
    var bloc = $('bloc-nb');
    if (bloc) bloc.addEventListener('toggle', function () { etat.nbOuvert = bloc.open; });
    var fd = $('nb-debut');
    if (fd) fd.addEventListener('change', function () { $('nb-j').value = joursDepuis(Number(fd.value)); });
    var fn = $('form-nb');
    if (fn) fn.addEventListener('submit', function (e) {
      e.preventDefault();
      var n = Math.max(1, Math.min(50, Math.round(num($('nb-n').value) || 1))), pv = num($('nb-pv').value), cj = num($('nb-cj').value), j = num($('nb-j').value);
      var client = $('nb-client').value.trim(), lib = $('nb-lib').value.trim(), com = $('nb-com').value;
      if (!com || !client || !lib || isNaN(pv) || isNaN(cj) || isNaN(j)) return;
      var ref = 'NB-' + Date.now().toString(36).toUpperCase(), nouvelles = [];
      for (var i = 1; i <= n; i++) {
        var l = { affaire: ref, collaborateur: 'Consultant ' + i, commercial: com, client: client, objet: lib, mode: 'REGIE', externe: null, mois: null, jSrc: 0, pv: pv, cj: cj,
          etatVsa: '', terminee: false, horsDernierMois: false, inclusDefaut: true, jours: j, inclus: true, saisie: false, debut: Number($('nb-debut').value), proba: 100, nouvelle: true, cat: 'nb' };
        l.cle = cle(com); l.agence = agenceDe(com);
        nouvelles.push(l);
      }
      etat.lignes = etat.lignes.concat(nouvelles);
      afficher(); enregistrer(nouvelles);
    });
    document.querySelectorAll('[data-inclus]').forEach(function (c) {
      c.addEventListener('change', function () { var l = trouver(c.dataset.inclus); if (!l) return; l.inclus = c.checked; afficher(); enregistrer([l]); });
    });
    var f = $('filtre');
    if (f) f.addEventListener('input', function () { etat.filtre = f.value; var pos = f.selectionStart; afficher(); var n = $('filtre'); n.focus(); n.setSelectionRange(pos, pos); });
    var v = $('vue');
    if (v) v.addEventListener('change', function () { etat.vue = v.value; afficher(); });
    var o = $('tout-ouvrir'), c = $('tout-fermer');
    if (o) o.addEventListener('click', function () { document.querySelectorAll('[data-aff]').forEach(function (b) { etat.ouvertes[b.dataset.aff] = true; }); afficher(); });
    if (c) c.addEventListener('click', function () { etat.ouvertes = {}; afficher(); });
    var mc = $('masse-client');
    if (mc) mc.addEventListener('change', function () { etat.client = mc.value; listeClients(); afficher(); var n = $('masse-client'); if (n) n.focus(); });
    document.querySelectorAll('[data-reset]').forEach(function (b) {
      b.addEventListener('click', function () { var l = trouver(b.dataset.reset); if (!l) return; l.pv = l.pvSrc; l.cj = l.cjSrc; l.prixSaisis = false; afficher(); enregistrer([l]); });
    });
    var ah = $('appliquer-hausse');
    if (ah) ah.addEventListener('click', function () {
      var hp = Number(String($('hausse-pv').value).replace(',', '.')) || 0, hc = Number(String($('hausse-cj').value).replace(',', '.')) || 0;
      var cibles = ciblesMasse();
      if (!cibles.length || !window.confirm('Appliquer ' + (hp >= 0 ? '+' : '') + hp + ' % sur le PV et ' + (hc >= 0 ? '+' : '') + hc + ' % sur le coût par rapport aux prix VSA, pour ' + cibles.length + ' ligne' + (cibles.length > 1 ? 's' : '') + (etat.client ? ' du client ' + etat.client : '') + ' ?')) return;
      cibles.forEach(function (l) { l.pv = l.pvSrc * (1 + hp / 100); l.cj = l.cjSrc * (1 + hc / 100); l.prixSaisis = hp !== 0 || hc !== 0; });
      afficher(); enregistrer(cibles);
    });
    var ap = $('appliquer');
    if (ap) ap.addEventListener('click', function () {
      var j = Number($('jours-masse').value);
      if (isNaN(j) || j < 0) return;
      var cibles = ciblesMasse();
      if (!cibles.length || !window.confirm('Mettre ' + j + ' jours sur ' + cibles.length + ' ligne' + (cibles.length > 1 ? 's' : '') + (etat.client ? ' du client ' + etat.client : '') + ' ?')) return;
      cibles.forEach(function (l) { l.jours = j; });
      afficher(); enregistrer(cibles);
    });
  }

  async function demarrer() {
    var acc = await P.acces(location.pathname.split('/').slice(-2).join('/'));
    if (!P.peutVoir('commerce.bp')) { P.refus(); return; }
    // En simulation, la base refuse toute saisie : la page passe en lecture seule pour ne rien laisser croire enregistré.
    etat.simulation = acc && acc.profil && acc.profil.simulation || null;
    // En simulation, la saisie reste possible sur le périmètre simulé (la base le contrôle) ; elle est enregistrée au nom de l'admin.
    // L'invité Commerce consulte sans rien saisir (la base refuse aussi ses écritures).
    etat.peutEcrire = !(acc && acc.profil && acc.profil.role === 'invite_commerce');
    try { var us = await db.auth.getUser(); etat.uid = us.data && us.data.user ? us.data.user.id : null; } catch (e) { etat.uid = null; }
    $('agence').addEventListener('change', function () { etat.agence = $('agence').value; etat.com = ''; listeCommerciaux(); afficher(); });
    $('com').addEventListener('change', function () { etat.com = $('com').value; listeClients(); afficher(); });
    $('client').addEventListener('change', function () { etat.client = $('client').value; afficher(); });
    if (VUE === 'regles') { afficher(); return; }
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
