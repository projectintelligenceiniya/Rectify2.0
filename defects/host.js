/* Links the Rectify defect module to the TCCC app around it. The module itself is the original Rectify;
 * nothing here changes how defects work. Opened on its own, the module runs exactly as before.
 *
 * From the app:   { type: 'role', role, saveInParent }      which role is signed in
 *                 { type: 'register', file, discipline }    open the upload screen with this file
 * To the app:     { type: 'ready' | 'role' | 'summary' | 'save' } */
(function () {
  'use strict';
  const DT = window.DT,
    U = DT.U;
  if (window.parent === window) return;
  document.documentElement.classList.add('embedded');

  const ROLE = { lta: 'lta', contractor: 'contractor', operator: 'stel', admin: 'admin' };
  const APP_ROLE = { lta: 'lta', contractor: 'contractor', stel: 'operator', admin: 'admin' };
  const tell = (message) => window.parent.postMessage(Object.assign({ from: 'defects' }, message), '*');
  let role = null,
    roleKnown;
  const waitForRole = new Promise((res) => (roleKnown = res));
  let screenShown;
  const waitForScreen = new Promise((res) => (screenShown = res));

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.type === 'role') {
      role = ROLE[e.data.role];
      if (e.data.saveInParent) useParentToSave();
      roleKnown();
    } else if (e.data.type === 'register') waitForScreen.then(() => openRegister(e.data.file, e.data.discipline));
  });

  /* Sign in with the role chosen in the app. Within a role (LTA Civil or E&M, Contractor A or B) the last account is kept. */
  const saved = DT.auth.current;
  DT.auth.current = () => {
    const last = saved();
    return last && last.role === role ? last : DT.auth.users().find((u) => u.role === role) || null;
  };
  const init = DT.store.init;
  DT.store.init = async () => {
    await init();
    await waitForRole;
  };
  const signIn = DT.auth.signIn;
  DT.auth.signIn = async (email, password) => {
    const user = await signIn(email, password);
    if (user.role !== role) {
      role = user.role;
      tell({ type: 'role', role: APP_ROLE[role] });
    }
    return user;
  };

  /* The certificate shows how many defects are open, across every discipline and contractor.
   * The module's own made-up sample defects are not counted. */
  const reload = DT.app.reload;
  DT.app.reload = async () => {
    await reload();
    const s = DT.domain.summarize(DT.domain.deriveAll(Array.from(DT.state.raw.values()).filter((d) => !d.sample), U.isoToday(), DT.state.contractors));
    tell({ type: 'summary', total: s.total, open: s.open, safetyOpen: s.safetyOpen });
  };

  const render = DT.app.render;
  DT.app.render = () => {
    render();
    screenShown();
  };

  function openRegister(file, discipline) {
    if (!DT.auth.can('upload')) return DT.ui.toast('Only the Operator (STEL) and Admin can upload a register.', 'error');
    DT.views.upload.open();
    const tabs = U.$$('.disc-tabs button');
    const index = DT.domain.DISCIPLINES.findIndex((d) => d.id === discipline);
    if (tabs[index]) tabs[index].click();
    const input = U.$('#file'),
      files = new DataTransfer();
    files.items.add(file);
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* Some hosts do not let an embedded page save or print, so the app around it does the saving. */
  function useParentToSave() {
    U.download = (blob, name) => tell({ type: 'save', blob, name });
    DT.exporter.print = async () => DT.ui.toast('The PDF report needs the server version. Excel and CSV work here.', 'error');
  }
  tell({ type: 'ready' });
})();
