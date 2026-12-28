// Puts the parts together into one page: node build.js
const fs = require('fs'), path = require('path'), src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
let page = src('app.html');
for (const [k, f] of [['ICONS', 'icons.js'], ['MODEL', 'model.js'], ['ENGINE', 'engine.js'], ['DRUMMER', 'drummer.js'], ['KITS', 'kits.js'], ['STY', 'sty.js'], ['DRUMS', 'drums.js'], ['OPEN', 'open.js'], ['APP', 'app.js'], ['WINDOW', 'window.js']]) page = page.replace(`/*${k}*/`, () => src(f));
// The Updates window shows this version and what changed in it and the ones before.
const version = require('./package.json').version, notes = fs.readFileSync(path.join(__dirname, 'CHANGES.md'), 'utf8').split(/^## /m).slice(1).map(p => { const [v, ...l] = p.split('\n'); return { v: v.trim(), list: l.filter(t => t.startsWith('- ')).map(t => t.slice(2).trim()) }; });
page = page.replace('/*NEWS*/', () => JSON.stringify({ version, notes }).replace(/</g, '\\u003c'));
fs.writeFileSync(path.join(__dirname, 'BeatLy.html'), page); console.log('BeatLy.html', page.length);
fs.writeFileSync(path.join(__dirname, 'desktop', 'app', 'index.html'), page.replace('<title>', `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';img-src data:;worker-src blob:;connect-src 'none'"><title>`));
