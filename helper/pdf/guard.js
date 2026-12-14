/* The helper writes a piece only into a job's piece folder (Showsheet,
   Brochure...) and its Archive\. "..", look-alike prefixes ("Showsheet2")
   and relative paths are refused.
     insideJobPiece(file, jobAbs, dir) → true when file sits in dir or dir\Archive,
                                         and dir sits inside the job folder */
'use strict';

const path = require('path');

function insideJobPiece(file, jobAbs, dir) {
  if (!file || !jobAbs || !dir || !path.isAbsolute(file) || !path.isAbsolute(jobAbs) || !path.isAbsolute(dir)) return false;
  const low = p => path.resolve(p).toLowerCase();
  const job = low(jobAbs), d = low(dir), parent = path.dirname(low(file));
  if (d.indexOf(job + path.sep) !== 0) return false;
  return parent === d || parent === path.join(d, 'archive');
}

module.exports = { insideJobPiece };
