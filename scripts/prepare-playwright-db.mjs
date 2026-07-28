import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const databasePath = resolve('data/playwright.db');

await Promise.all(
  ['', '-shm', '-wal'].map((suffix) =>
    rm(`${databasePath}${suffix}`, { force: true })
  )
);
