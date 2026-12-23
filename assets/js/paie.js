// Finance › Masse salariale : bulletins de paie importés (récapitulatif mensuel), rapprochés de la production VSA des internes.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur, n0 = P.n0;
  var $ = function (id) { return document.getElementById(id); };
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var NOMS_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  var moisNom = function (m) { return NOMS_MOIS[m - 1]; };
  var date = function (d) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : ''; };
  var PRODUCTIF = 'Productif (déjà dans la production)', HORS = 'Hors masse salariale (loyer, frais…)';
  var CATS = ['Consultants en mission', 'Intercontrat', 'Consultants sans production', 'Commerce', 'Marketing', 'ADV', 'Recrutement et RH', 'Direction et support', 'Stagiaires et alternants', 'Licenciement', 'Absences longues', 'Maternité / paternité', 'À clarifier', 'Avantages salariés'];
  // La même page sert trois rubriques : masse salariale, CDS (autres entités du groupe) et achats hors affaire.
  var VUE = document.body.dataset.vue || 'paie';
  var PAGES = { paie: ['finance/masse-salariale.html', 'finance.paie'], cds: ['finance/cds.html', 'finance.cds'], achats: ['finance/achats-hors-affaire.html', 'finance.achats'] };
  // Catégories de la masse salariale ; celles créées à la main (loyers, véhicules…) servent au classement des achats.
  var CATS_PAIE = CATS.slice();
  var etat = { annee: new Date().getFullYear(), bulletins: [], vsa: [], forcees: {}, cat: '', filtre: '', tri: 'cout', sens: -1, lu: null, admin: false };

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
  // Même personne : un nom contient l'autre (prénom composé, 2e prénom), noms collés (AIT EL BAZ / AIT ELBAZ)
  // ou même nom avec un prénom à une lettre près (Mejdi / Majdi).
  function dist1(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, e = 0;
    while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
    return e + (a.length - i) + (b.length - j) <= 1;
  }
  function brut(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, ''); }
  function memePersonne(jv, s, vsa) {
    var jp = s.j;
    if (jv.every(function (t) { return jp.indexOf(t) >= 0; }) || jp.every(function (t) { return jv.indexOf(t) >= 0; })) return true;
    if (jv.join('') === jp.join('') || jv.slice().sort().join('') === jp.slice().sort().join('')) return true;
    var nom = brut(s.nom), prenoms = jetons(s.prenom);
    var colle = brut(vsa);
    if (nom.length >= 4 && colle.indexOf(nom) === 0) {
      var reste = jv.filter(function (t) { return nom.indexOf(t) < 0; });
      return reste.length > 0 && reste.every(function (t) { return prenoms.some(function (p) { return dist1(p, t); }); });
    }
    return false;
  }
  function jetons(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(function (t) { return t.length >= 3 && t !== 'NEE' && t !== 'EPOUX' && t !== 'XXX'; }); }

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    try {
      etat.bulletins = await tout('paie_bulletins_vue', function (q) { return q.eq('annee', etat.annee); });
      etat.vsa = await tout('paie_production_vsa', function (q) { return q.eq('annee', etat.annee); });
      etat.corr = {};
      (await tout('paie_correspondances', function (q) { return q; })).forEach(function (c) { etat.corr[c.vsa_nom] = c.matricule; });
      etat.intra = VUE === 'cds' ? await tout('finance_intragroupe_factures', function (q) { return q.eq('annee', etat.annee); }) : [];
      etat.achats = await tout('achats_hors_affaire', function (q) { return q.eq('annee', etat.annee); });
      etat.classes = {};
      (await tout('achats_classement', function (q) { return q; })).forEach(function (c) { etat.classes[c.fournisseur] = c.categorie; });
      etat.classesF = {};
      (await tout('achats_classement_factures', function (q) { return q; })).forEach(function (c) { etat.classesF[c.fournisseur + '|' + c.numero] = c.categorie; });
      (await tout('paie_categories_perso', function (q) { return q.order('cree_le'); })).forEach(function (c) { ajouterCat(c.nom); });
      etat.forcees = {};
      (await tout('paie_categories', function (q) { return q; })).forEach(function (c) { etat.forcees[c.matricule] = c.categorie; });
    } catch (e) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(e)) + '</div>'; return; }
    calculer(); afficher();
  }

  var NOUVELLE = '__nouvelle';
  function optNouvelle() { return '<option value="' + NOUVELLE + '">+ Nouvelle catégorie…</option>'; }
  function ajouterCat(nom) {
    var t = trouverCat(nom);
    if (!t) { CATS.push(nom); t = nom; }
    return t;
  }
  function trouverCat(nom) {
    var k = nom.trim().toLowerCase();
    return CATS.concat([PRODUCTIF, HORS]).filter(function (c) { return c.toLowerCase() === k; })[0];
  }

  function categorie(s) {
    var e = (s.emploi || '').toLowerCase();
    if (/stagiaire|apprenti|alternan/.test(e) || /stagiaire/i.test(s.statut || '')) return 'Stagiaires et alternants';
    if (s.jours > 0) return 'Consultants en mission';
    if (/affaires|commercial|business|vente|account/.test(e)) return 'Commerce';
    if (/recrut|ressources humaines|\brh\b|talent/.test(e)) return 'Recrutement et RH';
    if (/consultant|développeur|developpeur|ingénieur|ingenieur|architecte|chef de projet|data|qa|test|devops|analyst|expert|technicien|scrum/.test(e)) return 'Consultants sans production';
    return 'Direction et support';
  }

  function calculer() {
    var parMat = {};
    etat.bulletins.forEach(function (b) {
      var s = parMat[b.matricule] = parMat[b.matricule] || { matricule: b.matricule, nom: b.nom, prenom: b.prenom, emploi: b.emploi, statut: b.statut, entree: b.entree, sortie: b.sortie, mois: {}, brut: 0, charges: 0, cout: 0, net: 0 };
      if (b.mois >= (s.dernier || 0)) { s.emploi = b.emploi || s.emploi; s.statut = b.statut || s.statut; s.dernier = b.mois; }
      if (b.sortie && (!s.sortie || b.sortie > s.sortie)) s.sortie = b.sortie;
      if (b.entree && (!s.entree || b.entree > s.entree)) s.entree = b.entree;
      if (Number(b.brut) || Number(b.cout_global)) s.mois[b.mois] = true;
      s.brut += Number(b.brut) || 0; s.charges += Number(b.charges_patronales) || 0; s.cout += Number(b.cout_global) || 0; s.net += Number(b.net_paye) || 0;
    });
    var sal = Object.keys(parMat).map(function (k) { var s = parMat[k]; s.j = jetons(s.nom + ' ' + (s.prenom || '')); s.jours = 0; s.coutVsa = 0; s.ca = 0; s.vsaMois = {}; s.noms = []; return s; });
    // Rapprochement avec VSA : tous les mots du nom VSA se retrouvent dans le nom de paie.
    etat.nonRapproches = []; etat.autres = {};
    var cache = {};
    etat.vsa.forEach(function (v) {
      var k = v.collaborateur;
      if (!(k in cache)) {
        var jv = jetons(k);
        // Correspondance saisie par la direction (nom de jeune fille, nom d'usage…), sinon rapprochement automatique.
        // Invité : noms masqués, le rapprochement vient de la base (matricule).
        var mat = etat.corr && etat.corr[k] ? etat.corr[k] : v.matricule;
        var forcee = mat ? sal.filter(function (s) { return s.matricule === mat; }) : null;
        var cands = forcee && forcee.length ? forcee : jv.length && !etat.masque ? sal.filter(function (s) { return memePersonne(jv, s, k); }) : [];
        cache[k] = cands.length === 1 ? cands[0] : null;
        if (!cache[k] && etat.nonRapproches.indexOf(k) < 0 && francaise(v.entite)) etat.nonRapproches.push(k);
      }
      var s = cache[k];
      if (!s) {
        // Pas de bulletin France : consultant d'une autre entité du groupe (ou nom à rapprocher).
        var o = etat.autres[k] = etat.autres[k] || { nom: k, entite: v.entite || '', jours: 0, ca: 0, cout: 0 };
        o.jours += Number(v.jours) || 0; o.ca += Number(v.ca) || 0; o.cout += Number(v.cout_vsa) || 0;
        return;
      }
      if (s.noms.indexOf(k) < 0) s.noms.push(k);
      s.jours += Number(v.jours) || 0; s.coutVsa += Number(v.cout_vsa) || 0; s.ca += Number(v.ca) || 0;
      var m = s.vsaMois[v.mois] = s.vsaMois[v.mois] || { jours: 0, ca: 0 }; m.jours += Number(v.jours) || 0; m.ca += Number(v.ca) || 0;
    });
    sal.forEach(function (s) { s.nbMois = Object.keys(s.mois).length; s.catAuto = categorie(s); s.cat = etat.forcees[s.matricule] || s.catAuto; s.force = !!etat.forcees[s.matricule]; s.coutMois = s.nbMois ? s.cout / s.nbMois : 0; s.coutJour = s.jours ? s.cout / s.jours : null; s.marge = s.ca - s.cout; });
    etat.salaries = sal;
    var moisMax = 0; etat.bulletins.forEach(function (b) { if (b.mois > moisMax) moisMax = b.mois; });
    etat.moisMax = moisMax;
  }

  // Catégorie : calculée (VSA puis emploi) ; la direction peut la corriger salarié par salarié.
  function celluleCat(s) {
    if (!etat.admin) return '<br><span class="muted">' + esc(s.cat) + '</span>';
    return '<br><select class="mini cat-sal" data-mat="' + esc(s.matricule) + '" aria-label="Catégorie de ' + esc(s.nom + ' ' + (s.prenom || '')) + '">' +
      '<option value="">Auto : ' + esc(s.catAuto) + '</option>' +
      CATS.map(function (c) { return '<option' + (s.force && c === s.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + optNouvelle() + '</select>';
  }

  // ---------- Prestataires payés sur facture, sans affaire client ----------
  function prestataires() {
    var f = {};
    (etat.achats || []).forEach(function (a) {
      var x = f[a.fournisseur] = f[a.fournisseur] || { nom: a.fournisseur, n: 0, ht: 0, objets: [], affect: [], comptes: [], factures: [] };
      if (a.nature && x.comptes.indexOf(a.nature) < 0) x.comptes.push(a.nature);
      x.n++; x.ht += Number(a.montant_ht) || 0;
      var o = (a.objet || '').trim(); if (o && x.objets.indexOf(o) < 0) x.objets.push(o);
      if (a.affectation && x.affect.indexOf(a.affectation) < 0) x.affect.push(a.affectation);
      x.factures.push(a);
    });
    return Object.keys(f).map(function (k) {
      var x = f[k]; x.cat = etat.classes[k] || ''; x.parCat = {}; x.specifiques = 0;
      x.factures.forEach(function (a) {
        var cf = a.numero ? etat.classesF[k + '|' + a.numero] : null; if (cf) x.specifiques++;
        a.cat = cf || x.cat; a.specifique = !!cf;
        x.parCat[a.cat] = (x.parCat[a.cat] || 0) + (Number(a.montant_ht) || 0);
      });
      x.aClasser = x.parCat[''] || 0;
      return x;
    }).filter(function (x) { return Math.abs(x.ht) >= 1; });
  }
  function prestaCat(c) { return prestataires().reduce(function (a, x) { return a + (x.parCat[c] || 0); }, 0); }
  function optionsPresta(val, vide) { return '<option value="">' + vide + '</option>' + CATS.concat([PRODUCTIF, HORS]).map(function (c) { return '<option' + (c === val ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + optNouvelle(); }
  function blocPresta() {
    var l = prestataires(); if (!l.length) return '';
    var aClasser = l.filter(function (x) { return Math.abs(x.aClasser) >= 1; });
    // Vue : « à classer » par défaut tant qu'il en reste, sinon tout ; ou une catégorie précise.
    var filtre = etat.prestaVue != null ? etat.prestaVue : (aClasser.length ? '__a_classer' : '');
    var vue = (filtre === '__a_classer' ? aClasser : filtre ? l.filter(function (x) { return (x.parCat[filtre] || 0) !== 0; }) : l).slice().sort(function (a, b) { return b.ht - a.ht; });
    // Répartition par catégorie (factures classées une à une comprises).
    var rep = {}; l.forEach(function (x) { Object.keys(x.parCat).forEach(function (c) { var r = rep[c] = rep[c] || { ht: 0, f: {} }; r.ht += x.parCat[c]; r.f[x.nom] = 1; }); });
    var ordre = CATS.concat([HORS, '']).filter(function (c) { return rep[c]; });
    // Les factures classées « productif » sont déjà comptées dans les sous-traitants productifs : elles sortent du total.
    var prod = rep[PRODUCTIF] || { ht: 0, f: {} };
    var tot = l.reduce(function (a, x) { return a + x.ht; }, 0) - prod.ht, totAC = aClasser.reduce(function (a, x) { return a + x.aClasser; }, 0);
    var html = '<div class="carte"><div class="ligne-titre"><h2>Achats hors affaire : prestataires, sous-traitants et charges</h2>' +
      '<label class="en-ligne">Afficher<select id="presta-vue"><option value="__a_classer"' + (filtre === '__a_classer' ? ' selected' : '') + '>À classer (' + aClasser.length + ')</option><option value=""' + (filtre === '' ? ' selected' : '') + '>Tous les fournisseurs (' + l.length + ')</option>' +
        ordre.filter(function (c) { return c; }).concat(prod.ht ? [PRODUCTIF] : []).map(function (c) { return '<option' + (filtre === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label></div>' +
      '<p class="small muted" style="margin: 4px 0 8px">Factures d\'achat ' + etat.annee + ' rattachées à aucune affaire : ' + eur(tot) + ' de coûts' + (prod.ht ? ' (sans les ' + eur(prod.ht) + ' de fournisseurs productifs, déjà comptés dans les sous-traitants)' : '') + ', dont ' + eur(totAC) + ' encore à classer (' + aClasser.length + ' fournisseurs). ' +
      'Choisissez « + Nouvelle catégorie… » dans une liste pour en créer une : elle s\'ajoute ensuite à toutes les listes. Classez chaque fournisseur, ou facture par facture avec « détail » quand il mélange plusieurs choses : une catégorie de la masse salariale (le coût s\'ajoute à la colonne « Prestataires » de la page Masse salariale), « ' + esc(PRODUCTIF) + ' » s\'il produit sur des affaires (coût déjà dans VSA), ou « ' + esc(HORS) + ' ».</p>';
    html += '<div class="tableau"><table class="chiffres repartition"><thead><tr><th>Catégorie</th><th>Fournisseurs</th><th>Montant HT</th><th>Part</th></tr></thead><tbody>' +
      ordre.map(function (c) { var r = rep[c]; return '<tr' + (filtre === (c || '__a_classer') ? ' class="actif"' : '') + '><td><button type="button" class="lien" data-presta-vue="' + esc(c || '__a_classer') + '">' + esc(c || 'À classer') + '</button></td><td>' + Object.keys(r.f).length + '</td><td>' + eur(r.ht) + '</td><td>' + P.pct(r.ht, tot) + ' %</td></tr>'; }).join('') +
      '<tr class="total"><td>Total des achats hors affaire</td><td>' + (l.length - Object.keys(prod.f).filter(function (n) { return !Object.keys(rep).some(function (c) { return c !== PRODUCTIF && rep[c].f[n]; }); }).length) + '</td><td>' + eur(tot) + '</td><td>100 %</td></tr>' +
      (prod.ht ? '<tr class="ecarte' + (filtre === PRODUCTIF ? ' actif' : '') + '"><td><button type="button" class="lien" data-presta-vue="' + esc(PRODUCTIF) + '">Écartés : fournisseurs productifs</button><br><span class="small muted">sans affaire dans VSA, mais leur coût est déjà dans les sous-traitants productifs</span></td><td>' + Object.keys(prod.f).length + '</td><td>' + eur(prod.ht) + '</td><td class="small muted">hors total</td></tr>' : '') +
      '</tbody></table></div>';
    if (!vue.length) return html + '<p class="muted">' + (filtre === '__a_classer' ? 'Tous les fournisseurs sont classés. Choisissez « Tous les fournisseurs » ou une catégorie pour les revoir.' : 'Aucun fournisseur dans cette catégorie.') + '</p></div>';
    html += '<h3 style="margin-top: 16px">' + esc(filtre === '__a_classer' ? 'À classer' : filtre || 'Tous les fournisseurs') + '</h3>';
    html += '<div class="tableau"><table class="chiffres"><thead><tr><th>Fournisseur</th><th>Compte · objet des factures</th><th>N° de factures</th><th>Montant HT</th><th>Catégorie</th></tr></thead><tbody>';
    vue.forEach(function (x) {
      var ouvert = etat.fournOuvert === x.nom;
      var repartition = Object.keys(x.parCat).filter(function (c) { return c !== x.cat; }).map(function (c) { return (c || 'à classer') + ' ' + eur(x.parCat[c]); });
      var sel = etat.admin ? '<select class="mini presta-cat" data-fourn="' + esc(x.nom) + '" aria-label="Catégorie de ' + esc(x.nom) + '">' + optionsPresta(x.cat, 'À classer') + '</select>' : esc(x.cat || 'À classer');
      html += '<tr><td><strong>' + esc(x.nom) + '</strong>' + (x.affect.length ? '<br><span class="muted small">' + esc(x.affect.join(', ')) + '</span>' : '') + '</td><td class="small">' + (x.comptes.length ? '<span class="etiquette">' + esc(x.comptes.join(', ')) + '</span> ' : '') + esc(x.objets.slice(0, 3).join(' · ')) + (x.objets.length > 3 ? '…' : '') + '</td><td class="small num-factures">' + x.n + ' facture' + (x.n > 1 ? 's' : '') + '<br><span class="muted">' + esc(x.factures.map(function (f) { return f.numero; }).filter(Boolean).join(', ')) + '</span></td><td>' + eur(x.ht) + '</td><td class="small">' + sel +
        (repartition.length ? '<br><span class="muted">dont ' + esc(repartition.join(' · ')) + '</span>' : '') +
        '<br><button type="button" class="lien" data-fourn-detail="' + esc(x.nom) + '" aria-expanded="' + ouvert + '">' + (ouvert ? 'masquer le détail' : 'détail des factures') + '</button></td></tr>';
      if (ouvert) x.factures.slice().sort(function (a, b) { return (a.date_facture || '') < (b.date_facture || '') ? -1 : 1; }).forEach(function (a) {
        var fs = etat.admin && a.numero ? '<select class="mini facture-cat" data-fourn="' + esc(x.nom) + '" data-num="' + esc(a.numero) + '" aria-label="Catégorie de la facture ' + esc(a.numero) + '">' + optionsPresta(a.specifique ? a.cat : '', 'Comme le fournisseur') + '</select>' : esc(a.cat || 'À classer');
        html += '<tr class="detail"><td><span class="retrait">' + esc(date(a.date_facture)) + ' · ' + esc(a.numero || '') + '</span></td><td class="small">' + esc(a.objet || '') + '</td><td></td><td>' + eur(a.montant_ht) + '</td><td class="small">' + fs + '</td></tr>';
      });
    });
    return html + '</tbody></table></div></div>';
  }

  function francaise(e) { return !e || /harington technologies/i.test(e); }

  // Consultants salariés d'une autre entité du groupe (Tunisie, Maroc…) : pas de bulletin France, coût VSA intragroupe.
  // Factures d'achat des entités du groupe, triées par nature : les jours sont déjà dans le coût VSA ci-dessus.
  var NAT_INTRA = { jours: 'Jours de consultants', frais: 'Frais de mission', astreintes: 'Astreintes', hors_affaire: 'Sans affaire' };
  function blocIntra() {
    var l = (etat.intra || []).filter(function (f) { return !f.exclu; });
    if (!l.length) return '';
    var ent = {}, tot = {};
    l.forEach(function (f) { var e = ent[f.fournisseur] = ent[f.fournisseur] || {}; e[f.categorie] = (e[f.categorie] || 0) + (+f.montant_ht || 0); tot[f.categorie] = (tot[f.categorie] || 0) + (+f.montant_ht || 0); });
    var cats = Object.keys(NAT_INTRA);
    var vue = etat.intraVue || 'frais';
    var detail = l.filter(function (f) { return vue === 'tous' || f.categorie === vue; }).sort(function (a, b) { return a.fournisseur < b.fournisseur ? -1 : a.fournisseur > b.fournisseur ? 1 : (a.date_facture || '') < (b.date_facture || '') ? -1 : 1; });
    var somme = detail.reduce(function (a, f) { return a + (+f.montant_ht || 0); }, 0);
    return '<div class="carte" id="intra"><h2>Factures des entités du groupe</h2>' +
      '<p class="small muted" style="margin: 4px 0 0">Les factures « jours de consultants » paient les jours déjà comptés dans le coût VSA ci-dessus : elles ne s\'ajoutent pas. Les frais de mission et les astreintes ne sont pas dans la production VSA. Les factures sans affaire sont dans les achats hors affaire.</p>' +
      '<div class="tableau"><table class="chiffres"><thead><tr><th>Entité</th>' + cats.map(function (c) { return '<th><button type="button" class="lien" data-intra-vue="' + c + '">' + NAT_INTRA[c] + '</button></th>'; }).join('') + '<th>Total</th></tr></thead><tbody>' +
      Object.keys(ent).sort().map(function (k) { var e = ent[k], t = 0; return '<tr><td>' + esc(k) + '</td>' + cats.map(function (c) { t += e[c] || 0; return '<td>' + (e[c] ? eur(e[c]) : '') + '</td>'; }).join('') + '<td><strong>' + eur(t) + '</strong></td></tr>'; }).join('') +
      '<tr class="total"><td>Total</td>' + cats.map(function (c) { return '<td>' + (tot[c] ? eur(tot[c]) : '') + '</td>'; }).join('') + '<td>' + eur(cats.reduce(function (a, c) { return a + (tot[c] || 0); }, 0)) + '</td></tr></tbody></table></div>' +
      '<div class="ligne-titre"><h3>Détail : ' + (vue === 'tous' ? 'toutes les factures' : NAT_INTRA[vue].toLowerCase()) + ' (' + detail.length + ' factures, ' + eur(somme) + ')</h3><label class="en-ligne">Afficher<select id="intra-vue">' +
      cats.concat(['tous']).map(function (c) { return '<option value="' + c + '"' + (c === vue ? ' selected' : '') + '>' + (NAT_INTRA[c] || 'Toutes') + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="tableau"><table class="chiffres"><thead><tr><th>Entité</th><th>Date</th><th>N°</th><th>Affaire · client</th><th>Libellé du volet</th><th>Montant HT</th></tr></thead><tbody>' +
      detail.map(function (f) { return '<tr><td class="small">' + esc(f.fournisseur) + '</td><td class="small">' + esc(date(f.date_facture)) + '</td><td class="small">' + esc(f.numero || '') + '</td><td class="small">' + esc(f.affaire || '—') + (f.client ? '<br><span class="muted">' + esc(f.client) + '</span>' : '') + '</td><td class="small">' + esc(f.volet || f.affectation || '') + '</td><td>' + eur(f.montant_ht) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }
  function blocGroupe() {
    var liste = Object.keys(etat.autres).map(function (k) { return etat.autres[k]; }).filter(function (o) { return !francaise(o.entite); });
    if (!liste.length) return '';
    var ent = {};
    liste.forEach(function (o) { var e = ent[o.entite] = ent[o.entite] || { nom: o.entite, l: [], jours: 0, ca: 0, cout: 0 }; e.l.push(o); e.jours += o.jours; e.ca += o.ca; e.cout += o.cout; });
    var es = Object.keys(ent).map(function (k) { return ent[k]; }).sort(function (a, b) { return b.ca - a.ca; });
    var t = { n: 0, jours: 0, ca: 0, cout: 0 }; es.forEach(function (e) { t.n += e.l.length; t.jours += e.jours; t.ca += e.ca; t.cout += e.cout; });
    var ligne = function (nom, n, j, ca, co, attr) {
      return '<tr' + (attr || '') + '><td>' + nom + '</td><td>' + n + '</td><td>' + n0(j) + '</td><td>' + eur(ca) + '</td><td>' + eur(co) + '</td><td><span class="' + (ca - co < 0 ? 'neg' : '') + '">' + eur(ca - co) + '</span></td><td>' + (ca ? P.pct(ca - co, ca) + ' %' : '') + '</td><td>' + (j ? eur(ca / j) : '') + '</td><td>' + (j ? eur(co / j) : '') + '</td></tr>';
    };
    var html = '<div class="carte"><h2>Consultants des autres entités du groupe</h2>' +
      '<p class="small muted" style="margin: 4px 0 0">Salariés de MOVE OS, MOVE IT, Harington Maroc… qui produisent sur des affaires Harington. Ils n\'ont pas de bulletin dans la paie France : leur coût est celui retenu dans VSA (refacturation intragroupe). Cliquez sur une entité pour voir le détail.</p>' +
      '<div class="tableau"><table class="chiffres"><thead><tr><th>Entité</th><th>Consultants</th><th>Jours produits</th><th>CA produit</th><th>Coût VSA</th><th>Marge</th><th>Taux</th><th>PV moyen / j</th><th>Coût moyen / j</th></tr></thead><tbody>';
    es.forEach(function (e) {
      var ouvert = etat.entiteOuverte === e.nom;
      html += ligne('<button type="button" class="lien" data-entite="' + esc(e.nom) + '" aria-expanded="' + ouvert + '">' + (ouvert ? '▾ ' : '▸ ') + esc(e.nom) + '</button>', e.l.length, e.jours, e.ca, e.cout, ' class="ligne-entite"');
      if (ouvert) e.l.sort(function (a, b) { return b.ca - a.ca; }).forEach(function (o) { html += ligne('<span class="retrait">' + esc(o.nom) + '</span>', '', o.jours, o.ca, o.cout, ' class="detail"'); });
    });
    html += '<tr class="total"><td>Total</td><td>' + t.n + '</td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.cout) + '</td><td>' + eur(t.ca - t.cout) + '</td><td>' + (t.ca ? P.pct(t.ca - t.cout, t.ca) + ' %' : '') + '</td><td>' + (t.jours ? eur(t.ca / t.jours) : '') + '</td><td>' + (t.jours ? eur(t.cout / t.jours) : '') + '</td></tr></tbody></table></div></div>';
    return html;
  }

  // Internes VSA sans bulletin : la direction peut les relier à un salarié (nom différent dans VSA et dans la paie).
  function blocNonRapproches() {
    var nr = etat.nonRapproches; if (!nr.length) return '';
    var html = '<details class="small" style="margin-top: 10px"' + (etat.ouvert ? ' open' : '') + ' id="non-rapproches"><summary>' + nr.length + ' internes VSA d\'une entité française sans bulletin correspondant (nom différent ?)</summary>';
    if (!etat.admin) return html + '<p>' + nr.map(esc).join(', ') + '</p></details>';
    var opts = etat.salaries.slice().sort(function (a, b) { return (a.nom + a.prenom).localeCompare(b.nom + b.prenom); })
      .map(function (s) { return '<option value="' + esc(s.matricule) + '">' + esc(s.nom + ' ' + (s.prenom || '')) + '</option>'; }).join('');
    html += '<p class="muted">Si l\'un d\'eux a un bulletin sous un autre nom, choisissez-le : ses jours et son CA VSA lui seront rattachés.</p><ul class="correspondances">' +
      nr.map(function (n) { return '<li><span>' + esc(n) + '</span><select class="mini corr" data-vsa="' + esc(n) + '" aria-label="Bulletin de ' + esc(n) + '"><option value="">Aucun bulletin (autre société)</option>' + opts + '</select></li>'; }).join('') + '</ul>';
    var liees = Object.keys(etat.corr || {});
    if (liees.length) html += '<p>Correspondances enregistrées : ' + liees.map(function (k) { var s = etat.salaries.filter(function (x) { return x.matricule === etat.corr[k]; })[0]; return esc(k) + ' → ' + esc(s ? s.nom + ' ' + (s.prenom || '') : etat.corr[k]) + ' <button type="button" class="lien" data-retirer-corr="' + esc(k) + '">retirer</button>'; }).join(' · ') + '</p>';
    return html + '</details>';
  }

  function tuile(nom, valeur, cible) { return '<div class="tuile"><span class="nom">' + nom + '</span><span class="valeur">' + valeur + '</span><span class="cible">' + cible + '</span></div>'; }

  function afficher() {
    var html = '';
    if (VUE !== 'paie') {
      var y0 = window.scrollY;
      html = VUE === 'cds' ? blocGroupe() + blocIntra() : blocPresta();
      $('contenu').innerHTML = html || '<div class="carte"><p class="muted">Rien à afficher pour ' + etat.annee + '.</p></div>';
      window.scrollTo(0, y0); return;
    }
    if (etat.admin) html += blocImport();
    if (!etat.bulletins.length) { $('contenu').innerHTML = html + '<div class="carte"><p class="muted">Aucun bulletin importé pour ' + etat.annee + '. Importez le PDF des bulletins de paie ci-dessus.</p></div>'; brancherImport(); return; }
    var sal = etat.salaries, tot = { brut: 0, charges: 0, cout: 0, ca: 0, coutMission: 0 };
    sal.forEach(function (s) { tot.brut += s.brut; tot.charges += s.charges; tot.cout += s.cout; tot.ca += s.ca; if (s.cat === 'Consultants en mission') tot.coutMission += s.cout; });
    var mm = etat.moisMax, effFin = sal.filter(function (s) { return s.mois[mm]; }).length;
    var effMoy = 0; for (var m = 1; m <= mm; m++) effMoy += sal.filter(function (s) { return s.mois[m]; }).length; effMoy = mm ? effMoy / mm : 0;
    html += '<div class="grille">' +
      tuile('Masse salariale (coût employeur)', eur(tot.cout), 'janvier → ' + moisNom(mm).toLowerCase() + ' ' + etat.annee) +
      tuile('Salaires bruts', eur(tot.brut), 'charges patronales ' + eur(tot.charges) + ' (' + P.pct(tot.charges, tot.brut) + ' % du brut)') +
      tuile('Effectif', n0(effFin), 'payés en ' + MOIS[mm - 1] + ' · moyenne ' + effMoy.toFixed(0) + ' sur la période') +
      tuile('Coût mensuel moyen', eur(effMoy && mm ? tot.cout / mm / effMoy : 0), 'par salarié, toutes charges') + '</div>';

    // Par mois
    html += '<div class="carte"><h2>Par mois</h2><div class="tableau"><table class="chiffres"><thead><tr><th>Mois</th><th>Effectif</th><th>Entrées</th><th>Sorties</th><th>Brut</th><th>Charges patronales</th><th>Coût employeur</th><th>Jours produits (VSA)</th><th>CA produit par les internes</th></tr></thead><tbody>';
    var cum = { brut: 0, ch: 0, cout: 0, j: 0, ca: 0 };
    for (m = 1; m <= mm; m++) {
      var bs = etat.bulletins.filter(function (b) { return b.mois === m; });
      var x = { brut: 0, ch: 0, cout: 0 }; bs.forEach(function (b) { x.brut += +b.brut || 0; x.ch += +b.charges_patronales || 0; x.cout += +b.cout_global || 0; });
      var eff = sal.filter(function (s) { return s.mois[m]; }).length;
      var ent = sal.filter(function (s) { return s.entree && +s.entree.slice(0, 4) === etat.annee && +s.entree.slice(5, 7) === m; }).length;
      var sor = sal.filter(function (s) { return s.sortie && +s.sortie.slice(0, 4) === etat.annee && +s.sortie.slice(5, 7) === m; }).length;
      var j = 0, ca = 0; sal.forEach(function (s) { var v = s.vsaMois[m]; if (v) { j += v.jours; ca += v.ca; } });
      cum.brut += x.brut; cum.ch += x.ch; cum.cout += x.cout; cum.j += j; cum.ca += ca;
      html += '<tr><td>' + moisNom(m) + '</td><td>' + eff + '</td><td>' + (ent || '') + '</td><td>' + (sor || '') + '</td><td>' + eur(x.brut) + '</td><td>' + eur(x.ch) + '</td><td><strong>' + eur(x.cout) + '</strong></td><td>' + n0(j) + '</td><td>' + eur(ca) + '</td></tr>';
    }
    html += '<tr class="total"><td>Total</td><td></td><td></td><td></td><td>' + eur(cum.brut) + '</td><td>' + eur(cum.ch) + '</td><td>' + eur(cum.cout) + '</td><td>' + n0(cum.j) + '</td><td>' + eur(cum.ca) + '</td></tr></tbody></table></div></div>';

    // Par catégorie
    html += '<div class="carte"><h2>Par catégorie</h2><p class="small muted" style="margin: 4px 0 0">Un salarié est « en mission » s\'il a des jours produits dans VSA cette année ; sinon sa catégorie vient de son emploi sur le bulletin.</p><div class="tableau"><table class="chiffres"><thead><tr><th>Catégorie</th><th>Salariés</th><th>Coût employeur</th><th>Part</th><th>Prestataires</th><th>Coût total</th><th>Jours produits</th><th>CA produit</th><th>CA − coût paie</th></tr></thead><tbody>' +
      CATS.map(function (c) {
        var l = sal.filter(function (s) { return s.cat === c; }), pr = CATS_PAIE.indexOf(c) >= 0 ? prestaCat(c) : 0; if (!l.length && !pr) return '';
        var co = l.reduce(function (a, s) { return a + s.cout; }, 0), ca = l.reduce(function (a, s) { return a + s.ca; }, 0), j = l.reduce(function (a, s) { return a + s.jours; }, 0);
        return '<tr><td><button type="button" class="lien" data-cat="' + esc(c) + '">' + esc(c) + '</button></td><td>' + l.length + '</td><td>' + eur(co) + '</td><td>' + P.pct(co, tot.cout) + ' %</td><td>' + (pr ? eur(pr) : '') + '</td><td><strong>' + eur(co + pr) + '</strong></td><td>' + (j ? n0(j) : '') + '</td><td>' + (ca ? eur(ca) : '') + '</td><td>' + (ca ? '<span class="' + (ca - co < 0 ? 'neg' : '') + '">' + eur(ca - co) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';


    // Par salarié
    var f = etat.filtre.toLowerCase();
    var liste = sal.filter(function (s) { return (!etat.cat || s.cat === etat.cat) && (!f || (s.nom + ' ' + (s.prenom || '') + ' ' + (s.emploi || '')).toLowerCase().indexOf(f) >= 0); });
    var cles = { nom: function (s) { return s.nom; }, cout: function (s) { return s.cout; }, coutMois: function (s) { return s.coutMois; }, jours: function (s) { return s.jours; }, coutJour: function (s) { return s.coutJour || 0; }, ca: function (s) { return s.ca; }, marge: function (s) { return s.jours ? s.marge : -Infinity; }, ecart: function (s) { return s.jours ? s.cout - s.coutVsa : -Infinity; } };
    var k = cles[etat.tri] || cles.cout;
    liste.sort(function (a, b) { var x = k(a), y = k(b); return (x < y ? -1 : x > y ? 1 : 0) * etat.sens; });
    var th = function (cle, nom, titre) { return '<th><button type="button" class="lien tri" data-tri="' + cle + '"' + (titre ? ' title="' + esc(titre) + '"' : '') + '>' + nom + (etat.tri === cle ? (etat.sens < 0 ? ' ↓' : ' ↑') : '') + '</button></th>'; };
    html += '<div class="carte"><div class="ligne-titre"><h2>Par salarié</h2>' +
      '<label class="en-ligne">Catégorie<select id="f-cat"><option value="">Toutes</option>' + CATS.map(function (c) { return '<option' + (c === etat.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
      '<label class="en-ligne">Rechercher<input type="search" id="f-texte" value="' + esc(etat.filtre) + '" placeholder="Nom, emploi…"></label></div>' +
      '<p class="small muted" style="margin: 4px 0 8px">Coût paie = coût employeur du bulletin (brut + charges + éléments non soumis). Écart VSA = coût paie − coût retenu dans VSA pour les jours produits : c\'est ce que coûtent les congés, l\'intercontrat et les écarts de taux.</p>' +
      '<div class="tableau"><table class="chiffres"><thead><tr>' + th('nom', 'Salarié') + '<th>Emploi</th><th>Entrée / sortie</th><th>Mois payés</th>' +
      th('cout', 'Coût paie') + th('coutMois', 'Coût / mois') + th('jours', 'Jours produits') + th('coutJour', 'Coût paie / jour produit') + '<th>Coût VSA</th>' + th('ecart', 'Écart VSA', 'Coût paie − coût VSA') + th('ca', 'CA produit') + th('marge', 'CA − coût paie') + '</tr></thead><tbody>' +
      liste.map(function (s) {
        var es = (s.entree && +s.entree.slice(0, 4) === etat.annee ? 'entré le ' + date(s.entree) : '') + (s.sortie ? (s.entree && +s.entree.slice(0, 4) === etat.annee ? ' · ' : '') + 'sorti le ' + date(s.sortie) : '');
        return '<tr><td><strong>' + esc(s.nom) + '</strong> ' + esc(s.prenom || '') + '</td><td class="small">' + esc(s.emploi || '') + celluleCat(s) + '</td><td class="small">' + esc(es) + '</td><td>' + s.nbMois + '</td>' +
          '<td><strong>' + eur(s.cout) + '</strong></td><td>' + eur(s.coutMois) + '</td><td>' + (s.jours ? n0(s.jours) : '') + '</td><td>' + (s.coutJour ? eur(s.coutJour) : '') + '</td>' +
          '<td>' + (s.jours ? eur(s.coutVsa) : '') + '</td><td>' + (s.jours ? '<span class="' + (s.cout - s.coutVsa > 0 ? 'neg' : '') + '">' + eur(s.cout - s.coutVsa) + '</span>' : '') + '</td>' +
          '<td>' + (s.ca ? eur(s.ca) : '') + '</td><td>' + (s.jours ? '<span class="' + (s.marge < 0 ? 'neg' : '') + '">' + eur(s.marge) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      blocNonRapproches() + '</div>';
    $('contenu').innerHTML = html;
    brancherImport();
  }

  // ---------- Import du PDF des bulletins (direction) ----------
  function blocImport() {
    var l = etat.lu;
    var apercu = '';
    if (l && l.lignes) {
      var mois = {}; l.lignes.forEach(function (r) { var k = r.annee + '-' + String(r.mois).padStart(2, '0'); mois[k] = (mois[k] || 0) + 1; });
      var s = function (k) { return l.lignes.reduce(function (a, r) { return a + (Number(r[k]) || 0); }, 0); };
      apercu = '<div class="apercu-import"><p><strong>' + l.lignes.length + ' bulletins lus</strong> dans « ' + esc(l.nom) + ' » : ' + Object.keys(mois).sort().map(function (k) { return moisNom(+k.slice(5)) + ' ' + k.slice(0, 4) + ' (' + mois[k] + ')'; }).join(', ') + '.</p>' +
        '<p class="small">Brut ' + eur(s('brut')) + ' · charges patronales ' + eur(s('charges_patronales')) + ' · coût employeur ' + eur(s('cout_global')) + '. Vérifiez ces totaux avec le journal de paie avant d\'enregistrer.</p>' +
        '<p class="small muted">Seuls les montants du récapitulatif, l\'emploi, le statut et les dates d\'entrée et de sortie sont enregistrés : ni numéro de sécurité sociale, ni IBAN, ni adresse.</p>' +
        '<button type="button" class="bouton" id="enregistrer-paie">Enregistrer (remplace ces ' + Object.keys(mois).length + ' mois)</button> <button type="button" class="bouton secondaire" id="annuler-paie">Annuler</button></div>';
    }
    return '<div class="carte"><h2>Importer des bulletins de paie</h2><p class="small muted" style="margin: 4px 0 10px">Le PDF des bulletins exporté du logiciel de paie (un ou plusieurs mois). Il est lu dans votre navigateur ; les mois qu\'il contient remplacent ceux déjà importés.</p>' +
      '<label class="en-ligne">Fichier PDF<input type="file" id="fichier-paie" accept="application/pdf"' + (l && l.encours ? ' disabled' : '') + '></label> <span class="status" id="st-paie" role="status">' + (l && l.message ? esc(l.message) : '') + '</span>' + apercu + '</div>';
  }

  function brancherImport() {
    var f = $('fichier-paie'); if (!f) return;
    f.addEventListener('change', async function () {
      var fic = f.files[0]; if (!fic) return;
      etat.lu = { nom: fic.name, encours: true, message: 'Lecture du PDF…' }; afficher();
      try {
        var lignes = await window.PAIE_LECTURE.lire(fic, function (i, n) { var st = $('st-paie'); if (st) st.textContent = 'Lecture : page ' + i + ' sur ' + n + '…'; });
        etat.lu = lignes.length ? { nom: fic.name, lignes: lignes } : { nom: fic.name, message: 'Aucun bulletin reconnu dans ce fichier.' };
      } catch (e) { etat.lu = { nom: fic.name, message: 'Lecture impossible : ' + (e.message || e) }; }
      afficher();
    });
    var a = $('annuler-paie'); if (a) a.addEventListener('click', function () { etat.lu = null; afficher(); });
    var e = $('enregistrer-paie');
    if (e) e.addEventListener('click', async function () {
      e.disabled = true;
      var lignes = etat.lu.lignes, mois = {};
      lignes.forEach(function (r) { (mois[r.annee] = mois[r.annee] || {})[r.mois] = true; });
      try {
        for (var an in mois) { var r = await db.from('paie_bulletins').delete().eq('annee', +an).in('mois', Object.keys(mois[an]).map(Number)); if (r.error) throw r.error; }
        for (var i = 0; i < lignes.length; i += 400) { var w = await db.from('paie_bulletins').insert(lignes.slice(i, i + 400)); if (w.error) throw w.error; }
        etat.lu = { message: lignes.length + ' bulletins enregistrés.' };
        etat.annee = +Object.keys(mois).sort().pop(); $('annee').value = etat.annee;
        charger();
      } catch (err) { etat.lu.message = 'Enregistrement impossible : ' + P.errText(err); e.disabled = false; afficher(); }
    });
  }

  document.addEventListener('click', function (e) {
    var rc = e.target.closest('[data-retirer-corr]');
    if (rc) {
      var k = rc.dataset.retirerCorr;
      db.from('paie_correspondances').delete().eq('vsa_nom', k).then(function (r) {
        if (r.error) { window.alert(P.errText(r.error)); return; }
        delete etat.corr[k]; etat.ouvert = true; var y = window.scrollY; calculer(); afficher(); window.scrollTo(0, y);
      });
      return;
    }
    var iv = e.target.closest('[data-intra-vue]');
    if (iv) { etat.intraVue = iv.dataset.intraVue; var y3 = window.scrollY; afficher(); window.scrollTo(0, y3); return; }
    var pv = e.target.closest('[data-presta-vue]');
    if (pv) { etat.prestaVue = pv.dataset.prestaVue; var y2 = window.scrollY; afficher(); window.scrollTo(0, y2); return; }
    var fd = e.target.closest('[data-fourn-detail]');
    if (fd) { etat.fournOuvert = etat.fournOuvert === fd.dataset.fournDetail ? null : fd.dataset.fournDetail; var y1 = window.scrollY; afficher(); window.scrollTo(0, y1); return; }
    var en = e.target.closest('[data-entite]');
    if (en) { etat.entiteOuverte = etat.entiteOuverte === en.dataset.entite ? null : en.dataset.entite; var y0 = window.scrollY; afficher(); window.scrollTo(0, y0); return; }
    var t = e.target.closest('[data-tri],[data-cat]'); if (!t) return;
    if (t.dataset.tri) { if (etat.tri === t.dataset.tri) etat.sens = -etat.sens; else { etat.tri = t.dataset.tri; etat.sens = t.dataset.tri === 'nom' ? 1 : -1; } }
    else { etat.cat = t.dataset.cat; }
    afficher();
  });
  // Saisie libre d'une nouvelle catégorie, en ligne (sans boîte de dialogue).
  function ouvrirSaisie(sel) {
    sel.hidden = true;
    var z = document.createElement('span');
    z.className = 'nouvelle-cat';
    z.innerHTML = '<input type="text" maxlength="60" placeholder="Nom de la catégorie" aria-label="Nouvelle catégorie"> <button type="button" class="mini" data-nc="ok">OK</button> <button type="button" class="mini lien" data-nc="annuler">Annuler</button>';
    sel.parentNode.insertBefore(z, sel.nextSibling);
    z.querySelector('input').focus();
  }
  function fermerSaisie() { var y = window.scrollY; afficher(); window.scrollTo(0, y); }
  async function validerSaisie(z) {
    var sel = z.previousSibling, inp = z.querySelector('input'), nom = inp.value.trim().replace(/\s+/g, ' ');
    if (!nom) { inp.focus(); return; }
    var existe = trouverCat(nom);
    if (!existe) {
      z.querySelectorAll('input,button').forEach(function (b) { b.disabled = true; });
      var r = await db.from('paie_categories_perso').insert({ nom: nom });
      if (r.error && r.error.code !== '23505') { z.querySelectorAll('input,button').forEach(function (b) { b.disabled = false; }); window.alert('Création impossible : ' + P.errText(r.error)); return; }
    }
    nom = ajouterCat(existe || nom);
    var o = document.createElement('option'); o.textContent = nom; sel.appendChild(o);
    sel.value = nom; sel.hidden = false; z.remove();
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-nc]'); if (!b) return;
    if (b.dataset.nc === 'ok') validerSaisie(b.parentNode); else fermerSaisie();
  });
  document.addEventListener('keydown', function (e) {
    var z = e.target.closest && e.target.closest('.nouvelle-cat'); if (!z || e.target.tagName !== 'INPUT') return;
    if (e.key === 'Enter') { e.preventDefault(); validerSaisie(z); }
    if (e.key === 'Escape') { e.preventDefault(); fermerSaisie(); }
  });
  document.addEventListener('change', async function (e) {
    if (e.target.id === 'intra-vue') { etat.intraVue = e.target.value; var yi = window.scrollY; afficher(); window.scrollTo(0, yi); return; }
    if (e.target.value === NOUVELLE) { ouvrirSaisie(e.target); return; }
    if (e.target.id === 'f-cat') { etat.cat = e.target.value; afficher(); return; }
    if (e.target.id === 'presta-vue') { etat.prestaVue = e.target.value; var yp = window.scrollY; afficher(); window.scrollTo(0, yp); return; }
    if (e.target.classList.contains('facture-cat')) {
      var ff = e.target.dataset.fourn, nn = e.target.dataset.num, cf = e.target.value; e.target.disabled = true;
      var rf = cf ? await db.from('achats_classement_factures').upsert({ fournisseur: ff, numero: nn, categorie: cf, maj_le: new Date().toISOString() }) : await db.from('achats_classement_factures').delete().eq('fournisseur', ff).eq('numero', nn);
      if (rf.error) { e.target.disabled = false; window.alert('Enregistrement impossible : ' + P.errText(rf.error)); return; }
      if (cf) etat.classesF[ff + '|' + nn] = cf; else delete etat.classesF[ff + '|' + nn];
      var yf = window.scrollY; afficher(); window.scrollTo(0, yf); return;
    }
    if (e.target.classList.contains('presta-cat')) {
      var fo = e.target.dataset.fourn, cv = e.target.value; e.target.disabled = true;
      var rp = cv ? await db.from('achats_classement').upsert({ fournisseur: fo, categorie: cv, maj_le: new Date().toISOString() }) : await db.from('achats_classement').delete().eq('fournisseur', fo);
      if (rp.error) { e.target.disabled = false; window.alert('Enregistrement impossible : ' + P.errText(rp.error)); return; }
      if (cv) etat.classes[fo] = cv; else delete etat.classes[fo];
      var yq = window.scrollY; afficher(); window.scrollTo(0, yq); return;
    }
    if (e.target.classList.contains('corr')) {
      var vn = e.target.dataset.vsa, mt = e.target.value; if (!mt) return;
      e.target.disabled = true;
      var rc = await db.from('paie_correspondances').upsert({ vsa_nom: vn, matricule: mt, maj_le: new Date().toISOString() });
      if (rc.error) { e.target.disabled = false; window.alert('Enregistrement impossible : ' + P.errText(rc.error)); return; }
      etat.corr[vn] = mt; etat.ouvert = true;
      var yy = window.scrollY; calculer(); afficher(); window.scrollTo(0, yy); return;
    }
    if (!e.target.classList.contains('cat-sal')) return;
    var mat = e.target.dataset.mat, v = e.target.value, sel = e.target;
    sel.disabled = true;
    var r = v ? await db.from('paie_categories').upsert({ matricule: mat, categorie: v, maj_le: new Date().toISOString() }) : await db.from('paie_categories').delete().eq('matricule', mat);
    if (r.error) { sel.disabled = false; window.alert('Enregistrement impossible : ' + P.errText(r.error)); return; }
    if (v) etat.forcees[mat] = v; else delete etat.forcees[mat];
    var y = window.scrollY; calculer(); afficher(); window.scrollTo(0, y);
  });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'f-texte') return;
    etat.filtre = e.target.value; var pos = e.target.selectionStart; afficher();
    var t = $('f-texte'); t.focus(); t.setSelectionRange(pos, pos);
  });

  P.acces(PAGES[VUE][0]).then(function (a) {
    if (!P.peutVoir(PAGES[VUE][1])) { P.refus(); return; }
    etat.admin = a.profil.role === 'admin' && !a.profil.simulation;
    etat.masque = a.profil.role === 'invite_commerce';
    var sel = $('annee'), an = new Date().getFullYear();
    for (var y = an; y >= 2024; y--) sel.insertAdjacentHTML('beforeend', '<option>' + y + '</option>');
    sel.value = etat.annee;
    sel.addEventListener('change', function () { etat.annee = +sel.value; charger(); });
    charger();
  }).catch(function () { /* message déjà affiché */ });
})();
