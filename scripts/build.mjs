import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
await Promise.all(
  ['manifest.webmanifest', 'icons', 'diary.css'].map(
    path => cp(path, 'dist/' + path, { recursive: true })
  )
);
await build({
  entryPoints: ['family.js'],
  outfile: 'dist/family.js',
  bundle: true,
  target: 'chrome100',
  legalComments: 'linked'
});

const html = await readFile('index.html', 'utf8');
await writeFile('dist/index.html', html.replace('<!-- FAMILY_BUNDLE -->', '<script src="family.js"></script>'));
const worker = await readFile('sw.js', 'utf8');
await writeFile('dist/sw.js', worker.replace("'./index.html',", "'./index.html', './family.js',"));
