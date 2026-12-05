// Cockpit PDG › Accès et rôles : comptes du portail, rôle, agence et activation (réservé à l'admin).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { moi: null, profils: [], roles: [], agences: [], filtre: '', role: '' };
  var AVEC_AGENCE = ['responsable_agence', 'commercial'];

  async function charger() {
    var r = await Promise.all([
      db.from('profils').select('*').order('nom'),
      db.from('roles').select('*').order('ordre'),
      db.from('agences').select('code, nom').order('ordre')
    ]);
    if (r[0].error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r[0].error)) + '</div>'; return; }
    etat.profils = r[0].data || []; etat.roles = r[1].data || []; etat.agences = r[2].data || [];
    afficher();
  }

  function libelle(code) { var x = etat.roles.find(function (y) { return y.code === code; }); return x ? x.libelle : code; }
  function nom(p) { return [p.prenom, p.nom].filter(Boolean).join(' ') || p.email; }

  function afficher() {
    var f = etat.filtre.toLowerCase();
    var l = etat.profils.filter(function (p) {
      return (!etat.role || p.role === etat.role) && (!f || (nom(p) + ' ' + p.email).toLowerCase().indexOf(f) >= 0);
    }).sort(function (a, b) { return (a.role === 'en_attente' ? 0 : 1) - (b.role === 'en_attente' ? 0 : 1) || nom(a).localeCompare(nom(b)); });
    var attente = etat.profils.filter(function (p) { return p.role === 'en_attente' && p.actif; }).length;
    var parRole = {}; etat.profils.forEach(function (p) { parRole[p.role] = (parRole[p.role] || 0) + 1; });

    var html = (attente ? '<div class="bandeau">' + attente + ' compte(s) en attente de validation : attribuez-leur un rôle.</div>' : '') +
      '<div class="carte"><div class="ligne-titre"><h2>Comptes <span class="muted small">' + etat.profils.length + '</span></h2><div class="actions">' +
      '<label class="en-ligne">Rôle<select id="f-role"><option value="">Tous</option>' + etat.roles.map(function (x) { return '<option value="' + x.code + '"' + (x.code === etat.role ? ' selected' : '') + '>' + esc(x.libelle) + ' (' + (parRole[x.code] || 0) + ')</option>'; }).join('') + '</select></label>' +
      '<label class="en-ligne">Rechercher<input type="search" id="f-texte" value="' + esc(etat.filtre) + '" placeholder="Nom ou e-mail"></label></div></div>' +
      '<p class="status" role="status" id="st"></p>' +
      '<div class="tableau"><table><thead><tr><th>Personne</th><th>E-mail</th><th>Rôle</th><th>Agence</th><th>Actif</th><th>Créé le</th></tr></thead><tbody>' +
      l.map(function (p) {
        var moi = p.id === etat.moi;
        return '<tr data-id="' + p.id + '"><td>' + esc(nom(p)) + (moi ? ' <span class="etiquette">vous</span>' : '') + '</td><td>' + esc(p.email) + '</td>' +
          '<td><select name="role"' + (moi ? ' disabled title="Vous ne pouvez pas changer votre propre rôle"' : '') + ' aria-label="Rôle de ' + esc(nom(p)) + '">' + etat.roles.map(function (x) { return '<option value="' + x.code + '"' + (x.code === p.role ? ' selected' : '') + '>' + esc(x.libelle) + '</option>'; }).join('') + '</select></td>' +
          '<td>' + (AVEC_AGENCE.indexOf(p.role) >= 0 ? '<select name="agence" aria-label="Agence de ' + esc(nom(p)) + '"><option value="">—</option>' + etat.agences.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === p.agence ? ' selected' : '') + '>' + esc(a.nom) + '</option>'; }).join('') + '</select>' : '<span class="muted">—</span>') + '</td>' +
          '<td><input type="checkbox" name="actif"' + (p.actif ? ' checked' : '') + (moi ? ' disabled' : '') + ' aria-label="Compte actif" style="width: 18px; height: 18px; min-height: 0"></td>' +
          '<td>' + (p.cree_le ? esc(new Date(p.cree_le).toLocaleDateString('fr-FR')) : '—') + '</td></tr>';
      }).join('') + (l.length ? '' : '<tr><td colspan="6" class="muted">Aucun compte.</td></tr>') + '</tbody></table></div></div>';

    html += '<div class="carte"><h2>Ajouter une personne</h2><p class="small" style="margin: 0">Chaque personne crée elle-même son compte depuis la page de connexion du portail, avec son adresse Harington (@harington.fr, @harington.eu ou @harington-it.fr). Le compte apparaît ici « en attente de validation », sans aucun accès, jusqu\'à ce que vous lui attribuiez un rôle.</p>' +
      '<p class="small" style="margin: 8px 0 0">Lien à envoyer : <a href="' + esc(location.origin) + '/connexion.html">' + esc(location.origin) + '/connexion.html</a></p></div>';

    html += '<div class="carte"><h2>Rôles</h2><div class="tableau"><table><thead><tr><th>Rôle</th><th>Espace</th><th>Accès</th><th>Comptes</th></tr></thead><tbody>' +
      etat.roles.map(function (x) { return '<tr><td>' + esc(x.libelle) + '</td><td>' + esc(x.espace || '—') + '</td><td style="white-space: normal">' + esc(x.description || '') + '</td><td>' + (parRole[x.code] || 0) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="source">Aujourd\'hui, seules les pages de la direction (cockpit, imports, commerce) sont ouvertes, et elles sont réservées au rôle admin. Les espaces des autres rôles s\'ouvriront au fur et à mesure ; les rôles attribués dès maintenant serviront à les ouvrir aux bonnes personnes.</p></div>';
    $('contenu').innerHTML = html;
    brancher();
  }

  async function maj(id, champs) {
    var r = await db.from('profils').update(champs).eq('id', id);
    if (r.error) { P.setStatus($('st'), P.errText(r.error), 'error'); await charger(); return; }
    var p = etat.profils.find(function (x) { return x.id === id; }), avant = p.role;
    Object.keys(champs).forEach(function (k) { p[k] = champs[k]; });
    afficher();
    var valide = champs.role && avant === 'en_attente' && champs.role !== 'en_attente';
    $('st').innerHTML = '<span class="ok">Enregistré : ' + esc(nom(p)) + ' — ' + esc(libelle(p.role)) + (p.agence ? ' · ' + esc(p.agence) : '') + (p.actif ? '' : ' · désactivé') + '.</span>' +
      (valide ? ' <a class="bouton" href="' + mailValidation(p) + '">Prévenir ' + esc(p.prenom || nom(p)) + ' par mail</a>' : '');
    if (valide) location.href = mailValidation(p);
  }

  // Mail de validation : ouvert dans la messagerie de l'admin, prêt à envoyer depuis sa propre adresse.
  function mailValidation(p) {
    var lien = location.origin + '/connexion.html';
    var corps = 'Bonjour ' + (p.prenom || '') + ',\n\n' +
      'Votre compte sur le portail du siège Harington est validé. Votre rôle : ' + libelle(p.role) + (p.agence ? ' (' + (etat.agences.find(function (a) { return a.code === p.agence; }) || {}).nom + ')' : '') + '.\n\n' +
      'Vous pouvez vous connecter dès maintenant avec votre adresse e-mail et votre mot de passe :\n' + lien + '\n\n' +
      'Bonne journée,\n';
    return 'mailto:' + encodeURIComponent(p.email) + '?subject=' + encodeURIComponent('Votre accès au portail du siège Harington est validé') + '&body=' + encodeURIComponent(corps);
  }

  function brancher() {
    document.querySelectorAll('tr[data-id]').forEach(function (tr) {
      var id = tr.dataset.id;
      var r = tr.querySelector('[name=role]'), a = tr.querySelector('[name=agence]'), c = tr.querySelector('[name=actif]');
      r.addEventListener('change', function () { var ch = { role: r.value }; if (AVEC_AGENCE.indexOf(r.value) < 0) ch.agence = null; maj(id, ch); });
      if (a) a.addEventListener('change', function () { maj(id, { agence: a.value || null }); });
      c.addEventListener('change', function () { maj(id, { actif: c.checked }); });
    });
    $('f-role').addEventListener('change', function () { etat.role = this.value; afficher(); });
    var t = $('f-texte');
    t.addEventListener('input', function () { etat.filtre = t.value; var p = t.selectionStart; afficher(); var n = $('f-texte'); n.focus(); n.setSelectionRange(p, p); });
  }

  async function demarrer() {
    var a = await P.acces('pilotage/acces.html');
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    etat.moi = a.profil.id;
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
