/* Rectify — Settings (Admin only) */
(function () {
  'use strict';
  const DT = window.DT,
    U = DT.U,
    D = DT.domain,
    UI = DT.ui,
    S = DT.state,
    esc = U.esc;
  const V = (DT.views.settings = {});

  const sec = (title, sub, body) => '<section class="card set-card"><header class="card-h"><h2>' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</header>' + body + '</section>';

  V.render = async (root) => {
    const set = D.settings;
    const usage = await DT.store.usage();
    const contractors = Array.from(S.contractors.values());
    const classTargets = D.CLASSES.map((c) => c.id).filter((x) => x !== 'Unclassified');
    const nSample = DT.app.sampleDefects().length;

    root.innerHTML =
      '<div class="page-head"><div><h1>Settings</h1><p class="lede">Master control for contractors, email addresses and how the register is read.</p></div></div>' +
      '<div class="settings">' +
      sec(
        'Contractors',
        'LTA assigns defects to these companies. Each company has its own login and sees only its own defects.',
        '<div class="hscroll"><table class="mini-table con-table"><thead><tr><th>Company</th><th>Email for notifications</th><th>Demo login</th><th class="r">Open defects</th><th></th></tr></thead><tbody>' +
          contractors.map((c) => '<tr data-cid="' + c.id + '"><td><input data-f="name" value="' + esc(c.name) + '" maxlength="60" aria-label="Company name"></td><td><input data-f="email" type="email" value="' + esc(c.email) + '" placeholder="name@company.com" aria-label="Email"></td><td><code>' + esc(c.login) + '</code></td><td class="r">' + DT.app.contractorWorkload(c.id) + '</td><td class="r"><button class="icon-btn sm" data-remove="' + c.id + '" aria-label="Remove ' + esc(c.name) + '">' + UI.icon('trash', 15) + '</button></td></tr>').join('') +
          '</tbody></table></div>' +
          (contractors.length ? '' : '<p class="muted small">No contractors yet. Add the first one below.</p>') +
          '<div class="add-row"><input id="newName" placeholder="Company name" maxlength="60" aria-label="New company name"><input id="newEmail" type="email" placeholder="Email (optional)" aria-label="New company email"><button class="btn sm" id="addCon">' + UI.icon('plus', 14) + 'Add contractor</button></div>' +
          '<p class="muted small">Demo logins accept any password. On the real server, each company can have several staff logins.</p>'
      ) +
      sec(
        'Team email addresses',
        'Where Rectify sends emails meant for the Operator and each LTA team.',
        '<div class="two">' + Object.keys(set.mailboxes).map((id) => '<label class="field"><span>' + esc(DT.auth.userById(id).name) + ' email</span><input data-mailbox="' + id + '" type="email" value="' + esc(set.mailboxes[id]) + '" placeholder="' + id + '-team@company.com"></label>').join('') + '</div>'
      ) +
      sec(
        'Classification wording',
        'Standardises the Classification column of the register. Anything else shows as Unclassified and is flagged.',
        '<div class="map2">' +
          Object.keys(set.classMap).map((k) => '<div class="map-row2"><input data-ck="' + esc(k) + '" class="k" value="' + esc(k) + '" aria-label="Wording"><span>' + UI.icon('right', 14) + '</span><select data-cv="' + esc(k) + '" aria-label="Counts as">' + classTargets.map((t) => '<option' + (set.classMap[k] === t ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select><button class="icon-btn sm" data-rmclass="' + esc(k) + '" aria-label="Remove">' + UI.icon('close', 14) + '</button></div>').join('') +
          '</div><button class="btn sm" id="addClass">' + UI.icon('plus', 14) + 'Add wording</button>'
      ) +
      sec('Ageing', 'Day limits for the “how long open defects have waited” chart (comma separated).', '<label class="field"><span>Bucket limits (days)</span><input id="sAge" value="' + esc(set.ageBuckets.join(', ')) + '"></label>') +
      sec(
        'Roles',
        'Who does what in the flow.',
        '<table class="mini-table"><thead><tr><th>Role</th><th>Does</th></tr></thead><tbody>' + Object.keys(DT.auth.ROLES).map((k) => '<tr><td><b>' + esc(DT.auth.ROLES[k].label) + '</b></td><td>' + esc(DT.auth.ROLES[k].blurb) + '</td></tr>').join('') + '</tbody></table>'
      ) +
      sec(
        'Data and privacy',
        'Where your data lives right now.',
        '<p class="muted">This copy keeps defects, photos and history <b>inside this browser only</b>. Nothing is sent to a server. ' + (usage ? 'Using ' + U.fmtBytes(usage.used) + ' of ' + U.fmtBytes(usage.quota) + '.' : '') + '</p>' +
          '<p class="muted small">' + (nSample ? 'The ' + U.plural(nSample, 'sample defect') + ' marked “Sample” are made up, to show how the app works. Removing them leaves every other defect as it is.' : 'Sample defects are 8 made-up defects, one in every stage of the flow, for showing how the app works.') + '</p>' +
          '<div class="btn-row">' + (nSample ? '<button class="btn" id="rmSample">Remove sample defects</button>' : '<button class="btn" id="addSample">Add sample defects</button>') + '<button class="btn danger" id="wipe">Delete all defects</button></div>'
      ) +
      sec('Keyboard shortcuts', '', '<div class="keys"><span><kbd>/</kbd> Search defects</span><span><kbd>U</kbd> Upload</span><span><kbd>Arrow keys</kbd> Previous / next defect</span><span><kbd>Esc</kbd> Close</span><span><kbd>Shift</kbd>+click Add a sort column</span></div>') +
      '</div>';

    const box = U.$('.settings', root);
    const rerender = () => V.render(root);
    const saveSettings = async (again) => {
      await DT.app.saveSettings();
      await DT.app.reload();
      if (again) rerender();
      UI.toast('Saved', 'success');
    };
    const guard = async (fn) => {
      try {
        await fn();
      } catch (e) {
        UI.toast(e.message, 'error');
        rerender();
      }
    };

    box.addEventListener('change', (e) =>
      guard(async () => {
        const t = e.target;
        const row = t.closest('tr[data-cid]');
        if (row) {
          const c = S.contractors.get(row.dataset.cid);
          const patch = t.dataset.f === 'name' ? { name: t.value, login: null } : { email: t.value };
          await DT.app.saveContractor(Object.assign({}, c, patch));
          UI.toast('Contractor saved', 'success');
          return rerender();
        }
        if (t.dataset.mailbox) {
          set.mailboxes[t.dataset.mailbox] = t.value.trim();
          return saveSettings();
        }
        if (t.id === 'sAge') {
          const n = t.value.split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0).sort((a, b) => a - b);
          if (n.length) set.ageBuckets = Array.from(new Set(n));
          return saveSettings(true);
        }
        if (t.dataset.cv) {
          set.classMap[t.dataset.cv] = t.value;
          return saveSettings();
        }
        if (t.dataset.ck) {
          const old = t.dataset.ck;
          const nk = D.norm(t.value);
          if (nk && nk !== old) {
            set.classMap[nk] = set.classMap[old];
            delete set.classMap[old];
          }
          return saveSettings(true);
        }
      })
    );

    box.addEventListener('click', (e) =>
      guard(async () => {
        const rm = e.target.closest('[data-remove]');
        if (rm) {
          const c = S.contractors.get(rm.dataset.remove);
          if (await UI.confirm({ title: 'Remove ' + c.name + '?', message: 'Their login stops working. Defects already closed keep their history.', confirmLabel: 'Remove', danger: true })) {
            await DT.app.removeContractor(c.id);
            rerender();
          }
          return;
        }
        if (e.target.closest('#addCon')) {
          await DT.app.saveContractor({ name: U.$('#newName', box).value, email: U.$('#newEmail', box).value });
          UI.toast('Contractor added', 'success');
          return rerender();
        }
        const rc = e.target.closest('[data-rmclass]');
        if (rc) {
          delete set.classMap[rc.dataset.rmclass];
          return saveSettings(true);
        }
        if (e.target.closest('#addClass')) {
          set.classMap['new wording ' + Object.keys(set.classMap).length] = 'Minor';
          return saveSettings(true);
        }
        if (e.target.closest('#rmSample') && (await UI.confirm({ title: 'Remove the sample defects?', message: 'The ' + U.plural(nSample, 'sample defect') + ', their photos, history and emails are removed. Every other defect stays as it is.', confirmLabel: 'Remove', danger: true }))) {
          await DT.app.removeSample();
          rerender();
          UI.toast('Sample defects removed');
          return;
        }
        if (e.target.closest('#addSample')) {
          await DT.app.addSample();
          rerender();
          UI.toast(U.plural(DT.app.sampleDefects().length, 'sample defect') + ' added', 'success');
          return;
        }
        if (e.target.closest('#wipe') && (await UI.confirm({ title: 'Delete all defects?', message: 'Every defect, photo, upload record and email stored in this browser is permanently removed. Contractors and settings are kept. This cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) {
          await DT.store.wipeDefects();
          await DT.app.reload();
          DT.app.render();
          UI.toast('All defects deleted');
        }
      })
    );
  };
})();
