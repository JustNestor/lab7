import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { program } from 'commander';
import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import pgPromise from 'pg-promise';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const methodNotAllowed = (allow) => (req, res) => {
  res.set('Allow', allow);
  throw new HttpError(405, 'Метод не підтримується');
};

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status ?? 500;
  if (status >= 500) console.error(err);
  const message = status >= 500 ? 'Внутрішня помилка сервера'
    : err.type === 'entity.parse.failed' ? 'Некоректний JSON' : err.message;
  res.status(status).json({ error: { status, message } });
}

function logger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    console.log(req.method, req.originalUrl, res.statusCode, `${Date.now() - start}ms`);
  });
  next();
}

const allowedExtensions = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

async function savePhoto(dir, file) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!allowedExtensions.has(ext)) throw new HttpError(415, 'Дозволені лише JPEG, PNG, GIF, WEBP');
  const name = randomUUID() + ext;
  await writeFile(path.join(dir, name), file.buffer);
  return name;
}

async function removePhoto(dir, name) {
  if (name) await unlink(path.join(dir, name)).catch(console.error);
}

const toJson = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  photoUrl: row.photo_file ? `/inventory/${row.id}/photo` : null,
});

async function findItem(db, id) {
  const row = await db.oneOrNone('SELECT * FROM items WHERE id = $1', [Number(id)]);
  if (!row) throw new HttpError(404, 'Річ не знайдено');
  return row;
}

function sendItem(res, item) {
  res.vary('Accept').format({
    json: () => res.json(item),
    default: () => res.json(item),
    html: () => res.send(`<!DOCTYPE html><meta charset="utf-8">
<h1>Річ №${item.id}: ${item.name}</h1>
<p>${item.description}</p>
${item.photoUrl ? `<p><img src="${item.photoUrl}" alt="Фото речі №${item.id}" style="max-width:100%; max-height:400px"></p>` : ''}
<a href="/RegisterForm.html">Реєстрація</a> | <a href="/SearchForm.html">Пошук</a>`),
  });
}

const photoFile = (req) => req.files?.find((f) => f.fieldname === 'photo');

function inventoryRouter(db, photoDir) {
  const router = express.Router();

  router.route('/')
    .get(async (req, res) => {
      const rows = await db.any('SELECT * FROM items ORDER BY id');
      res.json(rows.map(toJson));
    })
    .post(async (req, res) => {
      const { name, description = '' } = req.body;
      const file = photoFile(req);
      const photo = file ? await savePhoto(photoDir, file) : null;
      let row;
      try {
        row = await db.one(
          'INSERT INTO items (name, description, photo_file) VALUES ($1, $2, $3) RETURNING *',
          [name.trim(), description, photo]);
      } catch (error) {
        await removePhoto(photoDir, photo);
        throw error;
      }
      res.status(201).location(`/inventory/${row.id}`);
      sendItem(res, toJson(row));
    });

  router.route('/:id')
    .get(async (req, res) => res.json(toJson(await findItem(db, req.params.id))))
    .patch(async (req, res) => {
      const { name, description } = req.body;
      const row = await db.oneOrNone(
        `UPDATE items SET name = COALESCE($2, name), description = COALESCE($3, description)
         WHERE id = $1 RETURNING *`,
        [Number(req.params.id), name?.trim() ?? null, description ?? null]);
      if (!row) throw new HttpError(404, 'Річ не знайдено');
      res.json(toJson(row));
    })
    .delete(async (req, res) => {
      const row = await db.oneOrNone(
        'DELETE FROM items WHERE id = $1 RETURNING photo_file', [Number(req.params.id)]);
      if (!row) throw new HttpError(404, 'Річ не знайдено');
      await removePhoto(photoDir, row.photo_file);
      res.status(204).end();
    });

  router.route('/:id/photo')
    .get(async (req, res) => {
      const item = await findItem(db, req.params.id);
      if (!item.photo_file) throw new HttpError(404, 'Фото ще не завантажене');
      res.sendFile(item.photo_file, { root: photoDir });
    })
    .put(async (req, res) => {
      const item = await findItem(db, req.params.id);
      const file = photoFile(req);
      if (!file) throw new HttpError(400, 'Поле photo має бути файлом');
      const photo = await savePhoto(photoDir, file);
      const row = await db.oneOrNone(
        `UPDATE items SET photo_file = $2
         FROM (SELECT photo_file FROM items WHERE id = $1 FOR UPDATE) AS old
         WHERE id = $1 RETURNING items.*, old.photo_file AS old_file`,
        [item.id, photo]);
      if (!row) {
        await removePhoto(photoDir, photo);
        throw new HttpError(404, 'Річ не знайдено');
      }
      await removePhoto(photoDir, row.old_file);
      res.json(toJson(row));
    });

  return router;
}

const root = import.meta.dirname;
const specPath = path.join(root, 'openapi.yaml');
const spec = YAML.parse(readFileSync(specPath, 'utf8'), { maxAliasCount: -1 });

function createApp(db, photoDir) {
  const app = express();
  app.use(logger);

  app.use('/docs', swaggerUi.serve);
  app.route('/docs').get(swaggerUi.setup(spec)).all(methodNotAllowed('GET, HEAD'));
  app.route('/openapi.json').get((req, res) => res.json(spec)).all(methodNotAllowed('GET, HEAD'));

  for (const [route, item] of Object.entries(spec.paths)) {
    const methods = ['get', 'post', 'put', 'patch', 'delete']
      .filter((m) => item[m]).map((m) => m.toUpperCase());
    if (methods.includes('GET')) methods.push('HEAD');
    const reject = methodNotAllowed(methods.join(', '));
    app.all(route.replace(/\{(\w+)\}/g, ':$1'),
      (req, res, next) => (methods.includes(req.method) ? next() : reject(req, res)));
  }

  app.use(express.json({ limit: '10kb' }));
  app.use(OpenApiValidator.middleware({
    apiSpec: specPath,
    validateRequests: true,
    validateResponses: true,
    fileUploader: { limits: { fileSize: 5 * 1024 * 1024, files: 1 } },
  }));

  for (const file of ['RegisterForm.html', 'SearchForm.html']) {
    app.get(`/${file}`, (req, res) => res.sendFile(path.join(root, 'public', file)));
  }

  app.use('/inventory', inventoryRouter(db, photoDir));

  app.get('/search', async (req, res) => {
    const item = toJson(await findItem(db, req.query.id));
    if (req.query.includePhoto !== 'on') delete item.photoUrl;
    sendItem(res, item);
  });

  app.use(errorHandler);
  return app;
}

program
  .requiredOption('-H, --host <host>', 'адреса сервера')
  .requiredOption('-p, --port <port>', 'порт сервера')
  .requiredOption('-c, --cache <dir>', 'директорія для фото')
  .parse();

const { host, port, cache } = program.opts();
const photoDir = path.resolve(cache);
await mkdir(photoDir, { recursive: true });

const db = pgPromise()({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});
await db.one('SELECT 1 AS ok');

createApp(db, photoDir).listen(Number(port), host, (error) => {
  if (error) throw error;
  console.log(`http://${host}:${port}`);
});
