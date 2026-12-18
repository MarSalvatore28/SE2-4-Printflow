const crypto = require('node:crypto');

// Compara en tiempo constante: con !== el tiempo de respuesta delata cuántos caracteres del token
// coinciden. Se comparan los SHA-256 para que los dos lados tengan el mismo largo.
const mismoToken = (recibido, esperado) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(String(recibido)).digest(),
  crypto.createHash('sha256').update(String(esperado)).digest()
);

// La ingesta no usa la sesión de un usuario: n8n se identifica con su propio token (INGESTA_TOKEN).
const exigirTokenIngesta = (req, res, next) => {
  const esperado = process.env.INGESTA_TOKEN;

  if (!esperado) {
    return res.status(503).json({ success: false, message: 'Ingesta no configurada' });
  }
  if (!mismoToken(req.headers.authorization || '', `Bearer ${esperado}`)) {
    return res.status(401).json({ success: false, message: 'Token de ingesta inválido' });
  }
  next();
};

module.exports = { exigirTokenIngesta };
