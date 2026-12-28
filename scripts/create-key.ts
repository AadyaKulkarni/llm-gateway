import { generateApiKey, hashApiKey } from '../src/gateway/keys';
import { prisma } from '../src/lib/db';

async function main() {
  const name = process.argv[2];
  if (!name) {
    console.error('usage: pnpm key:create "<client name>"');
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error(
      'DATABASE_URL is not set.\n\n' +
        'Create a .env file in the project root containing:\n' +
        '  DATABASE_URL="postgres://USER:PASSWORD@db.prisma.io:5432/postgres?sslmode=require"\n\n' +
        'Use the direct connection string, not the pooled one.',
    );
    process.exit(1);
  }

  const key = generateApiKey();
  await prisma.apiKey.create({ data: { name, keyHash: hashApiKey(key) } });

  console.log(`Created key for "${name}". It will not be shown again:\n`);
  console.log(key);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
