// Decides which TCCC item a file belongs to, from its name and the folders above it.
// Runs in the browser, and in Node for tests.
//
// Handover forms always go to B14 Others, whatever else their name mentions.
// Order of trust for the rest:
//   1. a clear phrase or document code in the file name  (C900-CON-OMM-0111 → B4)
//   2. the outermost folder that clearly names one item   ("7.BCA Submission Records" → B13,
//      even inside its subfolder "ERSS additional drawings")
//   3. a loose hint in a folder name, then in the file name ("... drawing.pdf" → B5)
// If none of these gives a single answer, the file is left for a person to place.
(function (root) {
  const CLEAR = [
    ['b1', /\bPE\b.{0,25}cert|professional engineer|certificate of supervision/i],
    ['b2', /\bspares?\b/i],
    ['b3', /warrant(y|ies)|guarantee/i],
    ['b4', /\bO\s?&\s?M\b|\bOMM?\b|operations?.{0,8}maintenance/i],
    ['b5', /as[\s_-]?built/i],
    ['b6', /commissioning|\bT\s?&\s?C\b/i], ['b6', /\b[SF]AT\b/],
    ['b7', /\btraining\b|[-_]TM[-_]|\bTM\b(?= for)/i],
    ['b8', /outstanding works?|\bHOTO\b|\bdefects?\b(?!\s*liab)|\bsnag|comment sheets?/i],
    ['b9', /\bDLP\b|defects? liability/i],
    ['b10', /\bQA\s?[\/_&-]?\s?QC\b/i],
    ['b11', /licen[cs]e.{0,8}cert|software.{0,8}licen[cs]e/i],
    ['b12', /\bFCDD\b|(post|final) contract doc/i],
    ['b13', /\bTOP\b|\bCSC\b|\bNOA\b|\bBCA\b/], ['b13', /occupation permit|statutory|\bpermits?\b/i]
  ];
  const LOOSE = [
    ['b4', /\bmanual\b/i],
    ['b5', /\bdrawings?\b|\bdwgs?\b|\.(dwg|dxf|nwd|rvt|ifc)$/i],
    ['b6', /\btest (report|record|cert)/i],
    ['b11', /\blicen[cs]es?\b/i]
  ];
  const HANDOVER_FORM = /\bhand[\s-]?over[\s-]?forms?\b/i;
  const JUNK = /^(thumbs\.db|desktop\.ini|\.ds_store|~\$.*)$/i;
  // Underscores count as letters in \b, so treat them as spaces.
  const matches = (rules, text) => rules.filter(([, re]) => re.test(text.replace(/_/g, ' '))).map(([id]) => id);
  const unique = ids => [...new Set(ids)];

  function sortFile(name, folders) {
    const forms = [...folders, name].find(text => HANDOVER_FORM.test(text.replace(/_/g, ' ')));
    if (forms) return { item: 'b14', why: forms === name ? 'file name' : `folder “${forms}”` };
    const own = unique(matches(CLEAR, name));
    if (own.length === 1) return { item: own[0], why: 'file name' };
    for (const rules of [CLEAR, [...CLEAR, ...LOOSE]]) {
      for (const folder of folders) {
        const hits = unique(matches(rules, folder));
        if (hits.length === 1) return { item: hits[0], why: `folder “${folder}”` };
      }
    }
    const hint = unique(matches(LOOSE, name));
    if (hint.length === 1) return { item: hint[0], why: 'file name' };
    return { item: null, why: 'no clear match' };
  }

  // Which row of an attachment sheet a file belongs to: by document number if the row
  // has one ("Air compressors (CON 0102A)"), otherwise by the words they share.
  const COMMON = new Set(['a', 'an', 'and', 'at', 'the', 'of', 'for', 'system', 'gate', 'ramp', 'temporary', 'permit']);
  const stem = w => w.replace(/(ed|ing|s)$/, '');
  const words = text => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  function fitsLine(line, name, folder) {
    const number = line.match(/\bCON (\d+)/);
    if (number) return new RegExp(`(^|\\D)${number[1]}(\\D|$)`).test(name);
    const text = `${name} ${folder}`, found = new Set(words(text).map(stem));
    if (/non.?fire/i.test(text) !== /non.?fire/i.test(line)) return false;
    const short = line.match(/\(([A-Z]{2,})\)/);
    if (short && found.has(stem(short[1].toLowerCase()))) return true;
    const wanted = [...new Set(words(line.replace(/\(.*?\)/g, '')).filter(w => !COMMON.has(w)).map(stem))];
    const hits = wanted.filter(w => found.has(w)).length;
    return hits > 0 && hits >= (wanted.length <= 2 ? wanted.length : Math.ceil(wanted.length * 0.6));
  }

  const api = { fitsLine, sortFile, isJunk: name => JUNK.test(name) };
  if (typeof module === 'object') module.exports = api; else root.Sorter = api;
})(this);
