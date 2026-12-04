// `npm start` (and the Windows autostart): rebuild the app, then serve it.
// If the build fails, Dyzen still starts with the last good build in dist/.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], { stdio: 'inherit' });
if (build.status !== 0) {
  console.error(existsSync('dist/index.html') ? 'No se pudo compilar; sigo con la última versión.' : 'No se pudo compilar y no hay versión previa.');
}
console.log(`[${new Date().toLocaleString('es-AR')}] Iniciando Dyzen`);
await import('../server/index.js');
