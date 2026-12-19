// Finance › Sous-traitants productifs : consultants externes (freelances, sociétés) qui produisent sur les affaires Harington.
// Source : production VSA (jours, CA, coût d'achat) ; fournisseur rapproché via les factures d'achat sur la même affaire et le même mois.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur, n0 = P.n0;
  var $ = function (id) { return document.getElementById(id); };
  var NOMS_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  var auj = new Date();
  var etat = { annee: auj.getFullYear(), fin: auj.getMonth() || 12, lignes: [], factures: [], caTotal: null, tri: 'ca', sens: -1, filtre: '', vue: 'tous', axe: 'agence' };
  if (!auj.getMonth()) etat.annee--;

  async function tout(table, f) {
    var res = [], de = 0;
    for (;;) {
      var r = await f(db.from(table).select('*')).range(de, de + 999);
      if (r.error) throw r.error;
      res = res.concat(r.data || []);
      if (!r.data || r.data.length < 1000) return res;
      de += 1000;
    }
  }
  var taux = function (m, ca) { return ca ? (100 * m / ca) : null; };
  var txt = function (t) { return t == null ? '' : t.toFixed(1).replace('.', ',') + ' %'; };
  var cls = function (t) { return t == null ? '' : t < 0 ? 'neg' : t < 10 ? 'alerte' : ''; };

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    try {
      etat.lignes = await tout('finance_st_lignes', function (q) { return q.eq('annee', etat.annee); });
      etat.factures = await tout('finance_st_factures', function (q) { return q.eq('annee', etat.annee); });
      etat.caTotal = null;
      var r = await db.from('finance_resultat').select('mois, poste, montant').eq('annee', etat.annee).in('poste', ['ca_production', 'ca_forfaits']);
      if (!r.error) etat.caTotal = r.data || [];
    } catch (e) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(e)) + '</div>'; return; }
    afficher();
  }

  function agreger(lignes, cle) {
    var g = {};
    lignes.forEach(function (l) {
      var k = cle(l) || '—', x = g[k] = g[k] || { nom: k, st: {}, jours: 0, ca: 0, cout: 0 };
      x.st[l.collaborateur] = 1; x.jours += +l.jours || 0; x.ca += +l.ca || 0; x.cout += +l.cout || 0;
    });
    return Object.keys(g).map(function (k) { var x = g[k]; x.n = Object.keys(x.st).length; x.marge = x.ca - x.cout; x.taux = taux(x.marge, x.ca); return x; });
  }
  function tuile(nom, valeur, cible) { return '<div class="tuile"><span class="nom">' + nom + '</span><span class="valeur">' + valeur + '</span><span class="cible">' + cible + '</span></div>'; }
  function cellules(x) {
    return '<td>' + n0(x.jours) + '</td><td>' + eur(x.ca) + '</td><td>' + eur(x.cout) + '</td><td><span class="' + (x.marge < 0 ? 'neg' : '') + '">' + eur(x.marge) + '</span></td><td><span class="' + cls(x.taux) + '">' + txt(x.taux) + '</span></td>' +
      '<td>' + (x.jours ? eur(x.ca / x.jours) : '') + '</td><td>' + (x.jours ? eur(x.cout / x.jours) : '') + '</td>';
  }
  var ENTETE = '<th>Jours</th><th>CA</th><th>Coût d\'achat</th><th>Marge</th><th>Taux</th><th>PV moyen / j</th><th>Achat moyen / j</th>';

  function afficher() {
    var L = etat.lignes.filter(function (l) { return l.mois <= etat.fin; });
    if (!L.length) { $('contenu').innerHTML = '<div class="carte"><p class="muted">Aucune production de sous-traitant pour cette période.</p></div>'; return; }
    var t = agreger(L, function () { return 'tout'; })[0];
    var fourn = {}; L.forEach(function (l) { if (l.fournisseur) fourn[l.fournisseur] = 1; });
    var caTot = etat.caTotal ? etat.caTotal.filter(function (r) { return r.mois <= etat.fin; }).reduce(function (a, r) { return a + (+r.montant || 0); }, 0) : 0;
    var actifsFin = agreger(L.filter(function (l) { return l.mois === etat.fin; }), function () { return 'x'; })[0];
    var periode = 'janvier → ' + NOMS_MOIS[etat.fin - 1].toLowerCase() + ' ' + etat.annee;
    var html = '<div class="grille">' +
      tuile('Sous-traitants', n0(t.n), (actifsFin ? actifsFin.n + ' actifs en ' + NOMS_MOIS[etat.fin - 1].toLowerCase() : '') + ' · ' + Object.keys(fourn).length + ' fournisseurs rapprochés') +
      tuile('CA des sous-traitants', eur(t.ca), caTot ? P.pct(t.ca, caTot) + ' % du CA Harington (' + eur(caTot) + ')' : periode) +
      tuile('Coût d\'achat', eur(t.cout), n0(t.jours) + ' jours produits') +
      tuile('Marge', eur(t.marge), 'taux ' + txt(t.taux)) +
      tuile('PV moyen / jour', eur(t.ca / t.jours), 'achat moyen ' + eur(t.cout / t.jours) + ' · écart ' + eur((t.ca - t.cout) / t.jours)) + '</div>';

    // Par mois, avec les factures d'achat importées
    var fm = {}; etat.factures.forEach(function (f) { fm[f.mois] = (fm[f.mois] || 0) + (+f.ht || 0); });
    html += '<div class="carte"><h2>Par mois</h2><div class="tableau"><table class="chiffres"><thead><tr><th>Mois</th><th>Sous-traitants actifs</th>' + ENTETE + '<th>Factures d\'achat importées</th><th>Couverture</th></tr></thead><tbody>';
    var tf = 0;
    for (var m = 1; m <= etat.fin; m++) {
      var x = agreger(L.filter(function (l) { return l.mois === m; }), function () { return 'x'; })[0];
      if (!x) continue;
      tf += fm[m] || 0;
      html += '<tr><td>' + NOMS_MOIS[m - 1] + '</td><td>' + x.n + '</td>' + cellules(x) + '<td>' + eur(fm[m] || 0) + '</td><td>' + P.pct(fm[m] || 0, x.cout) + ' %</td></tr>';
    }
    html += '<tr class="total"><td>Total</td><td>' + t.n + '</td>' + cellules(t) + '<td>' + eur(tf) + '</td><td>' + P.pct(tf, t.cout) + ' %</td></tr></tbody></table></div>' +
      '<p class="small muted">Coût d\'achat = coût retenu dans VSA pour les jours produits. Couverture = factures d\'achat de sous-traitance importées rattachées à une affaire, rapportées à ce coût : un écart signale des factures non reçues ou non rattachées.</p></div>';

    // Tranches de taux de marge, calculées par sous-traitant sur la période
    var parSt = agreger(L, function (l) { return l.collaborateur; });
    var TR = [['Marge négative', -1e9, 0], ['0 à 10 %', 0, 10], ['10 à 15 %', 10, 15], ['15 à 20 %', 15, 20], ['20 à 25 %', 20, 25], ['25 à 30 %', 25, 30], ['30 % et plus', 30, 1e9]];
    html += '<div class="carte"><h2>Répartition par taux de marge</h2><div class="tableau"><table class="chiffres"><thead><tr><th>Taux de marge du sous-traitant</th><th>Sous-traitants</th><th>Part</th><th>CA</th><th>Marge</th><th>Taux moyen</th></tr></thead><tbody>' +
      TR.map(function (tr) {
        var l = parSt.filter(function (x) { return x.taux != null && x.taux >= tr[1] && x.taux < tr[2]; });
        if (!l.length) return '';
        var ca = l.reduce(function (a, x) { return a + x.ca; }, 0), mg = l.reduce(function (a, x) { return a + x.marge; }, 0);
        return '<tr><td><button type="button" class="lien" data-tranche="' + tr[1] + '|' + tr[2] + '">' + tr[0] + '</button></td><td>' + l.length + '</td><td>' + P.pct(l.length, parSt.length) + ' %</td><td>' + eur(ca) + '</td><td><span class="' + (mg < 0 ? 'neg' : '') + '">' + eur(mg) + '</span></td><td>' + txt(taux(mg, ca)) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';

    // Par axe (agence, commercial, client, fournisseur)
    var AXES = { agence: ['Agence', function (l) { return l.agence; }], commercial: ['Commercial', function (l) { return l.commercial; }], client: ['Client', function (l) { return l.client; }], fournisseur: ['Fournisseur', function (l) { return l.fournisseur || 'Non rapproché'; }] };
    var ax = AXES[etat.axe], g = agreger(L, ax[1]).sort(function (a, b) { return b.ca - a.ca; });
    var cum = 0;
    html += '<div class="carte"><div class="ligne-titre"><h2>Par ' + ax[0].toLowerCase() + '</h2><label class="en-ligne">Regrouper par<select id="axe">' +
      Object.keys(AXES).map(function (k) { return '<option value="' + k + '"' + (k === etat.axe ? ' selected' : '') + '>' + AXES[k][0] + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="tableau"><table class="chiffres"><thead><tr><th>' + ax[0] + '</th><th>Sous-traitants</th>' + ENTETE + '<th>Part du CA</th><th>Cumul</th></tr></thead><tbody>' +
      g.map(function (x) { cum += x.ca; return '<tr><td>' + esc(x.nom) + '</td><td>' + x.n + '</td>' + cellules(x) + '<td>' + P.pct(x.ca, t.ca) + ' %</td><td class="small muted">' + P.pct(cum, t.ca) + ' %</td></tr>'; }).join('') +
      '</tbody></table></div></div>';

    // Par sous-traitant
    var facF = {}; etat.factures.forEach(function (f) { if (f.mois <= etat.fin) facF[f.fournisseur] = (facF[f.fournisseur] || 0) + (+f.ht || 0); });
    var info = {};
    L.forEach(function (l) {
      var i = info[l.collaborateur] = info[l.collaborateur] || { fourn: {}, clients: {}, agences: {}, mois: {}, com: {} };
      if (l.fournisseur) i.fourn[l.fournisseur] = 1; if (l.client) i.clients[l.client] = 1; if (l.agence) i.agences[l.agence] = 1; if (l.commercial) i.com[l.commercial] = 1; i.mois[l.mois] = 1;
    });
    var f = etat.filtre.toLowerCase();
    var liste = parSt.map(function (x) { var i = info[x.nom]; x.fournisseur = Object.keys(i.fourn).join(', '); x.clients = Object.keys(i.clients).join(', '); x.agence = Object.keys(i.agences).join(', '); x.com = Object.keys(i.com).join(', '); x.nbMois = Object.keys(i.mois).length; x.actif = !!i.mois[etat.fin]; return x; })
      .filter(function (x) {
        if (etat.vue === 'alerte' && !(x.taux != null && x.taux < 10)) return false;
        if (etat.vue === 'actifs' && !x.actif) return false;
        if (etat.vue === 'sortis' && x.actif) return false;
        if (etat.vue.indexOf('|') > 0) { var b = etat.vue.split('|'); if (!(x.taux != null && x.taux >= +b[0] && x.taux < +b[1])) return false; }
        return !f || (x.nom + ' ' + x.fournisseur + ' ' + x.clients + ' ' + x.com + ' ' + x.agence).toLowerCase().indexOf(f) >= 0;
      });
    var cles = { nom: 'nom', fournisseur: 'fournisseur', clients: 'clients', nbMois: 'nbMois', jours: 'jours', pv: function (x) { return x.jours ? x.ca / x.jours : 0; }, pa: function (x) { return x.jours ? x.cout / x.jours : 0; }, ca: 'ca', cout: 'cout', marge: 'marge', taux: function (x) { return x.taux == null ? -1e9 : x.taux; } };
    var k = cles[etat.tri], val = typeof k === 'function' ? k : function (x) { return x[k]; };
    liste.sort(function (a, b) { var p = val(a), q = val(b); return (p < q ? -1 : p > q ? 1 : 0) * etat.sens; });
    var th = function (c, nom) { return '<th><button type="button" class="lien tri" data-tri="' + c + '">' + nom + (etat.tri === c ? (etat.sens < 0 ? ' ↓' : ' ↑') : '') + '</button></th>'; };
    var nbAlerte = parSt.filter(function (x) { return x.taux != null && x.taux < 10; }).length;
    var VUES = [['tous', 'Tous (' + parSt.length + ')'], ['actifs', 'Actifs en ' + NOMS_MOIS[etat.fin - 1].toLowerCase()], ['sortis', 'Sortis avant ' + NOMS_MOIS[etat.fin - 1].toLowerCase()], ['alerte', 'Marge sous 10 % (' + nbAlerte + ')']];
    if (etat.vue.indexOf('|') > 0) VUES.push([etat.vue, 'Tranche choisie']);
    html += '<div class="carte" id="par-st"><div class="ligne-titre"><h2>Par sous-traitant</h2>' +
      '<label class="en-ligne">Afficher<select id="vue">' + VUES.map(function (v) { return '<option value="' + v[0] + '"' + (v[0] === etat.vue ? ' selected' : '') + '>' + esc(v[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="en-ligne">Rechercher<input type="search" id="f-texte" value="' + esc(etat.filtre) + '" placeholder="Nom, fournisseur, client…"></label></div>' +
      '<div class="tableau"><table class="chiffres"><thead><tr>' + th('nom', 'Sous-traitant') + th('fournisseur', 'Fournisseur') + th('clients', 'Client · agence · commercial') + th('nbMois', 'Mois') + th('jours', 'Jours') + th('pv', 'PV / j') + th('pa', 'Achat / j') + th('ca', 'CA') + th('cout', 'Coût') + th('marge', 'Marge') + th('taux', 'Taux') + '<th>Factures du fournisseur</th></tr></thead><tbody>' +
      liste.map(function (x) {
        return '<tr><td><strong>' + esc(x.nom) + '</strong>' + (x.actif ? '' : ' <span class="etiquette">sorti</span>') + '</td><td class="small">' + esc(x.fournisseur || '—') + '</td><td class="small">' + esc(x.clients) + '<br><span class="muted">' + esc(x.agence) + (x.com ? ' · ' + esc(x.com) : '') + '</span></td><td>' + x.nbMois + '</td>' +
          '<td>' + n0(x.jours) + '</td><td>' + (x.jours ? eur(x.ca / x.jours) : '') + '</td><td>' + (x.jours ? eur(x.cout / x.jours) : '') + '</td><td>' + eur(x.ca) + '</td><td>' + eur(x.cout) + '</td><td><span class="' + (x.marge < 0 ? 'neg' : '') + '">' + eur(x.marge) + '</span></td><td><span class="' + cls(x.taux) + '">' + txt(x.taux) + '</span></td>' +
          '<td class="small">' + (x.fournisseur && facF[x.fournisseur] != null ? eur(facF[x.fournisseur]) : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">' + liste.length + ' sous-traitants affichés. Le fournisseur est retrouvé par les factures d\'achat de sous-traitance sur la même affaire et le même mois ; « Factures du fournisseur » totalise toutes ses factures de la période (il peut porter plusieurs consultants).</p></div>';
    $('contenu').innerHTML = html;
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tri], [data-tranche]'); if (!t) return;
    if (t.dataset.tranche) { etat.vue = t.dataset.tranche; afficher(); var c = $('par-st'); if (c) c.scrollIntoView({ behavior: 'smooth' }); return; }
    if (etat.tri === t.dataset.tri) etat.sens = -etat.sens; else { etat.tri = t.dataset.tri; etat.sens = /nom|fournisseur|clients/.test(t.dataset.tri) ? 1 : -1; }
    var y = window.scrollY; afficher(); window.scrollTo(0, y);
  });
  document.addEventListener('change', function (e) {
    var y = window.scrollY;
    if (e.target.id === 'axe') { etat.axe = e.target.value; afficher(); window.scrollTo(0, y); }
    if (e.target.id === 'vue') { etat.vue = e.target.value; afficher(); window.scrollTo(0, y); }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'f-texte') return;
    etat.filtre = e.target.value; var pos = e.target.selectionStart, y = window.scrollY; afficher(); window.scrollTo(0, y);
    var t = $('f-texte'); t.focus(); t.setSelectionRange(pos, pos);
  });

  P.acces('finance/sous-traitants.html').then(function () {
    if (!P.peutVoir('finance.soustraitance')) { P.refus(); return; }
    var sel = $('annee'), an = auj.getFullYear();
    for (var y = an; y >= 2024; y--) sel.insertAdjacentHTML('beforeend', '<option>' + y + '</option>');
    sel.value = etat.annee;
    var fin = $('fin');
    NOMS_MOIS.forEach(function (n, i) { fin.insertAdjacentHTML('beforeend', '<option value="' + (i + 1) + '">' + n + '</option>'); });
    fin.value = etat.fin;
    sel.addEventListener('change', function () { etat.annee = +sel.value; charger(); });
    fin.addEventListener('change', function () { etat.fin = +fin.value; afficher(); });
    charger();
  }).catch(function () { /* message déjà affiché */ });
})();
