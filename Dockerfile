FROM node:22-alpine

# Prisma's engines link against OpenSSL on Alpine.
RUN apk add --no-cache openssl libc6-compat && corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

ENV NODE_ENV=production
EXPOSE 3000

# Apply migrations, then start the server.
CMD ["sh", "-c", "pnpm db:migrate && pnpm start"]
