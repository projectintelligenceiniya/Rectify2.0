const test = require('node:test');
const assert = require('node:assert/strict');
const { sortFile, isJunk, fitsLine } = require('../sorter');

// Patterns taken from real handover folders; contract numbers and systems are changed.
const CASES = [
  ['b4', 'C900-CON-O&M-0112-.pdf', ['2.OMM manual & Training Material', 'OMM']],
  ['b4', 'C900-CON-OM-0103-.pdf', ['2.OMM manual & Training Material']],
  ['b4', 'C900-CON-OMM-0111 (Rev._,A&B).pdf', ['2.OMM manual & Training Material', 'OMM']],
  ['b7', 'C900-CON-TM-0111- TM for Sliding Gate (Rev.B).pdf', ['2.OMM manual & Training Material', 'TM']],
  ['b7', 'C900-CON-TM-0113 (Rev. B&C).pdf', ['2.OMM manual & Training Material', 'TM']],
  ['b7', 'Attendance.pdf', ['2.OMM manual & Training Material', 'TRAINING AND DEMO DOCUMENTS', '1. CLASSROOM TRAINING & HANDOVER']],
  ['b5', 'C900-DAW-0115 Non Fire rated Panels.pdf', ['3.As-built drawings', 'DEMOUNTABLE PANEL']],
  ['b5', 'C900-DEM-0114- Compressed Air System As-Built Drawing.pdf', ['Mixed']],
  ['b10', 'QAQC certification for Compressed Air.pdf', ['5.TCCC forms', 'QA/QC certification']],
  ['b6', 'Report 1.pdf', ['5.TCCC forms', 'Testing & Commissioning records', 'Fire Hydrant System']],
  ['b13', 'TS2025-00001-TOP--SAMPLE (2).pdf', ['5.TCCC forms', 'Temporary occupation permit (Civil)']],
  ['b9', 'Letter.pdf', ['5.TCCC forms', 'Defect liability periods']],
  ['b8', 'List.xlsx', ['5.TCCC forms', 'Outstanding works']],
  ['b11', 'SCADA.pdf', ['5.TCCC forms', 'Software Licence certificates']],
  ['b13', '01-02_20200101_C900 Approved Dwgs.pdf', ['7.BCA Submission Records', 'ST-004--ERSS and I&M']],
  ['b13', 'NOA A0001-ST04 01-Jan-2020.pdf', ['7.BCA Submission Records', 'ST-004']],
  ['b13', 'ZT900CWD-SO0001-.pdf', ['7.BCA Submission Records', 'ST-014__ERSS additional drawings']],
  ['b13', 'ZT900-TMP0001-.pdf', ['7.BCA Submission Records', 'ST-050 O&M Building']],
  ['b8', 'Station 03072025 HOTO (AB) Admin.xlsx', ['1.HOTO comment sheets', '20260316']],
  ['b8', 'Station defect list on 03 Sep 2025.xlsx', []],
  ['b2', 'Spare parts list.xlsx', []],
  ['b3', 'Roof waterproofing warranty.pdf', []],
  ['b12', 'Final Contract Documents.pdf', []],
  ['b1', 'PE Certificate - depot structure.pdf', []],
  ['b5', 'Layout_drawing.dwg', []],
  ['b14', 'Form A.pdf', ['4.Handover forms', 'Stabling', '20260722']],
  ['b14', 'O&M building defects.pdf', ['4.Handover forms', 'Stabling']],
  ['b14', 'Handover_form_Stabling.pdf', []],
  [null, 'Stop valve photo.jpg', []],
  [null, 'C900 Master.zip', ['2.OMM manual & Training Material', 'NWD']]
];

test('sorts files the way a document controller would', () => {
  for (const [expected, name, folders] of CASES) assert.equal(sortFile(name, folders).item, expected, `${folders.join('/')}/${name}`);
});
test('ignores system files', () => {
  assert.ok(isJunk('Thumbs.db') && isJunk('~$list.xlsx'));
  assert.ok(!isJunk('Thumbs up.pdf'));
});
test('matches files to the rows of an attachment sheet', () => {
  const fits = (line, name, folder = '') => fitsLine(line, name, folder);
  assert.ok(fits('Air compressors (CON 0102A)', 'C900-CON-OM-0102-.pdf'));
  assert.ok(!fits('Air compressors (CON 0102A)', 'C900-CON-OM-0103-.pdf'));
  assert.ok(fits('Compressed air system', 'QAQC certification for Compressed Air (Supplier).pdf'));
  assert.ok(!fits('Air compressors', 'QAQC certification for Compressed Air (Supplier).pdf'));
  assert.ok(fits('Fall arrest system (FAS)', 'QAQC certification for FAS (Supplier).pdf'));
  assert.ok(fits('Fire hydrant', 'Report 1.pdf', 'Testing & Commissioning records/Fire Hydrant System (Supplier)'));
  assert.ok(fits('Non-fire-rated roller shutter', 'Non fire rated roller shutter.pdf'));
  assert.ok(!fits('Fire-rated roller shutter', 'Non fire rated roller shutter.pdf'));
  assert.ok(fits('Temporary occupation permit', 'Letter.pdf', 'Temporary occupation permit (Civil)'));
  assert.ok(!fits('Temporary fire permit', 'Letter.pdf', 'Temporary occupation permit (Civil)'));
});
