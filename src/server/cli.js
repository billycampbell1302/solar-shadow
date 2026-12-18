// cli.js - small helper for the shell scripts (run as the campbell user): node cli.js get-prop KEY | get-meta KEY | set-meta KEY VALUE | status
'use strict';
const host = require('./host');
const [cmd, k, v] = process.argv.slice(2);
host.open();
if (cmd === 'get-prop') process.stdout.write(host.propGet(k) || '');
else if (cmd === 'get-meta') process.stdout.write(host.meta(k) || '');
else if (cmd === 'set-meta') host.meta(k, v === undefined ? null : v);
else if (cmd === 'status') console.log(JSON.stringify({ mode: host.mode(), url: host.meta('public_url'), build: host.meta('build'), copied: host.meta('import_state'), join: host.meta('join_state') }, null, 1));
else { console.error('usage: get-prop | get-meta | set-meta | status'); process.exit(2); }
