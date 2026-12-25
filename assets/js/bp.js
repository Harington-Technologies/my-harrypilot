// Commerce › BP : affaires par commercial et par mois de production, détaillées par collaborateur, avec les achats rattachés.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, n0 = P.n0, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  var MC = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var etat = { annee: new Date().getFullYear(), agence: '', client: '', mode: '', statut: '', cat: '', etats: {}, agences: [], membres: [], parAffaire: {}, com: '', du: 1, au: 12, min: 1, max: 12, lignes: [], ouvertes: {}, filtre: '' };

  function cle(nom) { return String(nom || 'Sans commercial').toUpperCase().replace(/\s+/g, ' ').trim(); }
  // Rattachement d'un commercial VSA (« PALSON CEDRIC ») à une agence (« Cédric Palson ») : tous les mots du nom saisi doivent s'y retrouver.
  function jetons(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(function (t) { return t.length >= 3; }); }
  function agenceDe(nom) {
    var j = jetons(nom);
    var m = etat.membres.find(function (x) { var t = jetons(x.nom); return t.length && t.every(function (y) { return j.indexOf(y) >= 0; }); });
    return m ? m.agence : '';
  }
  function nomAgence(code) { var a = etat.agences.find(function (x) { return x.code === code; }); return a ? a.nom : 'Sans agence'; }
  function tx(m, ca) { var p = P.pct(m, ca); return p == null ? '—' : p + ' %'; }
  function parJour(v, j) { return j ? eur(v / j) : '—'; }
  function classeMarge(m) { return m < 0 ? ' class="alerte"' : ''; }
  // New business : affaire créée l'année du BP (PRJHT26…). Les affaires Mecalux recréées par projet restent de l'embarqué.
  // Les dépenses Pleo des commerciaux (affaires « Charges et AVV » créées en 2026) comptent dans le new business : elles réduisent la marge NB.
  function categorie(l) {
    var m = /PRJ[A-Z]*(\d{2})\d{2}/.exec(l.affaire || '');
    if (m && m[1] === String(etat.annee).slice(2) && !/MECALUX/i.test(l.client || '')) return 'nb';
    return 'emb';
  }

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    var ra = await db.from('agences').select('*').order('ordre'), rm = await db.from('agence_membres').select('agence, nom');
    var rf = await db.from('affaire_agence').select('affaire, agence');
    etat.agences = ra.data || []; etat.membres = rm.data || [];
    etat.parAffaire = {}; (rf.data || []).forEach(function (x) { etat.parAffaire[x.affaire] = x.agence; });
    etat.etats = {};
    for (var da = 0; ; da += 1000) {
      var re = await db.from('bp_affaires_etat').select('code, etat').range(da, da + 999);
      (re.data || []).forEach(function (x) { etat.etats[x.code] = x.etat; });
      if (!re.data || re.data.length < 1000) break;
    }
    var tout = [], pas = 1000;
    for (var de = 0; ; de += pas) {
      var r = await db.from('bp_lignes').select('*').eq('annee', etat.annee).order('affaire').order('mois').range(de, de + pas - 1);
      if (r.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r.error)) + '</div>'; return; }
      tout = tout.concat(r.data || []);
      if (!r.data || r.data.length < pas) break;
    }
    // Affaires de charge : écartées du BP (hors totaux), affichées en bas pour information.
    var rrc = await db.from('bp_rubrique_charge').select('affaire');
    var rub = {}; (rrc.data || []).forEach(function (x) { rub[x.affaire] = 1; });
    var rch = await db.from('bp_lignes_charges').select('*').eq('annee', etat.annee);
    etat.charges = (rch.data || []).map(function (l) { l.cle = cle(l.commercial); l.agence = etat.parAffaire[l.affaire] || agenceDe(l.commercial); ['jours', 'ca', 'cout', 'marge'].forEach(function (k) { l[k] = l[k] == null ? null : Number(l[k]); }); return l; });
    tout.forEach(function (l) { l.cle = cle(l.commercial); l.agence = etat.parAffaire[l.affaire] || agenceDe(l.commercial); l.cat = categorie(l); l.rubrique = !!rub[l.affaire]; ['jours', 'ca', 'cout', 'marge'].forEach(function (k) { l[k] = l[k] == null ? null : Number(l[k]); }); });
    // Régie ou forfait : le mode qui porte le plus de jours sur l'affaire (les volets de frais ou d'astreinte au forfait ne la font pas basculer).
    var jm = {};
    tout.forEach(function (l) { if (l.type) { var k = l.affaire; jm[k] = jm[k] || {}; jm[k][l.type] = (jm[k][l.type] || 0) + (l.jours || 0); } });
    tout.forEach(function (l) { var t = jm[l.affaire]; l.mode = t ? Object.keys(t).sort(function (a, b) { return t[b] - t[a]; })[0] : 'REGIE'; });
    // Statut VSA de l'affaire : « EN COURS » = active, « TERMINÉE… » = clôturée.
    tout.forEach(function (l) { var e = etat.etats[l.affaire] || ''; l.etatVsa = e; l.statut = /TERMIN/i.test(e) ? 'cloturee' : 'active'; });
    etat.lignes = tout;
    listes();
    afficher();
  }

  function listes() {
    var ag = $('agence');
    ag.innerHTML = '<option value="">' + (P.portee().total ? 'Toutes les agences' : 'Mon périmètre') + '</option>' + etat.agences.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === etat.agence ? ' selected' : '') + '>' + esc(a.nom) + '</option>'; }).join('') +
      (P.portee().total && etat.lignes.some(function (l) { return !l.agence; }) ? '<option value="-"' + (etat.agence === '-' ? ' selected' : '') + '>Sans agence</option>' : '');
    listeCommerciaux();
    var mois = {}; etat.lignes.forEach(function (l) { mois[l.mois] = 1; });
    var ms = Object.keys(mois).map(Number).sort(function (a, b) { return a - b; });
    etat.min = ms.length ? ms[0] : 1; etat.max = ms.length ? ms[ms.length - 1] : 12;
    etat.du = etat.min; etat.au = etat.max;
    periodeListes();
  }
  function dansAgence(l) { return !etat.agence || (etat.agence === '-' ? !l.agence : l.agence === etat.agence); }
  function listeCommerciaux() {
    var noms = {};
    etat.lignes.filter(dansAgence).forEach(function (l) { if (!noms[l.cle] || l.nature_ligne === 'collaborateur') noms[l.cle] = l.commercial || 'Sans commercial'; });
    var cles = Object.keys(noms).sort();
    if (etat.com && !noms[etat.com]) etat.com = '';
    $('com').innerHTML = '<option value="">' + (P.portee().total ? 'Tous les commerciaux' : 'Mon périmètre') + '</option>' + cles.map(function (k) { return '<option value="' + esc(k) + '"' + (k === etat.com ? ' selected' : '') + '>' + esc(noms[k]) + '</option>'; }).join('');
    listeClients();
  }
  function listeClients() {
    var cl = {};
    etat.lignes.filter(function (l) { return dansAgence(l) && (!etat.com || l.cle === etat.com); }).forEach(function (l) { if (l.client) cl[l.client] = 1; });
    var noms = Object.keys(cl).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
    if (etat.client && !cl[etat.client]) etat.client = '';
    etat.clients = noms;
    $('client').innerHTML = optionsClients();
  }
  function optionsClients() {
    return '<option value="">Tous les clients</option>' + (etat.clients || []).map(function (n) { return '<option value="' + esc(n) + '"' + (n === etat.client ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('');
  }
  function optionsCat() {
    return [['', 'Embarqué et new business'], ['emb', 'Embarqué'], ['nb', 'New business']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === etat.cat ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
  }
  function optionsStatut() {
    return [['', 'Actives et clôturées'], ['active', 'Actives'], ['cloturee', 'Clôturées']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === etat.statut ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
  }
  function optionsMode() {
    return [['', 'Régie et forfait'], ['REGIE', 'Régie'], ['FORFAIT', 'Forfait']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === etat.mode ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
  }

  function periodeListes() {
    var opt = function (v) { var h = ''; for (var m = 1; m <= 12; m++) h += '<option value="' + m + '"' + (m === v ? ' selected' : '') + '>' + MOIS[m - 1] + '</option>'; return h; };
    $('du').innerHTML = opt(etat.du); $('au').innerHTML = opt(etat.au);
  }
  function libellePeriode() {
    return etat.du === etat.au ? MOIS[etat.du - 1] + ' ' + etat.annee : MC[etat.du - 1] + ' – ' + MC[etat.au - 1] + ' ' + etat.annee;
  }

  function somme(l) {
    var s = { jours: 0, ca: 0, cout: 0, marge: 0, coutProd: 0, achats: 0, rfa: 0, caProd: 0 };
    l.forEach(function (x) {
      s.ca += x.ca || 0; s.cout += x.cout || 0; s.marge += x.marge || 0;
      if (x.nature_ligne === 'collaborateur') { s.jours += x.jours || 0; s.coutProd += x.cout || 0; } else if (x.nature_ligne === 'rfa') s.rfa += x.cout || 0; else s.achats += x.cout || 0;
    });
    return s;
  }
  function grouper(l, f) { var g = {}; l.forEach(function (x) { var k = f(x); (g[k] = g[k] || []).push(x); }); return g; }

  function afficher() {
    var base = etat.lignes.filter(function (l) { return dansAgence(l) && (!etat.com || l.cle === etat.com) && (!etat.client || l.client === etat.client) && (!etat.mode || l.mode === etat.mode) && (!etat.statut || l.statut === etat.statut) && (!etat.cat || l.cat === etat.cat); });
    var lignes = base.filter(function (l) { return l.mois >= etat.du && l.mois <= etat.au; });
    if (!etat.lignes.length) {
      $('contenu').innerHTML = '<div class="carte"><p class="vide">Aucune donnée de production pour ' + etat.annee + '. Importez dans la rubrique Imports la « Production mensuelle » de VSA, puis la « Liste des factures fournisseurs » et la « Liste des affaires ».</p>' +
        '<a class="bouton" href="../imports/index.html">Aller aux imports</a></div>';
      return;
    }
    var s = somme(lignes), nb = somme(lignes.filter(function (l) { return l.cat === 'nb'; }));
    var nbAff = Object.keys(grouper(lignes, function (l) { return l.affaire; })).length;
    var html = '<div class="grille">' +
      tuile('CA production', eur(s.ca), n0(s.jours) + ' jours') +
      tuile('Coût', eur(s.cout), 'dont achats ' + eur(s.achats) + (s.rfa ? ' · RFA ' + eur(s.rfa) : '')) +
      tuile('Marge', eur(s.marge), tx(s.marge, s.ca) + ' du CA', s.marge < 0 ? 'alerte' : '') +
      tuile('PV moyen / jour', parJour(s.ca, s.jours), 'coût / jour ' + parJour(s.cout, s.jours) + ' achats compris') +
      tuile('Marge / jour', parJour(s.marge, s.jours), 'achats compris') +
      tuile('New business', eur(nb.marge), 'marge · ' + tx(nb.marge, s.marge) + ' du total') +
      tuile('Affaires', n0(nbAff), n0(Object.keys(grouper(lignes.filter(function (l) { return l.nature_ligne === 'collaborateur'; }), function (l) { return l.libelle; })).length) + ' collaborateurs') +
      '</div>';
    html += '<div class="carte"><div class="ligne-titre"><h2>Tendance de la marge</h2><span class="legende"><span><i style="background: var(--bleu)"></i>Embarqué</span><span><i style="background: var(--rose)"></i>New business</span><span><i class="tiret"></i>Tendance</span></span></div>' + courbes(base) + '</div>';
    html += '<div class="carte"><div class="ligne-titre"><h2>Marge par mois de production</h2><span class="legende"><span><i style="background: var(--bleu)"></i>Embarqué</span><span><i style="background: var(--rose)"></i>New business</span></span></div>' + graphe(base) + '</div>';
    if (!etat.com && !etat.agence) html += tableAgences(lignes);
    if (!etat.com) html += tableCommerciaux(lignes);
    // Affaires de charge comptées (AVV, Pleo) : dans les totaux ci-dessus, mais listées dans la rubrique du bas.
    html += tableAffaires(lignes.filter(function (l) { return !l.rubrique; }));
    html += tableCharges(lignes.filter(function (l) { return l.rubrique; }));
    html += '<p class="source">Source : VSA, production mensuelle (mois du CRA) et factures fournisseurs. Coût par jour : PRJ pour un salarié, prix d\'achat pour un sous-traitant, prix facturé par l\'entité pour les collaborateurs du groupe. Les affaires miroirs intragroupe (I01_…) et celles de l\'équipe ADV (Zakia Chafai, charges internes) sont écartées. Les achats ajoutent les charges externes rattachées à l\'affaire (régularisations, apports d\'affaires, achats), et les remises de fin d\'année (RFA) sont déduites au taux de chaque client sur le CA produit. New business : affaire créée en ' + etat.annee + ' (hors affaires Mecalux recréées par projet).</p>';
    $('contenu').innerHTML = html;
    brancher();
  }

  function tuile(nom, valeur, sous, classe) {
    return '<div class="tuile"><span class="nom">' + esc(nom) + '</span><span class="valeur' + (classe ? ' ' + classe : '') + '">' + valeur + '</span><span class="cible">' + (sous || '') + '</span></div>';
  }

  // Barres empilées embarqué / new business par mois.
  // Deux courbes (marge mensuelle embarqué et new business) et leur droite de tendance (moindres carrés) sur les mois produits.
  function courbes(l) {
    var g = grouper(l, function (x) { return x.mois; }), ms = [];
    for (var m = etat.min; m <= etat.max; m++) { var x = g[m] || []; ms.push({ m: m, emb: somme(x.filter(function (y) { return y.cat === 'emb'; })).marge, nb: somme(x.filter(function (y) { return y.cat === 'nb'; })).marge }); }
    if (ms.length < 2) return '<p class="muted">Pas assez de mois pour une tendance.</p>';
    var vals = ms.map(function (x) { return x.emb; }).concat(ms.map(function (x) { return x.nb; }));
    var max = Math.max.apply(null, vals.concat([1])), min = Math.min.apply(null, vals.concat([0]));
    var L = 760, H = 240, g0 = 50, d0 = 20, haut = 20, bas = 200;
    var X = function (i) { return g0 + i * (L - g0 - d0) / (ms.length - 1); };
    var Y = function (v) { return bas - (v - min) / (max - min || 1) * (bas - haut); };
    function tendance(cle) {
      var n = ms.length, sx = 0, sy = 0, sxy = 0, sxx = 0;
      ms.forEach(function (x, i) { sx += i; sy += x[cle]; sxy += i * x[cle]; sxx += i * i; });
      var b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), a = (sy - b * sx) / n;
      return { a: a, b: b };
    }
    function serie(cle, couleur) {
      var t = tendance(cle), pts = ms.map(function (x, i) { return X(i).toFixed(1) + ',' + Y(x[cle]).toFixed(1); }).join(' ');
      var out = '<polyline points="' + pts + '" fill="none" stroke="' + couleur + '" stroke-width="2.5"></polyline>';
      out += '<line x1="' + X(0) + '" y1="' + Y(t.a) + '" x2="' + X(ms.length - 1) + '" y2="' + Y(t.a + t.b * (ms.length - 1)) + '" stroke="' + couleur + '" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.8"></line>';
      ms.forEach(function (x, i) {
        out += '<circle cx="' + X(i) + '" cy="' + Y(x[cle]) + '" r="3.5" fill="' + couleur + '"><title>' + MOIS[x.m - 1] + ' : ' + eur(x[cle]) + '</title></circle>' +
          '<text x="' + X(i) + '" y="' + (Y(x[cle]) - 8) + '" text-anchor="middle">' + k(x[cle]) + '</text>';
      });
      return { svg: out, pente: t.b };
    }
    var e = serie('emb', 'var(--bleu)'), n = serie('nb', 'var(--rose)');
    var svg = '<svg viewBox="0 0 ' + L + ' ' + H + '" role="img" aria-label="Tendance de la marge embarqué et new business">';
    if (min < 0) svg += '<line x1="' + g0 + '" x2="' + (L - d0) + '" y1="' + Y(0) + '" y2="' + Y(0) + '" stroke="var(--bord)"></line>';
    svg += '<line x1="' + g0 + '" x2="' + (L - d0) + '" y1="' + bas + '" y2="' + bas + '" stroke="var(--bord)"></line>';
    ms.forEach(function (x, i) { svg += '<text x="' + X(i) + '" y="' + (bas + 20) + '" text-anchor="middle">' + MC[x.m - 1] + '</text>'; });
    svg += e.svg + n.svg + '</svg>';
    var sens = function (p) { return (p >= 0 ? '+' : '−') + k(Math.abs(p)) + ' par mois'; };
    return '<div class="graphe">' + svg + '</div><p class="source">Tendance sur ' + MC[ms[0].m - 1] + ' – ' + MC[ms[ms.length - 1].m - 1] + ' : embarqué ' + sens(e.pente) + ', new business ' + sens(n.pente) + '. Les courbes suivent les filtres agence, commercial, client, mode, statut et type.</p>';
  }
  function k(v) { return Math.round(v / 1000) + ' k'; }
  function graphe(l) {
    var g = grouper(l, function (x) { return x.mois; }), ms = [];
    for (var m = 1; m <= 12; m++) { var x = g[m] || []; ms.push({ m: m, emb: somme(x.filter(function (y) { return y.cat === 'emb'; })).marge, nb: somme(x.filter(function (y) { return y.cat === 'nb'; })).marge }); }
    var max = Math.max.apply(null, ms.map(function (x) { return Math.max(0, x.emb) + Math.max(0, x.nb); }).concat([1]));
    var L = 760, H = 220, bas = 190, haut = 20, larg = L / 12;
    var svg = '<svg viewBox="0 0 ' + L + ' ' + H + '" role="img" aria-label="Marge par mois"><line x1="0" x2="' + L + '" y1="' + bas + '" y2="' + bas + '" stroke="var(--bord)"></line>';
    ms.forEach(function (x, i) {
      var he = Math.max(0, x.emb) / max * (bas - haut), hn = Math.max(0, x.nb) / max * (bas - haut), xx = i * larg + larg * 0.2, w = larg * 0.6;
      var sel = x.m < etat.du || x.m > etat.au ? ' opacity="0.25"' : '';
      svg += '<g data-mois="' + x.m + '" style="cursor: pointer"><title>' + MOIS[i] + ' : embarqué ' + eur(x.emb) + ', new business ' + eur(x.nb) + '</title>' +
        '<rect x="' + xx + '" y="' + (bas - he) + '" width="' + w + '" height="' + he + '" fill="var(--bleu)"' + sel + '></rect>' +
        '<rect x="' + xx + '" y="' + (bas - he - hn) + '" width="' + w + '" height="' + hn + '" fill="var(--rose)"' + sel + '></rect>' +
        (he >= 14 ? '<text class="dans-barre" x="' + (xx + w / 2) + '" y="' + (bas - he / 2 + 4) + '" text-anchor="middle"' + sel + '>' + k(x.emb) + '</text>' : '') +
        (hn >= 14 ? '<text class="dans-barre" x="' + (xx + w / 2) + '" y="' + (bas - he - hn / 2 + 4) + '" text-anchor="middle"' + sel + '>' + k(x.nb) + '</text>' : '') +
        (x.emb + x.nb ? '<text x="' + (xx + w / 2) + '" y="' + (bas - he - hn - 5) + '" text-anchor="middle">' + Math.round((x.emb + x.nb) / 1000) + ' k</text>' : '') +
        '<text x="' + (xx + w / 2) + '" y="' + (bas + 18) + '" text-anchor="middle">' + MC[i] + '</text><rect x="' + i * larg + '" y="0" width="' + larg + '" height="' + H + '" fill="transparent"></rect></g>';
    });
    return '<div class="graphe">' + svg + '</svg></div><p class="source">Cliquez sur un mois pour l\'afficher seul ; un second clic revient à toute la période.</p>';
  }

  function tableAgences(l) {
    var g = grouper(l, function (x) { return x.agence || '-'; });
    var ordre = etat.agences.map(function (a) { return a.code; }).concat(['-']).filter(function (k) { return g[k]; });
    var t = somme(l);
    return '<div class="carte"><div class="ligne-titre"><h2>Par agence</h2><a class="small" href="agences.html">Gérer les agences</a></div><div class="tableau"><table><thead><tr><th>Agence</th><th>Commerciaux</th><th>Affaires</th><th>Jours</th><th>CA</th><th>Coût</th><th>Marge</th><th>%</th><th>Marge / jour</th><th>Marge embarqué</th><th>Marge new business</th></tr></thead><tbody>' +
      ordre.map(function (k) {
        var x = g[k], s = somme(x);
        return '<tr><td><button type="button" class="lien" data-agence="' + esc(k) + '">' + esc(k === '-' ? 'Sans agence' : nomAgence(k)) + '</button></td><td>' + n0(Object.keys(grouper(x, function (y) { return y.cle; })).length) + '</td><td>' + n0(Object.keys(grouper(x, function (y) { return y.affaire; })).length) + '</td><td>' + n0(s.jours) + '</td><td>' + eur(s.ca) + '</td><td>' + eur(s.cout) + '</td><td' + classeMarge(s.marge) + '>' + eur(s.marge) + '</td><td>' + tx(s.marge, s.ca) + '</td><td>' + parJour(s.marge, s.jours) + '</td><td>' + eur(somme(x.filter(function (y) { return y.cat === 'emb'; })).marge) + '</td><td>' + eur(somme(x.filter(function (y) { return y.cat === 'nb'; })).marge) + '</td></tr>';
      }).join('') +
      '<tr class="total"><td>Total</td><td></td><td>' + n0(Object.keys(grouper(l, function (y) { return y.affaire; })).length) + '</td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.cout) + '</td><td>' + eur(t.marge) + '</td><td>' + tx(t.marge, t.ca) + '</td><td>' + parJour(t.marge, t.jours) + '</td><td></td><td></td></tr>' +
      '</tbody></table></div></div>';
  }

  function tableCommerciaux(l) {
    var g = grouper(l, function (x) { return x.cle; }), noms = {};
    l.forEach(function (x) { if (x.nature_ligne === 'collaborateur' || !noms[x.cle]) noms[x.cle] = x.commercial || 'Sans commercial'; });
    var rangs = Object.keys(g).map(function (k) {
      var x = g[k], s = somme(x);
      return { k: k, nom: noms[k], agence: x[0].agence, s: s, emb: somme(x.filter(function (y) { return y.cat === 'emb'; })).marge, nb: somme(x.filter(function (y) { return y.cat === 'nb'; })).marge, aff: Object.keys(grouper(x, function (y) { return y.affaire; })).length };
    }).sort(function (a, b) { return b.s.marge - a.s.marge; });
    var t = somme(l);
    return '<div class="carte"><h2>Par commercial' + (etat.agence ? ' — ' + esc(etat.agence === '-' ? 'Sans agence' : nomAgence(etat.agence)) : '') + '</h2><div class="tableau"><table><thead><tr><th>Commercial</th><th>Agence</th><th>Affaires</th><th>Jours</th><th>CA</th><th>Coût</th><th>Marge</th><th>%</th><th>Marge / jour</th><th>Marge embarqué</th><th>Marge new business</th></tr></thead><tbody>' +
      rangs.map(function (r) {
        return '<tr><td><button type="button" class="lien" data-com="' + esc(r.k) + '">' + esc(r.nom) + '</button></td><td>' + esc(r.agence || '—') + '</td><td>' + n0(r.aff) + '</td><td>' + n0(r.s.jours) + '</td><td>' + eur(r.s.ca) + '</td><td>' + eur(r.s.cout) + '</td><td' + classeMarge(r.s.marge) + '>' + eur(r.s.marge) + '</td><td>' + tx(r.s.marge, r.s.ca) + '</td><td>' + parJour(r.s.marge, r.s.jours) + '</td><td>' + eur(r.emb) + '</td><td>' + eur(r.nb) + '</td></tr>';
      }).join('') +
      '<tr class="total"><td>Total</td><td></td><td>' + n0(Object.keys(grouper(l, function (y) { return y.affaire; })).length) + '</td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.cout) + '</td><td>' + eur(t.marge) + '</td><td>' + tx(t.marge, t.ca) + '</td><td>' + parJour(t.marge, t.jours) + '</td><td></td><td></td></tr>' +
      '</tbody></table></div></div>';
  }

  function tableCharges(comptees) {
    var hors = (etat.charges || []).filter(function (x) { return x.mois >= etat.du && x.mois <= etat.au && dansAgence(x) && (!etat.com || x.cle === etat.com) && (!etat.client || x.client === etat.client); });
    comptees = comptees || [];
    if (!hors.length && !comptees.length) return '';
    function bloc(l, titre, note) {
      if (!l.length) return '';
      var g = grouper(l, function (x) { return x.affaire; });
      var lignes = Object.keys(g).map(function (k) { var x = g[k]; return { ref: k, x: x, s: somme(x) }; }).sort(function (a, b) { return a.s.marge - b.s.marge; });
      var tot = somme(l);
      return '<tr class="groupe"><td>' + titre + ' <span class="muted small">' + n0(lignes.length) + ' affaires · ' + note + '</span></td><td>' + n0(tot.jours) + '</td><td>' + eur(tot.ca) + '</td><td>' + eur(tot.cout) + '</td><td' + classeMarge(tot.marge) + '>' + eur(tot.marge) + '</td></tr>' +
        lignes.map(function (a) {
          var p = a.x[0], ouvert = !!etat.ouvertes[a.ref];
          var tr = '<tr class="affaire"><td><button type="button" class="deplier" aria-expanded="' + ouvert + '" data-aff="' + esc(a.ref) + '"><span class="chevron-t" aria-hidden="true"></span>' + esc(a.ref) + '</button>' +
            '<span class="note">' + esc([p.client, p.objet, p.commercial].filter(Boolean).join(' · ') + (p.commercial_vsa && p.commercial_vsa !== p.commercial ? ' (dans VSA : ' + p.commercial_vsa + ')' : '')) + '</span></td><td>' + n0(a.s.jours) + '</td><td>' + eur(a.s.ca) + '</td><td>' + eur(a.s.cout) + '</td><td' + classeMarge(a.s.marge) + '>' + eur(a.s.marge) + '</td></tr>';
          if (ouvert) {
            // Détail : collaborateurs (jours imputés), puis achats et dépenses (Pleo, factures fournisseurs) par libellé.
            var col = grouper(a.x.filter(function (y) { return y.nature_ligne === 'collaborateur'; }), function (y) { return y.libelle; });
            tr += Object.keys(col).sort().map(function (k) { var c = somme(col[k]); return '<tr class="detail"><td>' + esc(k) + '</td><td>' + n0(c.jours) + '</td><td>' + eur(c.ca) + '</td><td>' + eur(c.cout) + '</td><td' + classeMarge(c.marge) + '>' + eur(c.marge) + '</td></tr>'; }).join('');
            var aut = grouper(a.x.filter(function (y) { return y.nature_ligne !== 'collaborateur'; }), function (y) { return (y.nature_ligne === 'achat' ? 'Achat : ' : '') + (y.libelle || y.nature_ligne || 'Autre'); });
            tr += Object.keys(aut).sort().map(function (k) { var c = somme(aut[k]); return '<tr class="detail achat"><td>' + esc(k) + '</td><td></td><td>' + (c.ca ? eur(c.ca) : '') + '</td><td>' + eur(c.cout) + '</td><td' + classeMarge(c.marge) + '>' + eur(c.marge) + '</td></tr>'; }).join('');
          }
          return tr;
        }).join('');
    }
    return '<div class="carte"><div class="ligne-titre"><h2>Affaires de charge</h2></div>' +
      '<div class="tableau"><table class="bp"><thead><tr><th>Affaire / détail</th><th>Jours</th><th>CA</th><th>Coût</th><th>Marge</th></tr></thead><tbody>' +
      bloc(comptees, 'Comptées dans le BP', 'AVV et dépenses Pleo des commerciaux') +
      bloc(hors, 'Hors BP', 'affaires internes de la direction') +
      '</tbody></table></div><p class="source">« Comptées dans le BP » : avant-vente et dépenses Pleo de 2026, incluses dans les totaux, le new business et les marges des commerciaux et des agences, mais listées ici plutôt que dans le tableau des affaires. « Hors BP » : affaires internes écartées, qui ne comptent nulle part.</p></div>';
  }
  function tableAffaires(l) {
    var g = grouper(l, function (x) { return x.affaire; });
    var aff = Object.keys(g).map(function (k) {
      var x = g[k], prem = x.find(function (y) { return y.nature_ligne === 'collaborateur'; }) || x[0];
      return { ref: k, lignes: x, s: somme(x), client: prem.client, objet: prem.objet, cat: prem.cat, type: prem.mode, statut: prem.statut, etatVsa: prem.etatVsa, commercial: prem.commercial };
    });
    var f = etat.filtre.toLowerCase();
    if (f) aff = aff.filter(function (a) { return [a.ref, a.client, a.objet, a.commercial].concat(a.lignes.map(function (y) { return y.libelle; })).join(' ').toLowerCase().indexOf(f) >= 0; });
    // Embarqué d'abord, puis new business ; dans chaque groupe, par marge décroissante.
    var ordre = { emb: 0, nb: 1, frais: 2 };
    aff.sort(function (a, b) { return ordre[a.cat] - ordre[b.cat] || b.s.marge - a.s.marge; });
    var groupes = {};
    aff.forEach(function (a) { var g = groupes[a.cat] = groupes[a.cat] || { n: 0, l: [] }; g.n++; g.l = g.l.concat(a.lignes); });
    var precedent = null;
    var corps = aff.map(function (a) {
      var ouvert = !!etat.ouvertes[a.ref], s = a.s, entete = '';
      if (a.cat !== precedent) {
        precedent = a.cat;
        var gs = somme(groupes[a.cat].l);
        entete = '<tr class="groupe"><td>' + (a.cat === 'nb' ? 'New business' : a.cat === 'frais' ? 'Frais commerciaux (Pleo)' : 'Embarqué') + ' <span class="muted small">' + n0(groupes[a.cat].n) + ' affaires</span></td><td>' + n0(gs.jours) + '</td><td>' + parJour(gs.ca, gs.jours) + '</td><td>' + parJour(gs.cout, gs.jours) + '</td><td>' + parJour(gs.marge, gs.jours) + '</td><td>' + eur(gs.ca) + '</td><td>' + eur(gs.cout) + '</td><td' + classeMarge(gs.marge) + '>' + eur(gs.marge) + '</td><td>' + tx(gs.marge, gs.ca) + '</td></tr>';
      }
      var tr = entete + '<tr class="affaire"><td><button type="button" class="deplier" aria-expanded="' + ouvert + '" data-aff="' + esc(a.ref) + '"><span class="chevron-t" aria-hidden="true"></span>' + esc(a.ref) + '</button> ' +
        '<span class="etiquette ' + a.cat + '">' + (a.cat === 'nb' ? 'NB' : a.cat === 'frais' ? 'Frais' : 'Emb.') + '</span>' + (a.type && !/REGIE/i.test(a.type) ? ' <span class="etiquette">' + esc(a.type.toLowerCase()) + '</span>' : '') +
        (a.statut === 'cloturee' ? ' <span class="etiquette cloturee" title="' + esc(a.etatVsa) + '">clôturée</span>' : '') +
        '<span class="note">' + esc([a.client, a.objet].filter(Boolean).join(' · ')) + (etat.com ? '' : ' · ' + esc(a.commercial || '')) + '</span></td>' +
        '<td>' + n0(s.jours) + '</td><td>' + parJour(s.ca, s.jours) + '</td><td>' + parJour(s.cout, s.jours) + '</td><td>' + parJour(s.marge, s.jours) + '</td>' +
        '<td>' + eur(s.ca) + '</td><td>' + eur(s.cout) + '</td><td' + classeMarge(s.marge) + '>' + eur(s.marge) + '</td><td>' + tx(s.marge, s.ca) + '</td></tr>';
      if (ouvert) {
        var col = grouper(a.lignes.filter(function (y) { return y.nature_ligne === 'collaborateur'; }), function (y) { return y.libelle; });
        tr += Object.keys(col).sort().map(function (n) {
          var c = somme(col[n]), ext = col[n][0].externe;
          return '<tr class="detail"><td>' + esc(n) + (ext ? ' <span class="etiquette">externe</span>' : '') + '</td><td>' + n0(c.jours) + '</td><td>' + parJour(c.ca, c.jours) + '</td><td>' + parJour(c.cout, c.jours) + '</td><td' + classeMarge(c.marge) + '>' + parJour(c.marge, c.jours) + '</td><td>' + eur(c.ca) + '</td><td>' + eur(c.cout) + '</td><td' + classeMarge(c.marge) + '>' + eur(c.marge) + '</td><td>' + tx(c.marge, c.ca) + '</td></tr>';
        }).join('');
        var rfa = somme(a.lignes.filter(function (y) { return y.nature_ligne === 'rfa'; }));
        var lib = (a.lignes.find(function (y) { return y.nature_ligne === 'rfa'; }) || {}).libelle;
        if (rfa.rfa) tr += '<tr class="detail achat"><td>Remise de fin d\'année : ' + esc(lib || 'RFA') + ' du CA</td><td></td><td></td><td></td><td></td><td></td><td>' + eur(rfa.rfa) + '</td><td class="alerte">' + eur(-rfa.rfa) + '</td><td></td></tr>';
        // Forfait validé : CA des échéances de facturation, coût des échéances d'achat (regroupés par fournisseur).
        var ech = a.lignes.filter(function (y) { return y.nature_ligne === 'forfait'; });
        if (ech.length) { var ce = somme(ech); tr += '<tr class="detail"><td>Échéances de facturation <span class="muted small">(' + ech.length + ')</span></td><td></td><td></td><td></td><td></td><td>' + eur(ce.ca) + '</td><td></td><td>' + eur(ce.marge) + '</td><td></td></tr>'; }
        // Frais et astreintes refacturés au client (factures de vente : volets sans production en jours).
        var fac = grouper(a.lignes.filter(function (y) { return y.nature_ligne === 'facture'; }), function (y) { return y.libelle; });
        tr += Object.keys(fac).map(function (n) { var c = somme(fac[n]); return '<tr class="detail"><td>' + esc(n) + ' <span class="muted small">(factures de vente)</span></td><td></td><td></td><td></td><td></td><td>' + eur(c.ca) + '</td><td>' + (c.cout ? eur(c.cout) : '') + '</td><td>' + eur(c.marge) + '</td><td></td></tr>'; }).join('');
        var echa = a.lignes.filter(function (y) { return y.nature_ligne === 'forfait_achat'; });
        if (echa.length) {
          var gf = grouper(echa, function (y) { return String(y.libelle || '').split(' — ')[0]; });
          tr += Object.keys(gf).map(function (n) {
            var c = somme(gf[n]), prev = gf[n].some(function (y) { return /pr[ée]visionnel/i.test(y.libelle || ''); });
            return '<tr class="detail achat"><td>Échéances d\'achat : ' + esc(n) + (prev ? ' <span class="etiquette">dont prévisionnel</span>' : '') + ' <span class="muted small">(' + gf[n].length + ')</span></td><td></td><td></td><td></td><td></td><td></td><td>' + eur(c.cout) + '</td><td' + classeMarge(c.marge) + '>' + eur(c.marge) + '</td><td></td></tr>';
          }).join('');
        }
        var ach = a.lignes.filter(function (y) { return y.nature_ligne === 'achat'; });
        if (ach.length) {
          var ga = grouper(ach, function (y) { return y.libelle; });
          tr += Object.keys(ga).map(function (n) {
            var c = somme(ga[n]);
            return '<tr class="detail achat"><td>Achat : ' + esc(n) + '</td><td></td><td></td><td></td><td></td><td></td><td>' + eur(c.cout) + '</td><td' + classeMarge(c.marge) + '>' + eur(c.marge) + '</td><td></td></tr>';
          }).join('');
        }
      }
      return tr;
    }).join('');
    return '<div class="carte"><div class="ligne-titre"><h2>Affaires' + ' — ' + libellePeriode() + ' <span class="muted small">' + n0(aff.length) + '</span></h2>' +
      '<label class="en-ligne">Rechercher<input type="search" id="filtre" value="' + esc(etat.filtre) + '" placeholder="Affaire, client, collaborateur…"></label></div>' +
      '<div class="actions filtres-affaires"><label>Client<select id="client-aff">' + optionsClients() + '</select></label><label>Mode<select id="mode-aff">' + optionsMode() + '</select></label><label>Statut<select id="statut-aff">' + optionsStatut() + '</select></label><label>Type<select id="cat-aff">' + optionsCat() + '</select></label>' +
      '<button type="button" class="bouton secondaire" id="tout-ouvrir">Tout déplier</button><button type="button" class="bouton secondaire" id="tout-fermer">Tout replier</button></div>' +
      '<div class="tableau"><table class="bp"><thead><tr><th>Affaire / collaborateur</th><th>Jours</th><th>PV / jour</th><th>Coût / jour</th><th>Marge / jour</th><th>CA</th><th>Coût</th><th>Marge</th><th>%</th></tr></thead><tbody>' +
      (corps || '<tr><td colspan="9" class="muted">Aucune affaire.</td></tr>') + '</tbody></table></div></div>';
  }

  function brancher() {
    document.querySelectorAll('[data-aff]').forEach(function (b) {
      b.addEventListener('click', function () { var k = b.dataset.aff; etat.ouvertes[k] = !etat.ouvertes[k]; afficher(); var n = document.querySelector('[data-aff="' + CSS.escape(k) + '"]'); if (n) n.focus(); });
    });
    document.querySelectorAll('[data-agence]').forEach(function (b) { b.addEventListener('click', function () { etat.agence = b.dataset.agence; $('agence').value = etat.agence; etat.com = ''; listeCommerciaux(); afficher(); }); });
    document.querySelectorAll('[data-com]').forEach(function (b) { b.addEventListener('click', function () { etat.com = b.dataset.com; $('com').value = etat.com; listeClients(); afficher(); window.scrollTo(0, 0); }); });
    document.querySelectorAll('[data-mois]').forEach(function (g) { g.addEventListener('click', function () { var m = Number(g.dataset.mois); if (etat.du === m && etat.au === m) { etat.du = etat.min; etat.au = etat.max; } else { etat.du = etat.au = m; } periodeListes(); afficher(); }); });
    var f = $('filtre');
    if (f) f.addEventListener('input', function () { etat.filtre = f.value; var pos = f.selectionStart; afficher(); var n = $('filtre'); n.focus(); n.setSelectionRange(pos, pos); });
    var ct = $('cat-aff');
    if (ct) ct.addEventListener('change', function () { etat.cat = ct.value; $('cat').value = etat.cat; etat.ouvertes = {}; afficher(); });
    var st = $('statut-aff');
    if (st) st.addEventListener('change', function () { etat.statut = st.value; $('statut').value = etat.statut; etat.ouvertes = {}; afficher(); });
    var ca = $('client-aff'), mo = $('mode-aff');
    if (ca) ca.addEventListener('change', function () { etat.client = ca.value; $('client').value = etat.client; etat.ouvertes = {}; afficher(); });
    if (mo) mo.addEventListener('change', function () { etat.mode = mo.value; $('mode').value = etat.mode; etat.ouvertes = {}; afficher(); });
    var o = $('tout-ouvrir'), c = $('tout-fermer');
    if (o) o.addEventListener('click', function () { document.querySelectorAll('[data-aff]').forEach(function (b) { etat.ouvertes[b.dataset.aff] = true; }); afficher(); });
    if (c) c.addEventListener('click', function () { etat.ouvertes = {}; afficher(); });
  }

  async function demarrer() {
    var a = await P.acces('commerce/bp.html');
    if (!P.peutVoir('commerce.bp')) { P.refus(); return; }
    var an = new Date().getFullYear(), sel = $('annee');
    for (var y = an - 1; y <= an + 1; y++) sel.insertAdjacentHTML('beforeend', '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>');
    sel.addEventListener('change', function () { etat.annee = Number(sel.value); etat.ouvertes = {}; charger(); });
    $('agence').addEventListener('change', function () { etat.agence = $('agence').value; etat.com = ''; etat.ouvertes = {}; listeCommerciaux(); afficher(); });
    $('cat').addEventListener('change', function () { etat.cat = $('cat').value; etat.ouvertes = {}; afficher(); });
    $('statut').addEventListener('change', function () { etat.statut = $('statut').value; etat.ouvertes = {}; afficher(); });
    $('mode').addEventListener('change', function () { etat.mode = $('mode').value; etat.ouvertes = {}; afficher(); });
    $('client').addEventListener('change', function () { etat.client = $('client').value; etat.ouvertes = {}; afficher(); });
    $('com').addEventListener('change', function () { etat.com = $('com').value; listeClients(); etat.ouvertes = {}; afficher(); });
    $('du').addEventListener('change', function () { etat.du = Number($('du').value); if (etat.au < etat.du) etat.au = etat.du; periodeListes(); afficher(); });
    $('au').addEventListener('change', function () { etat.au = Number($('au').value); if (etat.du > etat.au) etat.du = etat.au; periodeListes(); afficher(); });
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
