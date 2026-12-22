// The blank TCCC certificate, and the rules for filling it in. Shared by the page and the server.
// It holds no contract details: those are typed in by LTA, one certificate per contract.
(function (root) {
  const FORM = {
    items: [
      ['PE Certificate of Supervision', 'Professional Engineer Certificate of Supervision'],
      ['Spares Provision', 'Listing of Spares Provision'],
      ['Warranties', 'List of items with Warranties / Extended Warranties / Guarantees'],
      ['O&M Manuals', 'O&M manuals (including Maintenance Manual for Specialist Structures and Architectural Features)'],
      ['As-built Drawings', 'As-built drawings'],
      ['Testing & Commissioning', 'Testing & Commissioning records'],
      ['Training Manuals', 'Training manuals'],
      ['Outstanding / Defect Module', 'Outstanding / Defect Module'],
      ['Defect Liability Periods', 'Defect liability periods'],
      ['QA/QC Certification', 'QA/QC certification'],
      ['Software Licences', 'Software Licence certificates'],
      ['Contract Documents (FCDD)', 'As-Built / Post / Final Contract Documents Delivery (FCDD) for System Design'],
      ['Temporary occupation permit (Civil)', 'Temporary occupation permit (Civil)'],
      ['Others', '* Others']
    ].map(([name, form], n) => ({ id: `b${n + 1}`, code: `B${n + 1}`, name, form })),
    signatures: [
      { side: 'LTA', position: 'Raised by' }, { side: 'The Operator', position: 'Recommended by' },
      { side: 'LTA', position: 'Recommended by' }, { side: 'The Operator', position: 'Transfer accepted by' },
      { side: 'LTA', position: 'Issued to Operator by' }
    ]
  };
  const MAX_ROWS = 100;
  const line = (value, max = 200) => String(value ?? '').replace(/[\x00-\x1f]+/g, ' ').trim().slice(0, max);
  const date = value => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '');

  // Keeps only the fields of the form, so nothing else can be stored. Also turns {} into a blank certificate.
  function clean(input = {}) {
    const items = {};
    for (const { id } of FORM.items) {
      const given = input.items?.[id] || {};
      const rows = (Array.isArray(given.rows) ? given.rows : []).slice(0, MAX_ROWS).map(r => ({ text: line(r?.text, 500), remark: line(r?.remark, 500) }));
      while (rows.length && !rows.at(-1).text && !rows.at(-1).remark) rows.pop();
      items[id] = { attached: ['yes', 'no'].includes(given.attached) ? given.attached : '', rows, ...(id === 'b9' && { ends: date(given.ends) }) };
    }
    return {
      contract: line(input.contract, 20).toUpperCase(), seq: line(input.seq, 10), title: line(input.title), contractor: line(input.contractor),
      scope: String(input.scope ?? '').trim().slice(0, 2000), items,
      signatures: FORM.signatures.map((_, n) => {
        const s = input.signatures?.[n] || {};
        return { name: line(s.name), designation: line(s.designation), date: date(s.date) };
      })
    };
  }

  const refuse = (status, message) => { throw Object.assign(new Error(message), { status }); };
  // Saves into `list` and returns the saved certificate. Without an id it is a new one.
  // `inUse(contract)`: files are filed under it. `mayUse(contract)`: the user may open it, or nobody owns it yet.
  function saveCertificate(list, id, input, { newId, user, inUse, mayUse }) {
    const existing = id ? list.find(c => c.id === id) || refuse(404, 'This certificate no longer exists.') : null;
    const next = clean(input);
    if (next.contract && !/^[A-Z0-9][A-Z0-9 ./-]*$/.test(next.contract)) refuse(400, 'A contract number can only have letters, numbers, spaces and . / -');
    if (existing?.contract && next.contract !== existing.contract && inUse(existing.contract)) {
      refuse(409, `Files are already filed under ${existing.contract}, so its contract number cannot be changed.`);
    }
    if (next.contract && list.some(c => c !== existing && c.contract === next.contract)) refuse(409, `${next.contract} already has a certificate. Open it from the list instead.`);
    if (next.contract && next.contract !== existing?.contract && !mayUse(next.contract)) refuse(403, 'Your account is not scoped to this contract.');
    const saved = { ...next, id: existing ? existing.id : newId(), updatedBy: user, updatedAt: new Date().toISOString() };
    if (existing) list[list.indexOf(existing)] = saved; else list.push(saved);
    return saved;
  }
  function deleteCertificate(list, id, inUse) {
    const at = list.findIndex(c => c.id === id);
    if (at < 0) refuse(404, 'This certificate no longer exists.');
    if (list[at].contract && inUse(list[at].contract)) refuse(409, 'Files are filed under this contract, so its certificate cannot be deleted.');
    list.splice(at, 1);
  }

  const api = { FORM, clean, saveCertificate, deleteCertificate };
  if (typeof module === 'object') module.exports = api; else root.Certificate = api;
})(this);
