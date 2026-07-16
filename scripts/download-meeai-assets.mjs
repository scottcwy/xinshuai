import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const origin = 'https://meeai.mantrakshdevs.com';
const outputRoot = join(process.cwd(), 'public', 'meeai-index2');
const assets = [
  'images/bg-cloud.png',
  'images/about-img.jpg',
  'images/team/img-1.jpg',
  'images/team/img-2.jpg',
  'images/team/img-3.jpg',
  'images/logos/amazon.png',
  'images/logos/google.png',
  'images/logos/netflix.png',
  'images/logos/slack.png',
  'images/logos/ibm.png',
  'images/logos/shopify.png',
  'images/logos/Yahoo.png',
  'images/logos/canon.png',
  'images/blog/img-1.jpg',
  'images/blog/img-2.jpg',
  'images/blog/img-3.jpg',
  'images/avatars/avatar1.jpg',
  'images/avatars/avatar2.jpg',
  'images/avatars/avatar3.jpg',
  'images/avatars/avatar4.jpg',
];

for (const asset of assets) {
  const response = await fetch(`${origin}/${asset}`);
  if (!response.ok) {
    throw new Error(`Failed to download ${asset}: ${response.status}`);
  }

  const outputPath = join(outputRoot, asset.replace(/^images\//, ''));
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, Buffer.from(await response.arrayBuffer()));
}

console.log(`Downloaded ${assets.length} MeeAi reference assets.`);
