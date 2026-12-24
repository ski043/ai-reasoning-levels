// For working on the editor: the server restarts and the page reloads when the code changes.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.env.PORT) || 3000;
const server = spawn(process.execPath, ['--watch', '--watch-preserve-output', path.join(root, 'server/index.ts')], { stdio: 'inherit', env: { ...process.env, PORT: String(port) } });
const web = await createServer({ configFile: path.join(root, 'web/vite.config.ts'), server: { port: port + 1 } });
await web.listen();
web.printUrls();
const stop = () => { server.kill(); void web.close().then(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', stop);
