// A web page whose name points at this computer must not get at the projects (DNS rebinding).
import { request } from 'node:http';
import { hostname } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isOwnHost, readHosts } from '../src/server/hosts';
import { project } from './helpers/api';
import { startServer } from './helpers/server';

describe('names of this server', () => {
  it('are those that no web page can have', () => {
    const own = ['localhost', 'LOCALHOST:3000', 'localhost.:3000', 'app.localhost:3000', '127.0.0.1', '192.168.1.20:4000', '[::1]:3000', '[fe80::1]', hostname(), `${hostname()}:80`, 'studio.local:3000', 'studio.lan', 'nas.home.arpa:3000', 'host.docker.internal:3000', 'studio', 'rushes:3000', undefined, ''];
    const foreign = ['evil.example', 'evil.example:4846', 'localhost.evil.example', '127.0.0.1.evil.example', 'evil.example.', 'notlocalhost.com', 'mylocal.com', 'x.notlocal', 'lan.example', 'evil.arpa', '1.2.3', 'evil.example:', '[evil.example]'];
    expect(own.filter((h) => !isOwnHost(h, []))).toEqual([]);
    expect(foreign.filter((h) => isOwnHost(h, []))).toEqual([]);
  });
  it('can be more', () => {
    const list = readHosts(' video.example.com, Cut.Example.org:8080 ,,');
    expect(['video.example.com:443', 'VIDEO.example.com.', 'cut.example.org', 'example.com', 'a.video.example.com'].map((h) => isOwnHost(h, list))).toEqual([true, true, true, false, false]);
    expect([isOwnHost('evil.example', readHosts('*')), readHosts(undefined), readHosts('')]).toEqual([true, [], []]);
  });

  const ask = (port: number, method: string, path: string, headers: Record<string, string>, body = '') => new Promise<{ status: number; text: string }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) } }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => done({ status: res.statusCode!, text })); });
    req.on('error', fail);
    req.end(body);
  });

  it('are checked for every request', async () => {
    const server = await startServer({ env: { ALLOWED_HOSTS: 'video.example.com' } }), { port } = server;
    const evil = { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` };
    for (const [method, path, body] of [['GET', '/api/projects'], ['GET', '/'], ['GET', '/api/events'], ['OPTIONS', '/api/projects'], ['POST', '/api/projects', JSON.stringify(project())], ['POST', '/api/media?name=a.png', 'x']] as const) {
      const r = await ask(port, method, path, evil, body);
      expect([path, r.status, JSON.parse(r.text).error]).toEqual([path, 403, 'Rushes does not answer to the name evil.example. Open it with localhost or the IP address of its computer, or start it with ALLOWED_HOSTS=evil.example to allow this name.']);
    }
    expect(JSON.parse((await ask(port, 'GET', '/api/projects', { Host: `localhost:${port}` })).text)).toEqual({ projects: [] });
    for (const Host of [`127.0.0.1:${port}`, 'video.example.com']) {
      expect((await ask(port, 'POST', '/api/projects', { Host, Origin: `https://${Host}` }, JSON.stringify(project()))).status).toBe(201);
      expect((await ask(port, 'POST', '/api/projects', { Host, Origin: 'https://evil.example' }, JSON.stringify(project()))).status).toBe(403);
    }
    await server.stop();
  });
});
