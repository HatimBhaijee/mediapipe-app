// Downloads the shelf's Project Gutenberg books into public/books, once.
// Run it from the project folder: node scripts/getBooks.mjs
// Project Gutenberg answers "503, busy" when asked too fast, so this goes slowly
// and tries again after a pause. Books already downloaded are skipped.
import fs from 'node:fs';

const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

const library = fs.readFileSync('src/book/library.ts', 'utf8');
const ids = [...library.matchAll(/\{ id: (\d+),/g)].map((match) => match[1]);
fs.mkdirSync('public/books', { recursive: true });

for (const id of ids) {
  const file = `public/books/pg${id}.txt`;
  if (fs.existsSync(file)) {
    console.log(`Already have book ${id}`);
    continue;
  }

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await fetch(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`);
      if (response.ok) {
        fs.writeFileSync(file, await response.text());
        console.log(`Downloaded book ${id}`);
        break;
      }
      console.log(`Book ${id}: Project Gutenberg said ${response.status} (try ${attempt} of 4)`);
    } catch (error) {
      console.log(`Book ${id}: ${error.cause?.code ?? error.message} (try ${attempt} of 4)`);
    }
    if (attempt < 4) {
      console.log('Waiting 20 seconds before trying again...');
      await wait(20);
    }
  }
  // A pause between books so Project Gutenberg does not see it as too many requests.
  await wait(5);
}

const missing = ids.filter((id) => !fs.existsSync(`public/books/pg${id}.txt`));
console.log(missing.length ? `Still missing: ${missing.join(', ')}. Wait an hour and run it again.` : 'All books are downloaded.');
