// Screens every stored file before anyone can view, release or download it.
//
// basicCheck is a stand-in so the demo can show the workflow. It is NOT a malware
// scanner. In production, replace createScanner with the approved service (see
// CONNECTORS.md). Anything other than a clear pass must keep the file blocked.
const fs = require('fs/promises');

const EDGE = 1024 * 1024;
const PROGRAMS = /\.(exe|dll|msi|bat|cmd|com|scr|ps1|vbs|js|jar|apk|dmg|pkg|sh|hta|lnk)$/i;
const TEST_SIGNATURE = ['EICAR', 'STANDARD', 'ANTIVIRUS', 'TEST', 'FILE'].join('-');

function basicCheck(name, head, tail) {
  const starts = s => head.subarray(0, s.length).toString('latin1') === s;
  if (PROGRAMS.test(name) || starts('MZ') || starts('\x7fELF')) return 'Programs and scripts are not accepted.';
  if (/\.pdf$/i.test(name) && !starts('%PDF')) return 'The contents do not match a PDF file.';
  if (/\.(xlsx|xlsm|docx|docm|pptx|pptm|zip)$/i.test(name) && !starts('PK')) return 'The contents do not match the file type.';
  if (head.includes(TEST_SIGNATURE) || tail.includes(TEST_SIGNATURE)) return 'Matches the standard antivirus test file.';
  // Zip-based Office files list their parts at the end of the file.
  if (tail.includes('vbaProject.bin')) return 'Contains macros.';
  return '';
}

function createScanner() {
  return async function scan(name, path) {
    const file = await fs.open(path);
    try {
      const { size } = await file.stat();
      const read = async position => {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(Math.min(EDGE, size)), 0, Math.min(EDGE, size), position);
        return buffer.subarray(0, bytesRead);
      };
      const reason = basicCheck(name, await read(0), await read(Math.max(0, size - EDGE)));
      return { result: reason ? 'blocked' : 'passed', reason, by: 'Demo check' };
    } finally { await file.close(); }
  };
}

module.exports = { createScanner, basicCheck };
