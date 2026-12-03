// WBR-509: render assets/covers/source/covers.html into one PNG per cover with headless Chrome.
// Usage: node scripts/render-covers.mjs [path-to-chrome]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const chrome = process.argv[2] || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(chrome)) throw new Error('Chrome not found at ' + chrome);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = pathToFileURL(path.join(root, 'assets/covers/source/covers.html')).href;

const covers = [
  { id: 'welcome-package', file: 'welcome-package-cover.png', size: '1600,900' },
  { id: 'library-book', file: 'library-book-cover.png', size: '1200,1600' },
  { id: 'vip-vault-recording', file: 'vip-vault-recording-cover.png', size: '1600,900' }
];

for (const c of covers) {
  const out = path.join(root, 'assets/covers', c.file);
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
    '--virtual-time-budget=4000', '--window-size=' + c.size, '--screenshot=' + out,
    source + '#' + c.id
  ], { stdio: 'ignore' });
  console.log('rendered', path.relative(root, out));
}
