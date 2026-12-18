#!/bin/sh
# Crea la base de PrintFlow: aplica las migraciones y luego los seeds, en orden alfabético.
# Postgres lo ejecuta solo cuando crea el volumen por primera vez.
# Para reaplicar desde cero:  docker compose down -v && docker compose up --build
#
# Las migraciones las aplica db/migrar.sh (el mismo script que actualiza una base que ya existe):
# cada una en su transacción y registrada en schema_migrations. Así una base nueva y una migrada
# quedan iguales, y después basta `npm run migrar` para aplicar las que lleguen.
#
# Contraseña de los usuarios de prueba (db/seeds/002_usuarios_prueba.sql): la de DEMO_PASSWORD, o
# Printflow2026* si está vacía. Llega a psql como la variable «clave»; el hash se calcula en la base.
set -e

CLAVE_DEMO=${DEMO_PASSWORD:-Printflow2026*}

# En producción (deploy/docker-compose.prod.yml pone PRODUCCION=true) la base NO se crea con la
# contraseña de siempre, que está publicada en este repo: los tres usuarios nacerían con
# admin@printflow.local / Printflow2026*. Va ANTES de las migraciones: si falla, la base queda
# vacía (sin esquema ni usuarios) y no a medias. Se exige una DEMO_PASSWORD propia de 12 caracteres o más.
if [ "${PRODUCCION:-false}" = "true" ]; then
  if [ "$CLAVE_DEMO" = "Printflow2026*" ] || [ ${#CLAVE_DEMO} -lt 12 ]; then
    echo "PrintFlow: ERROR: en producción DEMO_PASSWORD es obligatoria, distinta de la de prueba y de 12 caracteres o más." >&2
    echo "PrintFlow: ponla en el .env (docs/despliegue.md, paso 4), borra el volumen a medio crear y vuelve a levantar." >&2
    exit 1
  fi
fi

MIGRAR_ORIGEN=init sh /printflow-db/migrar.sh

for f in /printflow-db/seeds/*.sql; do
  [ -e "$f" ] || continue
  echo "PrintFlow: aplicando $f"
  psql -v ON_ERROR_STOP=1 -v clave="$CLAVE_DEMO" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$f"
done
