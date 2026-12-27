/* ============================================================
   BACKUP KEY — makes the recovery phrase for the off-PC copy (backup-copy.js).
   The owner runs it, in their own terminal:

     node helper/backup-key.js              refuses when a key is already saved
     node helper/backup-key.js --replace    a new phrase; older copies still need the older one

   It shows a new phrase once, asks for it back, and only then saves the PUBLIC
   key to backup-key.json in the helper's home. The phrase and the private key
   are never written anywhere: lose the phrase and the copies cannot be opened.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), readline = require('readline');
const R = require('../scripts/restore-backup.js');
const { KEY_FILE } = require('./backup-copy.js');

const CLEAR = '\x1b[2J\x1b[3J\x1b[H';   // screen and scrollback, so the phrase does not stay there

/* o: { home, replace, say(text), ask(question) → Promise of a line, clear() } → true when a key was saved */
async function makeKey(o) {
  const file = path.join(o.home, KEY_FILE), had = fs.existsSync(file);
  if (had && !o.replace) {
    o.say('A backup key is already saved. To make a new phrase: node helper/backup-key.js --replace');
    o.say('Copies made before that still open only with the older phrase, so keep it.');
    return false;
  }
  const phrase = R.makePhrase();
  o.say('Your recovery phrase. Write it on paper or put it in your password manager, away from this PC.');
  o.say('It is shown once. Without it the copies on Google Drive cannot be opened by anyone.\n');
  o.say('    ' + phrase + '\n');
  if (had) o.say('Keep the older phrase too: copies made until now still need it.\n');
  await o.ask('Press Enter when you have it saved. The screen then clears.');
  o.clear();
  let right = false;
  for (let tries = 0; tries < 3 && !right; tries++) {
    try { right = R.readPhrase(await o.ask('Type the phrase back: ')) === R.readPhrase(phrase); if (!right) o.say('That is a different phrase.'); }
    catch (e) { o.say(e.message); }
  }
  o.clear();
  if (!right) { o.say('Nothing was saved. Run it again for a new phrase.'); return false; }
  const keys = R.keysFrom(phrase);
  fs.mkdirSync(o.home, { recursive: true });
  const text = JSON.stringify({ version: 1, publicKey: keys.publicRaw.toString('base64'), id: keys.id, made: new Date().toISOString() }, null, 2);
  if (!had) fs.writeFileSync(file, text, { flag: 'wx' });
  else { fs.writeFileSync(file + '.tmp', text); fs.renameSync(file + '.tmp', file); }
  o.say('Saved. From tonight the copy to Google Drive is made.' + (had ? ' Older copies still need the older phrase.' : ''));
  return true;
}

module.exports = { makeKey };

if (require.main === module) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log('Run this yourself in a terminal window: the phrase is only ever shown on a screen, never sent into a file or another program.');
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });
  rl.on('SIGINT', () => { process.stdout.write(CLEAR); process.exit(1); });
  makeKey({
    home: require('./config.js').home(), replace: process.argv.includes('--replace'),
    say: t => console.log(t), ask: q => new Promise(res => rl.question(q, res)), clear: () => process.stdout.write(CLEAR)
  }).then(ok => { rl.close(); process.exit(ok ? 0 : 1); }, e => { console.log('Not saved: ' + e.message); process.exit(1); });
}
