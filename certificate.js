// The TCCC certificate, laid out like the signed form. SAMPLE DATA: the contractor, document
// numbers, rows and dates are made up. Keep the real contract's version of this file out of any
// public repository. `lines` are the rows of each attachment sheet.
const CERTIFICATE = {
  contract: 'T301', title: 'EWL Rail Depot (sample)', contractor: 'Sample Main Contractor', number: 'TCCC / T301 / 01',
  items: [
    { code: 'B1', name: 'PE Certificate of Supervision', form: 'Professional Engineer Certificate of Supervision', sheet: 1,
      lines: ['Professional Engineer Certificate of Supervision'] },
    { code: 'B2', name: 'Spares Provision', form: 'Listing of Spares Provision', sheet: 2, lines: ['NIL'], remark: 'Sample remark.' },
    { code: 'B3', name: 'Warranties', form: 'List of items with Warranties / Extended Warranties / Guarantees' },
    { code: 'B4', name: 'O&M Manuals', form: 'O&M manuals (including Maintenance Manual for Specialist Structures and Architectural Features)', sheet: 3,
      lines: ['Metal doors (CON 0101)', 'Air compressors (CON 0102)', 'Fire hydrant system (CON 0103)', 'Lifting equipment (CON 0104)'] },
    { code: 'B5', name: 'As-built Drawings', form: 'As-built drawings', sheet: 4, lines: ['As-built drawings'] },
    { code: 'B6', name: 'Testing & Commissioning', form: 'Testing & Commissioning records', sheet: 5,
      lines: ['Air compressors', 'Compressed air system', 'Fire hydrant', 'Metal doors'] },
    { code: 'B7', name: 'Training Manuals', form: 'Training manuals', sheet: 6,
      lines: ['Air compressors', 'Fire hydrant system', 'Lifting equipment'] },
    { code: 'B8', name: 'Outstanding / Defect Module', form: 'Outstanding / Defect Module', sheet: 7, lines: ['List of outstanding works'] },
    { code: 'B9', name: 'Defect Liability Periods', form: 'Defect liability periods', sheet: 8, ends: '2027-06-30',
      lines: ['Defect liability period'], remark: 'Sample: ends on 30 June 2027.' },
    { code: 'B10', name: 'QA/QC Certification', form: 'QA/QC certification', sheet: 9,
      lines: ['Air compressors', 'Lifting equipment', 'Compressed air system', 'Fire hydrant system', 'Metal doors', 'Fall arrest system (FAS)'] },
    { code: 'B11', name: 'Software Licences', form: 'Software Licence certificates', sheet: 10, lines: ['NIL'] },
    { code: 'B12', name: 'Contract Documents (FCDD)', form: 'As-Built / Post / Final Contract Documents Delivery (FCDD) for System Design' },
    { code: 'B13', name: 'Temporary occupation permit (Civil)', form: 'Temporary occupation permit (Civil)', sheet: 11, lines: ['Temporary occupation permit', 'Temporary fire permit'] },
    { code: 'B14', name: 'Others', form: '* Others' }
  ],
  signatures: [
    { side: 'LTA', position: 'Raised by' }, { side: 'The Operator', position: 'Recommended by' },
    { side: 'LTA', position: 'Recommended by' }, { side: 'The Operator', position: 'Transfer accepted by' },
    { side: 'LTA', position: 'Issued to Operator by' }
  ]
};
const SHEET_REMARK = 'Transmittal Number: XXX. One set softcopy in a CD will be handed over.';
