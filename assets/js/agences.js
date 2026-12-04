// Commerce › Agences : agences commerciales et leurs membres (rattachement au BP par le nom du commercial dans VSA).
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { agences: [], membres: [], noms: [] };

  async function charger() {
    var a = await db.from('agences').select('*').order('ordre');
    var m = await db.from('agence_membres').select('*').order('nom');
    var c = await db.from('commerciaux').select('nom').eq('retire', false);
    if (a.error || m.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(a.error || m.error)) + '</div>'; return; }
    etat.agences = a.data; etat.membres = m.data;
    etat.noms = Array.from(new Set((c.data || []).map(function (x) { return x.nom; }))).sort();
    afficher();
  }

  function afficher() {
    var pris = etat.membres.map(function (m) { return m.nom; });
    var html = '<datalist id="noms">' + etat.noms.filter(function (n) { return pris.indexOf(n) < 0; }).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
    html += '<div class="grille-agences">' + etat.agences.map(function (a) {
      var ms = etat.membres.filter(function (m) { return m.agence === a.code; });
      return '<div class="carte"><div class="ligne-titre"><h2>' + esc(a.nom) + '</h2><span class="etiquette">' + esc(a.code) + '</span></div>' +
        '<label>Directeur<input data-directeur="' + esc(a.code) + '" value="' + esc(a.directeur || '') + '" list="noms"></label>' +
        '<ul class="membres">' + (ms.map(function (m) { return '<li>' + esc(m.nom) + ' <button type="button" class="lien" data-retirer="' + m.id + '" aria-label="Retirer ' + esc(m.nom) + '">retirer</button></li>'; }).join('') || '<li class="muted">Aucun membre</li>') + '</ul>' +
        '<form class="en-ligne" data-ajout="' + esc(a.code) + '"><input name="nom" list="noms" placeholder="Prénom Nom" required><button class="bouton secondaire">Ajouter</button></form>' +
        '<p><button type="button" class="lien" data-suppr="' + esc(a.code) + '">Supprimer l\'agence</button></p></div>';
    }).join('') + '</div>';
    html += '<div class="carte"><h2>Nouvelle agence</h2><form class="en-ligne" id="nouvelle"><label>Code<input name="code" required maxlength="20" placeholder="ex. LYO"></label><label>Nom<input name="nom" required placeholder="Agence Lyon"></label><label>Directeur<input name="directeur" list="noms"></label><button class="bouton">Créer</button></form></div>';
    html += '<p class="source">Le BP rattache chaque commercial de VSA à son agence par son nom : tous les mots du nom saisi ici (prénom et nom, sans accent) doivent se retrouver dans le nom VSA. Un commercial sans agence apparaît dans « Sans agence ».</p>';
    $('contenu').innerHTML = html;
    brancher();
  }

  async function agir(promesse) {
    var r = await promesse;
    if (r.error) { alerteTexte(P.errText(r.error)); return false; }
    await charger(); return true;
  }
  function alerteTexte(t) { $('contenu').insertAdjacentHTML('afterbegin', '<div class="bandeau">' + esc(t) + '</div>'); }

  function brancher() {
    document.querySelectorAll('[data-ajout]').forEach(function (f) {
      f.addEventListener('submit', function (e) { e.preventDefault(); var n = f.nom.value.trim(); if (n) agir(db.from('agence_membres').insert({ agence: f.dataset.ajout, nom: n })); });
    });
    document.querySelectorAll('[data-retirer]').forEach(function (b) { b.addEventListener('click', function () { agir(db.from('agence_membres').delete().eq('id', Number(b.dataset.retirer))); }); });
    document.querySelectorAll('[data-directeur]').forEach(function (i) { i.addEventListener('change', function () { agir(db.from('agences').update({ directeur: i.value.trim() || null }).eq('code', i.dataset.directeur)); }); });
    document.querySelectorAll('[data-suppr]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.confirme) { agir(db.from('agences').delete().eq('code', b.dataset.suppr)); return; }
        b.dataset.confirme = '1'; b.textContent = 'Confirmer la suppression (les membres sont retirés)';
      });
    });
    $('nouvelle').addEventListener('submit', function (e) {
      e.preventDefault(); var f = e.target;
      agir(db.from('agences').insert({ code: f.code.value.trim().toUpperCase(), nom: f.nom.value.trim(), directeur: f.directeur.value.trim() || null, ordre: etat.agences.length + 1 }));
    });
  }

  async function demarrer() {
    var a = await P.acces('commerce/agences.html');
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
