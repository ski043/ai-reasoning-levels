// /api/fonts: the fonts people upload, shared by everyone who uses this server.
import { existsSync } from 'node:fs';
import { MAX_FONT_BYTES } from './fonts/store.ts';
import { conflict, HttpError, notFound, readBody, refuse, sendEmpty, sendFile, sendJson } from './http.ts';
import { replenish } from './space.ts';
import type { Context, Route } from './routes.ts';
import type { UserFont } from './types.ts';

const TOO_LARGE = 'This font file is larger than 30 MB.';

function find({ app, params }: Context): UserFont {
  const font = app.fonts.get(params.key);
  if (!font) throw notFound('There is no font with this key.');
  return font;
}

async function upload(c: Context): Promise<void> {
  const { app, req, res } = c;
  if (Number(req.headers['content-length'] ?? 0) > MAX_FONT_BYTES) {
    refuse(req, res, 413, TOO_LARGE);
    return;
  }
  let data: Buffer;
  try {
    data = await readBody(req, MAX_FONT_BYTES);
  } catch (e) {
    if (e instanceof HttpError && e.status === 413) throw new HttpError(413, TOO_LARGE, e.headers);
    throw e;
  }
  sendJson(res, 201, await app.fonts.add(data, c.query.get('name')));
}

function remove(c: Context): void {
  const font = find(c);
  // check and delete without yielding, so no save can slip in between
  const users = c.app.projects.usersOfFont(font.key, 3);
  if (users.length) {
    throw conflict(`“${font.name}” is used in ${users.length > 1 ? 'the projects' : 'the project'} ${users.map((n) => `“${n}”`).join(', ')}. Choose another font there first.`);
  }
  c.app.fonts.remove(font.key);
  replenish();
  sendEmpty(c.res);
}

export const fontRoutes: Route[] = [
  { method: 'GET', path: '/api/fonts', run: (c) => sendJson(c.res, 200, { fonts: c.app.fonts.list() }) },
  { method: 'POST', path: '/api/fonts', run: upload },
  {
    method: 'GET', path: '/api/fonts/:key/file', run: async (c) => {
      const font = find(c);
      const file = c.app.fonts.file(font);
      if (!existsSync(file)) throw notFound('The file of this font is missing.');
      // the key is a print of the content: the file behind it never changes
      await sendFile(c.req, c.res, file, { type: `font/${font.ext}`, cache: 'private, max-age=31536000, immutable' });
    },
  },
  { method: 'DELETE', path: '/api/fonts/:key', run: remove },
];
