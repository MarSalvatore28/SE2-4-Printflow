const { Pool } = require('pg');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

// DB_SSL=true solo cuando la base esta fuera del servidor (p. ej. Supabase).
// En Docker local o en una VM con Docker (demo, opción 1 de la caja 13) va en false.
const useSsl = String(process.env.DB_SSL || 'false').toLowerCase() === 'true';

const pool = new Pool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.connect()
  .then((client) => {
    console.log('Conexion a PostgreSQL exitosa');
    client.release();
  })
  .catch((err) => {
    console.error('Error al conectar a PostgreSQL:', err.message);
  });

// Una conexión INACTIVA del pool que se cae (PostgreSQL se reinició, la red se cortó) llega aquí.
// pg ya la saca del pool y la próxima consulta abre otra: basta con registrarlo. Antes se hacía
// process.exit(-1), y un reinicio de la base tumbaba la API entera (con sus peticiones en curso)
// hasta que Docker la levantaba de nuevo.
pool.on('error', (err) => {
  console.error('PostgreSQL cerró una conexión inactiva del pool (se abrirá otra):', err.message);
});

module.exports = pool;
