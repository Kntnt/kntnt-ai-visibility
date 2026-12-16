# The tool's one image, which runs three services (ADR 0001): `migrate`, `app`
# and `worker`. The app is built with Vite; the worker, the migrations and the
# commands run with Node straight from the TypeScript sources.

FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS node
WORKDIR /app

# The pnpm version that package.json's packageManager names.
FROM node AS pnpm
RUN npm install --global --no-audit --no-fund pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# The build gives JavaScript, the same on every platform, so it runs once, on
# the builder's own platform: an image for another platform would otherwise
# build it under emulation, which is slow and has hung.
FROM --platform=$BUILDPLATFORM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS build
WORKDIR /app
RUN npm install --global --no-audit --no-fund pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm build

# The packages that the image runs with, for its own platform.
FROM pnpm AS runtime-packages
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node
ENV NODE_ENV=production
COPY package.json ./
COPY --from=runtime-packages /app/node_modules node_modules
COPY --from=build /app/build build
COPY drizzle drizzle
COPY src/lib src/lib
# The messages that the build compiled, with which the worker and the
# commands put change records into words.
COPY --from=build /app/src/lib/paraglide src/lib/paraglide
COPY src/worker src/worker
# The app's web server, round the handler that the build holds.
COPY src/server.ts src/server.ts
USER node
# The app; compose.yaml gives the worker and the migrations their own commands.
CMD ["node", "src/server.ts"]
