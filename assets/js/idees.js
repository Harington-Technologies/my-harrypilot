// Boîte à idées : chaque personne du portail propose une idée pour l'outil, vote pour celles des autres ;
// la direction les qualifie (statut) et y répond.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc;
  var $ = function (id) { return document.getElementById(id); };
  var RUBRIQUES = ['Général', 'Commerce', 'BP et objectifs', 'Cockpit', 'Finance', 'RH', 'ADV', 'Achats', 'DT', 'Marketing'];
  var STATUTS = [
    { code: 'nouvelle', nom: 'Nouvelle' }, { code: 'a_etudier', nom: 'À l\'étude' }, { code: 'retenue', nom: 'Retenue' },
    { code: 'en_cours', nom: 'En cours' }, { code: 'livree', nom: 'Livrée' }, { code: 'ecartee', nom: 'Écartée' }
  ];
  var nomStatut = function (c) { var s = STATUTS.filter(function (x) { return x.code === c; })[0]; return s ? s.nom : c; };
  var etat = { moi: null, admin: false, lecture: false, idees: [], votes: {}, mesVotes: {}, filtre: { statut: '', rubrique: '', mes: false }, tri: 'recentes', edition: null };

  async function charger() {
    var r = await db.from('idees').select('*').order('cree_le', { ascending: false });
    if (r.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r.error)) + '</div>'; return; }
    var v = await db.from('idees_votes').select('idee_id, user_id');
    etat.idees = r.data || [];
    etat.votes = {}; etat.mesVotes = {};
    (v.data || []).forEach(function (x) { etat.votes[x.idee_id] = (etat.votes[x.idee_id] || 0) + 1; if (x.user_id === etat.moi) etat.mesVotes[x.idee_id] = true; });
    afficher();
  }

  function date(d) { return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function opts(liste, val, vide) {
    return (vide ? '<option value="">' + vide + '</option>' : '') + liste.map(function (x) {
      var c = typeof x === 'string' ? x : x.code, n = typeof x === 'string' ? x : x.nom;
      return '<option value="' + esc(c) + '"' + (c === val ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('');
  }

  function formulaire() {
    return '<div class="carte"><h2>Proposer une idée</h2><form id="form-idee" class="form-idee">' +
      '<label>Titre<input name="titre" required minlength="3" maxlength="150" placeholder="Ex. : exporter le BP en Excel"></label>' +
      '<label>Rubrique concernée<select name="rubrique">' + opts(RUBRIQUES, 'Général') + '</select></label>' +
      '<label class="large">Description<textarea name="description" maxlength="4000" rows="3" placeholder="Le besoin, à qui ça sert, comment vous l\'imaginez…"></textarea></label>' +
      '<div><button type="submit" class="bouton">Envoyer l\'idée</button> <span class="status" id="statut-envoi" role="status"></span></div></form></div>';
  }

  function carteIdee(i) {
    var moiAuteur = i.auteur_id === etat.moi, modifiable = moiAuteur && i.statut === 'nouvelle';
    var nb = etat.votes[i.id] || 0, vote = !!etat.mesVotes[i.id];
    if (etat.edition === i.id) {
      return '<li class="idee"><form class="form-idee" data-maj="' + i.id + '">' +
        '<label>Titre<input name="titre" required minlength="3" maxlength="150" value="' + esc(i.titre) + '"></label>' +
        '<label>Rubrique<select name="rubrique">' + opts(RUBRIQUES, i.rubrique) + '</select></label>' +
        '<label class="large">Description<textarea name="description" maxlength="4000" rows="3">' + esc(i.description || '') + '</textarea></label>' +
        '<div><button type="submit" class="bouton">Enregistrer</button> <button type="button" class="bouton secondaire" data-annuler>Annuler</button></div></form></li>';
    }
    var html = '<li class="idee">' +
      '<button type="button" class="vote' + (vote ? ' actif' : '') + '" data-vote="' + i.id + '" aria-pressed="' + vote + '" aria-label="' + (vote ? 'Retirer mon vote' : 'Voter pour cette idée') + ' (' + nb + ' vote' + (nb > 1 ? 's' : '') + ')"' + (moiAuteur ? ' disabled title="Vous ne pouvez pas voter pour votre propre idée"' : etat.lecture ? ' disabled title="Lecture seule"' : '') + '>' +
      '<span aria-hidden="true">▲</span><strong>' + nb + '</strong></button>' +
      '<div class="corps"><div class="tete"><h3>' + esc(i.titre) + '</h3><span class="badge statut-' + i.statut + '">' + esc(nomStatut(i.statut)) + '</span></div>' +
      '<p class="muted small">' + esc(i.rubrique) + ' · ' + esc(i.auteur_nom || '') + ' · ' + date(i.cree_le) + '</p>' +
      (i.description ? '<p class="texte">' + esc(i.description) + '</p>' : '') +
      (i.reponse ? '<p class="reponse"><strong>Réponse de la direction :</strong> ' + esc(i.reponse) + '</p>' : '');
    if (etat.admin) {
      html += '<form class="qualif" data-qualif="' + i.id + '"><label>Statut<select name="statut">' + opts(STATUTS, i.statut) + '</select></label>' +
        '<label class="large">Réponse<input name="reponse" maxlength="2000" value="' + esc(i.reponse || '') + '" placeholder="Réponse visible par tous"></label>' +
        '<button type="submit" class="bouton secondaire">Enregistrer</button></form>';
    }
    if (modifiable || etat.admin) {
      html += '<p class="small">' + (modifiable ? '<button type="button" class="lien" data-editer="' + i.id + '">Modifier</button> · ' : '') +
        '<button type="button" class="lien" data-suppr="' + i.id + '">Supprimer</button></p>';
    }
    return html + '</div></li>';
  }

  function afficher() {
    var f = etat.filtre;
    var liste = etat.idees.filter(function (i) {
      return (!f.statut || i.statut === f.statut) && (!f.rubrique || i.rubrique === f.rubrique) && (!f.mes || i.auteur_id === etat.moi);
    });
    if (etat.tri === 'votes') liste = liste.slice().sort(function (a, b) { return (etat.votes[b.id] || 0) - (etat.votes[a.id] || 0) || (a.cree_le < b.cree_le ? 1 : -1); });
    var compte = function (c) { return etat.idees.filter(function (i) { return i.statut === c; }).length; };
    var html = '<div class="grille">' +
      '<div class="tuile"><span class="nom">Idées proposées</span><span class="valeur">' + etat.idees.length + '</span><span class="cible">dont ' + etat.idees.filter(function (i) { return i.auteur_id === etat.moi; }).length + ' de vous</span></div>' +
      '<div class="tuile"><span class="nom">À l\'étude ou retenues</span><span class="valeur">' + (compte('a_etudier') + compte('retenue') + compte('en_cours')) + '</span><span class="cible">dont ' + compte('en_cours') + ' en cours</span></div>' +
      '<div class="tuile"><span class="nom">Livrées</span><span class="valeur">' + compte('livree') + '</span><span class="cible">dans le portail</span></div></div>';
    html += etat.lecture ? '<div class="bandeau">Accès en lecture seule : vous pouvez consulter les idées, sans en proposer ni voter.</div>' : formulaire();
    html += '<div class="carte"><div class="ligne-titre"><h2>Les idées</h2>' +
      '<label class="en-ligne">Statut<select id="f-statut">' + opts(STATUTS, f.statut, 'Tous') + '</select></label>' +
      '<label class="en-ligne">Rubrique<select id="f-rubrique">' + opts(RUBRIQUES, f.rubrique, 'Toutes') + '</select></label>' +
      '<label class="en-ligne">Trier<select id="f-tri">' + opts([{ code: 'recentes', nom: 'Plus récentes' }, { code: 'votes', nom: 'Plus votées' }], etat.tri) + '</select></label>' +
      '<label class="en-ligne case"><input type="checkbox" id="f-mes"' + (f.mes ? ' checked' : '') + '> Mes idées</label></div>' +
      (liste.length ? '<ul class="idees">' + liste.map(carteIdee).join('') + '</ul>' : '<p class="muted">' + (etat.idees.length ? 'Aucune idée pour ces filtres.' : 'Aucune idée pour l\'instant : soyez le premier à en proposer une.') + '</p>') + '</div>';
    $('contenu').innerHTML = html;
  }

  function lire(form) { var d = new FormData(form); return { titre: String(d.get('titre') || '').trim(), rubrique: d.get('rubrique'), description: String(d.get('description') || '').trim() || null }; }

  document.addEventListener('submit', async function (e) {
    var form = e.target;
    if (form.id === 'form-idee') {
      e.preventDefault();
      var b = form.querySelector('button'); b.disabled = true;
      var r = await db.from('idees').insert(lire(form));
      b.disabled = false;
      if (r.error) { P.setStatus($('statut-envoi'), P.errText(r.error), 'erreur'); return; }
      await charger();
      P.setStatus($('statut-envoi'), 'Merci, votre idée est enregistrée.', 'ok');
    } else if (form.dataset.maj) {
      e.preventDefault();
      var m = await db.from('idees').update(lire(form)).eq('id', form.dataset.maj);
      if (m.error) { alerte(m.error); return; }
      etat.edition = null; charger();
    } else if (form.dataset.qualif) {
      e.preventDefault();
      var d = new FormData(form);
      var q = await db.from('idees').update({ statut: d.get('statut'), reponse: String(d.get('reponse') || '').trim() || null }).eq('id', form.dataset.qualif);
      if (q.error) { alerte(q.error); return; }
      charger();
    }
  });

  function alerte(err) { var c = $('contenu'), d = document.createElement('div'); d.className = 'bandeau'; d.textContent = P.errText(err); c.insertBefore(d, c.firstChild); }

  document.addEventListener('click', async function (e) {
    var t = e.target.closest('[data-vote],[data-editer],[data-suppr],[data-annuler]');
    if (!t) return;
    if (t.dataset.vote) {
      var id = Number(t.dataset.vote);
      var r = etat.mesVotes[id] ? await db.from('idees_votes').delete().eq('idee_id', id).eq('user_id', etat.moi) : await db.from('idees_votes').insert({ idee_id: id });
      if (r.error) { alerte(r.error); return; }
      charger();
    } else if (t.dataset.editer) { etat.edition = Number(t.dataset.editer); afficher(); }
    else if (t.hasAttribute('data-annuler')) { etat.edition = null; afficher(); }
    else if (t.dataset.suppr) {
      if (!window.confirm('Supprimer définitivement cette idée et ses votes ?')) return;
      var x = await db.from('idees').delete().eq('id', t.dataset.suppr);
      if (x.error) { alerte(x.error); return; }
      charger();
    }
  });

  document.addEventListener('change', function (e) {
    var id = e.target.id;
    if (id === 'f-statut') etat.filtre.statut = e.target.value;
    else if (id === 'f-rubrique') etat.filtre.rubrique = e.target.value;
    else if (id === 'f-tri') etat.tri = e.target.value;
    else if (id === 'f-mes') etat.filtre.mes = e.target.checked;
    else return;
    afficher();
  });

  P.acces('idees/index.html').then(function (a) {
    etat.moi = a.session.user.id;
    etat.admin = a.profil.role_reel === 'admin' && !a.profil.simulation;
    etat.lecture = a.profil.role === 'invite_commerce';
    charger();
  }).catch(function () { /* accès refusé : message déjà affiché */ });
})();
