// Imports VSA : lecture des exports Excel/CSV dans le navigateur, contrôle, puis enregistrement dans la base (réservé à l'admin).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, n0 = P.n0;
  var $ = function (id) { return document.getElementById(id); };
  var LOT = 500;

  // ---------- Définition des imports ----------
  var TYPES = [
    {
      cle: 'tjm_prj', titre: 'TJM et PRJ par collaborateur', table: 'vsa_tjm_prj', parAnnee: true,
      aide: "Export VSA « KpiForTjmPrjByUsersGrid » (TJM / PRJ par collaborateur et par mois). Donne, pour chaque collaborateur et chaque volet d'affaire, le prix de vente, le prix de revient jour et la marge par jour.",
      lire: lireTjmPrj
    },
    {
      cle: 'rentabilite', titre: 'Rentabilité des contrats', table: 'vsa_rentabilite', parAnnee: true,
      aide: "Export VSA « Rentabilité des contrats » (SalesPackGap2Grid) : par contrat et par mois, coût, CA et marge de production, CA facturé, marge, PCA / FAE. Alimente le réalisé des commerciaux (embarqué / new business) et la rubrique Finance du cockpit.",
      lire: lireRentabilite
    },
    {
      cle: 'activite', titre: 'Rentabilité des collaborateurs', table: 'vsa_activite', parAnnee: false, periode: true,
      aide: "Export VSA « Indicateurs sur activité » (ActivitiesByUserReportGrid) : par collaborateur et par affaire sur une période, jours, CA, coût et marge, y compris le hors activité client (intercontrat), les congés et la provision CP/RTT. Alimente l'onglet Production du cockpit. Un nouvel import remplace le précédent.",
      lire: lireActivite
    },
    {
      cle: 'cra', titre: 'Jours produits (CRA)', table: 'vsa_cra', parAnnee: true,
      aide: "Export VSA des jours saisis dans les CRA, par collaborateur, affaire et mois (ou par jour). Indiquez ci-dessous quelle colonne correspond à quoi si la détection automatique se trompe.",
      champs: [
        { cle: 'collaborateur', nom: 'Collaborateur', requis: true, motifs: /collab|ressource|consultant|salari|intervenant|nom/i },
        { cle: 'affaire', nom: "Référence de l'affaire", requis: true, motifs: /r[ée]f[ée]rence.*affaire|code.*affaire|affaire|order|projet/i },
        { cle: 'periode', nom: 'Mois ou date', requis: true, motifs: /p[ée]riode|mois|date|month/i },
        { cle: 'jours', nom: 'Jours', requis: true, motifs: /jour|qt[ée]|quantit|days|nb/i },
        { cle: 'client', nom: 'Client', motifs: /client|tiers/i }
      ]
    },
    {
      cle: 'affaires', titre: 'Affaires', table: 'vsa_affaires', parAnnee: false,
      aide: "Export VSA de la liste des affaires avec leur commercial. Sert à rattacher chaque affaire à un commercial ; le numéro (PRJHT26… = 2026) classe l'affaire en new business ou en embarqué.",
      champs: [
        { cle: 'code', nom: "Référence de l'affaire", requis: true, motifs: /r[ée]f[ée]rence|code|n[°o]/i },
        { cle: 'commercial', nom: 'Commercial', requis: true, motifs: /commercial|vendeur|responsable/i },
        { cle: 'client', nom: 'Client', motifs: /client|tiers/i },
        { cle: 'titre', nom: 'Titre', motifs: /titre|libell|intitul|objet/i },
        { cle: 'entite', nom: 'Entité', motifs: /entit|agence|soci[ée]t/i },
        { cle: 'date_debut', nom: 'Date de début', motifs: /d[ée]but|start|date/i },
        { cle: 'date_fin', nom: 'Date de fin', motifs: /fin|end/i }
      ]
    }
  ];
  var etat = {}; // par type : { lignes, entetes, fichier, resultat }

  // ---------- Lecture des fichiers ----------
  function lireClasseur(fichier) {
    return new Promise(function (ok, ko) {
      var r = new FileReader();
      r.onload = function () {
        try { ok(XLSX.read(new Uint8Array(r.result), { type: 'array', cellDates: true })); } catch (e) { ko(e); }
      };
      r.onerror = function () { ko(r.error); };
      r.readAsArrayBuffer(fichier);
    });
  }
  function feuille(wb) { return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }); }
  function nombre(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    var x = Number(String(v).replace(/\s| |€/g, '').replace(',', '.'));
    return isFinite(x) ? x : null;
  }
  function texte(v) { return v == null ? null : String(v).trim() || null; }

  // Grille large : colonnes fixes puis, par mois, TJM / PRJ / TJM-PRJ / % / %.
  function lireTjmPrj(lignes) {
    var h = (lignes[0] || []).map(function (x) { return String(x || '').replace(/\s+/g, ' ').trim(); });
    var idx = function (re) { return h.findIndex(function (x) { return re.test(x); }); };
    var c = { entite: idx(/^entit/i), collab: idx(/^collaborateur/i), client: idx(/^client/i), affaire: idx(/r[ée]f[ée]rence de l.affaire/i), volet: idx(/titre du volet/i), nature: idx(/nature du volet/i), presta: idx(/^prestation/i) };
    if (c.collab < 0 || c.affaire < 0) throw new Error("Colonnes « Collaborateur » et « Référence de l'affaire » introuvables : ce n'est pas l'export TJM / PRJ par collaborateur.");
    var mois = {};
    h.forEach(function (x, i) {
      var m = /^(TJM-PRJ|TJM|PRJ) (\d{1,2})\/(\d{4})$/.exec(x);
      if (!m) return;
      var k = m[3] + '-' + m[2];
      mois[k] = mois[k] || { annee: +m[3], mois: +m[2] };
      mois[k][m[1] === 'TJM-PRJ' ? 'marge' : m[1].toLowerCase()] = i;
    });
    var periodes = Object.keys(mois).map(function (k) { return mois[k]; });
    if (!periodes.length) throw new Error('Aucune colonne mensuelle « TJM m/aaaa » trouvée.');
    var out = [], avert = 0;
    lignes.slice(1).forEach(function (r) {
      var nom = texte(r[c.collab]), aff = texte(r[c.affaire]);
      if (!nom || !aff) return;
      var st = /\(S\/T\)\s*$/i.test(nom);
      nom = nom.replace(/\s*\(S\/T\)\s*$/i, '');
      periodes.forEach(function (p) {
        var tjm = nombre(r[p.tjm]), prj = nombre(r[p.prj]), mg = p.marge != null ? nombre(r[p.marge]) : null;
        if (tjm == null && prj == null) return;
        if (mg == null && tjm != null && prj != null) mg = tjm - prj;
        if (prj == null) avert++;
        out.push({ annee: p.annee, mois: p.mois, entite: texte(r[c.entite]), collaborateur: nom, sous_traitant: st, client: texte(r[c.client]), affaire: aff,
          volet: texte(r[c.volet]), nature: texte(r[c.nature]), prestation: c.presta >= 0 ? (texte(r[c.presta]) || '').split('\n')[0] || null : null, tjm: tjm, prj: prj, marge_jour: mg });
      });
    });
    return { lignes: out, annees: uniques(out.map(function (x) { return x.annee; })), avert: avert ? avert + ' ligne(s) sans PRJ (marge non calculable)' : '' };
  }

  // Rentabilité des contrats : un bloc de lignes « Indicateurs » par contrat et collaborateurs, une colonne par mois.
  var INDICATEURS = { 'coût (prj ou achat s/t)': 'cout', 'charges en plus': 'charges', 'frais': 'frais', 'ca production': 'ca_production',
    'marge production': 'marge_production', 'ca facturé': 'ca_facture', 'marge': 'marge', 'pca (+) / fae (-)': 'pca_fae' };
  function lireRentabilite(lignes) {
    var h = (lignes[0] || []).map(function (x) { return String(x || '').replace(/\s+/g, ' ').trim(); });
    var idx = function (re) { return h.findIndex(function (x) { return re.test(x); }); };
    var c = { client: idx(/^client$/i), ref: idx(/^r[ée]f\. contrat/i), lib: idx(/^libell[ée] contrat/i), com: idx(/^commercial$/i), col: idx(/^collaborateurs$/i), ind: idx(/^indicateurs$/i) };
    if (c.ref < 0 || c.ind < 0) throw new Error("Colonnes « Réf. contrat » et « Indicateurs » introuvables : ce n'est pas l'export Rentabilité des contrats.");
    var mois = [];
    h.forEach(function (x, i) { var m = /^(\d{1,2})\/(\d{4})$/.exec(x); if (m) mois.push({ i: i, mois: +m[1], annee: +m[2] }); });
    if (!mois.length) throw new Error('Aucune colonne mensuelle « m/aaaa » trouvée.');
    var blocs = {}, ordre = [];
    lignes.slice(1).forEach(function (r) {
      var ind = INDICATEURS[String(r[c.ind] || '').trim().toLowerCase()];
      if (!ind || !texte(r[c.ref])) return;
      var k = [r[c.client], r[c.ref], r[c.col], r[c.com], r[c.lib]].join('|');
      if (!blocs[k]) { blocs[k] = { client: texte(r[c.client]), affaire: texte(r[c.ref]), libelle: texte(r[c.lib]), commercial: texte(r[c.com]), collaborateurs: texte(r[c.col]), v: {} }; ordre.push(k); }
      blocs[k].v[ind] = mois.map(function (m) { return nombre(r[m.i]); });
    });
    var out = [];
    ordre.forEach(function (k) {
      var b = blocs[k];
      mois.forEach(function (m, j) {
        var l = { annee: m.annee, mois: m.mois, client: b.client, affaire: b.affaire, libelle: b.libelle, commercial: b.commercial, collaborateurs: b.collaborateurs }, vide = true;
        Object.keys(INDICATEURS).forEach(function (n) { var f = INDICATEURS[n], v = b.v[f] ? b.v[f][j] : null; l[f] = v; if (v) vide = false; });
        if (!vide) out.push(l);
      });
    });
    return { lignes: out, annees: uniques(out.map(function (x) { return x.annee; })), avert: '' };
  }

  // Indicateurs sur activité : une ligne par collaborateur et affaire ; les lignes « [X] … » portent l'activité hors client.
  function lireActivite(lignes) {
    var h = (lignes[0] || []).map(function (x) { return String(x || '').replace(/\s+/g, ' ').trim(); });
    var idx = function (re) { return h.findIndex(function (x) { return re.test(x); }); };
    var c = { entite: idx(/^entit[ée]$/i), collab: idx(/^collab/i), client: idx(/^client$/i), entAff: idx(/^entit[ée] de l.affaire/i), ref: idx(/^r[ée]f[ée]rence de l.affaire/i),
      objet: idx(/^objet de l.affaire/i), type: idx(/^type$/i), presta: idx(/^prestation$/i), pct: idx(/% activit/i), jours: idx(/activit[ée] en jours/i),
      uo: idx(/autres unit/i), ca: idx(/^ca$/i), cout: idx(/^co[uû]t$/i), mb: idx(/^mb$/i) };
    if (c.collab < 0 || c.jours < 0 || c.mb < 0) throw new Error("Colonnes « Collab. », « Activité en jours » et « MB » introuvables : ce n'est pas l'export Indicateurs sur activité.");
    var out = [];
    lignes.slice(1).forEach(function (r) {
      var nom = texte(r[c.collab]); if (!nom) return;
      var cl = texte(r[c.client]) || '', cat = 'client';
      if (/^\[X\]/.test(cl)) {
        cat = /hors activit/i.test(cl) ? 'hors_activite' : /pos[ée]s/i.test(cl) ? 'cp_rtt' : /d[ée]pass/i.test(cl) ? 'depassement_cp' : /pr[ée]visionnels|restants/i.test(cl) ? 'provision_cp' : 'autre';
        cl = cl.replace(/^\[X\]\s*/, '').replace(/\s*:.*$/, '').trim();
      }
      out.push({ entite: texte(r[c.entite]), collaborateur: nom.replace(/\s*\(S\/T\)\s*$/i, ''), sous_traitant: /\(S\/T\)\s*$/i.test(nom), categorie: cat, client: cl || null,
        entite_affaire: c.entAff >= 0 ? texte(r[c.entAff]) : null, affaire: c.ref >= 0 ? texte(r[c.ref]) : null, objet: c.objet >= 0 ? texte(r[c.objet]) : null,
        type: c.type >= 0 ? texte(r[c.type]) : null, prestation: c.presta >= 0 ? texte(r[c.presta]) : null, pct_activite: nombre(r[c.pct]), jours: nombre(r[c.jours]),
        autres_uo: c.uo >= 0 ? nombre(r[c.uo]) : null, ca: nombre(r[c.ca]), cout: nombre(r[c.cout]), mb: nombre(r[c.mb]) });
    });
    return { lignes: out, annees: [], avert: '' };
  }

  // Imports à colonnes choisies (CRA, affaires)
  function devineColonnes(type, entetes) {
    var pris = {};
    var map = {};
    type.champs.forEach(function (f) {
      var i = entetes.findIndex(function (h, j) { return !pris[j] && f.motifs.test(h); });
      if (i >= 0) { map[f.cle] = i; pris[i] = true; }
    });
    return map;
  }
  function periode(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return { annee: v.getFullYear(), mois: v.getMonth() + 1 };
    if (typeof v === 'number') {
      if (v > 190000 && v < 300000) return { annee: Math.floor(v / 100), mois: v % 100 }; // 202610
      if (v > 20000 && v < 80000) { var d = XLSX.SSF.parse_date_code(v); return d ? { annee: d.y, mois: d.m } : null; } // date Excel
    }
    var s = String(v).trim(), m;
    if ((m = /^(\d{4})[-/](\d{1,2})/.exec(s))) return { annee: +m[1], mois: +m[2] };
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s))) return { annee: +m[3], mois: +m[2] };
    if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(s))) return { annee: +m[2], mois: +m[1] };
    if ((m = /^(\d{4})(\d{2})$/.exec(s))) return { annee: +m[1], mois: +m[2] };
    var MOIS = ['janv', 'f[ée]v', 'mars', 'avr', 'mai', 'juin', 'juil', 'ao[uû]', 'sept', 'oct', 'nov', 'd[ée]c'];
    for (var i = 0; i < 12; i++) { if (new RegExp('^' + MOIS[i], 'i').test(s) && (m = /(\d{4})/.exec(s))) return { annee: +m[1], mois: i + 1 }; }
    return null;
  }
  function dateIso(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return P.iso(v);
    if (typeof v === 'number' && v > 20000 && v < 80000) { var d = XLSX.SSF.parse_date_code(v); return d ? d.y + '-' + String(d.m).padStart(2, '0') + '-' + String(d.d).padStart(2, '0') : null; }
    var s = String(v).trim(), m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[0];
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return null;
  }
  function lireAvecColonnes(type, lignes, map) {
    var manque = type.champs.filter(function (f) { return f.requis && map[f.cle] == null; });
    if (manque.length) throw new Error('Choisissez la colonne : ' + manque.map(function (f) { return f.nom; }).join(', ') + '.');
    var g = function (r, k) { return map[k] == null ? null : r[map[k]]; };
    var out = [], rejet = 0;
    lignes.slice(1).forEach(function (r) {
      if (type.cle === 'cra') {
        var p = periode(g(r, 'periode')), j = nombre(g(r, 'jours')), c = texte(g(r, 'collaborateur')), a = texte(g(r, 'affaire'));
        if (!p || j == null || !c || !a) { if (r.some(function (x) { return x != null && x !== ''; })) rejet++; return; }
        out.push({ annee: p.annee, mois: p.mois, collaborateur: c.replace(/\s*\(S\/T\)\s*$/i, ''), affaire: a, client: texte(g(r, 'client')), jours: j });
      } else {
        var code = texte(g(r, 'code'));
        if (!code) { if (r.some(function (x) { return x != null && x !== ''; })) rejet++; return; }
        out.push({ code: code, commercial: texte(g(r, 'commercial')), client: texte(g(r, 'client')), titre: texte(g(r, 'titre')), entite: texte(g(r, 'entite')),
          date_debut: dateIso(g(r, 'date_debut')), date_fin: dateIso(g(r, 'date_fin')) });
      }
    });
    if (type.cle === 'cra') { // regroupe par collaborateur, affaire et mois (un export par jour devient mensuel)
      var acc = {};
      out.forEach(function (x) { var k = [x.annee, x.mois, x.collaborateur, x.affaire].join('|'); if (acc[k]) acc[k].jours += x.jours; else acc[k] = x; });
      out = Object.keys(acc).map(function (k) { return acc[k]; });
    } else { // une ligne par affaire
      var vu = {}; out = out.filter(function (x) { if (vu[x.code]) return false; vu[x.code] = 1; return true; });
    }
    var avert = rejet ? rejet + ' ligne(s) ignorée(s) : valeur manquante ou illisible' : '';
    if (type.cle === 'cra' && out.length) { // contrôle : la colonne « affaire » doit contenir des numéros d'affaire VSA
      var ok = out.filter(function (x) { return /PRJ/i.test(x.affaire); }).length / out.length;
      if (ok < 0.5) throw new Error("La colonne choisie pour l'affaire ne contient pas de numéros d'affaire VSA (PRJHT…) : " + esc(out.slice(0, 3).map(function (x) { return x.affaire; }).join(', ')) + '… Choisissez la bonne colonne, ou utilisez un export détaillé par collaborateur et par affaire.');
      var col = uniques(out.map(function (x) { return x.collaborateur; })).length;
      if (col < 20) avert += (avert ? ' · ' : '') + 'seulement ' + col + ' collaborateurs : vérifiez la colonne « Collaborateur »';
    }
    return { lignes: out, annees: type.parAnnee ? uniques(out.map(function (x) { return x.annee; })) : [], avert: avert };
  }
  function uniques(l) { return l.filter(function (x, i) { return l.indexOf(x) === i; }).sort(); }

  // ---------- Affichage ----------
  function cartes(derniers) {
    $('cartes').innerHTML = TYPES.map(function (t) {
      var d = derniers[t.cle];
      return '<div class="carte" id="carte-' + t.cle + '"><div class="ligne-titre"><h2>' + esc(t.titre) + '</h2><span class="muted small">' +
        (d ? 'Dernier import : ' + esc(new Date(d.importe_le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })) + ' · ' + n0(d.nb_lignes) + ' lignes' + (d.annee ? ' · ' + d.annee : '') : 'Jamais importé') +
        '</span></div><p class="slab small muted" style="margin: 0; line-height: 1.5">' + esc(t.aide) + '</p>' +
        '<label class="depot">Fichier Excel ou CSV<input type="file" accept=".xlsx,.xls,.csv" data-type="' + t.cle + '"></label>' +
        '<div class="apercu" id="apercu-' + t.cle + '"></div></div>';
    }).join('');
    document.querySelectorAll('input[type=file][data-type]').forEach(function (i) { i.addEventListener('change', fichierChoisi); });
  }

  async function fichierChoisi(e) {
    var cle = e.target.dataset.type, t = TYPES.find(function (x) { return x.cle === cle; }), f = e.target.files[0], el = $('apercu-' + cle);
    if (!f) return;
    el.innerHTML = '<p class="muted">Lecture de ' + esc(f.name) + '…</p>';
    try {
      var lignes = feuille(await lireClasseur(f));
      lignes = lignes.filter(function (r) { return r && r.some(function (x) { return x != null && x !== ''; }); });
      if (lignes.length < 2) throw new Error('Le fichier ne contient aucune ligne de données.');
      etat[cle] = { fichier: f.name, lignes: lignes, entetes: (lignes[0] || []).map(function (x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); }) };
      if (t.champs) etat[cle].map = devineColonnes(t, etat[cle].entetes);
      analyser(t);
    } catch (err) { el.innerHTML = '<p class="status is-error">' + esc(err.message || String(err)) + '</p>'; }
  }

  function analyser(t) {
    var s = etat[t.cle], el = $('apercu-' + t.cle), html = '';
    if (t.periode) {
      if (!s.periode) { var auj = new Date(); s.periode = { debut: auj.getFullYear() + '-01-01', fin: P.iso(new Date(auj.getFullYear(), auj.getMonth(), 0)) }; }
      html += '<div class="champs"><label>Période du<input type="date" data-periode="debut" value="' + s.periode.debut + '"></label><label>au<input type="date" data-periode="fin" value="' + s.periode.fin + '"></label></div>' +
        '<p class="small muted" style="margin: 0">L\'export ne contient pas ses dates : indiquez la période choisie dans VSA.</p>';
    }
    if (t.champs) {
      html += '<div class="champs">' + t.champs.map(function (f) {
        return '<label>' + esc(f.nom) + (f.requis ? ' *' : '') + '<select data-champ="' + f.cle + '"><option value="">—</option>' +
          s.entetes.map(function (h, i) { return '<option value="' + i + '"' + (s.map[f.cle] === i ? ' selected' : '') + '>' + esc(h || 'Colonne ' + (i + 1)) + '</option>'; }).join('') + '</select></label>';
      }).join('') + '</div>';
    }
    try {
      s.resultat = t.champs ? lireAvecColonnes(t, s.lignes, s.map) : t.lire(s.lignes);
      var r = s.resultat, ex = r.lignes.slice(0, 5), cols = ex.length ? Object.keys(ex[0]) : [];
      html += '<p class="small" style="margin: 8px 0 0"><strong>' + esc(s.fichier) + '</strong> · ' + n0(r.lignes.length) + ' lignes à enregistrer' +
        (r.annees.length ? ' · année(s) ' + r.annees.join(', ') : '') + (r.avert ? ' · <span class="alerte">' + esc(r.avert) + '</span>' : '') + '</p>' +
        resume(t, r.lignes) +
        '<div class="tableau"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        ex.map(function (l) { return '<tr>' + cols.map(function (c) { return '<td>' + esc(l[c] == null ? '' : l[c]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
        '<div class="actions" style="justify-content: flex-end"><p class="status" role="status" id="st-' + t.cle + '" style="margin-right: auto">' +
        (t.parAnnee && r.annees.length ? 'Les données ' + r.annees.join(', ') + ' déjà importées seront remplacées.' : t.cle === 'affaires' ? 'Les affaires existantes sont mises à jour, les nouvelles ajoutées.' : t.periode ? 'Le précédent import sera remplacé.' : '') +
        '</p><button type="button" class="bouton" data-importer="' + t.cle + '"' + (r.lignes.length ? '' : ' disabled') + '>Importer</button></div>';
    } catch (err) {
      s.resultat = null;
      html += '<p class="status is-error">' + esc(err.message || String(err)) + '</p>';
    }
    el.innerHTML = html;
    el.querySelectorAll('input[data-periode]').forEach(function (i) { i.addEventListener('change', function () { s.periode[i.dataset.periode] = i.value; }); });
    el.querySelectorAll('select[data-champ]').forEach(function (sel) {
      sel.addEventListener('change', function () { s.map[sel.dataset.champ] = sel.value === '' ? null : Number(sel.value); analyser(t); });
    });
    var b = el.querySelector('[data-importer]'); if (b) b.addEventListener('click', function () { importer(t, b); });
  }

  function resume(t, l) {
    if (t.cle === 'tjm_prj') {
      var c = uniques(l.map(function (x) { return x.collaborateur; })).length, a = uniques(l.map(function (x) { return x.affaire; })).length;
      var st = uniques(l.filter(function (x) { return x.sous_traitant; }).map(function (x) { return x.collaborateur; })).length;
      return '<p class="small muted" style="margin: 0">' + n0(c) + ' collaborateurs (dont ' + n0(st) + ' sous-traitants) · ' + n0(a) + ' affaires</p>';
    }
    if (t.cle === 'activite') {
      var sm2 = function (f, k) { return l.filter(f).reduce(function (a, x) { return a + (x[k] || 0); }, 0); }, cl2 = function (x) { return x.categorie === 'client'; }, ha = function (x) { return x.categorie === 'hors_activite'; };
      return '<p class="small muted" style="margin: 0">' + n0(uniques(l.map(function (x) { return x.collaborateur; })).length) + ' collaborateurs · ' + n0(sm2(cl2, 'jours')) + ' jours client · ' + n0(sm2(ha, 'jours')) + ' jours hors activité client (coût ' + P.eur(sm2(ha, 'cout')) + ') · CA ' + P.eur(sm2(function () { return true; }, 'ca')) + ' · marge ' + P.eur(sm2(function () { return true; }, 'mb')) + '</p>';
    }
    if (t.cle === 'rentabilite') {
      var sm = function (k) { return l.reduce(function (a, x) { return a + (x[k] || 0); }, 0); };
      return '<p class="small muted" style="margin: 0">' + n0(uniques(l.map(function (x) { return x.affaire; })).length) + ' contrats · ' + n0(uniques(l.map(function (x) { return x.commercial; })).length) + ' commerciaux · CA production ' + P.eur(sm('ca_production')) + ' · marge production ' + P.eur(sm('marge_production')) + ' · CA facturé ' + P.eur(sm('ca_facture')) + '</p>';
    }
    if (t.cle === 'cra') {
      var j = l.reduce(function (s, x) { return s + x.jours; }, 0);
      return '<p class="small muted" style="margin: 0">' + n0(j) + ' jours · ' + n0(uniques(l.map(function (x) { return x.collaborateur; })).length) + ' collaborateurs · ' + n0(uniques(l.map(function (x) { return x.affaire; })).length) + ' affaires</p>';
    }
    var nb = l.filter(function (x) { return /^(I\d+_)?PRJ[A-Z]*\d{2}/.test(x.code); }).length;
    return '<p class="small muted" style="margin: 0">' + n0(l.length) + ' affaires · ' + n0(uniques(l.map(function (x) { return x.commercial; }).filter(Boolean)).length) + ' commerciaux' + (nb < l.length ? ' · ' + n0(l.length - nb) + ' sans numéro PRJ reconnu' : '') + '</p>';
  }

  async function importer(t, bouton) {
    var s = etat[t.cle], r = s.resultat, st = $('st-' + t.cle);
    bouton.disabled = true;
    if (t.periode && (!s.periode.debut || !s.periode.fin || s.periode.fin < s.periode.debut)) { P.setStatus(st, 'Indiquez une période valide.', 'error'); bouton.disabled = false; return; }
    var imp = await db.from('imports').insert({ type: t.cle, fichier: s.fichier, annee: r.annees.length === 1 ? r.annees[0] : (t.periode ? Number(s.periode.fin.slice(0, 4)) : null), nb_lignes: r.lignes.length,
      periode_debut: t.periode ? s.periode.debut : null, periode_fin: t.periode ? s.periode.fin : null }).select().single();
    if (imp.error) { P.setStatus(st, P.errText(imp.error), 'error'); bouton.disabled = false; return; }
    var id = imp.data.id;
    try {
      if (t.parAnnee) {
        for (var i = 0; i < r.annees.length; i++) {
          P.setStatus(st, 'Suppression des données ' + r.annees[i] + ' précédentes…');
          var d = await db.from(t.table).delete().eq('annee', r.annees[i]);
          if (d.error) throw d.error;
        }
      }
      if (t.periode) {
        P.setStatus(st, 'Suppression de l\'import précédent…');
        var d2 = await db.from(t.table).delete().not('id', 'is', null);
        if (d2.error) throw d2.error;
      }
      for (var k = 0; k < r.lignes.length; k += LOT) {
        P.setStatus(st, 'Enregistrement… ' + n0(Math.min(k + LOT, r.lignes.length)) + ' / ' + n0(r.lignes.length));
        var lot = r.lignes.slice(k, k + LOT).map(function (x) { return Object.assign({ import_id: id }, t.periode ? { periode_debut: s.periode.debut, periode_fin: s.periode.fin } : {}, x); });
        var w = t.cle === 'affaires' ? await db.from(t.table).upsert(lot, { onConflict: 'code' }) : await db.from(t.table).insert(lot);
        if (w.error) throw w.error;
      }
      await db.from('imports').update({ statut: 'ok', message: r.avert || null }).eq('id', id);
      P.setStatus(st, 'Import terminé : ' + n0(r.lignes.length) + ' lignes enregistrées.', 'ok');
    } catch (err) {
      await db.from('imports').update({ statut: 'erreur', message: String(err.message || err).slice(0, 500) }).eq('id', id);
      P.setStatus(st, 'Import interrompu : ' + P.errText(err), 'error');
      bouton.disabled = false;
    }
    historique();
  }

  async function historique() {
    var r = await db.from('imports').select('*').order('importe_le', { ascending: false }).limit(30);
    var l = r.data || [], derniers = {};
    l.forEach(function (x) { if (x.statut === 'ok' && !derniers[x.type]) derniers[x.type] = x; });
    var noms = {}; TYPES.forEach(function (t) { noms[t.cle] = t.titre; });
    $('historique').innerHTML = l.length ? l.map(function (x) {
      return '<tr><td>' + esc(new Date(x.importe_le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })) + '</td><td>' + esc(noms[x.type] || x.type) + '</td><td>' + esc(x.fichier || '') + '</td><td>' + (x.annee || '') + '</td><td>' + n0(x.nb_lignes) + '</td>' +
        '<td><span class="' + (x.statut === 'ok' ? 'ok' : x.statut === 'erreur' ? 'alerte' : 'muted') + '">' + esc(x.statut) + '</span>' + (x.message ? '<span class="note">' + esc(x.message) + '</span>' : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="muted">Aucun import pour l\'instant.</td></tr>';
    return derniers;
  }

  async function demarrer() {
    var a = await P.acces('imports/index.html');
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    if (!window.XLSX) { $('cartes').innerHTML = '<div class="bandeau">Le lecteur de fichiers Excel n\'a pas pu être chargé. Rechargez la page.</div>'; return; }
    var derniers = await historique();
    cartes(derniers);
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
