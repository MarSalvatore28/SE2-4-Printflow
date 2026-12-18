FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
# --ignore-scripts: ningún paquete corre scripts al instalarse. bcrypt trae sus binarios ya compilados
# (prebuilds) y los carga al usarse, sin compilar nada.
RUN npm ci --omit=dev --ignore-scripts

COPY src ./src

USER node
EXPOSE 9000
# Docker (y `up -d --wait` de deploy/actualizar.sh) sabe si la API responde de verdad, no solo si el
# proceso está corriendo. /health consulta la base. La imagen no trae curl: se usa el fetch de Node.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 9000) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "src/server.js"]
