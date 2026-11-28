// Injects version metadata (single source of truth: package.json + git) and copies the site to dist/.
const fs = require('fs'), cp = require('child_process');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const ref = process.env.GITHUB_REF_NAME || '';
if (/^v\d/.test(ref) && ref !== 'v' + pkg.version) { console.error(`Tag ${ref} does not match package.json ${pkg.version}`); process.exit(1); }
let id; try { id = cp.execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { id = (process.env.GITHUB_SHA || 'nogit').slice(0, 7); }
const log = fs.existsSync('CHANGELOG.md') ? fs.readFileSync('CHANGELOG.md', 'utf8') : '';
const sec = log.split(/^## /m).find(s => s.startsWith('[' + pkg.version + ']')) || '';
const info = { version: pkg.version, time: new Date().toISOString(), id, notes: sec.replace(/^.*\n/, '').trim() || 'No release notes for this version.' };
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('build-info.js', 'self.BUILD_INFO=' + JSON.stringify(info) + ';\n');
for (const f of ['index.html', 'app.js', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'build-info.js']) fs.copyFileSync(f, 'dist/' + f);
console.log('Built', info.version, id);
