// Commerce › RFA : taux de remise de fin d'année par client et par année, déduits de la marge du BP.
(function () {
  'use strict';
  var P = window.PORTAIL, db = P.db, esc = P.esc, eur = P.eur;
  var $ = function (id) { return document.getElementById(id); };
  var etat = { ajout: false, annee: new Date().getFullYear(), clients: [], taux: {}, paliers: {}, ouvert: '', filtre: '' };

  function bareme(k) {
    if (etat.paliers[k] && etat.paliers[k].length) return etat.paliers[k];
    return etat.taux[k] ? [{ de: 0, taux: Number(etat.taux[k].taux) }] : [];
  }
  function aRfa(k) { return bareme(k).some(function (p) { return p.taux > 0; }); }
  // RFA progressive : chaque tranche de CA est remisée à son taux.
  function premierEuro(k) { return etat.taux[k] && etat.taux[k].mode === 'premier_euro'; }
  function montant(k, ca) {
    var b = bareme(k), total = 0;
    if (premierEuro(k)) { var t = 0; b.forEach(function (p) { if (p.de <= ca) t = p.taux; }); return t / 100 * ca; }
    b.forEach(function (p, i) { var haut = i + 1 < b.length ? b[i + 1].de : Infinity; total += p.taux / 100 * Math.max(0, Math.min(ca, haut) - p.de); });
    return total;
  }
  function cle(c) { return String(c || '').trim().toUpperCase(); }

  async function charger() {
    $('contenu').innerHTML = '<p class="muted">Chargement…</p>';
    var ca = {}, noms = {};
    var r = await db.from('ca_clients').select('client, ca').eq('annee', etat.annee);
    if (r.error) { $('contenu').innerHTML = '<div class="bandeau">' + esc(P.errText(r.error)) + '</div>'; return; }
    (r.data || []).forEach(function (l) { var k = cle(l.client); noms[k] = l.client; ca[k] = (ca[k] || 0) + Number(l.ca || 0); });
    etat.tous = Object.keys(noms).sort().map(function (k) { return noms[k]; });
    etat.ca = ca;
    // Clients rattachés au contrat d'un autre (ex. YSL dans Kering) : leur CA s'ajoute à celui du client du contrat.
    var rt = await db.from('rfa_rattachements').select('*').eq('annee', etat.annee);
    etat.rattaches = {};
    (rt.data || []).forEach(function (x) { var kc = cle(x.client_contrat), kr = cle(x.client); (etat.rattaches[kc] = etat.rattaches[kc] || []).push({ nom: x.client, ca: ca[kr] || 0 }); ca[kc] = (ca[kc] || 0) + (ca[kr] || 0); });
    var t = await db.from('rfa_clients').select('*').eq('annee', etat.annee);
    var pl = await db.from('rfa_paliers').select('*').eq('annee', etat.annee).order('de');
    etat.paliers = {};
    (pl.data || []).forEach(function (x) { var k = cle(x.client); (etat.paliers[k] = etat.paliers[k] || []).push({ de: Number(x.de), taux: Number(x.taux) }); if (!noms[k]) { noms[k] = x.client; ca[k] = 0; } });
    var am = await db.from('rfa_montants').select('*').eq('annee', etat.annee);
    etat.arretes = {};
    (am.data || []).forEach(function (x) { etat.arretes[cle(x.client)] = x; });
    etat.taux = {};
    (t.data || []).forEach(function (x) { var k = cle(x.client); etat.taux[k] = x; if (!noms[k]) { noms[k] = x.client; ca[k] = 0; } });
    etat.clients = Object.keys(noms).filter(function (k) { return etat.taux[k] || etat.paliers[k]; }).map(function (k) { return { k: k, nom: noms[k], ca: ca[k] || 0 }; })
      .sort(function (a, b) { return b.ca - a.ca; });
    afficher();
  }

  function afficher() {
    var f = etat.filtre.toLowerCase(), avec = etat.clients;
    var totCa = 0, totRfa = 0;
    avec.forEach(function (c) { totCa += c.ca; totRfa += etat.arretes[c.k] ? Number(etat.arretes[c.k].montant) : montant(c.k, c.ca); });
    var html = '<div class="grille">' +
      '<div class="tuile"><span class="nom">Clients avec RFA</span><span class="valeur">' + avec.length + '</span><span class="cible">sur ' + etat.tous.length + ' clients produits en ' + etat.annee + '</span></div>' +
      '<div class="tuile"><span class="nom">CA concerné</span><span class="valeur">' + eur(totCa) + '</span><span class="cible">production de l\'année à date</span></div>' +
      '<div class="tuile"><span class="nom">RFA à date</span><span class="valeur">' + eur(totRfa) + '</span><span class="cible">déduite de la marge du BP</span></div></div>';
    html += '<div class="carte"><div class="ligne-titre"><h2>Clients avec RFA — ' + etat.annee + '</h2><button type="button" class="bouton" id="ouvrir-ajout">+ Ajouter un client</button><label class="en-ligne">Rechercher<input type="search" id="filtre" value="' + esc(etat.filtre) + '" placeholder="Client…"></label></div>' +
      '<div class="tableau"><table><thead><tr><th>Client</th><th>CA ' + etat.annee + ' à date</th><th>Taux ou barème</th><th>RFA à date</th><th>Commentaire</th><th></th></tr></thead><tbody>' +
      etat.clients.filter(function (c) { return !f || c.nom.toLowerCase().indexOf(f) >= 0; }).map(function (c) {
        var x = etat.taux[c.k], tx = x ? Number(x.taux) : null, pal = etat.paliers[c.k], m = montant(c.k, c.ca);
        var cellTaux = pal && pal.length
          ? '<button type="button" class="lien" data-bareme="' + esc(c.k) + '">Barème' + (premierEuro(c.k) ? ' dès le 1er € : ' : ' progressif : ') + pal.map(function (p) { return p.taux + ' %'; }).join(' → ') + '</button>'
          : '<input style="width: 90px" type="number" min="0" max="100" step="0.1" name="taux" value="' + (tx == null ? '' : tx) + '" aria-label="Taux RFA ' + esc(c.nom) + '"> <button type="button" class="lien" data-bareme="' + esc(c.k) + '">barème</button>';
        var ligne = '<tr data-client="' + esc(c.nom) + '"><td>' + esc(c.nom) + (etat.rattaches[c.k] ? '<span class="note">+ ' + etat.rattaches[c.k].map(function (r) { return esc(r.nom); }).join(', ') + ' (même contrat)</span>' : '') + '</td><td>' + eur(c.ca) + (etat.rattaches[c.k] ? '<span class="note">dont ' + etat.rattaches[c.k].map(function (r) { return eur(r.ca); }).join(' + ') + '</span>' : '') + '</td><td>' + cellTaux + '</td>' +
          '<td>' + (etat.arretes[c.k]
            ? '<strong>' + eur(Number(etat.arretes[c.k].montant)) + '</strong> <span class="etiquette">arrêtée</span><span class="note">déduite du BP de ' + esc(etat.arretes[c.k].commercial || 'l\'agence') + ' ; au taux, à titre indicatif : ' + eur(m) + '</span>'
            : (m ? eur(m) + ' <span class="muted small">(' + (c.ca ? (m / c.ca * 100).toFixed(2).replace('.', ',') : '0') + ' %)</span>' : '—')) + '</td>' +
          '<td><input style="width: 220px" name="commentaire" value="' + esc(x && x.commentaire || '') + '" placeholder="Palier, contrat…" aria-label="Commentaire ' + esc(c.nom) + '"></td>' +
          '<td>' + (x || (pal && pal.length) ? '<button type="button" class="lien" data-suppr="' + esc(c.k) + '">supprimer</button>' : '') + '</td></tr>';
        if (etat.ouvert === c.k) {
          var lignes = (pal && pal.length ? pal : [{ de: 0, taux: tx || 0 }]);
          ligne += '<tr class="detail"><td colspan="6"><form class="bareme" data-client="' + esc(c.nom) + '"><label>Application<select name="mode"><option value="progressif"' + (premierEuro(c.k) ? '' : ' selected') + '>Progressive : chaque tranche à son taux</option><option value="premier_euro"' + (premierEuro(c.k) ? ' selected' : '') + '>Dès le premier euro : le taux de la tranche atteinte sur tout le CA</option></select></label>' +
            '<table><thead><tr><th>À partir de (€ HT)</th><th>Taux (%)</th><th></th></tr></thead><tbody>' +
            lignes.map(function (p) { return '<tr><td><input name="de" type="number" min="0" step="1000" value="' + p.de + '" style="width: 140px"></td><td><input name="tx" type="number" min="0" max="100" step="0.1" value="' + p.taux + '" style="width: 90px"></td><td><button type="button" class="lien" data-moins>retirer</button></td></tr>'; }).join('') +
            '</tbody></table><div class="actions"><button type="button" class="bouton secondaire" data-plus>Ajouter une tranche</button><button class="bouton">Enregistrer le barème</button><button type="button" class="bouton secondaire" data-fermer>Fermer</button></div></form></td></tr>';
        }
        return ligne;
      }).join('') + (etat.clients.length ? '' : '<tr><td colspan="6" class="muted">Aucun client avec RFA pour ' + etat.annee + '.</td></tr>') + '</tbody></table></div></div>' +
      (etat.ajout ? '<div class="carte" id="carte-ajout"><h2>Ajouter un client</h2><form class="en-ligne" id="ajout"><label>Client<input name="client" list="clients-vsa" required placeholder="Nom du client dans VSA" style="width: 320px"></label>' +
      '<datalist id="clients-vsa">' + etat.tous.filter(function (n) { return !etat.taux[cle(n)] && !etat.paliers[cle(n)]; }).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<label>Taux (%)<input name="taux" type="number" min="0" max="100" step="0.1" style="width: 90px" placeholder="ex. 2"></label><button class="bouton">Ajouter</button>' +
      '<button type="button" class="bouton secondaire" id="annuler-ajout">Annuler</button></form>' +
      '<p class="small muted">Laissez le taux vide pour saisir un barème par tranches.</p></div>' : '') +
      '<p class="source">La RFA est calculée sur le CA produit cumulé de l\'année (mois du CRA), avec un taux unique ou un barème progressif par tranches. Chaque mois, le BP déduit de la marge la RFA due sur le cumul moins celle déjà comptée, répartie sur les affaires du client au prorata de leur CA, au nom du commercial de l\'affaire. Le nom du client doit être écrit comme dans VSA. Quand la RFA de l\'année est arrêtée à un montant, c\'est ce montant qui est déduit du BP ; le calcul au taux reste affiché à titre indicatif.</p>';
    $('contenu').innerHTML = html;
    brancher();
  }

  function bandeau(t) { $('contenu').insertAdjacentHTML('afterbegin', '<div class="bandeau">' + esc(t) + '</div>'); }

  function brancher() {
    document.querySelectorAll('tr[data-client]').forEach(function (tr) {
      var enregistrer = async function () {
        var ti = tr.querySelector('[name=taux]'), v = ti ? ti.value : (etat.taux[cle(tr.dataset.client)] ? etat.taux[cle(tr.dataset.client)].taux : 0), c = tr.querySelector('[name=commentaire]').value.trim();
        if (v === '') return;
        var r = await db.from('rfa_clients').upsert({ annee: etat.annee, client: tr.dataset.client, taux: Number(v), commentaire: c || null, maj_le: new Date().toISOString() }, { onConflict: 'annee,client' });
        if (r.error) { bandeau(P.errText(r.error)); return; }
        await charger();
      };
      var ti = tr.querySelector('[name=taux]');
      if (ti) ti.addEventListener('change', enregistrer);
      tr.querySelector('[name=commentaire]').addEventListener('change', enregistrer);
    });
    document.querySelectorAll('[data-suppr]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var nom = b.closest('tr').dataset.client;
        var r1 = await db.from('rfa_clients').delete().eq('annee', etat.annee).eq('client', nom);
        var r2 = await db.from('rfa_paliers').delete().eq('annee', etat.annee).eq('client', nom);
        if (r1.error || r2.error) bandeau(P.errText(r1.error || r2.error)); else charger();
      });
    });
    document.querySelectorAll('[data-bareme]').forEach(function (b) { b.addEventListener('click', function () { etat.ouvert = etat.ouvert === b.dataset.bareme ? '' : b.dataset.bareme; afficher(); }); });
    document.querySelectorAll('form.bareme').forEach(function (f) {
      var corps = f.querySelector('tbody');
      f.addEventListener('click', function (e) {
        if (e.target.hasAttribute('data-moins')) e.target.closest('tr').remove();
        if (e.target.hasAttribute('data-plus')) corps.insertAdjacentHTML('beforeend', '<tr><td><input name="de" type="number" min="0" step="1000" style="width: 140px"></td><td><input name="tx" type="number" min="0" max="100" step="0.1" style="width: 90px"></td><td><button type="button" class="lien" data-moins>retirer</button></td></tr>');
        if (e.target.hasAttribute('data-fermer')) { etat.ouvert = ''; afficher(); }
      });
      f.addEventListener('submit', async function (e) {
        e.preventDefault();
        var nom = f.dataset.client, rows = [];
        corps.querySelectorAll('tr').forEach(function (tr) { var d = tr.querySelector('[name=de]').value, t = tr.querySelector('[name=tx]').value; if (d !== '' && t !== '') rows.push({ annee: etat.annee, client: nom, de: Number(d), taux: Number(t) }); });
        var r = await db.from('rfa_paliers').delete().eq('annee', etat.annee).eq('client', nom);
        if (!r.error && rows.length > 1) r = await db.from('rfa_paliers').insert(rows);
        if (!r.error) r = await db.from('rfa_clients').upsert({ annee: etat.annee, client: nom, taux: rows.length === 1 ? rows[0].taux : 0, mode: f.querySelector('[name=mode]').value, commentaire: (etat.taux[cle(nom)] || {}).commentaire || null, maj_le: new Date().toISOString() }, { onConflict: 'annee,client' });
        if (r.error) { bandeau(P.errText(r.error)); return; }
        etat.ouvert = ''; await charger();
      });
    });
    $('ouvrir-ajout').addEventListener('click', function () { etat.ajout = true; afficher(); var i = document.querySelector('#ajout [name=client]'); i.scrollIntoView({ block: 'center' }); i.focus(); });
    if (!etat.ajout) { brancherFiltre(); return; }
    $('annuler-ajout').addEventListener('click', function () { etat.ajout = false; afficher(); });
    $('ajout').addEventListener('submit', async function (e) {
      e.preventDefault();
      var nom = e.target.client.value.trim(), t = e.target.taux.value;
      var connu = etat.tous.find(function (n) { return cle(n) === cle(nom); });
      if (!connu && !window.confirm('« ' + nom + ' » n\'a pas de production en ' + etat.annee + ' sous ce nom dans VSA. L\'ajouter quand même ?')) return;
      var r = await db.from('rfa_clients').upsert({ annee: etat.annee, client: connu || nom, taux: t === '' ? 0 : Number(t), maj_le: new Date().toISOString() }, { onConflict: 'annee,client' });
      if (r.error) { bandeau(P.errText(r.error)); return; }
      if (t === '') etat.ouvert = cle(connu || nom);
      etat.ajout = false;
      await charger();
    });
    brancherFiltre();
  }
  function brancherFiltre() {
    var f = $('filtre');
    f.addEventListener('input', function () { etat.filtre = f.value; var p = f.selectionStart; afficher(); var n = $('filtre'); n.focus(); n.setSelectionRange(p, p); });
  }

  async function demarrer() {
    var a = await P.acces('commerce/rfa.html');
    if (!P.peutVoir('commerce.rfa')) { P.refus(); return; }
    var an = new Date().getFullYear(), sel = $('annee');
    for (var y = an - 1; y <= an + 1; y++) sel.insertAdjacentHTML('beforeend', '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>');
    sel.addEventListener('change', function () { etat.annee = Number(sel.value); charger(); });
    await charger();
  }
  demarrer().catch(function (e) { if (!/non connecté|non configuré|profil inactif|réservé/.test(e.message)) console.error(e); });
})();
