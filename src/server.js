require('module-alias/register');
require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
require('./config/validarEnv').validarEnv();
const app = require('./app');

const http = require('node:http');
const { init, cerrar: cerrarSockets } = require('./socket');
const pool = require('./config/db');

const PORT = process.env.PORT;

const server = http.createServer(app);
init(server);

server.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
});

// Apagado ordenado: Docker manda SIGTERM en cada despliegue (up -d) y espera 10 s antes de matar.
// Se deja de aceptar conexiones, se terminan las peticiones en curso y se cierran los sockets y la
// base. Antes, el proceso moría a mitad de las peticiones.
let apagando = false;
const apagar = (senal) => {
  if (apagando) return;
  apagando = true;
  console.log(`${senal}: apagando la API…`);
  // Si algo se cuelga, se sale igual antes de que Docker mate el proceso
  setTimeout(() => process.exit(1), 8000).unref();
  server.close(async () => {
    try {
      await cerrarSockets();
      await pool.end();
      console.log('API apagada');
      process.exit(0);
    } catch (error) {
      console.error('Error al apagar:', error);
      process.exit(1);
    }
  });
  // Las conexiones keep-alive sin petición en curso no dejarían cerrar el servidor
  server.closeIdleConnections?.();
};
process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
