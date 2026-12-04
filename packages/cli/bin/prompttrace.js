#!/usr/bin/env node
import('../dist/cli.js')
  .then(m => m.main(process.argv.slice(2)))
  .then(code => process.exit(typeof code === 'number' ? code : 0))
  .catch(err => { console.error(err); process.exit(1); });
