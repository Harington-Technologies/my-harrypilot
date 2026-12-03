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
  var ESPACES = [
    { nom: 'Commerce', href: 'commerce/index.html', sous: [
      { nom: 'Ma semaine', href: 'commerce/index.html' },
      { nom: 'Mon report hebdo', href: 'commerce/report.html' },
      { nom: 'Mon mois', href: 'commerce/mensuel.html' },
      { nom: "Reporting de l'équipe", href: 'commerce/equipe.html', manager: true },
      { nom: 'Objectifs et primes', href: 'commerce/objectifs.html', admin: true }
    ] },
    { nom: 'Marketing' }, { nom: 'Finance' }, { nom: 'RH' }, { nom: 'ADV' },
    { nom: 'Compta & Achats' }, { nom: 'Direction technique' }
  ];
  function menu(profil, page) {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var manager = profil && (profil.role === 'directeur' || profil.role === 'admin');
    var cur = function (h) { return h === page ? ' aria-current="page"' : ''; };
    var html = '<div class="marque"><img src="' + racine + 'logo-harington.png" alt="Harington"><span>Portail du siège</span></div><ul>' +
      (profil && profil.role === 'admin' ? '<li><a href="' + racine + 'pilotage/index.html">Cockpit PDG</a><ul>' +
        '<li><a href="' + racine + 'pilotage/index.html"' + cur('pilotage/index.html') + '>Tableau de bord</a></li></ul></li>' : '');
    ESPACES.forEach(function (e) {
      if (!e.href) { html += '<li><span class="inactif">' + esc(e.nom) + ' <small>bientôt</small></span></li>'; return; }
      html += '<li><a href="' + racine + e.href + '">' + esc(e.nom) + '</a><ul>';
      e.sous.forEach(function (s) {
        if (s.manager && !manager) return;
        if (s.admin && !(profil && profil.role === 'admin')) return;
        html += '<li><a href="' + racine + s.href + '"' + cur(s.href) + '>' + esc(s.nom) + '</a></li>';
      });
      html += '</ul></li>';
    });
    var nomAff = profil ? ([profil.prenom, profil.nom].filter(Boolean).join(' ') || profil.email) : '';
    var ini = profil ? (((profil.prenom || '').charAt(0) + (profil.nom || '').charAt(0)) || profil.email.charAt(0)).toUpperCase() : '';
    var roles = { commercial: 'Commercial', directeur: 'Directeur commercial', admin: 'Direction générale' };
    html += '</ul><div class="moi"><span class="avatar" aria-hidden="true">' + esc(ini) + '</span><div><strong>' + esc(nomAff) +
      '</strong><span class="small" style="color: var(--bord)">' + esc(roles[profil && profil.role] || '') +
      '</span><button type="button" id="deconnexion">Se déconnecter</button></div></div>';
    nav.innerHTML = html;
    document.getElementById('deconnexion').addEventListener('click', async function () {
      await db.auth.signOut({ scope: 'local' });
      location.replace(racine + 'connexion.html');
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
    if (!profil || !profil.actif) {
      document.querySelector('main').innerHTML = '<div class="bandeau">Votre compte n\'est pas encore activé. Contactez l\'administrateur du portail.</div>';
      throw new Error('profil inactif');
    }
    menu(profil, page);
    if (options.manager && profil.role !== 'directeur' && profil.role !== 'admin') {
      location.replace(racine + 'commerce/index.html');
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

  window.PORTAIL = {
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
