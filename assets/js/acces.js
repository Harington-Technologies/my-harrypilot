// Cockpit PDG › Accès et rôles : comptes du portail, rôle, agence et activation (réservé à l'admin).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { moi: null, profils: [], roles: [], agences: [], droits: {}, filtre: '', role: '' };
  var AVEC_AGENCE = ['responsable_agence', 'commercial'];

  async function charger() {
    var r = await Promise.all([
      db.from('profils').select('*').order('nom'),
      db.from('roles').select('*').order('ordre'),
      db.from('agences').select('code, nom').order('ordre'),
      db.from('acces_rubriques').select('role, rubrique'),
      db.from('agence_membres').select('nom, agence').order('nom'),
      db.from('inscriptions_autorisees').select('*').order('ajoute_le')
    ]);
    etat.externes = r[5].data || [];
    etat.membres = r[4].data || [];
    etat.droits = {}; (r[3].data || []).forEach(function (x) { etat.droits[x.role + '|' + x.rubrique] = true; });
    if (r[0].error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r[0].error)) + '</div>'; return; }
    etat.profils = r[0].data || []; etat.roles = r[1].data || []; etat.agences = r[2].data || [];
    afficher();
  }

  function libelle(code) { var x = etat.roles.find(function (y) { return y.code === code; }); return x ? x.libelle : code; }
  function nom(p) { return [p.prenom, p.nom].filter(Boolean).join(' ') || p.email; }
  function jetons(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(function (t) { return t.length >= 3; }); }
  // Membre d'agence qui correspond au nom de la personne (même logique que la base).
  function membreDe(p) { var j = jetons(nom(p)); return etat.membres.find(function (m) { var t = jetons(m.nom); return t.length && t.every(function (x) { return j.indexOf(x) >= 0; }); }); }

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
      '<div class="tableau"><table><thead><tr><th>Personne</th><th>E-mail</th><th>Rôle</th><th>Agence</th><th>Commercial</th><th>Actif</th><th>Créé le</th><th></th></tr></thead><tbody>' +
      l.map(function (p) {
        var moi = p.id === etat.moi;
        return '<tr data-id="' + p.id + '"><td>' + esc(nom(p)) + (moi ? ' <span class="etiquette">vous</span>' : '') + '</td><td>' + esc(p.email) + '</td>' +
          '<td><select name="role"' + (moi ? ' disabled title="Vous ne pouvez pas changer votre propre rôle"' : '') + ' aria-label="Rôle de ' + esc(nom(p)) + '">' + etat.roles.map(function (x) { return '<option value="' + x.code + '"' + (x.code === p.role ? ' selected' : '') + '>' + esc(x.libelle) + '</option>'; }).join('') + '</select></td>' +
          '<td>' + (AVEC_AGENCE.indexOf(p.role) >= 0 ? '<select name="agence" aria-label="Agence de ' + esc(nom(p)) + '"><option value="">—</option>' + etat.agences.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === p.agence ? ' selected' : '') + '>' + esc(a.nom) + '</option>'; }).join('') + '</select>' : '<span class="muted">—</span>') + '</td>' +
          '<td>' + (AVEC_AGENCE.indexOf(p.role) >= 0 ? '<select name="commercial" aria-label="Portefeuille de ' + esc(nom(p)) + '"><option value="">—</option>' + etat.membres.map(function (m) { return '<option value="' + esc(m.nom) + '"' + (m.nom === p.commercial ? ' selected' : '') + '>' + esc(m.nom) + '</option>'; }).join('') + '</select>' + (p.role === 'commercial' && !p.commercial ? ' <span class="etiquette alerte">à choisir</span>' : '') : '<span class="muted">—</span>') + '</td>' +
          '<td><input type="checkbox" name="actif"' + (p.actif ? ' checked' : '') + (moi ? ' disabled' : '') + ' aria-label="Compte actif" style="width: 18px; height: 18px; min-height: 0"></td>' +
          '<td>' + (p.cree_le ? esc(new Date(p.cree_le).toLocaleDateString('fr-FR')) : '—') + '</td>' +
          '<td>' + (!moi && p.actif && p.role !== 'en_attente' && p.role !== 'admin' ? '<button type="button" class="lien" data-simuler="' + p.id + '">Voir comme</button>' : '') + '</td></tr>';
      }).join('') + (l.length ? '' : '<tr><td colspan="8" class="muted">Aucun compte.</td></tr>') + '</tbody></table></div></div>';

    html += '<div class="carte"><h2>Ajouter une personne</h2><p class="small" style="margin: 0">Chaque personne crée elle-même son compte depuis la page de connexion du portail, avec son adresse Harington (@harington.fr, @harington.eu ou @harington-it.fr). Le compte apparaît ici « en attente de validation », sans aucun accès, jusqu\'à ce que vous lui attribuiez un rôle.</p>' +
      '<p class="small" style="margin: 8px 0 0">Lien à envoyer : <a href="' + esc(location.origin) + '/connexion.html">' + esc(location.origin) + '/connexion.html</a></p>' +
      '<h3 style="margin-top: 16px">Adresses hors Harington autorisées à s\'inscrire</h3>' +
      '<p class="small" style="margin: 4px 0 8px">Pour une personne sans adresse du groupe. Une fois inscrite, elle reste « en attente » jusqu\'à ce que vous lui donniez un rôle.</p>' +
      (etat.externes.length ? '<ul class="membres">' + etat.externes.map(function (x) {
        var inscrit = etat.profils.some(function (p) { return p.email === x.email; });
        return '<li>' + esc(x.email) + (x.note ? ' <span class="muted">— ' + esc(x.note) + '</span>' : '') + (inscrit ? ' <span class="badge">inscrit</span>' : ' <span class="muted small">pas encore inscrit</span>') +
          ' <button type="button" class="lien" data-retirer-externe="' + esc(x.email) + '">retirer</button></li>';
      }).join('') + '</ul>' : '') +
      '<form class="en-ligne" id="form-externe"><label>Adresse e-mail<input type="email" id="ext-email" required></label><label>Note<input id="ext-note" placeholder="Ex. : Hamdi, partenaire"></label>' +
      '<button type="submit" class="bouton secondaire">Autoriser</button><span class="status" id="st-externe" role="status"></span></form></div>';

    html += simulateur();
    html += matrice();
    html += '<div class="carte"><h2>Rôles</h2><div class="tableau"><table><thead><tr><th>Rôle</th><th>Espace</th><th>Accès</th><th>Comptes</th></tr></thead><tbody>' +
      etat.roles.map(function (x) { return '<tr><td>' + esc(x.libelle) + '</td><td>' + esc(x.espace || '—') + '</td><td style="white-space: normal">' + esc(x.description || '') + '</td><td>' + (parRole[x.code] || 0) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="source">Ce que chaque rôle voit se règle dans « Rubriques visibles par rôle » ci-dessus.</p></div>';
    $('contenu').innerHTML = html;
    brancher();
  }

  // Simulation d'un profil type : rôle, agence et portefeuille, sans compte existant.
  function simulateur() {
    var roles = etat.roles.filter(function (x) { return x.code !== 'admin' && x.code !== 'en_attente'; });
    return '<div class="carte"><h2>Simuler un profil</h2><p class="small" style="margin: 0 0 12px">Voyez le portail exactement comme une personne de ce profil : menu, rubriques et chiffres filtrés par la base. Lecture seule ; un bandeau en haut de chaque page permet d\'arrêter. Pour un compte existant, utilisez « Voir comme » dans le tableau ci-dessus.</p>' +
      '<form id="form-sim" class="en-ligne">' +
      '<label>Rôle<select id="sim-role">' + roles.map(function (x) { return '<option value="' + x.code + '"' + (x.code === 'commercial' ? ' selected' : '') + '>' + esc(x.libelle) + '</option>'; }).join('') + '</select></label>' +
      '<label>Agence<select id="sim-agence"><option value="">—</option>' + etat.agences.map(function (a) { return '<option value="' + esc(a.code) + '">' + esc(a.nom) + '</option>'; }).join('') + '</select></label>' +
      '<label>Commercial<select id="sim-com"><option value="">—</option>' + etat.membres.map(function (m) { return '<option value="' + esc(m.nom) + '">' + esc(m.nom) + ' (' + esc(m.agence) + ')</option>'; }).join('') + '</select></label>' +
      '<button type="submit" class="bouton">Voir le portail comme ce profil</button></form><p class="status" role="status" id="st-sim"></p></div>';
  }
  async function simuler(sim) {
    var r = await db.from('simulations').upsert(Object.assign({ admin_id: etat.moi, depuis: new Date().toISOString() }, sim), { onConflict: 'admin_id' });
    if (r.error) { P.setStatus($('st-sim') || $('st'), P.errText(r.error), 'error'); return; }
    location.href = P.racine + (sim.role === 'directeur' || sim.role === 'responsable_agence' || sim.role === 'commercial' ? 'commerce/bilan.html' : 'commerce/index.html');
  }

  // Matrice rubriques × rôles : coche = la rubrique apparaît dans le menu du rôle et ses pages lui sont ouvertes en lecture.
  function matrice() {
    var roles = etat.roles.filter(function (x) { return x.code !== 'admin' && x.code !== 'en_attente'; });
    var lignes = [];
    P.MENU.forEach(function (sec) {
      sec.groupes.forEach(function (g) {
        if (g.sous) { lignes.push({ titre: g.nom }); g.sous.forEach(function (x) { if (!lignes.some(function (y) { return y.code === x.code; })) lignes.push(x); }); }
        else lignes.push(g);
      });
    });
    return '<div class="carte"><h2>Rubriques visibles par rôle</h2><p class="small muted" style="margin: 0">Cochez les rubriques que chaque rôle voit dans son menu. La direction générale (admin) voit tout. Les rubriques « admin » ne peuvent pas être ouvertes à d\'autres rôles ; les rubriques « bientôt » ou « à venir » apparaîtront grisées jusqu\'à leur ouverture.</p>' +
      '<div class="tableau"><table class="matrice"><thead><tr><th>Rubrique</th>' + roles.map(function (x) { return '<th title="' + esc(x.libelle) + '">' + esc(x.libelle) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      lignes.map(function (l) {
        if (l.titre) return '<tr class="groupe"><td colspan="' + (roles.length + 1) + '">' + esc(l.titre) + '</td></tr>';
        return '<tr><td>' + esc(l.nom) + (l.adminSeul ? ' <span class="etiquette">admin</span>' : l.bientot ? ' <span class="etiquette">bientôt</span>' : l.avenir ? ' <span class="etiquette">à venir</span>' : '') + '</td>' +
          roles.map(function (x) {
            return '<td>' + (l.adminSeul ? '<span class="muted">—</span>' : '<input type="checkbox" data-role="' + x.code + '" data-rubrique="' + l.code + '"' + (etat.droits[x.code + '|' + l.code] ? ' checked' : '') + ' aria-label="' + esc(l.nom) + ' pour ' + esc(x.libelle) + '">') + '</td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table></div><p class="status" role="status" id="st-matrice"></p>' +
      '<p class="source">Une rubrique cochée ouvre ses pages au rôle. Les chiffres sont filtrés par la base : l\'admin et le directeur commercial voient toute l\'entreprise, un responsable d\'agence les affaires de son agence (colonne Agence), un commercial son propre portefeuille (colonne Commercial). Les modifications (objectifs, agences, RFA, imports) restent réservées à l\'admin ; le BP 2027 se saisit par chacun sur son périmètre.</p></div>';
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
    var fe = $('form-externe');
    if (fe) fe.addEventListener('submit', async function (e) {
      e.preventDefault();
      var r = await db.from('inscriptions_autorisees').insert({ email: $('ext-email').value.trim().toLowerCase(), note: $('ext-note').value.trim() || null });
      if (r.error) { P.setStatus($('st-externe'), P.errText(r.error), 'error'); return; }
      charger();
    });
    document.querySelectorAll('[data-retirer-externe]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var r = await db.from('inscriptions_autorisees').delete().eq('email', b.dataset.retirerExterne);
        if (r.error) { P.setStatus($('st-externe'), P.errText(r.error), 'error'); return; }
        charger();
      });
    });
    document.querySelectorAll('[data-simuler]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = etat.profils.find(function (x) { return x.id === b.dataset.simuler; });
        if (p) simuler({ role: p.role, agence: p.agence || null, commercial: p.commercial || null, libelle: nom(p) });
      });
    });
    var fs = $('form-sim');
    if (fs) {
      $('sim-com').addEventListener('change', function () { var m = etat.membres.find(function (x) { return x.nom === $('sim-com').value; }); if (m && !$('sim-agence').value) $('sim-agence').value = m.agence; });
      fs.addEventListener('submit', function (e) {
        e.preventDefault();
        var role = $('sim-role').value, ag = $('sim-agence').value || null, com = $('sim-com').value || null;
        if (role === 'commercial' && !com) { P.setStatus($('st-sim'), 'Choisissez le commercial dont vous voulez voir le portefeuille.', 'error'); return; }
        if (role === 'responsable_agence' && !ag) { P.setStatus($('st-sim'), 'Choisissez l\'agence du responsable.', 'error'); return; }
        var lib = com || (ag ? libelle(role) + ' ' + ag : libelle(role));
        simuler({ role: role, agence: role === 'responsable_agence' ? ag : null, commercial: com, libelle: lib });
      });
    }
    document.querySelectorAll('tr[data-id]').forEach(function (tr) {
      var id = tr.dataset.id;
      var r = tr.querySelector('[name=role]'), a = tr.querySelector('[name=agence]'), c = tr.querySelector('[name=actif]');
      r.addEventListener('change', function () {
        var ch = { role: r.value }, p = etat.profils.find(function (x) { return x.id === id; });
        if (AVEC_AGENCE.indexOf(r.value) < 0) { ch.agence = null; ch.commercial = null; }
        else {
          // Préremplit le portefeuille et l'agence d'après le nom de la personne.
          var m = membreDe(p);
          if (m && !p.commercial) ch.commercial = m.nom;
          if (m && !p.agence) ch.agence = m.agence;
        }
        maj(id, ch);
      });
      if (a) a.addEventListener('change', function () { maj(id, { agence: a.value || null }); });
      var cm = tr.querySelector('[name=commercial]');
      if (cm) cm.addEventListener('change', function () { var m = etat.membres.find(function (x) { return x.nom === cm.value; }), p = etat.profils.find(function (x) { return x.id === id; }), ch = { commercial: cm.value || null }; if (m && !p.agence) ch.agence = m.agence; maj(id, ch); });
      c.addEventListener('change', function () { maj(id, { actif: c.checked }); });
    });
    document.querySelectorAll('input[data-rubrique]').forEach(function (c) {
      c.addEventListener('change', async function () {
        var k = { role: c.dataset.role, rubrique: c.dataset.rubrique };
        var r = c.checked ? await db.from('acces_rubriques').insert(k) : await db.from('acces_rubriques').delete().eq('role', k.role).eq('rubrique', k.rubrique);
        if (r.error) { c.checked = !c.checked; P.setStatus($('st-matrice'), P.errText(r.error), 'error'); return; }
        etat.droits[k.role + '|' + k.rubrique] = c.checked;
        P.setStatus($('st-matrice'), (c.checked ? 'Ouvert : ' : 'Retiré : ') + c.getAttribute('aria-label') + '.', 'ok');
      });
    });
    $('f-role').addEventListener('change', function () { etat.role = this.value; afficher(); });
    var t = $('f-texte');
    t.addEventListener('input', function () { etat.filtre = t.value; var p = t.selectionStart; afficher(); var n = $('f-texte'); n.focus(); n.setSelectionRange(p, p); });
  }

  async function demarrer() {
    var a = await P.acces('pilotage/acces.html');
    if (a.profil.simulation) { $('contenu').innerHTML = '<div class="carte"><p class="vide">Simulation en cours : arrêtez-la avec le bouton du bandeau pour revenir à la gestion des accès.</p></div>'; return; }
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/bilan.html'); return; }
    etat.moi = a.profil.id;
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
