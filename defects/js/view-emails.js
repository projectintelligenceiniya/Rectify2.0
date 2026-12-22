/* Rectify — Emails: the notifications each workflow step produces.
 * In this browser-only build nothing is sent automatically: "Send" opens the message in the user's
 * email app, ready to send. Admin sees every message; everyone else sees the ones addressed to them. */
(function () {
  'use strict';
  const DT = window.DT,
    U = DT.U,
    UI = DT.ui,
    S = DT.state,
    N = DT.notify,
    esc = U.esc;
  const V = (DT.views.emails = {});
  let showSent = false;

  V.render = (root) => {
    const mine = S.outbox.filter((m) => N.visibleTo(m, S.user));
    const list = showSent ? mine : mine.filter((m) => !m.sentAt);
    const admin = S.user.role === 'admin';
    root.innerHTML =
      '<div class="page-head"><div><h1>Emails</h1><p class="lede">' +
      (admin ? 'Every email Rectify has prepared.' : 'Emails Rectify has prepared for ' + esc(S.user.name) + '.') +
      ' Press <b>Send</b> to open one in your email app, ready to go.</p></div><div class="head-actions"><div id="segSent"></div></div></div>' +
      '<div class="note-box">In this demo, emails are not sent automatically. When Rectify is hosted on your organisation’s server, these messages go out on their own at each step.</div>' +
      (list.length ? '<div class="mail-list">' + list.map(row).join('') + '</div>' : UI.empty('check', showSent || !mine.length ? 'No emails yet' : 'All caught up', showSent || !mine.length ? 'Emails appear here as defects move through the flow.' : 'Every email here has been opened for sending. Switch to “All” to see them.'));
    UI.segmented(U.$('#segSent', root), {
      value: showSent ? 'all' : 'unsent',
      options: [
        { id: 'unsent', label: 'To send', count: mine.filter((m) => !m.sentAt).length },
        { id: 'all', label: 'All', count: mine.length },
      ],
      onChange: (v) => {
        showSent = v === 'all';
        V.render(root);
      },
    });
    const box = U.$('.mail-list', root);
    if (box) box.addEventListener('click', (e) => onClick(e, root));
  };

  function row(m) {
    const name = N.nameOf(m, S.contractors);
    const address = N.addressOf(m, S.contractors);
    return (
      '<details class="mail' + (m.sentAt ? ' sent' : '') + '"><summary><span class="mail-to">' + UI.avatar(name) + '<span><b>' + esc(m.subject.replace(/^\[Rectify\] /, '')) + '</b><em>To ' + esc(name + (address ? ' <' + address + '>' : '')) + ' · ' + esc(U.fmtDateTime(m.at)) + '</em></span></span>' +
      (m.sentAt ? '<span class="tag" style="--c:#34c759">Opened ' + esc(U.fmtDateTime(m.sentAt)) + '</span>' : '') + UI.icon('down', 14) + '</summary>' +
      '<div class="mail-body"><pre>' + esc(m.body) + '</pre><div class="btn-row">' +
      (address
        ? '<a class="btn primary sm" data-send="' + m.id + '" href="' + esc(N.mailto(m, address)) + '">' + UI.icon('right', 14) + (m.sentAt ? 'Send again' : 'Send') + '</a>'
        : '<span class="muted small">No email address for ' + esc(name) + ' yet. ' + (S.user.role === 'admin' ? 'Add one in Settings.' : 'Admin can add one in Settings.') + '</span>') +
      (m.defectIds.length === 1 ? '<button class="btn sm" data-open="' + m.defectIds[0] + '">Open defect</button>' : '') +
      '</div></div></details>'
    );
  }

  async function onClick(e, root) {
    const send = e.target.closest('[data-send]');
    if (send) {
      /* the link itself opens the email app; record that it was opened */
      await DT.store.markSent(send.dataset.send, Date.now());
      await DT.app.reload();
      DT.app.paintBadges();
      setTimeout(() => V.render(root), 400);
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) {
      if (DT.app.findDefect(open.dataset.open)) DT.views.defects.openDefect(open.dataset.open);
      else UI.toast('That defect is not available to you.', 'error');
    }
  }
})();
