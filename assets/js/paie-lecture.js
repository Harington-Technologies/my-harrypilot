// Lecture d'un PDF de bulletins de paie (export du logiciel de paie) dans le navigateur, avec pdf.js.
// Ne retient que les montants du récapitulatif et l'emploi : ni n° de sécurité sociale, ni IBAN, ni adresse.
(function (racine) {
  'use strict';
  var LIBELLES = ['Heures', 'Heures suppl.', 'Brut', 'Plafond S.S.', 'Net imposable', 'Ch. patronales', 'Coût Global', 'Total versé', 'Allègements'];
  var CHAMPS = ['heures', 'hs', 'brut', 'plafond', 'net_imposable', 'charges_patronales', 'cout_global', 'total_verse', 'allegements'];
  var NOMBRE = /^-?\s?\d{1,3}(?: \d{3})*[.,]\d{2}$/;
  var num = function (s) { return Number(String(s).replace(/\s/g, '').replace(',', '.')); };
  var iso = function (s) { if (!s) return null; var p = s.split('/'); return p[2] + '-' + p[1] + '-' + p[0]; };

  // Regroupe les morceaux de texte d'une page en lignes (même ordonnée), puis en segments (morceaux proches).
  function lignes(items) {
    var parY = {};
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = Math.round(it.transform[5]), cle = Object.keys(parY).find(function (k) { return Math.abs(k - y) <= 2; });
      (parY[cle != null ? cle : y] = parY[cle != null ? cle : y] || []).push({ x: it.transform[4], fin: it.transform[4] + it.width, s: it.str });
    });
    return Object.keys(parY).sort(function (a, b) { return b - a; }).map(function (y) {
      var its = parY[y].sort(function (a, b) { return a.x - b.x; }), segs = [];
      its.forEach(function (it) {
        var d = segs[segs.length - 1];
        if (d && it.x - d.fin < 4) { d.s += (it.x - d.fin > 0.8 ? ' ' : '') + it.s; d.fin = it.fin; }
        else segs.push({ x: it.x, fin: it.fin, s: it.s });
      });
      segs.forEach(function (s) { s.s = s.s.replace(/\s+/g, ' ').trim(); });
      return segs;
    });
  }

  function lirePage(items) {
    var ls = lignes(items), texte = ls.map(function (l) { return l.map(function (s) { return s.s; }).join(' | '); }).join('\n');
    var m = texte.match(/0007##BULLETIN##(\d\d)-(\d{4})##(\w+)##([^#]*)##([^#]*)##/) || texte.match(/##BULLETIN##(\d\d)-(\d{4})##(\w+)##([^#]*)##([^#]*)##/);
    if (!m) return null;
    var p = { mois: +m[1], annee: +m[2], matricule: m[3], nom: m[4].trim(), prenom: m[5].trim(), montants: null };
    var g = function (re) { var x = texte.match(re); return x ? x[1].trim() : null; };
    p.emploi = g(/Emploi\s*:\s*([^|\n]+)/); p.statut = g(/Statut professionnel\s*:\s*([^|\s]+)/);
    p.entree = iso(g(/Entrée\s*:\s*(\d\d\/\d\d\/\d{4})/)); p.sortie = iso(g(/Sortie\s*:\s*(\d\d\/\d\d\/\d{4})/));
    var np = g(/Net payé\s*:\s*\|?\s*(-?[\d ]+[.,]\d\d)/); p.net_paye = np != null ? num(np) : null;
    var iEnt = -1, iMens = -1;
    ls.forEach(function (l, i) { var t = l.map(function (s) { return s.s; }).join(' '); if (/Heures suppl\./.test(t) && /Coût Global/.test(t)) iEnt = i; if (/^Mensuel\b/.test(t) && iEnt >= 0 && iMens < 0 && i > iEnt) iMens = i; });
    if (iEnt >= 0 && iMens >= 0) {
      // Centre de chaque colonne du récapitulatif, d'après la position de son libellé.
      var mots = ls[iEnt], centres = [];
      LIBELLES.forEach(function (lib, k) {
        var seg = mots.find(function (s) { return s.s === lib; }) || mots.find(function (s) { return s.s.indexOf(lib) >= 0 && (lib !== 'Heures' || s.s.indexOf('suppl') < 0); });
        centres[k] = seg ? (seg.x + seg.fin) / 2 : null;
      });
      var vals = {}, plein = false;
      ls[iMens].forEach(function (s) {
        if (!NOMBRE.test(s.s)) return;
        var c = (s.x + s.fin) / 2, best = null, bd = Infinity;
        centres.forEach(function (cc, k) { if (cc != null && Math.abs(cc - c) < bd) { bd = Math.abs(cc - c); best = k; } });
        if (best != null) { vals[CHAMPS[best]] = num(s.s); plein = true; }
      });
      if (plein || p.net_paye != null) p.montants = vals;
    }
    return p;
  }

  // Lit tout le PDF ; progression(n, total) est appelée au fil des pages.
  async function lire(fichier, progression) {
    var pdfjs = window.pdfjsLib;
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    var doc = await pdfjs.getDocument({ data: await fichier.arrayBuffer() }).promise;
    var res = [], cour = null, rangs = {};
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i), tc = await page.getTextContent();
      var p = lirePage(tc.items);
      page.cleanup();
      if (progression && (i % 20 === 0 || i === doc.numPages)) progression(i, doc.numPages);
      if (!p) continue;
      var cle = p.annee + '-' + p.mois + '-' + p.matricule;
      if (!cour || cour.cle !== cle) cour = { cle: cle, info: {} };
      ['emploi', 'statut', 'entree', 'sortie', 'prenom', 'nom'].forEach(function (k) { if (p[k] && !cour.info[k]) cour.info[k] = p[k]; });
      if (!p.montants) continue; // page de suite : le récapitulatif est sur la dernière page du bulletin
      var r = { annee: p.annee, mois: p.mois, matricule: p.matricule, nom: cour.info.nom, prenom: cour.info.prenom || null, emploi: cour.info.emploi || null, statut: cour.info.statut || null,
        entree: cour.info.entree || null, sortie: cour.info.sortie || null, net_paye: p.net_paye };
      CHAMPS.forEach(function (k) { if (k !== 'plafond') r[k] = p.montants[k] || 0; });
      r.rang = rangs[cle] = rangs[cle] == null ? 0 : rangs[cle] + 1;
      res.push(r);
      cour = null;
    }
    return res;
  }

  window.PAIE_LECTURE = { lire: lire, lirePage: lirePage };
})();
