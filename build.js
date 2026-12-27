// Puts the parts together into one page: node build.js
const fs = require('fs'), path = require('path'), src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
let page = src('app.html');
for (const [k, f] of [['ICONS', 'icons.js'], ['MODEL', 'model.js'], ['ENGINE', 'engine.js'], ['DRUMMER', 'drummer.js'], ['KITS', 'kits.js'], ['STY', 'sty.js'], ['DRUMS', 'drums.js'], ['OPEN', 'open.js'], ['APP', 'app.js']]) page = page.replace(`/*${k}*/`, () => src(f));
fs.writeFileSync(path.join(__dirname, 'BeatLy.html'), page); console.log('BeatLy.html', page.length);
// The desktop program carries its own fonts, so it works without the internet.
const face = [500, 600].map(w => `@font-face{font-family:Poppins;font-weight:${w};src:url(fonts/Poppins-${w}.ttf)}`).join('');
fs.writeFileSync(path.join(__dirname, 'desktop', 'app', 'index.html'), page.replace(/<link rel="stylesheet"[^>]*>/, `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';font-src 'self';img-src data:;worker-src blob:;connect-src 'none'"><style>${face}</style>`));
