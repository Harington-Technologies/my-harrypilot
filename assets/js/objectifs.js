// Cockpit PDG — objectifs commerciaux : équipe suivie, profils, objectifs annuels, ajout et retrait de commerciaux.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { annee: new Date().getFullYear(), commerciaux: [], objectifs: {}, nomsVsa: [] };

  function cleNom(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').sort().join(' ');
  }
  function joli(s) { // « CEDRIC PALSON » → « Cedric Palson »
    return String(s || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); });
  }

  async function charger() {
    $('t-annee').textContent = etat.annee;
    var r = await Promise.all([
      db.from('commerciaux').select('*').order('nom'),
      db.from('objectifs_commerciaux').select('*').eq('annee', etat.annee),
      db.from('signatures').select('commercial')
    ]);
    if (r[0].error) { P.setStatus($('st-obj'), P.errText(r[0].error), 'error'); return; }
    etat.commerciaux = r[0].data || [];
    etat.objectifs = {}; (r[1].data || []).forEach(function (o) { etat.objectifs[o.hubspot_owner_id] = o; });
    var connus = new Set(etat.commerciaux.map(function (c) { return cleNom(c.nom); }));
    var vus = {};
    (r[2].data || []).forEach(function (x) { var k = cleNom(x.commercial); if (x.commercial && !vus[k]) vus[k] = x.commercial; });
    etat.nomsVsa = Object.keys(vus).filter(function (k) { return !connus.has(k); }).map(function (k) { return joli(vus[k]); }).sort();
    afficher();
  }

  function champ(o, nom, lib, c, off) {
    return '<td><input type="number" min="0" step="' + (/marge/.test(nom) ? 1000 : 1) + '" name="' + nom + '" value="' + (o[nom] != null ? o[nom] : '') +
      '" aria-label="' + lib + ' de ' + esc(c.nom) + '"' + (off ? ' disabled' : '') + '></td>';
  }

  function afficher() {
    var equipe = etat.commerciaux.filter(function (c) { return c.suivi && !c.retire; });
    var retires = etat.commerciaux.filter(function (c) { return !c.suivi || c.retire; });
    var tot = { g: 0, e: 0, n: 0 };
    $('equipe').innerHTML = equipe.length ? equipe.map(function (c) {
      var o = etat.objectifs[c.hubspot_owner_id] || {}, dir = c.profil === 'directeur_agence';
      if (dir) tot.g += Number(o.marge_annuelle) || 0; else { tot.e += Number(o.marge_embarque) || 0; tot.n += Number(o.marge_new_business) || 0; }
      return '<tr data-id="' + c.hubspot_owner_id + '"><td class="nom-com">' + esc(c.nom) + '<span class="note">' + (c.source === 'vsa' ? 'VSA, sans compte HubSpot' : 'HubSpot') + '</span></td>' +
        '<td><select name="profil" aria-label="Profil de ' + esc(c.nom) + '"><option value="commercial"' + (dir ? '' : ' selected') + '>Commercial</option><option value="directeur_agence"' + (dir ? ' selected' : '') + ">Directeur d'agence</option></select></td>" +
        champ(o, 'marge_annuelle', 'Objectif global', c, !dir) + champ(o, 'marge_embarque', 'Objectif embarqué', c, dir) + champ(o, 'marge_new_business', 'Objectif new business', c, dir) +
        champ(o, 'rdv_hebdo', 'RDV par semaine', c) + champ(o, 'appels_hebdo', 'Appels par semaine', c) +
        '<td><button type="button" class="bouton secondaire" data-retirer="' + c.hubspot_owner_id + '">Retirer</button></td></tr>';
    }).join('') : '<tr><td colspan="8" class="muted">Aucun commercial dans l\'équipe : ajoutez-en ci-dessous.</td></tr>';
    $('totaux').textContent = 'Global directeurs ' + eur(tot.g) + ' · embarqué ' + eur(tot.e) + ' · new business ' + eur(tot.n) + ' · total ' + eur(tot.g + tot.e + tot.n);

    // Commerciaux retirés : HubSpot conservés (historique), VSA supprimables
    $('nb-retires').textContent = retires.length ? '(' + retires.length + ')' : '';
    $('retires').innerHTML = retires.length ? retires.map(function (c) {
      return '<tr><td>' + esc(c.nom) + (c.source !== 'vsa' && !c.actif_hubspot ? '<span class="note">désactivé dans HubSpot</span>' : '') + '</td><td>' + (c.source === 'vsa' ? 'VSA' : 'HubSpot') + '</td>' +
        '<td><div class="actions" style="justify-content: flex-end"><button type="button" class="bouton secondaire" data-reintegrer="' + c.hubspot_owner_id + '">Réintégrer</button>' +
        (c.source === 'vsa' ? '<button type="button" class="bouton secondaire" data-supprimer="' + c.hubspot_owner_id + '">Supprimer</button>' : '') + '</div></td></tr>';
    }).join('') : '<tr><td colspan="3" class="muted">Aucun.</td></tr>';

    // Ajout : commerciaux HubSpot hors équipe, puis saisie libre (noms VSA proposés)
    var dispo = retires.filter(function (c) { return c.source !== 'vsa'; });
    $('choix').innerHTML = '<option value="">Autre : saisir le nom</option>' +
      (dispo.length ? '<optgroup label="Comptes HubSpot">' + dispo.map(function (c) { return '<option value="' + c.hubspot_owner_id + '">' + esc(c.nom) + '</option>'; }).join('') + '</optgroup>' : '');
    $('noms-vsa').innerHTML = etat.nomsVsa.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    basculeNom();
  }

  function basculeNom() { $('champ-nom').classList.toggle('cache', $('choix').value !== ''); }

  async function enregistrer(e) {
    e.preventDefault();
    var st = $('st-obj'), objs = [], profils = [];
    var num = function (v) { return v === '' || v == null ? null : Math.max(0, Math.round(Number(v))); };
    document.querySelectorAll('#equipe tr[data-id]').forEach(function (tr) {
      var id = Number(tr.dataset.id), q = function (n) { return tr.querySelector('[name="' + n + '"]'); }, dir = q('profil').value === 'directeur_agence';
      profils.push({ id: id, profil: q('profil').value });
      var o = { hubspot_owner_id: id, annee: etat.annee, marge_annuelle: dir ? num(q('marge_annuelle').value) : null,
        marge_embarque: dir ? null : num(q('marge_embarque').value), marge_new_business: dir ? null : num(q('marge_new_business').value),
        rdv_hebdo: num(q('rdv_hebdo').value), appels_hebdo: num(q('appels_hebdo').value), maj_le: new Date().toISOString() };
      if (o.marge_annuelle != null || o.marge_embarque != null || o.marge_new_business != null || o.rdv_hebdo != null || o.appels_hebdo != null || etat.objectifs[id]) objs.push(o);
    });
    P.setStatus(st, 'Enregistrement…');
    try {
      for (var i = 0; i < profils.length; i++) {
        var c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === profils[i].id; });
        if (c && c.profil !== profils[i].profil) {
          var r1 = await db.from('commerciaux').update({ profil: profils[i].profil, maj_le: new Date().toISOString() }).eq('hubspot_owner_id', profils[i].id);
          if (r1.error) throw r1.error;
        }
      }
      if (objs.length) { var r2 = await db.from('objectifs_commerciaux').upsert(objs, { onConflict: 'hubspot_owner_id,annee' }); if (r2.error) throw r2.error; }
      P.setStatus(st, 'Objectifs ' + etat.annee + ' enregistrés.', 'ok');
      charger();
    } catch (err) { P.setStatus(st, P.errText(err), 'error'); }
  }

  async function ajouter(e) {
    e.preventDefault();
    var f = $('form-ajout'), st = $('st-ajout'), choix = f.choix.value, profil = f.profil.value, r;
    if (choix) {
      r = await db.from('commerciaux').update({ suivi: true, retire: false, profil: profil, maj_le: new Date().toISOString() }).eq('hubspot_owner_id', Number(choix));
    } else {
      var nom = f.nom.value.trim().replace(/\s+/g, ' ');
      if (nom.length < 3) { P.setStatus(st, 'Indiquez le prénom et le nom.', 'error'); return; }
      var deja = etat.commerciaux.find(function (c) { return cleNom(c.nom) === cleNom(nom); });
      if (deja) {
        r = await db.from('commerciaux').update({ suivi: true, retire: false, profil: profil, maj_le: new Date().toISOString() }).eq('hubspot_owner_id', deja.hubspot_owner_id);
      } else {
        // Sans compte HubSpot : identifiant négatif, le suivant disponible.
        var min = etat.commerciaux.reduce(function (m, c) { return Math.min(m, c.hubspot_owner_id); }, 0);
        r = await db.from('commerciaux').insert({ hubspot_owner_id: min - 1, nom: nom, actif_hubspot: false, suivi: true, source: 'vsa', profil: profil });
      }
    }
    if (r.error) { P.setStatus(st, P.errText(r.error), 'error'); return; }
    f.reset(); P.setStatus(st, 'Commercial ajouté à l\'équipe : saisissez ses objectifs ci-dessus.', 'ok');
    charger();
  }

  async function action(e) {
    var b = e.target.closest('button'); if (!b) return;
    var id, c, r, st = $('st-obj');
    if (b.dataset.retirer) {
      id = Number(b.dataset.retirer); c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === id; });
      r = await db.from('commerciaux').update({ suivi: false, retire: true, maj_le: new Date().toISOString() }).eq('hubspot_owner_id', id);
      P.setStatus(st, r.error ? P.errText(r.error) : (c ? c.nom : '') + ' est retiré de l\'équipe (voir « Commerciaux retirés »).', r.error ? 'error' : 'ok');
    } else if (b.dataset.reintegrer) {
      id = Number(b.dataset.reintegrer);
      r = await db.from('commerciaux').update({ suivi: true, retire: false, maj_le: new Date().toISOString() }).eq('hubspot_owner_id', id);
      P.setStatus(st, r.error ? P.errText(r.error) : 'Commercial réintégré.', r.error ? 'error' : 'ok');
    } else if (b.dataset.supprimer) {
      id = Number(b.dataset.supprimer); c = etat.commerciaux.find(function (x) { return x.hubspot_owner_id === id; });
      if (!c || c.source !== 'vsa') return;
      if (b.dataset.confirme !== '1') { b.dataset.confirme = '1'; b.textContent = 'Confirmer la suppression'; return; }
      var r0 = await db.from('objectifs_commerciaux').delete().eq('hubspot_owner_id', id);
      r = r0.error ? r0 : await db.from('commerciaux').delete().eq('hubspot_owner_id', id);
      P.setStatus(st, r.error ? P.errText(r.error) : c.nom + ' est supprimé, avec ses objectifs.', r.error ? 'error' : 'ok');
    } else return;
    if (!r.error) charger();
  }

  async function demarrer() {
    var a = await P.acces('pilotage/objectifs.html');
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    var an = new Date().getFullYear(), sel = $('annee');
    for (var y = an - 1; y <= an + 1; y++) sel.insertAdjacentHTML('beforeend', '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>');
    sel.addEventListener('change', function () { etat.annee = Number(sel.value); charger(); });
    $('form-obj').addEventListener('submit', enregistrer);
    $('form-ajout').addEventListener('submit', ajouter);
    $('choix').addEventListener('change', basculeNom);
    document.querySelector('main').addEventListener('click', action);
    $('equipe').addEventListener('change', function (e) {
      if (!e.target.matches('select[name="profil"]')) return;
      var tr = e.target.closest('tr'), dir = e.target.value === 'directeur_agence';
      tr.querySelector('[name="marge_annuelle"]').disabled = !dir;
      tr.querySelector('[name="marge_embarque"]').disabled = dir;
      tr.querySelector('[name="marge_new_business"]').disabled = dir;
    });
    charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
