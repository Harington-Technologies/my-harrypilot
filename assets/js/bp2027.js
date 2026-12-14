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
      (await tout('vsa_affaires', function (q) { return q.select('code, etat'); })).forEach(function (x) { etats[x.code] = x.etat || ''; });

      // Dernier mois de production disponible de l'année source.
      var rmx = await db.from('bp_lignes').select('mois').eq('annee', SOURCE).eq('nature_ligne', 'collaborateur').order('mois', { ascending: false }).limit(1);
      if (rmx.error) throw rmx.error;
      var mx = rmx.data && rmx.data[0] ? rmx.data[0].mois : null;
      etat.moisSource = mx;
      if (!mx) { $('contenu').innerHTML = '<div class="carte"><p class="vide">Aucune production ' + SOURCE + ' importée : le BP ' + ANNEE + ' part des affaires en cours. Importez la production mensuelle de VSA.</p><a class="bouton" href="../imports/index.html">Aller aux imports</a></div>'; return; }

      // Lignes collaborateur des deux derniers mois produits : le mois le plus récent donne les prix et coûts par jour.
      var src = await tout('bp_lignes', function (q) { return q.select('mois, affaire, commercial, client, objet, type, libelle, externe, jours, ca, cout').eq('annee', SOURCE).eq('nature_ligne', 'collaborateur').gte('mois', Math.max(1, mx - 1)).gt('jours', 0).order('affaire'); });
      var base = {};
      src.forEach(function (l) {
        var k = l.affaire + '|' + l.libelle, j = Number(l.jours) || 0, b = base[k];
        if (b && b.mois > l.mois) return;
        if (b && b.mois === l.mois) { b.jSrc += j; b.caSrc += Number(l.ca) || 0; b.coutSrc += Number(l.cout) || 0; return; }
        base[k] = { affaire: l.affaire, collaborateur: l.libelle, commercial: l.commercial, client: l.client, objet: l.objet, mode: l.type || 'REGIE', externe: l.externe, mois: l.mois, jSrc: j, caSrc: Number(l.ca) || 0, coutSrc: Number(l.cout) || 0 };
      });

      // Saisies enregistrées : jours et inclusion. Une ligne saisie dont l'affaire a disparu de la production reste visible avec ses prix enregistrés.
      var saisies = await tout('bp_previsionnel', function (q) { return q.select('*').eq('annee', ANNEE); });
      var parCle = {}; saisies.forEach(function (s) { parCle[s.affaire + '|' + s.collaborateur] = s; });
      saisies.forEach(function (s) {
        var k = s.affaire + '|' + s.collaborateur;
        if (!base[k]) base[k] = { affaire: s.affaire, collaborateur: s.collaborateur, commercial: s.commercial, client: s.client, objet: '', mode: s.mode || 'REGIE', externe: null, mois: null, jSrc: 0, pv: Number(s.pv_j) || 0, cj: Number(s.cout_j) || 0 };
      });

      etat.lignes = Object.keys(base).map(function (k) {
        var l = base[k];
        if (l.jSrc) { l.pv = l.caSrc / l.jSrc; l.cj = l.coutSrc / l.jSrc; }
        l.etatVsa = etats[l.affaire] || '';
        l.terminee = /TERMIN/i.test(l.etatVsa);
        l.horsDernierMois = l.mois != null && l.mois < mx;
        l.inclusDefaut = !l.terminee && !l.horsDernierMois;
        return l;
      });
      // Un collaborateur sur plusieurs affaires (ex. projets Mecalux recréés) : ses 218 jours sont répartis au prorata de ses jours du dernier mois.
      var jCol = {};
      etat.lignes.forEach(function (l) { if (l.inclusDefaut) jCol[l.collaborateur] = (jCol[l.collaborateur] || 0) + l.jSrc; });
      etat.lignes = etat.lignes.map(function (l) {
        var s = parCle[cleLigne(l)], t = jCol[l.collaborateur];
        l.joursDefaut = l.inclusDefaut && t ? Math.round(JOURS_DEFAUT * l.jSrc / t * 2) / 2 : JOURS_DEFAUT;
        l.jours = s ? Number(s.jours) : l.joursDefaut;
        l.inclus = s ? !!s.inclus : l.inclusDefaut;
        l.saisie = !!s;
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
    etat.lignes.forEach(function (l) { if (l.inclus) { var c = etat.parCollab[l.collaborateur] = etat.parCollab[l.collaborateur] || { j: 0, n: 0 }; c.j += l.jPrev; c.n++; } });
  }
  function somme(l) {
    var s = { ca: 0, cout: 0, rfa: 0, marge: 0, jours: 0 };
    l.forEach(function (x) { if (!x.inclus) return; s.ca += x.ca; s.cout += x.cout; s.rfa += x.rfa; s.marge += x.marge; s.jours += x.jPrev; });
    return s;
  }

  function dansAgence(l) { return !etat.agence || (etat.agence === '-' ? !l.agence : l.agence === etat.agence); }
  function listes() {
    $('agence').innerHTML = '<option value="">Toutes les agences</option>' + etat.agences.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === etat.agence ? ' selected' : '') + '>' + esc(a.nom) + '</option>'; }).join('') +
      (etat.lignes.some(function (l) { return !l.agence; }) ? '<option value="-"' + (etat.agence === '-' ? ' selected' : '') + '>Sans agence</option>' : '');
    listeCommerciaux();
  }
  function listeCommerciaux() {
    var noms = {};
    etat.lignes.filter(dansAgence).forEach(function (l) { noms[l.cle] = l.commercial || 'Sans commercial'; });
    if (etat.com && !noms[etat.com]) etat.com = '';
    $('com').innerHTML = '<option value="">Tous les commerciaux</option>' + Object.keys(noms).sort().map(function (k) { return '<option value="' + esc(k) + '"' + (k === etat.com ? ' selected' : '') + '>' + esc(noms[k]) + '</option>'; }).join('');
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

  function afficher() {
    calculer();
    var perim = etat.lignes.filter(function (l) { return dansAgence(l) && (!etat.com || l.cle === etat.com) && (!etat.client || l.client === etat.client); });
    var s = somme(perim), incl = perim.filter(function (l) { return l.inclus; });
    var nbAff = Object.keys(grouper(incl, function (l) { return l.affaire; })).length;
    var nbCol = Object.keys(grouper(incl, function (l) { return l.collaborateur; })).length;
    var html = '<div class="grille">' +
      tuile('CA ' + ANNEE, eur(s.ca), n0(s.jours) + ' jours prévus') +
      tuile('Coût', eur(s.cout), 'coût / jour ' + (s.jours ? eur(s.cout / s.jours) : '—')) +
      tuile('RFA estimées', eur(s.rfa), 'grilles de la page RFA') +
      tuile('Marge ' + ANNEE, eur(s.marge), tx(s.marge, s.ca) + ' du CA', s.marge < 0 ? 'alerte' : '') +
      tuile('Marge / jour', s.jours ? eur(s.marge / s.jours) : '—', 'PV / jour ' + (s.jours ? eur(s.ca / s.jours) : '—')) +
      tuile('Affaires', n0(nbAff), n0(nbCol) + ' collaborateurs · ' + n0(perim.length - incl.length) + ' lignes écartées') +
      '</div>';
    if (!etat.com) html += tableCommerciaux(perim);
    html += tableMois(s);
    html += tableAffaires(perim);
    html += '<p class="source">Base : lignes collaborateur produites en ' + MOIS[etat.moisSource - 2] .toLowerCase() + ' et ' + MOIS[etat.moisSource - 1].toLowerCase() + ' ' + SOURCE + ' (production VSA, mêmes exclusions et réaffectations que le BP). ' +
      'Le PV et le coût par jour viennent du dernier mois produit par le collaborateur sur l\'affaire ; chaque collaborateur est prérempli à ' + JOURS_DEFAUT + ' jours, répartis entre ses affaires au prorata de ses jours du dernier mois s\'il en a plusieurs. ' +
      'Les lignes sans production en ' + MOIS[etat.moisSource - 1].toLowerCase() + ' ou sur une affaire terminée dans VSA sont écartées par défaut : cochez-les pour les reprendre. ' +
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
    return '<div class="carte"><h2>Par commercial' + (etat.agence ? ' — ' + esc(etat.agence === '-' ? 'Sans agence' : nomAgence(etat.agence)) : '') + '</h2><div class="tableau"><table><thead><tr><th>Commercial</th><th>Agence</th><th>Affaires</th><th>Jours</th><th>CA ' + ANNEE + '</th><th>RFA</th><th>Marge ' + ANNEE + '</th><th>%</th><th>Marge / jour</th></tr></thead><tbody>' +
      rangs.map(function (r) {
        return '<tr><td><button type="button" class="lien" data-com="' + esc(r.k) + '">' + esc(r.nom) + '</button></td><td>' + esc(r.agence || '—') + '</td><td>' + n0(r.aff) + '</td><td>' + n0(r.s.jours) + '</td><td>' + eur(r.s.ca) + '</td><td>' + eur(r.s.rfa) + '</td><td>' + eur(r.s.marge) + '</td><td>' + tx(r.s.marge, r.s.ca) + '</td><td>' + (r.s.jours ? eur(r.s.marge / r.s.jours) : '—') + '</td></tr>';
      }).join('') +
      '<tr class="total"><td>Total</td><td></td><td></td><td>' + n0(t.jours) + '</td><td>' + eur(t.ca) + '</td><td>' + eur(t.rfa) + '</td><td>' + eur(t.marge) + '</td><td>' + tx(t.marge, t.ca) + '</td><td>' + (t.jours ? eur(t.marge / t.jours) : '—') + '</td></tr></tbody></table></div></div>';
  }

  // Lissage mensuel : chaque ligne est répartie au prorata des jours ouvrés du mois.
  function tableMois(s) {
    var jo = [], tot = 0;
    for (var m = 1; m <= 12; m++) { jo.push(P.joursOuvres(ANNEE, m)); tot += jo[m - 1]; }
    var tete = '<tr><th></th>' + MOIS.map(function (m) { return '<th>' + m.slice(0, 4) + (m.length > 4 ? '.' : '') + '</th>'; }).join('') + '<th>Total</th></tr>';
    function ligne(nom, v) { return '<tr><td>' + nom + '</td>' + jo.map(function (j) { return '<td>' + eur(v * j / tot) + '</td>'; }).join('') + '<td><strong>' + eur(v) + '</strong></td></tr>'; }
    return '<div class="carte"><h2>Lissage mensuel ' + ANNEE + '</h2><div class="tableau"><table class="bp"><thead>' + tete + '</thead><tbody>' +
      '<tr><td>Jours ouvrés</td>' + jo.map(function (j) { return '<td>' + j + '</td>'; }).join('') + '<td><strong>' + tot + '</strong></td></tr>' +
      ligne('CA', s.ca) + ligne('Marge', s.marge) + '</tbody></table></div></div>';
  }

  function tableAffaires(perim) {
    var vis = etat.vue === 'toutes' ? perim : etat.vue === 'ecartees' ? perim.filter(function (l) { return !l.inclus; }) : perim.filter(function (l) { return l.inclus; });
    var f = etat.filtre.toLowerCase();
    var g = grouper(vis, function (l) { return l.affaire; });
    var aff = Object.keys(g).map(function (k) { var x = g[k]; return { ref: k, lignes: x, s: somme(x), client: x[0].client, objet: x[0].objet, commercial: x[0].commercial, mode: x[0].mode, etatVsa: x[0].etatVsa }; });
    if (f) aff = aff.filter(function (a) { return [a.ref, a.client, a.objet, a.commercial].concat(a.lignes.map(function (y) { return y.collaborateur; })).join(' ').toLowerCase().indexOf(f) >= 0; });
    aff.sort(function (a, b) { return b.s.marge - a.s.marge || (a.ref < b.ref ? -1 : 1); });
    var ro = etat.peutEcrire ? '' : ' disabled';
    var corps = aff.map(function (a) {
      var ouvert = !!etat.ouvertes[a.ref] || !!f, s = a.s;
      var tr = '<tr class="affaire"><td><button type="button" class="deplier" aria-expanded="' + ouvert + '" data-aff="' + esc(a.ref) + '"><span class="chevron-t" aria-hidden="true"></span>' + esc(a.ref) + '</button> ' +
        (a.mode && !/REGIE/i.test(a.mode) ? '<span class="etiquette">' + esc(a.mode.toLowerCase()) + '</span> ' : '') +
        (/TERMIN/i.test(a.etatVsa) ? '<span class="etiquette">terminée</span> ' : '') +
        '<span class="small">' + esc(a.client || '') + '</span> <span class="muted small">' + esc(a.commercial || '') + '</span></td>' +
        '<td></td><td></td><td></td><td>' + n0(s.jours) + '</td><td>' + eur(s.ca) + '</td><td>' + eur(s.marge) + '</td><td>' + tx(s.marge, s.ca) + '</td><td></td></tr>';
      if (ouvert) {
        tr += a.lignes.sort(function (x, y) { return x.collaborateur < y.collaborateur ? -1 : 1; }).map(function (l) {
          var c = etat.parCollab[l.collaborateur], dbl = l.inclus && c && c.n > 1 && c.j > JOURS_DEFAUT;
          var notes = [];
          if (l.externe) notes.push('<span class="etiquette">S/T</span>');
          if (l.horsDernierMois) notes.push('<span class="etiquette">pas de prod. en ' + MOIS[etat.moisSource - 1].toLowerCase() + '</span>');
          if (dbl) notes.push('<span class="etiquette alerte" title="Ce collaborateur est prévu sur ' + c.n + ' affaires">' + n0(c.j) + ' j au total</span>');
          var k = esc(cleLigne(l));
          return '<tr class="collab' + (l.inclus ? '' : ' ecartee') + '"><td style="padding-left: 32px">' + esc(l.collaborateur) + ' ' + notes.join(' ') + '</td>' +
            '<td>' + eur(l.pv) + '</td><td>' + eur(l.cj) + '</td><td>' + eur(l.pv - l.cj) + '</td>' +
            '<td><input type="number" class="jours" min="0" max="366" step="0.5" value="' + (Number(l.jours) || 0) + '" data-jours="' + k + '" aria-label="Jours prévus ' + esc(l.collaborateur) + '"' + ro + (l.inclus ? '' : ' disabled') + '></td>' +
            '<td>' + (l.inclus ? eur(l.ca) : '—') + '</td><td' + (l.marge < 0 && l.inclus ? ' class="alerte"' : '') + '>' + (l.inclus ? eur(l.marge) : '—') + '</td><td>' + (l.inclus ? tx(l.marge, l.ca) : '') + '</td>' +
            '<td><input type="checkbox" data-inclus="' + k + '"' + (l.inclus ? ' checked' : '') + ro + ' aria-label="Inclure ' + esc(l.collaborateur) + ' dans le BP"></td></tr>';
        }).join('');
      }
      return tr;
    }).join('');
    var opt = function (v, t) { return '<option value="' + v + '"' + (etat.vue === v ? ' selected' : '') + '>' + t + '</option>'; };
    return '<div class="carte"><div class="ligne-titre"><h2>Affaires ' + ANNEE + ' <span class="muted small">' + n0(aff.length) + '</span></h2>' +
      '<label class="en-ligne">Rechercher<input type="search" id="filtre" value="' + esc(etat.filtre) + '" placeholder="Affaire, client, collaborateur…"></label></div>' +
      '<div class="actions filtres-affaires"><label>Lignes<select id="vue">' + opt('incluses', 'Incluses dans le BP') + opt('ecartees', 'Écartées') + opt('toutes', 'Toutes') + '</select></label>' +
      '<button type="button" class="bouton secondaire" id="tout-ouvrir">Tout déplier</button><button type="button" class="bouton secondaire" id="tout-fermer">Tout replier</button>' +
      (etat.peutEcrire ? '<label class="en-ligne">Appliquer<input type="number" id="jours-masse" min="0" max="366" step="0.5" value="' + JOURS_DEFAUT + '" style="width: 80px"> j</label><button type="button" class="bouton secondaire" id="appliquer">aux lignes incluses affichées</button>' : '') +
      '<span class="small muted" id="statut-saisie" role="status"></span></div>' +
      '<div class="tableau"><table class="bp"><thead><tr><th>Affaire / collaborateur</th><th>PV / jour</th><th>Coût / jour</th><th>Marge / jour</th><th>Jours ' + ANNEE + '</th><th>CA</th><th>Marge</th><th>%</th><th>Inclus</th></tr></thead><tbody>' +
      (corps || '<tr><td colspan="9" class="muted">Aucune affaire.</td></tr>') + '</tbody></table></div></div>';
  }

  async function enregistrer(lignes) {
    var st = $('statut-saisie');
    if (st) st.textContent = 'Enregistrement…';
    var rows = lignes.map(function (l) { return { annee: ANNEE, affaire: l.affaire, collaborateur: l.collaborateur, client: l.client, commercial: l.commercial, mode: l.mode, pv_j: Math.round(l.pv * 100) / 100, cout_j: Math.round(l.cj * 100) / 100, jours: Number(l.jours) || 0, inclus: l.inclus, maj_le: new Date().toISOString() }; });
    var r = await db.from('bp_previsionnel').upsert(rows, { onConflict: 'annee,affaire,collaborateur' });
    st = $('statut-saisie');
    if (r.error) { if (st) st.textContent = 'Échec : ' + P.errText(r.error); return; }
    lignes.forEach(function (l) { l.saisie = true; });
    if (st) st.textContent = 'Enregistré.';
  }
  function trouver(k) { return etat.lignes.find(function (l) { return cleLigne(l) === k; }); }

  function brancher() {
    document.querySelectorAll('[data-aff]').forEach(function (b) {
      b.addEventListener('click', function () { var k = b.dataset.aff; etat.ouvertes[k] = !etat.ouvertes[k]; afficher(); var n = document.querySelector('[data-aff="' + CSS.escape(k) + '"]'); if (n) n.focus(); });
    });
    document.querySelectorAll('[data-com]').forEach(function (b) { b.addEventListener('click', function () { etat.com = b.dataset.com; $('com').value = etat.com; listeClients(); afficher(); window.scrollTo(0, 0); }); });
    document.querySelectorAll('[data-jours]').forEach(function (i) {
      i.addEventListener('change', function () {
        var l = trouver(i.dataset.jours), v = Number(String(i.value).replace(',', '.'));
        if (!l || isNaN(v) || v < 0) { i.value = l ? l.jours : JOURS_DEFAUT; return; }
        l.jours = v; afficher(); enregistrer([l]);
        var n = document.querySelector('[data-jours="' + CSS.escape(i.dataset.jours) + '"]'); if (n) n.focus();
      });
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
    var ap = $('appliquer');
    if (ap) ap.addEventListener('click', function () {
      var j = Number($('jours-masse').value);
      if (isNaN(j) || j < 0) return;
      var cibles = etat.lignes.filter(function (l) { return l.inclus && dansAgence(l) && (!etat.com || l.cle === etat.com) && (!etat.client || l.client === etat.client); });
      var fl = etat.filtre.toLowerCase();
      if (fl) cibles = cibles.filter(function (l) { return [l.affaire, l.client, l.objet, l.commercial, l.collaborateur].join(' ').toLowerCase().indexOf(fl) >= 0; });
      if (!cibles.length || !window.confirm('Mettre ' + j + ' jours sur ' + cibles.length + ' lignes ?')) return;
      cibles.forEach(function (l) { l.jours = j; });
      afficher(); enregistrer(cibles);
    });
  }

  async function demarrer() {
    await P.acces('commerce/bp2027.html');
    if (!P.peutVoir('commerce.bp')) { P.refus(); return; }
    etat.peutEcrire = true;
    $('agence').addEventListener('change', function () { etat.agence = $('agence').value; etat.com = ''; listeCommerciaux(); afficher(); });
    $('com').addEventListener('change', function () { etat.com = $('com').value; listeClients(); afficher(); });
    $('client').addEventListener('change', function () { etat.client = $('client').value; afficher(); });
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
