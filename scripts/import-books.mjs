// Importa a exportação CSV da coleção Livros do Wix para a tabela books.
// Uso: DATABASE_URL=... node scripts/import-books.mjs ./data/Livros.csv
import fs from 'node:fs';
import { parse } from 'csv-parse/sync';
import { neon } from '@neondatabase/serverless';

const file = process.argv[2];
if (!file) throw new Error('Informe o caminho do CSV. Ex.: node scripts/import-books.mjs ./data/Livros.csv');
if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL.');

const rows = parse(fs.readFileSync(file, 'utf8'), {
  columns: true,
  skip_empty_lines: true,
  bom: true,
  relax_column_count: true,
});
const sql = neon(process.env.DATABASE_URL);
const pick = (row, ...keys) => {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim();
  }
  return null;
};

let imported = 0;
let skipped = 0;
for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  // Nomes exatos da exportação recebida + aliases para exportações Wix alternativas.
  const id = pick(row, 'ID', '_id', 'id');
  const title = pick(row, 'Título', 'title', 'Title');
  if (!id || !title) { skipped++; continue; }

  const author = pick(row, 'Autor', 'author', 'Author') || '';
  const description = pick(row, 'Descrição', 'description', 'Description', 'Sinopse') || '';
  const year = pick(row, 'Ano de publicação', 'Ano', 'year', 'Year');
  const genre = pick(row, 'Gênero', 'Genero', 'genre', 'Genre', 'Categoria') || 'Outros';
  const pages = pick(row, 'Páginas', 'Paginas', 'pages', 'Pages');
  // A referência wix:image:// é preservada nesta etapa. Ela ainda precisará ser
  // baixada para armazenamento independente antes de desligar a mídia Wix.
  const cover = pick(row, 'Capa', 'cover_url', 'cover', 'Cover');
  const download = pick(row, 'Link de download', 'downloadLink', 'download_url', 'Download Link');
  const orderValue = pick(row, 'Ordem', 'order', 'sort_order');
  const order = orderValue === null ? i : Number.parseInt(orderValue, 10);
  const created = pick(row, 'Created Date', '_createdDate', 'created_at');
  const createdAt = created && !Number.isNaN(Date.parse(created)) ? new Date(created) : null;

  await sql`
    INSERT INTO books
      (id, title, author, description, year, genre, pages, cover_url, download_url, sort_order, created_at)
    VALUES
      (${id}, ${title}, ${author}, ${description}, ${year}, ${genre}, ${pages}, ${cover}, ${download}, ${Number.isFinite(order) ? order : i}, COALESCE(${createdAt}::timestamptz, now()))
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      author = EXCLUDED.author,
      description = EXCLUDED.description,
      year = EXCLUDED.year,
      genre = EXCLUDED.genre,
      pages = EXCLUDED.pages,
      cover_url = EXCLUDED.cover_url,
      download_url = EXCLUDED.download_url,
      sort_order = EXCLUDED.sort_order
  `;
  imported++;
}

console.log(`Importação concluída: ${imported} livros importados/atualizados; ${skipped} linhas ignoradas.`);
