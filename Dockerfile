# Stage 1: dependencias
FROM node:24-alpine AS builder
WORKDIR /app
COPY app/package*.json ./
# Instalación reproducible desde el lockfile y sin devDependencies
RUN npm ci --omit=dev && npm cache clean --force

# Stage 2: producción
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

# Parches del SO y usuario no root (UID numérico para runAsNonRoot en Kubernetes)
RUN apk upgrade --no-cache && \
    addgroup -S -g 10001 appgroup && \
    adduser -S -u 10001 -G appgroup appuser

# Los ficheros quedan como root: la app puede leerlos pero no modificarlos
COPY --from=builder /app/node_modules ./node_modules
COPY app/package.json ./
COPY app/tracing.js app/app.js app/server.js ./
COPY app/public ./public

ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

USER 10001:10001
EXPOSE 5000
# node como PID 1 para recibir SIGTERM; tracing.js se carga antes que express
CMD ["node", "--require", "./tracing.js", "server.js"]