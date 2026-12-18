const pool = require('@config/db');
const bcrypt = require('bcrypt');

// El correo no distingue mayúsculas (la gestión de usuarios lo guarda en minúsculas)
const findByEmail = async (email) => {
  const query = `
    SELECT 
      id_usuario,
      nombre,
      apellido,
      email,
      password_hash,
      rol_id,
      activo,
      version_sesion
    FROM usuarios
    WHERE LOWER(email) = LOWER(TRIM($1))
  `;
  const result = await pool.query(query, [email]);
  return result.rows[0];
};

const findById = async (id_usuario) => {
  const query = `
    SELECT 
      id_usuario,
      nombre,
      apellido,
      email,
      password_hash,
      rol_id,
      activo,
      version_sesion
    FROM usuarios
    WHERE id_usuario = $1
  `;
  const result = await pool.query(query, [id_usuario]);
  return result.rows[0];
};

const getRolCompleto = async (usuarioId) => {
  const query = `
    SELECT 
      r.id_rol,
      r.nombre,
      r.descripcion
    FROM roles r
    JOIN usuarios u ON u.rol_id = r.id_rol
    WHERE u.id_usuario = $1
  `;
  const result = await pool.query(query, [usuarioId]);
  return result.rows[0];
};

// Hash de una clave al azar, con las mismas rondas que las cuentas reales (10, usuarios.controller.js).
// Cuando el correo no existe se compara contra él: así el login tarda lo mismo con o sin cuenta y el
// tiempo de respuesta no dice qué correos están registrados.
let hashFicticio;
const compararContraFicticio = async (password) => {
  hashFicticio ??= await bcrypt.hash(require('node:crypto').randomBytes(16).toString('hex'), 10);
  await bcrypt.compare(String(password ?? ''), hashFicticio);
};

const validateLogin = async (email, password) => {
  const user = await findByEmail(email);
  
  if (!user) {
    await compararContraFicticio(password);
    return null;
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  
  if (!isMatch) {
    return null;
  }
  
  if (!user.activo) {
    return null;
  }

  const rol = await getRolCompleto(user.id_usuario);

  return {
    id: user.id_usuario,
    nombre: user.nombre,
    apellido: user.apellido,
    email: user.email,
    rol_id: user.rol_id,
    activo: user.activo,
    versionSesion: user.version_sesion ?? 0,
    rol: rol || null
  };
};

const getRolNombre = async (usuarioId) => {
  const query = `
    SELECT r.nombre
    FROM roles r
    JOIN usuarios u ON u.rol_id = r.id_rol
    WHERE u.id_usuario = $1
  `;
  const result = await pool.query(query, [usuarioId]);
  return result.rows[0]?.nombre || null;
};

const hasRole = async (usuarioId, rolNombre) => {
  const query = `
    SELECT 1
    FROM usuarios u
    JOIN roles r ON r.id_rol = u.rol_id
    WHERE u.id_usuario = $1
    AND r.nombre = $2
  `;
  const result = await pool.query(query, [usuarioId, rolNombre]);
  return !!result.rows[0];
};

const isActive = async (usuarioId) => {
  const query = `
    SELECT activo
    FROM usuarios
    WHERE id_usuario = $1
  `;
  const result = await pool.query(query, [usuarioId]);
  return result.rows[0]?.activo || false;
};

// Versión vigente de la sesión del usuario (migración 033); null si no existe
const getVersionSesion = async (usuarioId) => {
  const result = await pool.query('SELECT version_sesion FROM usuarios WHERE id_usuario = $1', [usuarioId]);
  return result.rows[0]?.version_sesion ?? null;
};

module.exports = {
  findByEmail,
  getVersionSesion,
  findById,
  getRolCompleto,
  validateLogin,
  getRolNombre,
  hasRole,
  isActive
};