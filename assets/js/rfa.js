// Commerce › RFA : taux de remise de fin d'année par client et par année, déduits de la marge du BP.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { annee: new Date().getFullYear(), clients: [], taux: {}, filtre: '' };

  function cle(c) { return String(c || '').trim().toUpperCase(); }

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    var ca = {}, noms = {}, pas = 1000;
    for (var de = 0; ; de += pas) {
      var r = await db.from('bp_lignes').select('client, ca, nature_ligne').eq('annee', etat.annee).range(de, de + pas - 1);
      if (r.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r.error)) + '</div>'; return; }
      (r.data || []).forEach(function (l) { if (l.nature_ligne !== 'collaborateur' || !l.client) return; var k = cle(l.client); noms[k] = l.client; ca[k] = (ca[k] || 0) + Number(l.ca || 0); });
      if (!r.data || r.data.length < pas) break;
    }
    var t = await db.from('rfa_clients').select('*').eq('annee', etat.annee);
    etat.taux = {};
    (t.data || []).forEach(function (x) { var k = cle(x.client); etat.taux[k] = x; if (!noms[k]) { noms[k] = x.client; ca[k] = 0; } });
    etat.clients = Object.keys(noms).map(function (k) { return { k: k, nom: noms[k], ca: ca[k] || 0 }; })
      .sort(function (a, b) { return (etat.taux[b.k] ? 1 : 0) - (etat.taux[a.k] ? 1 : 0) || b.ca - a.ca; });
    afficher();
  }

  function afficher() {
    var f = etat.filtre.toLowerCase(), avec = etat.clients.filter(function (c) { return etat.taux[c.k]; });
    var totCa = 0, totRfa = 0;
    avec.forEach(function (c) { totCa += c.ca; totRfa += c.ca * Number(etat.taux[c.k].taux) / 100; });
    var html = '<div class="grille">' +
      '<div class="tuile"><span class="nom">Clients avec RFA</span><span class="valeur">' + avec.length + '</span><span class="cible">sur ' + etat.clients.length + ' clients produits en ' + etat.annee + '</span></div>' +
      '<div class="tuile"><span class="nom">CA concerné</span><span class="valeur">' + eur(totCa) + '</span><span class="cible">production de l\'année à date</span></div>' +
      '<div class="tuile"><span class="nom">RFA à date</span><span class="valeur">' + eur(totRfa) + '</span><span class="cible">déduite de la marge du BP</span></div></div>';
    html += '<div class="carte"><div class="ligne-titre"><h2>Taux par client — ' + etat.annee + '</h2><label class="en-ligne">Rechercher<input type="search" id="filtre" value="' + esc(etat.filtre) + '" placeholder="Client…"></label></div>' +
      '<div class="tableau"><table><thead><tr><th>Client</th><th>CA ' + etat.annee + ' à date</th><th>Taux RFA (%)</th><th>RFA à date</th><th>Commentaire</th><th></th></tr></thead><tbody>' +
      etat.clients.filter(function (c) { return !f || c.nom.toLowerCase().indexOf(f) >= 0; }).map(function (c) {
        var x = etat.taux[c.k], tx = x ? Number(x.taux) : null;
        return '<tr data-client="' + esc(c.nom) + '"><td>' + esc(c.nom) + '</td><td>' + eur(c.ca) + '</td>' +
          '<td><input style="width: 90px" type="number" min="0" max="100" step="0.1" name="taux" value="' + (tx == null ? '' : tx) + '" aria-label="Taux RFA ' + esc(c.nom) + '"></td>' +
          '<td>' + (tx ? eur(c.ca * tx / 100) : '—') + '</td>' +
          '<td><input style="width: 220px" name="commentaire" value="' + esc(x && x.commentaire || '') + '" placeholder="Palier, contrat…" aria-label="Commentaire ' + esc(c.nom) + '"></td>' +
          '<td>' + (x ? '<button type="button" class="lien" data-suppr="' + x.id + '">supprimer</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +
      '<p class="source">La RFA est calculée sur le CA produit (mois du CRA) de chaque affaire du client, et déduite de la marge dans le BP, mois par mois, au nom du commercial de l\'affaire. Le nom du client doit être écrit comme dans VSA. Saisir 0 ou vider le taux puis supprimer pour retirer une RFA.</p>';
    $('contenu').innerHTML = html;
    brancher();
  }

  function bandeau(t) { $('contenu').insertAdjacentHTML('afterbegin', '<div class="bandeau">' + esc(t) + '</div>'); }

  function brancher() {
    document.querySelectorAll('tr[data-client]').forEach(function (tr) {
      var enregistrer = async function () {
        var v = tr.querySelector('[name=taux]').value, c = tr.querySelector('[name=commentaire]').value.trim();
        if (v === '') return;
        var r = await db.from('rfa_clients').upsert({ annee: etat.annee, client: tr.dataset.client, taux: Number(v), commentaire: c || null, maj_le: new Date().toISOString() }, { onConflict: 'annee,client' });
        if (r.error) { bandeau(P.errText(r.error)); return; }
        await charger();
      };
      tr.querySelector('[name=taux]').addEventListener('change', enregistrer);
      tr.querySelector('[name=commentaire]').addEventListener('change', enregistrer);
    });
    document.querySelectorAll('[data-suppr]').forEach(function (b) {
      b.addEventListener('click', async function () { var r = await db.from('rfa_clients').delete().eq('id', Number(b.dataset.suppr)); if (r.error) bandeau(P.errText(r.error)); else charger(); });
    });
    var f = $('filtre');
    f.addEventListener('input', function () { etat.filtre = f.value; var p = f.selectionStart; afficher(); var n = $('filtre'); n.focus(); n.setSelectionRange(p, p); });
  }

  async function demarrer() {
    var a = await P.acces('commerce/rfa.html');
    if (a.profil.role !== 'admin') { location.replace(P.racine + 'commerce/index.html'); return; }
    var an = new Date().getFullYear(), sel = $('annee');
    for (var y = an - 1; y <= an + 1; y++) sel.insertAdjacentHTML('beforeend', '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>');
    sel.addEventListener('change', function () { etat.annee = Number(sel.value); charger(); });
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
