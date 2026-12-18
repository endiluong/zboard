#!/usr/bin/env node
// Turns the master password into the APP_PASSWORD_HASH line for .env. The password is asked for, not
// given on the command line, so it doesn't end up in the terminal's history. Nothing is saved.
//   node server/scripts/hash-password.js
//   docker exec -it zboard node scripts/hash-password.js
import readline from 'node:readline';
import { hashPassword, MAX_PASSWORD, MIN_PASSWORD } from '../src/password.js';

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

// Shows * for each character.
function ask(label) {
  return new Promise((resolve) => {
    const { stdin, stderr } = process;
    let typed = '';
    stderr.write(label);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    const onData = (chunk) => {
      const text = chunk.replace(/\x1b\[20[01]~/g, ''); // the marks some terminals put around a paste
      for (const ch of text) {
        if (ch === '\r' || ch === '\n') {
          stdin.off('data', onData);
          stdin.setRawMode(false);
          stdin.pause();
          stderr.write('\n');
          return resolve(typed);
        }
        if (ch === '\x03') {
          stdin.setRawMode(false);
          stderr.write('\n');
          process.exit(130);
        }
        if (ch === '\x7f' || ch === '\b') {
          if (typed) stderr.write('\b \b');
          typed = [...typed].slice(0, -1).join('');
        } else if (ch >= ' ') {
          typed += ch;
          stderr.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

let password;
if (process.stdin.isTTY) {
  password = await ask('New password: ');
  if (password !== (await ask('Again:        '))) fail('The two passwords are not the same. Nothing was made.');
} else {
  for await (const l of readline.createInterface({ input: process.stdin })) {
    password = l;
    break;
  }
}
if (!password || password.length < MIN_PASSWORD) fail(`Use at least ${MIN_PASSWORD} characters (20 or more from a password manager is best).`);
if (password.length > MAX_PASSWORD) fail(`Use at most ${MAX_PASSWORD} characters.`);

console.error('\nPut this line in .env and restart ZBoard:\n');
console.log(`APP_PASSWORD_HASH=${await hashPassword(password)}`);
process.exit(0);
