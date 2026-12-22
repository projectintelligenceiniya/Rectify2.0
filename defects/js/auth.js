/* Rectify — sign-in and roles.
 * DEMO ONLY: the accounts below are not verified and anyone can use them.
 * For production, replace signIn / current / signOut with your identity provider (SSO, Azure AD …)
 * and enforce the same permissions on the server. The rest of the app only uses the functions below. */
(function () {
  'use strict';
  const DT = window.DT,
    U = DT.U,
    UI = DT.ui;
  const esc = U.esc;
  const A = (DT.auth = {});
  const SESSION_KEY = 'rectify.user';

  /* What each role may do outside the workflow. Workflow actions (assign, submit fix …) are in workflow.js.
   * `insights` = the Overview dashboard, defect age and summary figures in exports (not given to STEL). */
  A.ROLES = {
    admin: { label: 'Admin', blurb: 'Master control: contractors, settings and every action', can: ['upload', 'viewAll', 'imports', 'export', 'comment', 'settings', 'insights'] },
    stel: { label: 'Operator (STEL)', blurb: 'Uploads the Civil and E&M defect registers and accepts finished fixes', can: ['upload', 'viewAll', 'imports', 'export', 'comment'] },
    lta: { label: 'LTA', blurb: 'Reviews the defects of its discipline (Civil or E&M), assigns contractors and approves fixes', can: ['viewAll', 'imports', 'export', 'comment', 'insights'] },
    contractor: { label: 'Contractor', blurb: 'Fixes the defects assigned to their company', can: ['export', 'comment', 'insights'] },
  };

  /* One LTA account per discipline: its id is 'lta-' + the discipline id (see domain.js). */
  const FIXED_USERS = [
    { id: 'admin', name: 'Admin', role: 'admin', email: 'admin@demo.local' },
    { id: 'stel', name: 'Operator (STEL)', role: 'stel', email: 'stel@demo.local' },
  ].concat(DT.domain.DISCIPLINES.map((d) => ({ id: 'lta-' + d.id, name: 'LTA ' + d.label, role: 'lta', discipline: d.id, email: 'lta-' + d.id + '@demo.local' })));
  A.ltaFor = (discipline) => A.userById('lta-' + discipline);
  let contractorUsers = [];

  /* One login per contractor company. Called whenever the contractor list changes. */
  A.setContractors = (contractors) => {
    contractorUsers = contractors.map((c) => ({ id: 'contractor:' + c.id, name: c.name, role: 'contractor', contractorId: c.id, email: c.login }));
  };
  A.users = () => FIXED_USERS.concat(contractorUsers);
  A.userById = (id) => A.users().find((u) => u.id === id) || null;

  A.current = () => {
    try {
      return A.userById(localStorage.getItem(SESSION_KEY));
    } catch (e) {
      return null;
    }
  };
  A.signIn = async (email, password) => {
    const u = A.users().find((x) => x.email.toLowerCase() === String(email || '').trim().toLowerCase());
    if (!u) throw new Error('Use one of the demo accounts below.');
    if (!password) throw new Error('Enter any password to continue (demo).');
    try {
      localStorage.setItem(SESSION_KEY, u.id);
    } catch (e) {
      /* storage blocked: the session still works until the page is closed */
    }
    return u;
  };
  A.signOut = () => {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (e) {
      /* nothing to clear */
    }
  };
  A.can = (action) => {
    const u = DT.state.user;
    return !!(u && A.ROLES[u.role].can.includes(action));
  };
  A.roleLabel = (u) => (u.role === 'contractor' ? 'Contractor · ' + u.name : u.name);

  const tileText = (u) => {
    if (u.role === 'contractor') return 'Sees and fixes only this company’s defects';
    if (u.role === 'lta') return 'Reviews ' + DT.domain.disciplineById[u.discipline].label + ' defects, assigns contractors and approves fixes';
    return A.ROLES[u.role].blurb;
  };

  /* ---------- sign-in screen ---------- */
  A.renderLogin = (root, onDone) => {
    root.hidden = false;
    root.innerHTML =
      '<div class="login-card">' +
      '<div class="login-logo" style="--i:0">' + UI.logo(56, true) + '</div>' +
      '<h1 style="--i:1">Rectify</h1>' +
      '<form class="login-form" style="--i:3" novalidate>' +
      '<label class="field"><span>Email</span><input name="email" type="email" autocomplete="username" placeholder="name@company.com" required></label>' +
      '<label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" placeholder="Password" required></label>' +
      '<div class="login-err" role="alert"></div>' +
      '<button class="btn primary lg" type="submit">Sign in</button></form>' +
      '<div class="login-demo" style="--i:4"><p>Demo sign-in. Choose an account to look around.</p><div class="role-grid">' +
      A.users().map((u) => '<button type="button" class="role-tile" data-id="' + esc(u.id) + '"><span class="avatar">' + esc(U.initials(u.name)) + '</span><b>' + esc(u.name) + '</b><span>' + esc(tileText(u)) + '</span></button>').join('') +
      '</div></div>' +
      '<p class="login-foot" style="--i:5">Demo accounts are not secured. A production deployment replaces this screen with your organisation’s sign-in.</p></div>';
    const form = U.$('form', root),
      err = U.$('.login-err', root);
    const enter = (u) => {
      root.classList.add('leaving');
      setTimeout(() => {
        root.hidden = true;
        root.classList.remove('leaving');
        onDone(u);
      }, 380);
    };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      try {
        enter(await A.signIn(form.email.value, form.password.value));
      } catch (ex) {
        err.textContent = ex.message;
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
      }
    });
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('.role-tile');
      if (!t) return;
      const u = A.userById(t.dataset.id);
      enter(await A.signIn(u.email, 'demo'));
    });
  };
})();
