// Ten made-up contracts, shaped like the sample certificate, each in a different situation.
// `moves` lists the workflow moves of each item in order; a move with a reason is [name, reason].
// `files` are what the Contractor uploads. `expect` is written by hand, not worked out by the app:
//   steps     the step each item must be on ('na' is Not Applicable)
//   detail    the text shown for an item's rows
//   operator  how many files the Operator must be able to see
//   state     the heading above the workflow
const ITEMS = Array.from({ length: 14 }, (_, n) => `b${n + 1}`);
const row = (text, remark = '') => ({ text, remark });
const yes = (...rows) => ({ attached: 'yes', rows: rows.map(r => (typeof r === 'string' ? row(r) : r)) });
const no = () => ({ attached: 'no', rows: [] });
const every = (value, except = {}) => ({ ...Object.fromEntries(ITEMS.map(id => [id, value])), ...except });

const TO_CONTRACTOR = ['send'], TO_CHECK = ['send', 'submit'], TO_REVIEW = [...TO_CHECK, 'release'], TO_DONE = [...TO_REVIEW, 'accept'];
const DIRECT = ['skip'], DIRECT_DONE = ['skip', 'accept'];

// The usual sheet of a depot contract, as in the sample. `ends` is the end of the defect liability period.
const depot = (ends, changes = {}) => ({
  b1: yes(row('Professional Engineer Certificate of Supervision', 'Transmittal Number: XXX')), b2: yes('NIL'), b3: no(),
  b4: yes('Metal doors (CON 0101)', 'Air compressors (CON 0102)', 'Fire hydrant system (CON 0103)'),
  b5: yes('As-built drawings'), b6: yes('Air compressors', 'Fire hydrant'), b7: yes('Air compressors', 'Lifting equipment'),
  b8: yes('List of outstanding works'), b9: { ...yes('Defect liability period'), ends },
  b10: yes('Compressed air system', 'Fall arrest system (FAS)'), b11: yes('NIL'), b12: no(),
  b13: yes('Temporary occupation permit', 'Temporary fire permit'), b14: no(), ...changes
});
const depotFiles = {
  b1: ['PE certificate of supervision.pdf'], b4: ['CON 0101 Metal doors manual.pdf', 'CON 0102 Air compressors manual.pdf', 'CON 0103 Fire hydrant manual.pdf'],
  b5: ['As-built drawings set 1.pdf', 'As-built drawings set 2.pdf'], b6: ['Air compressors T&C record.pdf', 'Fire hydrant T&C record.pdf'],
  b7: ['Air compressors training.pdf', 'Lifting equipment training.pdf'], b8: ['Outstanding works list.pdf'],
  b10: ['QAQC Compressed air system.pdf', 'QAQC Fall arrest system.pdf'], b13: ['Temporary occupation permit.pdf', 'Temporary fire permit.pdf']
};
const DEPOT_FILE_COUNT = 15;
const depotMoves = (path, direct) => ({ ...Object.fromEntries(Object.keys(depotFiles).map(id => [id, path])), b2: direct, b9: direct, b11: direct });
const depotSteps = (step, direct) => every(step, { b2: direct, b9: direct, b11: direct, b3: 'na', b12: 'na', b14: 'na' });
const header = (contract, title, contractor, seq = '01') => ({ contract, seq, title, contractor });

module.exports = [
  {
    about: 'Just created, nothing ticked',
    certificate: { ...header('M101', 'North Depot', 'Alpha Builders Pte Ltd'), items: {} },
    files: {}, moves: {},
    expect: { steps: every('setup'), detail: { b1: 'Not ticked yet' }, operator: 0, state: 'In preparation' }
  },
  {
    about: 'Half set up by LTA, sheets still blank',
    certificate: { ...header('M102', 'East Viaduct', 'Bravo Civil Pte Ltd', ''), items: { b1: yes('PE certificate'), b2: yes('NIL'), b3: no(), b4: yes(), b9: yes(), b12: no() } },
    files: {}, moves: { b2: DIRECT },
    expect: { steps: every('setup', { b2: 'review', b3: 'na', b12: 'na' }), detail: { b1: '0 of 1 rows have files', b2: 'Nil', b4: 'Sheet still blank', b9: 'No end date yet' }, operator: 0, state: 'In preparation' }
  },
  {
    about: 'With the Contractor, files arriving',
    certificate: { ...header('M103', 'South Station', 'Charlie Engineering Pte Ltd'), items: depot('2028-03-31') },
    files: { b4: ['CON 0102 Air compressors manual.pdf'], b5: ['As-built drawings A.pdf'], b7: ['Lifting equipment training.pdf'] },
    moves: depotMoves(TO_CONTRACTOR, DIRECT),
    expect: { steps: depotSteps('submit', 'review'), detail: { b4: '1 of 3 rows have files', b5: 'All files in', b6: '0 of 2 rows have files', b7: '1 of 2 rows have files', b9: 'Ends 31 March 2028' }, operator: 0, state: 'In preparation' }
  },
  {
    about: 'Everything submitted, LTA checking',
    certificate: { ...header('M104', 'West Depot', 'Delta Construction Pte Ltd'), items: depot('2028-06-30') },
    files: depotFiles, moves: depotMoves(TO_CHECK, DIRECT),
    expect: { steps: depotSteps('check', 'review'), detail: { b4: 'All files in', b10: 'All files in', b13: 'All files in' }, operator: 0, state: 'In preparation' }
  },
  {
    about: 'Everything released, Operator reviewing',
    certificate: { ...header('M105', 'Central Interchange', 'Echo Rail Pte Ltd'), items: depot('2028-09-30') },
    files: depotFiles, moves: depotMoves(TO_REVIEW, DIRECT),
    expect: { steps: depotSteps('review', 'review'), detail: { b6: 'All files in' }, operator: DEPOT_FILE_COUNT, state: 'In preparation' }
  },
  {
    about: 'Everything accepted, ready to sign',
    certificate: { ...header('M106', 'Harbour Tunnel', 'Foxtrot Tunnelling Pte Ltd'), scope: 'Tunnel section 1\nand ventilation building', items: depot('2028-12-31') },
    files: depotFiles, moves: depotMoves(TO_DONE, DIRECT_DONE),
    expect: { steps: depotSteps('done', 'done'), detail: { b9: 'Ends 31 December 2028' }, operator: DEPOT_FILE_COUNT, state: 'Ready for signatures' }
  },
  {
    about: 'Mixed progress, with items returned both ways and reopened',
    certificate: { ...header('M107', 'Airport Link', 'Golf Infrastructure Pte Ltd'), items: depot('2027-12-31') },
    files: depotFiles,
    moves: {
      b1: TO_DONE, b2: DIRECT_DONE, b4: [...TO_CHECK, ['returnToContractor', 'CON 0103 is the wrong revision']], b5: [...TO_REVIEW, ['returnToLta', 'Drawing 12 is missing']],
      b6: [...TO_DONE, ['reopen', 'New test record received']], b7: TO_REVIEW, b8: TO_CONTRACTOR, b9: DIRECT,
      b10: [...TO_CHECK, ['returnToContractor', 'FAS certificate has expired'], 'submit', 'release', 'accept'], b13: TO_CHECK
    },
    expect: {
      steps: { b1: 'done', b2: 'done', b3: 'na', b4: 'submit', b5: 'check', b6: 'check', b7: 'review', b8: 'submit', b9: 'review', b10: 'done', b11: 'setup', b12: 'na', b13: 'check', b14: 'na' },
      detail: { b4: 'All files in' }, reason: { b4: 'CON 0103 is the wrong revision', b5: 'Drawing 12 is missing', b6: 'New test record received' },
      operator: 9, state: 'In preparation'
    }
  },
  {
    about: 'A long sheet, with symbols and other scripts in the text',
    certificate: {
      ...header('M108/A-2', 'Depot "B" & <Workshop> 车厂', "O'Hotel & Sons (S) Pte Ltd"),
      items: depot('2028-01-31', { b4: yes(...Array.from({ length: 60 }, (_, n) => `Equipment ${n + 1} <b>& "spare"</b> (CON ${2001 + n})`)), b14: yes('Handover form — Größe ½ "A" & 移交') })
    },
    files: { b4: ['CON 2001 manual.pdf', 'CON 2030 manual & parts.pdf', 'CON 2060 manual.pdf'], b14: ['Handover form 移交 & "A".pdf'] },
    moves: { b4: TO_CONTRACTOR, b14: TO_REVIEW },
    expect: { steps: every('setup', { b3: 'na', b12: 'na', b4: 'submit', b14: 'review' }), detail: { b4: '3 of 60 rows have files', b14: 'All files in' }, operator: 1, state: 'In preparation' }
  },
  {
    about: 'A small contract, almost everything Not Applicable or NIL',
    certificate: { ...header('M109', 'Signage Replacement', 'India Works Pte Ltd', '02'), items: every(no(), { b2: yes('nil'), b5: yes('As-built drawings'), b11: yes('NIL.') }) },
    files: { b5: ['As-built signage.pdf'] }, moves: { b2: DIRECT_DONE, b5: TO_DONE, b11: DIRECT_DONE },
    expect: { steps: every('na', { b2: 'done', b5: 'done', b11: 'done' }), detail: { b2: 'Nil', b11: 'Nil' }, operator: 1, state: 'Ready for signatures' }
  },
  {
    about: 'Liability period over, and one file stopped by screening',
    certificate: { ...header('M110', 'Bus Interchange', 'Juliet Projects Pte Ltd', '03'), items: depot('2026-06-30') },
    files: { ...depotFiles, b13: ['Temporary occupation permit.pdf', 'Temporary fire permit.pdf', 'Permit register.docm'] }, blocked: ['Permit register.docm'],
    moves: { ...depotMoves(TO_DONE, DIRECT_DONE), b13: TO_REVIEW },
    expect: { steps: { ...depotSteps('done', 'done'), b13: 'review' }, detail: { b9: 'Ended 30 June 2026' }, operator: DEPOT_FILE_COUNT, state: 'In preparation' }
  }
];
