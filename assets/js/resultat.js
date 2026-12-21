// Finance › Résultat d'exploitation : CA des affaires Harington moins les coûts (sous-traitance, CDS, paie, achats hors affaire), mois par mois.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var NOMS_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  var auj = new Date();
  var etat = { annee: auj.getMonth() ? auj.getFullYear() : auj.getFullYear() - 1, fin: auj.getMonth() || 12, data: [] };

  // Structure du compte : signe +1 = produit, −1 = charge ; les lignes "total" se calculent.
  var STRUCT = [
    { cle: 'ca_production', nom: 'CA production (régie et forfaits non suivis)', signe: 1, niv: 2 },
    { cle: 'ca_forfaits', nom: 'CA des forfaits (échéances)', signe: 1, niv: 2 },
    { cle: 'ca_factures', nom: 'Frais et astreintes refacturés (factures de vente)', signe: 1, niv: 2 },
    { cle: 'rfa', nom: 'Remises de fin d\'année (RFA)', signe: -1, niv: 2 },
    { total: 'ca', nom: 'Chiffre d\'affaires net', de: ['ca_production', 'ca_forfaits', 'ca_factures', 'rfa'] },
    { cle: 'st_production', nom: 'Sous-traitants productifs', signe: -1, niv: 2, lien: 'sous-traitants.html' },
    { cle: 'st_forfaits', nom: 'Achats des forfaits (échéances)', signe: -1, niv: 2 },
    { cle: 'achats_affaires', nom: 'Autres achats sur affaires', signe: -1, niv: 2 },
    { cle: 'cds', nom: 'CDS — consultants des entités du groupe', signe: -1, niv: 2, lien: 'cds.html' },
    { total: 'mb', nom: 'Marge sur coûts externes', de: ['ca', 'st_production', 'st_forfaits', 'achats_affaires', 'cds'], taux: true },
    { cle: 'masse_salariale', nom: 'Masse salariale (coût employeur)', signe: -1, niv: 2, lien: 'masse-salariale.html' },
    { cle: 'prestataires_hors_affaire', nom: 'Prestataires et sous-traitants hors affaire', signe: -1, niv: 2, lien: 'achats-hors-affaire.html' },
    { cle: 'charges_hors_affaire', nom: 'Charges hors affaire (locaux, avantages salariés, frais…)', signe: -1, niv: 2, lien: 'achats-hors-affaire.html' },
    { total: 're', nom: 'Résultat d\'exploitation', de: ['mb', 'masse_salariale', 'prestataires_hors_affaire', 'charges_hors_affaire'], taux: true, fort: true }
  ];

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    var r = await db.from('finance_resultat').select('mois, poste, montant').eq('annee', etat.annee);
    if (r.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r.error)) + '</div>'; return; }
    etat.data = r.data || [];
    afficher();
  }

  function valeurs(mois) {
    var v = {};
    etat.data.forEach(function (d) { if (mois(d.mois)) v[d.poste] = (v[d.poste] || 0) + (+d.montant || 0); });
    var out = {};
    STRUCT.forEach(function (s) {
      if (s.cle) out[s.cle] = s.signe * (v[s.cle] || 0);
      else out[s.total] = s.de.reduce(function (a, k) { return a + (out[k] || 0); }, 0);
    });
    return out;
  }
  function tuile(nom, valeur, cible, neg) { return '<div class="tuile"><span class="nom">' + nom + '</span><span class="valeur' + (neg ? ' neg' : '') + '">' + valeur + '</span><span class="cible">' + cible + '</span></div>'; }

  function afficher() {
    var fin = etat.fin;
    var paie = etat.data.filter(function (d) { return d.poste === 'masse_salariale'; }).map(function (d) { return d.mois; });
    var moisPaie = paie.length ? Math.max.apply(null, paie) : 0;
    var cols = []; for (var m = 1; m <= fin; m++) cols.push(valeurs(function (x) { return x === m; }));
    var tot = valeurs(function (x) { return x <= fin; });
    var pct = function (a, b) { return b ? (100 * a / b).toFixed(1).replace('.', ',') + ' %' : ''; };
    var html = '<div class="grille">' +
      tuile('Chiffre d\'affaires net', eur(tot.ca), 'janvier → ' + NOMS_MOIS[fin - 1].toLowerCase() + ' ' + etat.annee) +
      tuile('Marge sur coûts externes', eur(tot.mb), pct(tot.mb, tot.ca) + ' du CA') +
      tuile('Masse salariale', eur(-tot.masse_salariale), pct(-tot.masse_salariale, tot.ca) + ' du CA') +
      tuile('Achats hors affaire', eur(-(tot.prestataires_hors_affaire + tot.charges_hors_affaire)), pct(-(tot.prestataires_hors_affaire + tot.charges_hors_affaire), tot.ca) + ' du CA') +
      tuile('Résultat d\'exploitation', eur(tot.re), pct(tot.re, tot.ca) + ' du CA', tot.re < 0) + '</div>';
    if (moisPaie && moisPaie < fin) html += '<div class="bandeau">La paie n\'est importée que jusqu\'en ' + NOMS_MOIS[moisPaie - 1].toLowerCase() + ' : les mois suivants n\'ont pas de masse salariale et leur résultat est surévalué.</div>';

    html += '<div class="carte"><h2>Compte de résultat par mois</h2><div class="tableau"><table class="chiffres resultat"><thead><tr><th></th>' +
      cols.map(function (c, i) { return '<th>' + MOIS[i] + '</th>'; }).join('') + '<th>Total</th><th>% CA</th></tr></thead><tbody>' +
      STRUCT.map(function (s) {
        var k = s.cle || s.total, cl = s.total ? (s.fort ? 'total fort' : 'total') : '';
        var nom = s.lien ? '<a href="' + s.lien + '">' + esc(s.nom) + '</a>' : esc(s.nom);
        var cell = function (v) { return '<td><span class="' + (v < 0 && s.total ? 'neg' : '') + '">' + (Math.abs(v) < 0.5 ? '—' : eur(v)) + '</span></td>'; };
        var row = '<tr class="' + cl + '"><td>' + nom + '</td>' + cols.map(function (c) { return cell(c[k]); }).join('') + cell(tot[k]) + '<td class="small">' + pct(tot[k], tot.ca) + '</td></tr>';
        if (s.taux) row += '<tr class="taux"><td class="small muted">en % du CA</td>' + cols.map(function (c) { return '<td class="small muted">' + pct(c[k], c.ca) + '</td>'; }).join('') + '<td class="small muted">' + pct(tot[k], tot.ca) + '</td><td></td></tr>';
        return row;
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">Charges en négatif. CA et coûts directs : production VSA des affaires Harington (agences), hors flux intragroupe ; les forfaits suivis sont comptés à leurs échéances ; les frais et astreintes refacturés viennent des factures de vente (import « Factures de vente »). Sous-traitants et CDS : coût d\'achat retenu dans VSA. Masse salariale : bulletins de paie importés. Achats hors affaire : factures fournisseurs sans affaire, hors fournisseurs classés « productifs » (déjà comptés dans la production). Ne comprend pas les impôts et taxes, amortissements, provisions ni produits et charges financiers.</p></div>';
    $('contenu').innerHTML = html;
  }

  P.acces('finance/resultat.html').then(function () {
    if (!P.peutVoir('finance.resultat')) { P.refus(); return; }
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
