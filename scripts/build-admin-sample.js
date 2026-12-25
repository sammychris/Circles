// Puts the whole admin, with its sample data, in one file that opens on any phone or computer:
//   node scripts/build-admin-sample.js [where.html]
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'admin');
const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
const out = process.argv[2] || path.join(process.cwd(), 'circles-admin-sample.html');
// Always the sample, even when config.js has been filled in.
const script = (name) => (name === 'config.js' ? "window.CIRCLES_ADMIN = { url: '', key: '' };" : read(name)).replace(/<\/script/gi, '<\\/script');
const page = read('index.html')
  .replace('<link rel="stylesheet" href="style.css" />', () => `<style>\n${read('style.css')}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, name) => `<script>\n${script(name)}</script>`)
  .replace('<title>Circles admin</title>', '<title>Circles admin, sample</title>\n    <meta name="claude:search" content="A working admin area for a voice chat app, filled with made-up people. Shows a safety inbox with danger alerts and reports, people, hosts, messages and appeals, live rooms, groups, settings, a team page and a record of actions. Every button works on the sample data and nothing is saved." />');
fs.writeFileSync(out, page);
console.log(out);
