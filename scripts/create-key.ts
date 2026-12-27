import { generateApiKey, hashApiKey } from '../src/gateway/keys';
import { prisma } from '../src/lib/db';

async function main() {
  const name = process.argv[2];
  if (!name) {
    console.error('usage: pnpm key:create "<client name>"');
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
