# Pit Wall — Production Multi-Stage Dockerfile for Google Cloud Run
FROM node:24-slim AS builder

WORKDIR /app

# Copy package manifests and install dependencies cleanly for Linux x64
COPY package.json ./
RUN npm install

# Copy application source
COPY . .

# Optional public Firebase Web SDK build-time configuration (never baked with GEMINI_API_KEY)
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_APP_ID=""
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_DATABASE_ID="(default)"
ARG VITE_FIREBASE_STORAGE_BUCKET=""
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=""

ENV VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
ENV VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
ENV VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN
ENV VITE_FIREBASE_DATABASE_ID=$VITE_FIREBASE_DATABASE_ID
ENV VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET
ENV VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID

# 1. Build production React + Three.js + Tailwind bundle into /app/dist
# 2. Precompile Express backend (server.ts + server/** + shared/**) into pure Node ESM (zero runtime tsx/esbuild needed)
RUN npm run build && \
    npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.mjs

# -----------------------------------------------------------------------------
# Production Runtime Image (Single Cloud Run service: Express API + Static SPA)
# -----------------------------------------------------------------------------
FROM node:24-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

# Copy precompiled backend bundle, built SPA, and fallback config
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json

# Run as non-root node user for Cloud Run container hardening
RUN chown -R node:node /app
USER node

EXPOSE 8080

# Starts Express bound to 0.0.0.0:$PORT with /api/* mounted before SPA fallback
CMD ["node", "dist-server/server.mjs", "--production"]
