const { Server } = require('socket.io');
const { Client } = require('pg'); 
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { verifyToken, sesionVigente, SESION_TERMINADA } = require('./utils/jwt.util');
const pool = require('./config/db');
const { avisarSiEsLoteNuevo } = require('./services/avisos.service');
const { escucharCanal } = require('./services/escuchaPg');

let io;
let escucha;

// Mismas reglas que src/config/db.js y src/app.js
const useSsl = String(process.env.DB_SSL || 'false').toLowerCase() === 'true';
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim());

module.exports = {
    init: (httpServer) => {
        io = new Server(httpServer, {
            cors: {
                origin: allowedOrigins,
                methods: ['GET', 'POST'],
                credentials: true
            }
        });

        // Solo se conecta quien tiene sesión: el frontend manda su JWT en auth.token.
        // Como protect: el usuario debe estar activo y el token ser de su sesión vigente.
        io.use(async (socket, next) => {
            const token = socket.handshake.auth?.token;
            if (!token) return next(new Error('No hay token, autorización denegada'));
            try {
                const datos = verifyToken(token);
                const { rows: [usuario] } = await pool.query(
                    'SELECT activo, version_sesion FROM usuarios WHERE id_usuario = $1',
                    [datos.id]
                );
                if (!usuario?.activo) return next(new Error('Usuario no autorizado o inactivo'));
                if (!sesionVigente(datos, usuario.version_sesion)) return next(new Error(SESION_TERMINADA));
                socket.data.usuario = datos;
                next();
            } catch {
                next(new Error('Token inválido'));
            }
        });

        // LISTEN con reconexión (src/services/escuchaPg.js): si PostgreSQL se reinicia, los avisos
        // en tiempo real y los correos de lote nuevo vuelven solos, sin reiniciar la API.
        escucha = escucharCanal({
            canal: 'nueva_notificacion',
            crearCliente: () => new Client({
                host: process.env.DB_HOST,
                user: process.env.DB_USER,
                password: process.env.DB_PASSWORD,
                database: process.env.DB_NAME,
                port: process.env.DB_PORT,
                ssl: useSsl ? { rejectUnauthorized: false } : false
            }),
            alNotificar: (texto) => {
                try {
                    const payload = JSON.parse(texto);
                    io.emit('nueva_notificacion', payload);
                    // S3-03: si es un lote nuevo, aviso por correo a operadores y admins (sin bloquear)
                    // (avisarSiEsLoteNuevo nunca rechaza: registra sus errores y devuelve { enviado: false })
                    void avisarSiEsLoteNuevo(pool, payload);
                } catch (e) {
                    console.error('Error parseando notificación:', e);
                }
            }
        });

        console.log('Socket.IO Initialized');
        return io;
    },
    // Apagado ordenado (server.js): deja de escuchar y cierra los sockets
    cerrar: async () => {
        if (escucha) await escucha.detener();
        if (io) await new Promise((resolve) => io.close(() => resolve()));
    },
    getIO: () => {
        if (!io) {
            throw new Error('Socket.io not initialized!');
        }
        return io;
    }
};
