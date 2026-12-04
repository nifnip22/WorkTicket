# Bun-based image backend. Used to run the API via Docker Compose.
FROM oven/bun:1

WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile

COPY . .

RUN DATABASE_URL=postgresql://build:build@localhost:5432/build bunx --bun prisma generate

RUN mkdir -p /app/uploads && chown bun:bun /app/uploads
USER bun

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD bun -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Apply any pending database migrations, then start the server. Using `exec` ensures the server
# receives stop signals (SIGTERM) directly, allowing for a graceful shutdown as defined in server.ts.
CMD ["sh", "-c", "bunx --bun prisma migrate deploy && exec bun src/server.ts"]