const jwt = require('jsonwebtoken');

// La sesión dura 30 min sin actividad: protect renueva el token en cada petición (X-Nuevo-Token).
function generateToken(payload, expiresIn = '30m') {
  return jwt.sign(payload, process.env.SECRET_KEY, { expiresIn, algorithm: 'HS256' });
}

function verifyToken(token) {
  // Solo HS256: un token firmado con otro algoritmo (o con «none») se rechaza aunque la librería lo aceptara
  return jwt.verify(token, process.env.SECRET_KEY, { algorithms: ['HS256'] });
}

// Mensaje del 401 cuando el token es de una versión de sesión anterior (migración 033)
const SESION_TERMINADA = 'Tu sesión terminó: inicia sesión de nuevo';

/**
 * Token de la sesión de un usuario. Lleva la versión de su sesión (usuarios.version_sesion):
 * si la contraseña, el rol o el estado del usuario cambian, la versión sube y el token deja de valer.
 */
function tokenDeSesion({ id, email, rol = null, loginAt, versionSesion = 0 }) {
  return generateToken({ id, email, rol, loginAt, versionSesion });
}

/**
 * ¿El token es de la sesión vigente del usuario? Compara la versión del token con la de la base.
 * Un token sin versión (emitido antes de la migración 033) cuenta como versión 0.
 */
function sesionVigente(datosToken, versionEnBase, ahora = Date.now()) {
  if (Number(datosToken?.versionSesion ?? 0) !== Number(versionEnBase ?? 0)) return false;
  return !sesionVencida(datosToken, ahora);
}

// Tope absoluto de una sesión, desde el inicio de sesión (SESION_MAXIMA_HORAS, 12 por defecto).
// Sin él, el token se renovaba en cada petición y una sesión activa no vencía nunca (un token
// robado se mantenía vivo usándolo). Un token sin loginAt (anterior a este cambio) no se corta.
const horasMaximas = () => {
  const horas = Number(process.env.SESION_MAXIMA_HORAS);
  return Number.isFinite(horas) && horas > 0 ? horas : 12;
};

function sesionVencida(datosToken, ahora = Date.now()) {
  const inicio = Date.parse(datosToken?.loginAt ?? '');
  if (Number.isNaN(inicio)) return false;
  return ahora - inicio > horasMaximas() * 60 * 60 * 1000;
}

module.exports = { generateToken, verifyToken, tokenDeSesion, sesionVigente, sesionVencida, SESION_TERMINADA };
