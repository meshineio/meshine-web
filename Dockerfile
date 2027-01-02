FROM --platform=$BUILDPLATFORM node:22-alpine AS dependencies

WORKDIR /app

COPY package.json package-lock.json ./
RUN apk add --no-cache git && npm ci

FROM --platform=$BUILDPLATFORM rust:1-slim AS runtime

WORKDIR /app

RUN rustup target add wasm32-unknown-unknown && cargo install wasm-bindgen-cli --version 0.2.130 --locked
COPY --from=dependencies /app/node_modules/@xconnio/app-engine node_modules/@xconnio/app-engine
COPY scripts/build-runtime.sh scripts/
RUN sh scripts/build-runtime.sh

FROM dependencies AS builder

COPY . .
COPY --from=runtime /app/public/meshine-runtime public/meshine-runtime

ARG VITE_REGISTRATION_PRIVATE_KEY
ENV VITE_REGISTRATION_PRIVATE_KEY=$VITE_REGISTRATION_PRIVATE_KEY

RUN npm run type-check && npm run build-only

FROM nginx:alpine-slim

COPY --from=builder /app/dist /usr/share/nginx/html/app

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY docker-entrypoint.sh /docker-entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
