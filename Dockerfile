# The tool's one image, which runs three services (ADR 0001): `migrate`, `app`
# and `worker`. The app is built with Vite; the worker, the migrations and the
# commands run with Node straight from the TypeScript sources.

FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS node
WORKDIR /app

# The pnpm version that package.json's packageManager names.
FROM node AS pnpm
RUN npm install --global --no-audit --no-fund pnpm@12.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM pnpm AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm build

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
USER node
# The app; compose.yaml gives the worker and the migrations their own commands.
# origin.ts gives SvelteKit the installation's public address before it starts.
CMD ["node", "--import", "./src/lib/server/origin.ts", "build"]
