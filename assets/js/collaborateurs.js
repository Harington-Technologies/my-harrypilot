// Pilotage — classement des salariés en productifs / non productifs (réservé à l'admin).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur, n0 = P.n0;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { lignes: [], statuts: {} };
  var nb = function (v) { return Number(v) || 0; };

  async function charger() {
    var r = await Promise.all([
      db.from('activite_collaborateurs').select('*').eq('sous_traitant', false).limit(2000),
      db.from('collaborateurs_statut').select('*')
    ]);
    if (r[0].error || r[1].error) { P.setStatus($('st'), P.errText(r[0].error || r[1].error), 'error'); return; }
    etat.statuts = {}; (r[1].data || []).forEach(function (s) { etat.statuts[s.collaborateur.toLowerCase()] = s; });
    var vus = {};
    etat.lignes = (r[0].data || []).map(function (x) { vus[x.collaborateur.toLowerCase()] = 1; return x; });
    // Classés mais absents de l'import (ou import pas encore fait)
    (r[1].data || []).forEach(function (s) { if (!vus[s.collaborateur.toLowerCase()]) etat.lignes.push({ collaborateur: s.collaborateur }); });
    etat.lignes.sort(function (a, b) { return a.collaborateur.localeCompare(b.collaborateur); });
    var l0 = (r[0].data || [])[0];
    $('periode').textContent = l0 ? 'du ' + P.parse(l0.periode_debut).toLocaleDateString('fr-FR') + ' au ' + P.parse(l0.periode_fin).toLocaleDateString('fr-FR') : '(importez la rentabilité des collaborateurs pour voir les jours et les coûts)';
    afficher();
  }

  function afficher() {
    var f = $('filtre').value, q = $('cherche').value.trim().toLowerCase();
    var l = etat.lignes.filter(function (x) {
      var s = etat.statuts[x.collaborateur.toLowerCase()];
      if (q && x.collaborateur.toLowerCase().indexOf(q) < 0) return false;
      if (f === 'np') return s && s.statut === 'non_productif';
      if (f === 'aval') return s && s.source === 'auto';
      if (f === 'sansclient') return x.jours_client != null && nb(x.jours_client) === 0;
      return true;
    });
    $('lignes').innerHTML = l.length ? l.map(function (x) {
      var s = etat.statuts[x.collaborateur.toLowerCase()] || {}, np = s.statut === 'non_productif';
      return '<tr data-nom="' + esc(x.collaborateur) + '"><td class="nom-com">' + esc(x.collaborateur) + (s.source === 'auto' ? '<span class="note">proposé, à valider</span>' : '') + '</td><td>' + esc(x.entite || '') + '</td>' +
        '<td>' + (x.jours_client != null ? n0(x.jours_client) : '—') + '</td><td>' + (x.jours_interne != null ? n0(x.jours_interne) : '—') + '</td><td>' + (x.jours_hors_activite != null ? n0(x.jours_hors_activite) : '—') + '</td>' +
        '<td>' + (x.ca != null ? eur(x.ca) : '—') + '</td><td>' + (x.cout != null ? eur(x.cout) : '—') + '</td>' +
        '<td><select name="statut" aria-label="Statut de ' + esc(x.collaborateur) + '"><option value="productif"' + (np ? '' : ' selected') + '>Productif</option><option value="non_productif"' + (np ? ' selected' : '') + '>Non productif</option></select></td>' +
        '<td><input name="fonction" maxlength="60" value="' + esc(s.fonction || '') + '" placeholder="RH, ADV, Commerce…" aria-label="Fonction de ' + esc(x.collaborateur) + '"></td></tr>';
    }).join('') : '<tr><td colspan="9" class="muted">Aucun collaborateur.</td></tr>';
  }

  async function enregistrer(e) {
    e.preventDefault();
    var maj = [];
    document.querySelectorAll('#lignes tr[data-nom]').forEach(function (tr) {
      var nom = tr.dataset.nom, s = etat.statuts[nom.toLowerCase()], statut = tr.querySelector('[name=statut]').value, fonction = tr.querySelector('[name=fonction]').value.trim() || null;
      // Enregistre tout changement, et valide une proposition affichée (elle devient « manuel »).
      if (!s && statut === 'productif' && !fonction) return;
      if (s && s.statut === statut && (s.fonction || null) === fonction && s.source === 'manuel') return;
      maj.push({ collaborateur: s ? s.collaborateur : nom, statut: statut, fonction: fonction, source: 'manuel', maj_le: new Date().toISOString() });
    });
    if (!maj.length) { P.setStatus($('st'), 'Rien à enregistrer.', ''); return; }
    var r = await db.from('collaborateurs_statut').upsert(maj, { onConflict: 'collaborateur' });
    P.setStatus($('st'), r.error ? P.errText(r.error) : maj.length + ' collaborateur(s) enregistré(s).', r.error ? 'error' : 'ok');
    if (!r.error) charger();
  }

  async function demarrer() {
    var a = await P.acces('pilotage/collaborateurs.html');
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    $('filtre').addEventListener('change', afficher);
    $('cherche').addEventListener('input', afficher);
    $('form').addEventListener('submit', enregistrer);
    charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
