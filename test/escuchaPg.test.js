// La escucha de PostgreSQL (LISTEN) se reconecta sola si la conexión se cae.
require('module-alias/register');
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { escucharCanal } = require('../src/services/escuchaPg');

const silencio = { log() {}, error() {} };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Cliente de pg falso: registra lo que se le pide y deja simular caídas
function fabrica({ fallarConexiones = 0 } = {}) {
  const clientes = [];
  let fallos = fallarConexiones;
  const crearCliente = () => {
    const c = new EventEmitter();
    c.consultas = [];
    c.terminado = false;
    c.connect = async () => {
      if (fallos > 0) { fallos--; throw new Error('ECONNREFUSED'); }
    };
    c.query = async (sql) => { c.consultas.push(sql); };
    c.end = async () => { c.terminado = true; };
    clientes.push(c);
    return c;
  };
  return { clientes, crearCliente };
}

test('escucha el canal y entrega solo los avisos de ese canal', async (t) => {
  const { clientes, crearCliente } = fabrica();
  const recibidos = [];
  const e = escucharCanal({ crearCliente, canal: 'nueva_notificacion', alNotificar: (p) => recibidos.push(p), log: silencio });
  t.after(() => e.detener());
  await esperar(10);
  assert.deepStrictEqual(clientes[0].consultas, ['LISTEN nueva_notificacion']);
  assert.strictEqual(e.conectado(), true);
  clientes[0].emit('notification', { channel: 'nueva_notificacion', payload: '{"a":1}' });
  clientes[0].emit('notification', { channel: 'otro', payload: 'x' });
  assert.deepStrictEqual(recibidos, ['{"a":1}']);
});

test('si la conexión se cae, se reconecta, vuelve a hacer LISTEN y siguen llegando los avisos', async (t) => {
  const { clientes, crearCliente } = fabrica();
  const recibidos = [];
  const e = escucharCanal({ crearCliente, canal: 'nueva_notificacion', alNotificar: (p) => recibidos.push(p), esperaInicial: 5, log: silencio });
  t.after(() => e.detener());
  await esperar(10);
  clientes[0].emit('error', new Error('terminating connection due to administrator command'));
  assert.strictEqual(e.conectado(), false);
  assert.strictEqual(clientes[0].terminado, true);
  await esperar(40);
  assert.strictEqual(clientes.length, 2);
  assert.deepStrictEqual(clientes[1].consultas, ['LISTEN nueva_notificacion']);
  assert.strictEqual(e.conectado(), true);
  // El cliente viejo ya no entrega nada; el nuevo sí
  clientes[0].emit('notification', { channel: 'nueva_notificacion', payload: 'viejo' });
  clientes[1].emit('notification', { channel: 'nueva_notificacion', payload: 'nuevo' });
  assert.deepStrictEqual(recibidos, ['nuevo']);
});

test('un cierre limpio de la conexión («end») también se reconecta', async (t) => {
  const { clientes, crearCliente } = fabrica();
  const e = escucharCanal({ crearCliente, canal: 'c', alNotificar: () => {}, esperaInicial: 5, log: silencio });
  t.after(() => e.detener());
  await esperar(10);
  clientes[0].emit('end');
  await esperar(40);
  assert.strictEqual(clientes.length, 2);
  assert.strictEqual(e.conectado(), true);
});

test('si la base no está, reintenta con espera creciente hasta conectar', async (t) => {
  const { clientes, crearCliente } = fabrica({ fallarConexiones: 3 });
  const e = escucharCanal({ crearCliente, canal: 'c', alNotificar: () => {}, esperaInicial: 5, esperaMaxima: 20, log: silencio });
  t.after(() => e.detener());
  await esperar(150); // 5 + 10 + 20 ms de espera
  assert.strictEqual(clientes.length, 4);
  assert.strictEqual(e.conectado(), true);
});

test('una caída repetida del mismo cliente no programa dos reconexiones', async (t) => {
  const { clientes, crearCliente } = fabrica();
  const e = escucharCanal({ crearCliente, canal: 'c', alNotificar: () => {}, esperaInicial: 5, log: silencio });
  t.after(() => e.detener());
  await esperar(10);
  clientes[0].emit('error', new Error('x'));
  clientes[0].emit('end');
  await esperar(40);
  assert.strictEqual(clientes.length, 2);
});

test('detener cierra la conexión y no vuelve a conectar', async () => {
  const { clientes, crearCliente } = fabrica();
  const e = escucharCanal({ crearCliente, canal: 'c', alNotificar: () => {}, esperaInicial: 5, log: silencio });
  await esperar(10);
  await e.detener();
  assert.strictEqual(clientes[0].terminado, true);
  clientes[0].emit('end');
  await esperar(30);
  assert.strictEqual(clientes.length, 1);
  assert.strictEqual(e.conectado(), false);
});
