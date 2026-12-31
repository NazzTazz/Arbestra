import { createInterface } from 'node:readline/promises';

import { loadConfig } from './config.js';
import { createDatabase } from './database/connection.js';
import { passwordResetLink } from './modules/auth/password-reset.js';

// Operator's tool: the link of an account, to hand over when the mail cannot
// reach its player. The address is read from the input, never from the command
// line, which the shell and the system keep.
const config = loadConfig();
if (!config.passwordReset) throw new Error('PASSWORD_RESET_SECRET and LOBBY_ORIGIN are required');
const input = createInterface({ input: process.stdin, output: process.stderr }),
  email = await input.question('Adresse e-mail du compte : ');
input.close();
const db = createDatabase(config.databaseUrl);
try {
  const found = await passwordResetLink(db, config.passwordReset, email);
  if (found) console.log(found.link);
  else {
    console.error('Aucun compte avec cette adresse.');
    process.exitCode = 1;
  }
} finally {
  await db.destroy();
}
