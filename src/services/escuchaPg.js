/**
 * Escucha un canal de PostgreSQL (LISTEN) y se reconecta sola si la conexión se cae.
 *
 * Por qué existe: el cliente de LISTEN de socket.js no se reconectaba. Si PostgreSQL se reiniciaba
 * (un despliegue, una restauración), Socket.IO dejaba de avisar y los correos de «lote nuevo» dejaban
 * de salir, en silencio, hasta reiniciar la API. El pool sí se recupera; este cliente dedicado no.
 *
 * Reintenta con espera creciente (1 s, 2 s, 4 s… hasta `esperaMaxima`) y vuelve a hacer LISTEN.
 *
 * @param {Object} opciones
 * @param {() => import('pg').Client} opciones.crearCliente - Un cliente de pg nuevo (sin conectar).
 * @param {string} opciones.canal - El canal a escuchar.
 * @param {(payload: string) => void} opciones.alNotificar - Se llama con el payload de cada aviso.
 * @param {number} [opciones.esperaInicial=1000]
 * @param {number} [opciones.esperaMaxima=30000]
 * @param {Object} [opciones.log=console]
 * @returns {{ detener: () => Promise<void>, conectado: () => boolean }}
 */
function escucharCanal({
  crearCliente,
  canal,
  alNotificar,
  esperaInicial = 1000,
  esperaMaxima = 30000,
  log = console,
}) {
  let cliente = null;
  let conectado = false;
  let detenido = false;
  let espera = esperaInicial;
  let temporizador = null;

  const programarReintento = () => {
    if (detenido || temporizador) return;
    log.error(`Notificaciones: se reintenta escuchar «${canal}» en ${espera / 1000} s`);
    temporizador = setTimeout(() => {
      temporizador = null;
      void conectar();
    }, espera);
    temporizador.unref?.();
    espera = Math.min(espera * 2, esperaMaxima);
  };

  const perderConexion = (actual, error) => {
    // Solo cuenta la caída del cliente vigente (un cliente viejo puede avisar tarde)
    if (actual !== cliente) return;
    if (error) log.error(`Notificaciones: se perdió la conexión que escucha «${canal}»:`, error.message || error);
    conectado = false;
    cliente = null;
    actual.removeAllListeners?.('notification');
    void actual.end?.().catch(() => {});
    programarReintento();
  };

  async function conectar() {
    if (detenido) return;
    const nuevo = crearCliente();
    cliente = nuevo;
    nuevo.on('error', (error) => perderConexion(nuevo, error));
    nuevo.on('end', () => perderConexion(nuevo, null));
    nuevo.on('notification', (mensaje) => {
      if (mensaje.channel === canal) alNotificar(mensaje.payload);
    });
    try {
      await nuevo.connect();
      // El nombre del canal es fijo en el código, nunca viene de afuera
      await nuevo.query(`LISTEN ${canal}`);
      if (detenido || nuevo !== cliente) {
        void nuevo.end().catch(() => {});
        return;
      }
      conectado = true;
      espera = esperaInicial;
      log.log(`Notificaciones: escuchando «${canal}»`);
    } catch (error) {
      log.error(`Notificaciones: no se pudo escuchar «${canal}»:`, error.message || error);
      perderConexion(nuevo, null);
    }
  }

  void conectar();

  return {
    conectado: () => conectado,
    detener: async () => {
      detenido = true;
      if (temporizador) clearTimeout(temporizador);
      temporizador = null;
      const actual = cliente;
      cliente = null;
      conectado = false;
      if (actual) await actual.end().catch(() => {});
    },
  };
}

module.exports = { escucharCanal };
