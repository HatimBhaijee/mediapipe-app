// Downloads the shelf's Project Gutenberg books into public/books, once.
// Run it from the project folder: node scripts/getBooks.mjs
import fs from 'node:fs';

const library = fs.readFileSync('src/book/library.ts', 'utf8');
const ids = [...library.matchAll(/\{ id: (\d+),/g)].map((match) => match[1]);
fs.mkdirSync('public/books', { recursive: true });

for (const id of ids) {
  const file = `public/books/pg${id}.txt`;
  if (fs.existsSync(file)) {
    console.log(`Already have book ${id}`);
    continue;
  }
  const response = await fetch(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`);
  if (!response.ok) {
    console.log(`Could not download book ${id} (${response.status}). Run the script again.`);
    continue;
  }
  fs.writeFileSync(file, await response.text());
  console.log(`Downloaded book ${id}`);
}
