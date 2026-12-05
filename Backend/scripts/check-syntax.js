const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : entry.name.endsWith('.js') ? [path] : [];
  });
}
const targets = ['server.js', ...['src', 'test', 'scripts'].flatMap(files)];
for (const target of targets) execFileSync(process.execPath, ['--check', target], { stdio: 'pipe' });
console.log(`Syntax verified: ${targets.length} JavaScript files`);
