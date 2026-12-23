// Portail du siège Harington — client Supabase, contrôle d'accès, menu et utilitaires communs.
(function () {
  'use strict';

  var cfg = window.PORTAIL_CONFIG || {};
  var racine = document.body.getAttribute('data-racine') || '';
  var configure = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  var db = configure ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'my-harrypilot' }
  }) : null;

  // ---------- Formats ----------
  var nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function n0(v) { return v == null || v === '' || isNaN(Number(v)) ? '—' : nf0.format(Number(v)); }
  function eur(v) { return v == null || v === '' || isNaN(Number(v)) ? '—' : nf0.format(Number(v)) + ' €'; }
  function pct(a, b) { return b ? Math.round((Number(a) || 0) / Number(b) * 100) : null; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // ---------- Dates (semaines du lundi, en heure locale) ----------
  function parse(d) {
    if (d instanceof Date) return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function iso(d) {
    var x = parse(d);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  }
  function lundi(d) {
    var x = parse(d || new Date());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  function ajoutJours(d, n) { var x = parse(d); x.setDate(x.getDate() + n); return x; }
  function jour(d) { var x = parse(d); return x.getDate() + ' ' + MOIS[x.getMonth()]; }
  function semaineLabel(d) {
    var l = lundi(d), v = ajoutJours(l, 4);
    return 'Semaine du ' + jour(l) + ' au ' + jour(v) + ' ' + v.getFullYear();
  }
  function moisLabel(d) { var x = parse(d); return cap(MOIS[x.getMonth()]) + ' ' + x.getFullYear(); }
  // Part de l'année écoulée à une date donnée (pour le rythme attendu).
  function partAnnee(d) {
    var x = parse(d || new Date()), debut = new Date(x.getFullYear(), 0, 1), fin = new Date(x.getFullYear() + 1, 0, 1);
    return (x - debut) / (fin - debut);
  }

  // ---------- Messages ----------
  function setStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.classList.remove('is-ok', 'is-error');
    if (kind) el.classList.add(kind === 'ok' ? 'is-ok' : 'is-error');
  }
  function errText(err) {
    var m = (err && (err.message || err.error_description)) || '';
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou mot de passe incorrect.';
    if (/Email not confirmed/i.test(m)) return "Votre adresse n'est pas encore confirmée : cliquez sur le lien reçu par e-mail.";
    if (/Adresse non autorisée/i.test(m)) return 'Adresse non autorisée : utilisez votre adresse Harington.';
    if (/rate limit|too many/i.test(m)) return 'Trop de tentatives : réessayez dans quelques minutes.';
    if (/row-level security|permission denied/i.test(m)) return 'Action non autorisée.';
    if (/violates check constraint/i.test(m)) return "Une valeur saisie n'est pas au bon format.";
    return m || 'Une erreur est survenue. Réessayez.';
  }

  // ---------- Menu ----------
  // Rubriques du portail : « code » sert à l'affectation par rôle (page Accès et rôles). « adminSeul » : jamais ouvert aux autres rôles.
  var MENU = [
    { section: 'Direction', groupes: [
      { cle: 'cockpit', nom: 'Cockpit PDG', sous: [
        { code: 'cockpit.tableau', nom: 'Tableau de bord', href: 'pilotage/index.html' },
        { code: 'cockpit.collaborateurs', nom: 'Collaborateurs', href: 'pilotage/collaborateurs.html' },
        { code: 'cockpit.imports', nom: 'Imports VSA', href: 'imports/index.html', adminSeul: true },
        { code: 'cockpit.acces', nom: 'Accès et rôles', href: 'pilotage/acces.html', adminSeul: true }
      ] }
    ] },
    { section: 'Espaces', groupes: [
      { cle: 'commerce', nom: 'Commerce', sous: [
        { code: 'commerce.weekly', nom: 'Weekly', href: 'commerce/index.html', avenir: true },
        { code: 'commerce.objectifs', nom: 'Objectifs et primes', href: 'commerce/objectifs.html' },
        { code: 'commerce.bp', nom: 'BP', href: 'commerce/bp.html' },
        { code: 'commerce.bp', nom: 'BP 2027', href: 'commerce/bp2027.html' },
        { code: 'commerce.bp', nom: 'Validation des BP', href: 'commerce/bp2027-validation.html', niv2: true },
        { code: 'commerce.bp', nom: 'Règles de rémunération', href: 'commerce/bp2027-regles.html', niv2: true },
        { code: 'commerce.bilan', nom: 'Bilan', href: 'commerce/bilan.html' },
        { code: 'commerce.agences', nom: 'Agences', href: 'commerce/agences.html' },
        { code: 'commerce.rfa', nom: 'RFA', href: 'commerce/rfa.html' }
      ] },
      { code: 'marketing', nom: 'Marketing', bientot: true }, { cle: 'finance', nom: 'Finance', sous: [
        { code: 'finance.resultat', nom: 'Résultat d\'exploitation', href: 'finance/resultat.html' },
        { code: 'finance.paie', nom: 'Masse salariale', href: 'finance/masse-salariale.html' },
        { code: 'finance.soustraitance', nom: 'Sous-traitants productifs', href: 'finance/sous-traitants.html' },
        { code: 'finance.cds', nom: 'CDS', href: 'finance/cds.html' },
        { code: 'finance.achats', nom: 'Achats hors affaire', href: 'finance/achats-hors-affaire.html' }
      ] }, { code: 'rh', nom: 'RH', bientot: true },
      { code: 'adv', nom: 'ADV', bientot: true }, { code: 'achats', nom: 'Achats', bientot: true }, { code: 'dt', nom: 'DT', bientot: true }
    ] },
    { section: 'Tous', groupes: [
      { lien: true, nom: 'Boîte à idées', href: 'idees/index.html' }
    ] }
  ];
  var droits = { admin: false, codes: [] };
  function refus() { document.querySelector('main').innerHTML = '<div class="bandeau">Cette page n\'est pas ouverte à votre rôle. Demandez l\'accès à la direction.</div>'; }
  function peutVoir(code) { return droits.admin || droits.codes.indexOf(code) >= 0; }
  function menu(profil, page) {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var cur = function (h) { return h === page ? ' aria-current="page"' : ''; };
    var html = '<div class="marque"><img src="' + racine + 'logo-harington.png" alt="Harington"><span>Portail du siège</span></div><ul class="menu">';
    // Rubriques repliables : un clic déplie les sous-rubriques, un second clic les cache. La rubrique de la page courante est ouverte.
    var ouvertes = {};
    try { ouvertes = JSON.parse(localStorage.getItem('menu-ouvert') || '{}'); } catch (e) { ouvertes = {}; }
    var groupe = function (cle, nom, sous) {
      var actif = sous.some(function (x) { return x.href === page; });
      var ouvert = cle in ouvertes ? ouvertes[cle] : actif;
      return '<li class="groupe' + (actif ? ' actif' : '') + '"><button type="button" class="rubrique" aria-expanded="' + ouvert + '" data-cle="' + cle + '">' + esc(nom) +
        '<span class="chevron" aria-hidden="true"></span></button><ul' + (ouvert ? '' : ' hidden') + '>' +
        sous.map(function (x) { return x.avenir ? '<li><span class="inactif">' + esc(x.nom) + ' <small>à venir</small></span></li>' : '<li' + (x.niv2 ? ' class="niv2"' : '') + '><a href="' + racine + x.href + '"' + cur(x.href) + '>' + esc(x.nom) + '</a></li>'; }).join('') + '</ul></li>';
    };
    MENU.forEach(function (sec) {
      var bloc = '';
      sec.groupes.forEach(function (g) {
        if (g.lien) {
          bloc += '<li><a class="rubrique" href="' + racine + g.href + '"' + cur(g.href) + '>' + esc(g.nom) + '</a></li>';
        } else if (g.sous) {
          var vis = g.sous.filter(function (x) { return x.adminSeul ? droits.admin : peutVoir(x.code); });
          if (vis.length) bloc += groupe(g.cle, g.nom, vis);
        } else if (peutVoir(g.code)) {
          bloc += '<li><span class="inactif">' + esc(g.nom) + ' <small>bientôt</small></span></li>';
        }
      });
      html += bloc;
    });
    var nomAff = profil ? ([profil.prenom, profil.nom].filter(Boolean).join(' ') || profil.email) : '';
    var ini = profil ? (((profil.prenom || '').charAt(0) + (profil.nom || '').charAt(0)) || profil.email.charAt(0)).toUpperCase() : '';

    html += '</ul><div class="moi"><span class="avatar" aria-hidden="true">' + esc(ini) + '</span><div><strong>' + esc(nomAff) +
      '</strong><span class="small" style="color: var(--bord)">' + esc(profil ? (profil.role === 'admin' ? 'Direction générale' : profil.libelle_role || profil.role) : '') +
      '</span><button type="button" id="deconnexion">Se déconnecter</button></div></div>';
    nav.innerHTML = html;
    nav.querySelectorAll('button.rubrique').forEach(function (b) {
      b.addEventListener('click', function () {
        var ouvrir = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(ouvrir));
        b.nextElementSibling.hidden = !ouvrir;
        ouvertes[b.dataset.cle] = ouvrir;
        try { localStorage.setItem('menu-ouvert', JSON.stringify(ouvertes)); } catch (e) { /* stockage indisponible */ }
      });
    });
    document.getElementById('deconnexion').addEventListener('click', async function () {
      await db.auth.signOut({ scope: 'local' });
      location.replace(racine + 'connexion.html');
    });
  }

  // ---------- Simulation ----------
  function bandeauSimulation(profil) {
    var s = profil.simulation, main = document.querySelector('main');
    if (!main || document.getElementById('bandeau-simulation')) return;
    var d = document.createElement('div');
    d.id = 'bandeau-simulation'; d.className = 'bandeau simulation'; d.setAttribute('role', 'status');
    d.innerHTML = '<span>Simulation : vous voyez le portail comme <strong>' + esc(s.libelle || s.commercial || profil.libelle_role) + '</strong> — ' + esc(profil.libelle_role) +
      (s.agence ? ' · agence ' + esc(s.agence) : '') + (s.commercial && s.libelle !== s.commercial ? ' · portefeuille ' + esc(s.commercial) : '') + '. Lecture seule, sauf la saisie du BP 2027 sur ce périmètre.</span>' +
      '<button type="button" class="bouton secondaire" id="fin-simulation">Arrêter la simulation</button>';
    main.insertBefore(d, main.firstChild);
    document.getElementById('fin-simulation').addEventListener('click', async function () {
      await db.from('simulations').delete().eq('admin_id', s.admin_id);
      location.replace(racine + 'pilotage/acces.html');
    });
  }

  // ---------- Accès ----------
  // Exige une session ; renvoie { session, profil }. options.manager : réservé au directeur et aux admins.
  async function acces(page, options) {
    options = options || {};
    if (!configure) {
      document.querySelector('main').innerHTML = '<div class="bandeau">Le portail n\'est pas encore relié à sa base de données. Renseignez assets/js/config.js.</div>';
      throw new Error('non configuré');
    }
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) {
      location.replace(racine + 'connexion.html?suite=' + encodeURIComponent(page));
      throw new Error('non connecté');
    }
    var r = await db.from('profils').select('*').eq('id', session.user.id).single();
    var profil = r.data;
    if (!profil || !profil.actif || profil.role === 'en_attente') {
      document.querySelector('main').innerHTML = '<div class="bandeau">' + (profil && profil.actif ? 'Votre compte est en attente de validation : la direction doit vous attribuer un rôle.' : 'Votre compte n\'est pas encore activé. Contactez l\'administrateur du portail.') + '</div>';
      throw new Error('profil inactif');
    }
    // Simulation : un admin voit le portail avec le rôle et le périmètre d'un autre profil (filtrage fait par la base).
    profil.role_reel = profil.role;
    if (profil.role === 'admin') {
      var sm = await db.from('simulations').select('*').eq('admin_id', session.user.id).maybeSingle();
      if (sm.data) { profil.simulation = sm.data; profil.role = sm.data.role; profil.agence = sm.data.agence; profil.commercial = sm.data.commercial; }
    }
    var rl = await db.from('roles').select('code, libelle').eq('code', profil.role).maybeSingle();
    profil.libelle_role = rl.data ? rl.data.libelle : profil.role;
    droits.admin = profil.role === 'admin';
    droits.profil = profil;
    if (!droits.admin) { var dr = await db.from('acces_rubriques').select('rubrique').eq('role', profil.role); droits.codes = (dr.data || []).map(function (x) { return x.rubrique; }); }
    menu(profil, page);
    if (profil.simulation) bandeauSimulation(profil);
    if (options.manager && ['directeur', 'responsable_agence', 'admin'].indexOf(profil.role) < 0) {
      location.replace(racine + 'commerce/bilan.html');
      throw new Error('réservé');
    }
    return { session: session, profil: profil };
  }

  // Objectif de l'année et cumul de marge signée depuis le 1er janvier.
  async function objectifEtCumul(userId, annee) {
    var o = await db.from('objectifs').select('*').eq('user_id', userId).eq('annee', annee).maybeSingle();
    var r = await db.from('reports_hebdo').select('marge_signee, semaine')
      .eq('user_id', userId).gte('semaine', iso(lundi(new Date(annee, 0, 1)))).lte('semaine', annee + '-12-31');
    var cumul = (r.data || []).filter(function (x) { return ajoutJours(x.semaine, 3).getFullYear() === annee; })
      .reduce(function (s, x) { return s + Number(x.marge_signee || 0); }, 0);
    return { objectif: o.data, cumul: cumul };
  }

  // Barre d'avancement avec repère du rythme attendu.
  function barre(valeur, cible, attendu) {
    var p = cible ? Math.min(100, valeur / cible * 100) : 0;
    var repere = attendu != null ? '<span aria-hidden="true" style="position: absolute; left: ' + Math.round(attendu * 100) + '%; top: -4px; width: 2px; height: 20px; background: var(--rose)"></span>' : '';
    return '<div style="position: relative"><div class="barre" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p) + '"><span style="width: ' + p + '%"></span></div>' + repere + '</div>';
  }

  // Jours ouvrés d'un mois (lundi–vendredi hors jours fériés français). Décembre compte 15 jours travaillés (congés de fin d'année).
  var JOURS_DECEMBRE = 15;
  function paques(a) {
    var b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25), h = Math.floor((c - g + 1) / 3);
    var i = (19 * b + c - e - h + 15) % 30, k = Math.floor(d / 4), l = d % 4, m = (32 + 2 * f + 2 * k - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451);
    var mois = Math.floor((i + m - 7 * n + 114) / 31), jour = ((i + m - 7 * n + 114) % 31) + 1;
    return new Date(a, mois - 1, jour);
  }
  function joursOuvres(annee, mois) {
    if (mois === 12) return JOURS_DECEMBRE;
    var p = paques(annee), dec = function (n) { var d = new Date(p); d.setDate(d.getDate() + n); return (d.getMonth() + 1) + '-' + d.getDate(); };
    var feries = ['1-1', '5-1', '5-8', '7-14', '8-15', '11-1', '11-11', '12-25', dec(1), dec(39), dec(50)];
    var n = 0, fin = new Date(annee, mois, 0).getDate();
    for (var j = 1; j <= fin; j++) { var d = new Date(annee, mois - 1, j), w = d.getDay(); if (w > 0 && w < 6 && feries.indexOf(mois + '-' + j) < 0) n++; }
    return n;
  }
  // Projection de fin d'année : réalisé + marge par jour ouvré des 3 derniers mois × jours ouvrés restants.
  function projeter(realise, margeParMois, annee, mois) {
    var s = 0, j = 0;
    for (var m = Math.max(1, mois - 2); m <= mois; m++) { s += margeParMois(m) || 0; j += joursOuvres(annee, m); }
    var reste = 0; for (var r = mois + 1; r <= 12; r++) reste += joursOuvres(annee, r);
    return realise + (j ? s / j : 0) * reste;
  }

  // Périmètre de la personne connectée : la direction voit tout, un responsable d'agence son agence, un commercial son portefeuille.
  // Le filtrage des données est fait par la base ; ceci sert seulement à adapter l'affichage.
  function portee() {
    var p = droits.profil || {};
    return { total: p.role === 'admin' || p.role === 'directeur' || p.role === 'invite_commerce', role: p.role, agence: p.role === 'responsable_agence' ? p.agence : null, commercial: p.commercial || null, admin: p.role === 'admin' };
  }

  window.PORTAIL = {
    portee: portee, joursOuvres: joursOuvres, projeter: projeter, peutVoir: peutVoir, refus: refus, MENU: MENU,
    db: db, racine: racine, acces: acces, esc: esc, n0: n0, eur: eur, pct: pct, cap: cap,
    parse: parse, iso: iso, lundi: lundi, ajoutJours: ajoutJours, jour: jour, semaineLabel: semaineLabel, moisLabel: moisLabel,
    partAnnee: partAnnee, setStatus: setStatus, errText: errText, objectifEtCumul: objectifEtCumul, barre: barre,
    INDICATEURS: [
      { cle: 'signatures', nom: 'Signatures' },
      { cle: 'besoins', nom: 'Besoins', cible: 'hebdo_besoins' },
      { cle: 'positionnements', nom: 'Positionnements', cible: 'hebdo_positionnements' },
      { cle: 'rdv_decouverte', nom: 'RDV découverte', cible: 'hebdo_rdv_decouverte' },
      { cle: 'rdv_suivi', nom: 'RDV de suivi', cible: 'hebdo_rdv_suivi' },
      { cle: 'rdv_autres', nom: 'RDV autres' },
      { cle: 'appels', nom: 'Appels de prospection', cible: 'hebdo_appels' },
      { cle: 'actions_prospection', nom: 'Autres actions de prospection' }
    ]
  };
})();
