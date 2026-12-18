// Endurecimiento para producción: token de ingesta en tiempo constante, JWT solo HS256, tope
// absoluto de la sesión, login con tiempo parejo y Swagger apagado en producción.
require('module-alias/register');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const jwt = require('jsonwebtoken');

process.env.SECRET_KEY ||= 'clave-de-prueba-de-al-menos-treinta-y-dos-caracteres';

const { verifyToken, sesionVigente, sesionVencida, tokenDeSesion } = require('../src/utils/jwt.util');
const { exigirTokenIngesta } = require('../src/middlewares/ingesta.middleware');

const HORA = 60 * 60 * 1000;

// --- JWT -------------------------------------------------------------------------------------

test('un token firmado con «none» se rechaza', () => {
  const sinFirma = jwt.sign({ id: 1, versionSesion: 0 }, null, { algorithm: 'none' });
  assert.throws(() => verifyToken(sinFirma));
});

test('un token firmado con otro algoritmo HMAC se rechaza aunque la clave sea la buena', () => {
  const hs512 = jwt.sign({ id: 1 }, process.env.SECRET_KEY, { algorithm: 'HS512' });
  assert.throws(() => verifyToken(hs512), /invalid algorithm/);
});

test('el token de sesión se firma con HS256 y se verifica', () => {
  const token = tokenDeSesion({ id: 1, email: 'a@b.c', loginAt: new Date().toISOString() });
  assert.strictEqual(jwt.decode(token, { complete: true }).header.alg, 'HS256');
  assert.strictEqual(verifyToken(token).id, 1);
});

// --- Tope absoluto de la sesión ----------------------------------------------------------------

test('una sesión de más de 12 horas vence aunque se siga usando', () => {
  const ahora = Date.now();
  const vieja = { versionSesion: 0, loginAt: new Date(ahora - 13 * HORA).toISOString() };
  const nueva = { versionSesion: 0, loginAt: new Date(ahora - 11 * HORA).toISOString() };
  assert.strictEqual(sesionVencida(vieja, ahora), true);
  assert.strictEqual(sesionVigente(vieja, 0, ahora), false);
  assert.strictEqual(sesionVigente(nueva, 0, ahora), true);
});

test('SESION_MAXIMA_HORAS cambia el tope; un valor inválido deja las 12 horas', (t) => {
  const anterior = process.env.SESION_MAXIMA_HORAS;
  t.after(() => { if (anterior === undefined) delete process.env.SESION_MAXIMA_HORAS; else process.env.SESION_MAXIMA_HORAS = anterior; });
  const ahora = Date.now();
  const deDosHoras = { versionSesion: 0, loginAt: new Date(ahora - 2 * HORA).toISOString() };
  process.env.SESION_MAXIMA_HORAS = '1';
  assert.strictEqual(sesionVigente(deDosHoras, 0, ahora), false);
  process.env.SESION_MAXIMA_HORAS = 'abc';
  assert.strictEqual(sesionVigente(deDosHoras, 0, ahora), true);
});

test('la versión de la sesión sigue mandando, y un token sin loginAt no se corta por el tope', () => {
  assert.strictEqual(sesionVigente({ versionSesion: 0 }, 1), false);
  assert.strictEqual(sesionVigente({ versionSesion: 2 }, 2), true);
});

// --- Token de ingesta ----------------------------------------------------------------------------

const llamarIngesta = (authorization) => {
  const res = { codigo: null, status(c) { this.codigo = c; return this; }, json() { return this; } };
  let paso = false;
  exigirTokenIngesta({ headers: authorization === undefined ? {} : { authorization } }, res, () => { paso = true; });
  return paso ? 'pasa' : res.codigo;
};

test('la ingesta acepta su token y rechaza cualquier otro, de cualquier largo', (t) => {
  const anterior = process.env.INGESTA_TOKEN;
  t.after(() => { if (anterior === undefined) delete process.env.INGESTA_TOKEN; else process.env.INGESTA_TOKEN = anterior; });
  process.env.INGESTA_TOKEN = 'token-de-ingesta-de-prueba';
  assert.strictEqual(llamarIngesta('Bearer token-de-ingesta-de-prueba'), 'pasa');
  assert.strictEqual(llamarIngesta('Bearer token-de-ingesta-de-prueb'), 401);
  assert.strictEqual(llamarIngesta('Bearer token-de-ingesta-de-prueba-y-algo-mas'), 401);
  assert.strictEqual(llamarIngesta('token-de-ingesta-de-prueba'), 401);
  assert.strictEqual(llamarIngesta(undefined), 401);
  delete process.env.INGESTA_TOKEN;
  assert.strictEqual(llamarIngesta('Bearer cualquiera'), 503);
});

// --- Login con tiempo parejo -------------------------------------------------------------------

test('con un correo que no existe, el login igual compara una contraseña con bcrypt', async (t) => {
  // Base falsa: ningún correo existe
  const rutaDb = require.resolve('../src/config/db');
  const original = require.cache[rutaDb];
  require.cache[rutaDb] = { id: rutaDb, filename: rutaDb, loaded: true, exports: { query: async () => ({ rows: [] }) } };
  const rutaModelo = require.resolve('../src/models/usuario/usuario.model');
  delete require.cache[rutaModelo];
  const bcrypt = require('bcrypt');
  const compareOriginal = bcrypt.compare;
  let comparaciones = 0;
  bcrypt.compare = (...args) => { comparaciones++; return compareOriginal.apply(bcrypt, args); };
  t.after(() => {
    bcrypt.compare = compareOriginal;
    delete require.cache[rutaModelo];
    if (original) require.cache[rutaDb] = original; else delete require.cache[rutaDb];
  });

  const { validateLogin } = require('../src/models/usuario/usuario.model');
  assert.strictEqual(await validateLogin('nadie@printflow.local', 'loquesea'), null);
  assert.strictEqual(comparaciones, 1);
});

// --- Swagger en producción ---------------------------------------------------------------------

const estadoDeSwagger = (env) => {
  const script = `
    require('module-alias/register');
    const app = require('./src/app');
    const server = app.listen(0, async () => {
      const res = await fetch('http://localhost:' + server.address().port + '/api-docs/');
      console.log('ESTADO=' + res.status);
      server.close(() => process.exit(0));
    });`;
  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DB_PASSWORD: 'x', ...env },
    encoding: 'utf8',
    timeout: 30000,
  });
  const m = /ESTADO=(\d+)/.exec(r.stdout);
  assert.ok(m, `no respondió: ${r.stderr}`);
  return Number(m[1]);
};

test('Swagger no se publica en producción', () => {
  assert.strictEqual(estadoDeSwagger({ NODE_ENV: 'production', SWAGGER_PUBLICO: '' }), 404);
});

test('Swagger se publica en producción solo con SWAGGER_PUBLICO=true, y siempre en desarrollo', () => {
  assert.strictEqual(estadoDeSwagger({ NODE_ENV: 'production', SWAGGER_PUBLICO: 'true' }), 200);
  assert.strictEqual(estadoDeSwagger({ NODE_ENV: 'development', SWAGGER_PUBLICO: '' }), 200);
});
