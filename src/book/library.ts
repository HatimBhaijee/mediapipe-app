// The books on the shelves. All of them are public domain, and the text is
// downloaded from Project Gutenberg using the id.

export type BookInfo = {
  id: number;          // Project Gutenberg book number (books added from a PDF use the time they were added)
  title: string;
  author: string;
  year?: number;
  cover: string;       // cover colour
  ink: string;         // colour of the lettering on the cover
  thickness: number;   // how thick the book looks on the shelf
  text?: string;       // only for books added from a PDF
};

export const SHELF_SIZE = 6;

export const BOOKS: BookInfo[] = [
  // Shelf 1
  { id: 11, title: "Alice's Adventures in Wonderland", author: 'Lewis Carroll', year: 1865, cover: '#6E1E27', ink: '#D9BF7A', thickness: 0.17 },
  { id: 16, title: 'Peter Pan', author: 'J. M. Barrie', year: 1911, cover: '#1E3A33', ink: '#D9BF7A', thickness: 0.19 },
  { id: 236, title: 'The Jungle Book', author: 'Rudyard Kipling', year: 1894, cover: '#E9E2D0', ink: '#1C1A17', thickness: 0.2 },
  { id: 55, title: 'The Wonderful Wizard of Oz', author: 'L. Frank Baum', year: 1900, cover: '#1F2B45', ink: '#D9BF7A', thickness: 0.18 },
  { id: 120, title: 'Treasure Island', author: 'Robert Louis Stevenson', year: 1883, cover: '#141414', ink: '#D9BF7A', thickness: 0.22 },
  { id: 113, title: 'The Secret Garden', author: 'Frances Hodgson Burnett', year: 1911, cover: '#5C6B4E', ink: '#F3EEDF', thickness: 0.24 },

  // Shelf 2
  { id: 43, title: 'Strange Case of Dr Jekyll and Mr Hyde', author: 'Robert Louis Stevenson', year: 1886, cover: '#141414', ink: '#C9A961', thickness: 0.14 },
  { id: 35, title: 'The Time Machine', author: 'H. G. Wells', year: 1895, cover: '#2E3A44', ink: '#E9E2D0', thickness: 0.15 },
  { id: 46, title: 'A Christmas Carol', author: 'Charles Dickens', year: 1843, cover: '#5A1919', ink: '#D9BF7A', thickness: 0.15 },
  { id: 1952, title: 'The Yellow Wallpaper', author: 'Charlotte Perkins Gilman', year: 1892, cover: '#E6D9A8', ink: '#2A2620', thickness: 0.12 },
  { id: 2852, title: 'The Hound of the Baskervilles', author: 'Arthur Conan Doyle', year: 1902, cover: '#22321F', ink: '#D9BF7A', thickness: 0.21 },
  { id: 84, title: 'Frankenstein', author: 'Mary Shelley', year: 1818, cover: '#3A2E26', ink: '#E9E2D0', thickness: 0.26 },
];

