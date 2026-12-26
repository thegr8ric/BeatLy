// Makes the desktop program: npm run package -- win32 x64 | darwin arm64 | darwin x64
import { packager } from '@electron/packager'; import path from 'path'; import { fileURLToPath } from 'url'; import fs from 'fs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const { version, devDependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const [out] = await packager({ dir: path.join(here, 'app'), name: 'BeatLy', platform, arch, appVersion: version, electronVersion: devDependencies.electron, out: path.join(root, 'dist'), overwrite: true, asar: true, prune: false, icon: path.join(here, platform === 'darwin' ? 'icon.icns' : 'icon.ico'), appBundleId: 'app.beatly.desktop', appCategoryType: 'public.app-category.music', win32metadata: { CompanyName: 'BeatLy', FileDescription: 'BeatLy', ProductName: 'BeatLy' } });
const locales = path.join(out, 'locales'); if (fs.existsSync(locales)) for (const f of fs.readdirSync(locales)) if (!/^en-(US|GB)/.test(f)) fs.rmSync(path.join(locales, f));
console.log(out);
