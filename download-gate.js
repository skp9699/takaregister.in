/* Download gate.

   Every download button carries data-app (the key the Apps Script knows it
   by) and no file link. A tap opens a dialog: sign in with Google, and the
   script shares that one Drive file with that Google account for 24 hours
   and hands back its link. Firm name and mobile are optional, asked under
   the link. The script itself lives in its Apps Script project, not here. */
(function () {
  // Filled in once the Google side is set up (deploy/download-gate/SETUP.md).
  var CLIENT_ID  = '644449411520-hvvq7a869lnahbgcmrq9o0g116nb3srk.apps.googleusercontent.com';
  var SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyM6KYpudgmvTaV8jGxJT5k_cGGEfk94e1AVz-B3R0wd0PvC-gmXPMXC-wGJg1EhiMh/exec';

  var isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var overlay, body, lastFocus, current;
  var credential = null, who = null, gsiReady = false, expiryTimer = null;

  function el(html) {
    var d = document.createElement('div');
    d.innerHTML = html;
    return d.firstChild;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function payloadOf(jwt) {
    try {
      var b = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(b))));
    } catch (e) { return null; }
  }
  function fresh() {
    return credential && who && who.exp * 1000 > Date.now() + 60 * 1000;
  }

  /* The sign-in is remembered on this browser for as long as Google's
     token lasts (about an hour), so a second download -- or a reload --
     does not ask again, and the top bar shows who is signed in. */
  function remember(cred) {
    var p = payloadOf(cred);
    if (!p || !p.email) return false;
    credential = cred;
    who = { email: p.email, name: p.name || '', exp: p.exp || 0 };
    if (!fresh()) { forget(); return false; }
    try { localStorage.setItem('dl_cred', cred); } catch (e) {}
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(forget, who.exp * 1000 - Date.now() - 60 * 1000);
    showUser();
    return true;
  }
  function forget() {
    credential = null; who = null;
    clearTimeout(expiryTimer);
    try { localStorage.removeItem('dl_cred'); } catch (e) {}
    showUser();
  }

  /* Top bar: the signed-in email beside Privacy (a round initial on a
     phone), opening to Sign out. Hidden when nobody is signed in. */
  var navUser = document.querySelector('.nav-user');
  function showUser() {
    if (!navUser) return;
    var on = fresh();
    navUser.hidden = !on;
    navUser.classList.remove('open');
    if (!on) return;
    navUser.querySelector('.nav-user-email').textContent = who.email;
    navUser.querySelector('.nav-user-initial').textContent = who.email.charAt(0).toUpperCase();
    navUser.querySelector('.nav-user-btn').title = 'Signed in as ' + who.email;
    navUser.querySelector('.nav-user-full').textContent = who.email;
  }
  if (navUser) {
    navUser.querySelector('.nav-user-btn').addEventListener('click', function (e) {
      e.stopPropagation();
      navUser.classList.toggle('open');
    });
    navUser.querySelector('[data-signout]').addEventListener('click', function (e) {
      e.preventDefault();
      forget();
      if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    });
    document.addEventListener('click', function () { navUser.classList.remove('open'); });
  }
  try { var saved = localStorage.getItem('dl_cred'); if (saved) remember(saved); } catch (e) {}

  function build() {
    overlay = el('<div class="apkm-overlay"><div class="apkm dlg" role="dialog" aria-modal="true" aria-labelledby="dlg-title"></div></div>');
    document.body.appendChild(overlay);
    body = overlay.firstChild;
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.hasAttribute && e.target.hasAttribute('data-close'))) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay.classList.contains('open')) close();
    });
  }

  function open(anchor) {
    if (!overlay) build();
    current = {
      app: anchor.getAttribute('data-app'),
      name: anchor.getAttribute('data-name') || 'the app'
    };
    lastFocus = document.activeElement;
    overlay.classList.add('open');
    if (fresh()) request(localStorage.getItem('dl_firm') || '', localStorage.getItem('dl_mobile') || ''); else signIn();
  }

  function close() {
    overlay.classList.remove('open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function frame(inner) {
    body.innerHTML =
      '<div class="apkm-title" id="dlg-title">Download ' + esc(current.name) + '</div>' + inner;
  }

  /* Step 1 — Google sign-in */
  function signIn(msg) {
    frame(
      (msg ? '<p class="dlg-err">' + esc(msg) + '</p>' : '') +
      '<p class="dlg-text">Sign in with your Google account to download.</p>' +
      '<div class="dlg-gsi" id="dlg-gsi"><p class="dlg-text dlg-muted">Loading Google sign-in…</p></div>' +
      '<p class="dlg-fine">We record your Google email and name, and your firm name and mobile number if you leave them, to register your licence and contact you about the app. See our <a href="#privacy" data-close>Privacy Policy</a>.</p>' +
      '<div class="apkm-actions"><button type="button" class="apkm-btn" data-close>Cancel</button></div>'
    );
    whenGsi(function () {
      var box = document.getElementById('dlg-gsi');
      if (!box) return;
      box.innerHTML = '';
      google.accounts.id.renderButton(box, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'rectangular', width: 280 });
    });
  }

  function whenGsi(fn) {
    if (gsiReady) return fn();
    var tries = 0;
    (function wait() {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.initialize({ client_id: CLIENT_ID, callback: onCredential, auto_select: false, cancel_on_tap_outside: false });
        gsiReady = true;
        return fn();
      }
      if (++tries > 100) {
        var box = document.getElementById('dlg-gsi');
        if (box) box.innerHTML = '<p class="dlg-err">Google sign-in did not load. Check your internet connection and try again.</p>';
        return;
      }
      setTimeout(wait, 100);
    })();
  }

  function onCredential(resp) {
    if (!remember(resp.credential)) return signIn('Sign-in did not complete. Please try again.');
    if (overlay && overlay.classList.contains('open')) request(localStorage.getItem('dl_firm') || '', localStorage.getItem('dl_mobile') || '');
  }

  /* A refused or failed request: say why and offer another try. The
     number is optional, so the firm and mobile boxes come back only when
     the download script itself asks for them (a deployment of it older
     than the optional number still does). Neither is required here: the
     script's own answer says what is missing. */
  function problem(msg, typedFirm, typedMobile) {
    var ask = /firm|mobile|number/i.test(msg);
    var firm = typedFirm != null ? typedFirm : (localStorage.getItem('dl_firm') || '');
    var mobile = typedMobile != null ? typedMobile : (localStorage.getItem('dl_mobile') || '');
    frame(
      '<p class="dlg-err">' + esc(msg) + '</p>' +
      '<p class="dlg-text">Signed in as <strong>' + esc(who ? who.email : '') + '</strong> · <a href="#" data-switch>use another account</a></p>' +
      '<form class="dlg-form" novalidate>' +
        (ask
          ? '<label>Firm name<input name="firm" autocomplete="organization" maxlength="100" value="' + esc(firm) + '"></label>' +
            '<label>Mobile number<input name="mobile" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" value="' + esc(mobile) + '"></label>'
          : '') +
        '<div class="apkm-actions">' +
          '<button type="button" class="apkm-btn" data-close>Close</button>' +
          '<button type="submit" class="apkm-btn dlg-go">Try again</button>' +
        '</div>' +
      '</form>'
    );
    body.querySelector('[data-switch]').addEventListener('click', function (e) {
      e.preventDefault();
      forget();
      if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
      signIn();
    });
    var form = body.querySelector('form');
    // An error belongs to the press that caused it: gone once they type.
    form.addEventListener('input', function () {
      var err = body.querySelector('.dlg-err');
      if (err) err.remove();
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!ask) return request(localStorage.getItem('dl_firm') || '', localStorage.getItem('dl_mobile') || '');
      var f = form.firm.value.trim(), m = form.mobile.value.trim();
      if (m && m.replace(/\D/g, '').length < 10) return problem('Please enter a 10-digit mobile number.', f, m);
      localStorage.setItem('dl_firm', f);
      localStorage.setItem('dl_mobile', m);
      request(f, m);
    });
    (ask ? (firm ? form.mobile : form.firm) : form.querySelector('.dlg-go')).focus();
  }

  /* Step 3 — ask the script, then show the file */
  function request(firm, mobile) {
    if (!fresh()) return signIn('Your sign-in has expired. Please sign in again.');
    frame('<p class="dlg-text">Preparing your download…</p>');
    fetch(SCRIPT_URL, {
      method: 'POST',
      // text/plain keeps this a simple request: Apps Script answers no preflight.
      body: JSON.stringify({ credential: credential, app: current.app, firm: firm, mobile: mobile, ua: navigator.userAgent })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res.ok) return ready(res);
        if (res.signIn) { forget(); return signIn(res.error); }
        problem(res.error || 'Something went wrong. Please try again.');
      })
      .catch(function () { problem('Could not reach the download server. Check your internet connection and try again.'); });
  }

  /* Drive's own download address, opened as the signed-in account
     (authuser), so a browser with several Google accounts picks the one
     the file is shared with. Drive still shows its "can't scan this file
     for viruses" page for a program: its Download anyway button carries a
     one-time code made when that page loads, so confirm=t alone no longer
     skips it. A link we cannot read is handed on as it came. */
  function directLink(url, email) {
    var m = /[?&]id=([\w-]+)/.exec(url) || /\/d\/([\w-]+)/.exec(url);
    if (!m) return url;
    return 'https://drive.usercontent.google.com/download?id=' + m[1] +
      '&export=download&confirm=t' +
      (email ? '&authuser=' + encodeURIComponent(email) : '');
  }

  function ready(res) {
    var url = directLink(res.url, res.email);
    // Drive puts its warning page in front of a program (and of anything
    // over 100 MB): say so, or "can't scan for viruses" reads as a fault.
    var steps =
      '<ol class="apkm-steps">' +
        // One span per step: each li is a flex row, and bare text beside
        // <strong> would split into two columns.
        '<li><span>' + (isTouch ? 'Tap' : 'Click') + ' the link below</span></li>' +
        '<li><span>If Google says it can’t scan the file for viruses, press <strong>Download anyway</strong></span></li>' +
      '</ol>';
    frame(
      steps +
      // A new tab keeps this dialog, and the number form under it, open.
      '<div class="apkm-drop"><a class="apkm-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(res.file) + '</a></div>' +
      '<p class="dlg-fine">The link works for <strong>' + esc(res.email) + '</strong> for the next 24 hours. ' +
      'If Google says “You need access”, switch to this account in your browser and open the link again.</p>' +
      '<form class="dlg-form dlg-contact" novalidate>' +
        '<p class="dlg-text"><strong>Leave your number for setup help</strong> (optional)</p>' +
        '<label>Firm name<input name="firm" autocomplete="organization" maxlength="100" value="' + esc(localStorage.getItem('dl_firm') || '') + '"></label>' +
        '<label>Mobile number<input name="mobile" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" value="' + esc(localStorage.getItem('dl_mobile') || '') + '"></label>' +
        '<div class="apkm-actions">' +
          '<button type="button" class="apkm-btn" data-close>Close</button>' +
          '<button type="submit" class="apkm-btn dlg-go">Send number</button>' +
        '</div>' +
      '</form>'
    );
    var form = body.querySelector('.dlg-contact');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.firm.value.trim(), m = form.mobile.value.trim();
      var old = form.querySelector('.dlg-err');
      if (old) old.remove();
      if (m.replace(/\D/g, '').length < 10) {
        form.insertAdjacentHTML('afterbegin', '<p class="dlg-err">Please enter a 10-digit mobile number.</p>');
        return;
      }
      localStorage.setItem('dl_firm', f);
      localStorage.setItem('dl_mobile', m);
      form.querySelector('.dlg-go').disabled = true;
      fetch(SCRIPT_URL, {
        method: 'POST',
        body: JSON.stringify({ kind: 'contact', credential: credential, app: current.app, firm: f, mobile: m, ua: navigator.userAgent })
      })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (!res.ok) throw new Error(res.error || '');
          form.innerHTML = '<p class="dlg-text">Thank you. We will call you on <strong>' + esc(m) + '</strong> to help with setup.</p>' +
            '<div class="apkm-actions"><button type="button" class="apkm-btn" data-close>Close</button></div>';
        })
        .catch(function (err) {
          form.querySelector('.dlg-go').disabled = false;
          form.insertAdjacentHTML('afterbegin', '<p class="dlg-err">' + esc(err.message || 'Could not send. Please try again.') + '</p>');
        });
    });
    var link = body.querySelector('.apkm-link');
    // "Save link as" on a PC, and a phone's press-and-hold "Download link",
    // fetch the address without opening it, so they save Drive's warning
    // page (a few KB of HTML, named "download") instead of the file. The
    // link is for tapping or clicking only.
    link.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    link.focus();
  }

  document.querySelectorAll('a.js-dl').forEach(function (anchor) {
    anchor.addEventListener('click', function (e) {
      e.preventDefault();
      open(anchor);
    });
  });
  // An in-app update lands on #download-<app>: open that download straight away.
  var m = /^#download-([a-z0-9-]+)$/.exec(location.hash);
  if (m) {
    var a = document.querySelector('a.js-dl[data-app="' + m[1] + '"]');
    if (a) {
      a.scrollIntoView({ block: 'center' });
      open(a);
    }
  }
})();
