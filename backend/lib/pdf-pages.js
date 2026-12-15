import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// A importação estática inclui o worker no rastreamento do deploy.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { readPhysical } from '../storage/physical.js';

const root = fileURLToPath(new URL('../../', import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')));
const watermarkFont = GlobalFonts.registerFromPath(join(root, 'standard_fonts', 'LiberationSans-Regular.ttf'), 'Todiox Watermark')
  ? '"Todiox Watermark"'
  : 'sans-serif';
const documents = new Map();
const CACHE_LIFETIME = 120_000;
const MAX_DOCUMENTS = 2;
const SEARCH_BATCH_SIZE = 24;
const MAX_PAGE_EDGE = 2200;
const MAX_IMAGE_BYTES = 4_000_000;

async function openDocument(asset) {
  let bytes;
  try {
    bytes = await readPhysical(asset, { signal: AbortSignal.timeout(25_000) });
  } catch (error) {
    throw Object.assign(new Error('PDF source unavailable', { cause: error }), { code: 'PDF_SOURCE_UNAVAILABLE' });
  }

  let task;
  try {
    task = getDocument({
      data: Uint8Array.from(bytes),
      standardFontDataUrl: join(root, 'standard_fonts') + '/',
      cMapUrl: join(root, 'cmaps') + '/',
      cMapPacked: true,
      wasmUrl: join(root, 'wasm') + '/',
      iccUrl: join(root, 'iccs') + '/',
      canvasMaxAreaInBytes: 32 * 1024 * 1024,
      maxImageSize: 25_000_000,
      isEvalSupported: false
    });
    return { pdf: await task.promise, destroy: () => task.destroy() };
  } catch (error) {
    await task?.destroy().catch(() => {});
    throw Object.assign(new Error('PDF document could not be opened', { cause: error }), { code: 'PDF_DOCUMENT_UNAVAILABLE' });
  }
}

async function evict(key, entry) {
  documents.delete(key);
  await entry.document.then(document => document.destroy(), () => {}).catch(() => {});
}

export async function withPdf(asset, use) {
  const key = JSON.stringify([asset.provider, asset.bucket, asset.object_key, asset.sha256, String(asset.size_bytes)]);
  const now = Date.now();
  for (const [cachedKey, entry] of documents) {
    if (!entry.active && now - entry.touched > CACHE_LIFETIME) void evict(cachedKey, entry);
  }
  let entry = documents.get(key);
  if (!entry) {
    if (documents.size >= MAX_DOCUMENTS) {
      const oldest = [...documents].filter(([, item]) => !item.active)
        .sort(([, a], [, b]) => a.touched - b.touched)[0];
      if (!oldest) throw new Error('Renderer busy');
      void evict(...oldest);
    }
    entry = { document: openDocument(asset), active: 0, touched: now };
    documents.set(key, entry);
  }
  if (entry.active >= 3) throw new Error('Document busy');
  entry.active++;
  try {
    return await use((await entry.document).pdf);
  } catch (error) {
    if (await entry.document.then(() => false, () => true) && documents.get(key) === entry) {
      documents.delete(key);
    }
    throw error;
  } finally {
    entry.active--;
    entry.touched = Date.now();
  }
}

export async function renderPageImage(pdf, number, readerName) {
  const page = await pdf.getPage(number);
  try {
    const size = page.getViewport({ scale: 1 });
    if (!Number.isFinite(size.width + size.height) || size.width <= 0 || size.height <= 0) {
      throw new Error('Invalid page size');
    }
    const viewport = page.getViewport({ scale: MAX_PAGE_EDGE / Math.max(size.width, size.height) });
    const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    const context = canvas.getContext('2d');
    const task = page.render({ canvas, canvasContext: context, viewport });
    const timer = setTimeout(() => task.cancel(), 15_000);
    try {
      await task.promise;
    } finally {
      clearTimeout(timer);
    }

    const label = 'Todiox · ' + readerName;
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(-Math.PI / 7);
    context.font = Math.max(12, Math.round(Math.min(canvas.width, canvas.height) * 0.035)) + 'px ' + watermarkFont;
    context.textAlign = 'center';
    context.fillStyle = 'rgba(46, 35, 58, 0.14)';
    context.fillText(label, 0, 0, canvas.width * 0.8);
    context.restore();

    const image = await canvas.encode('jpeg', 86);
    if (image.byteLength < MAX_IMAGE_BYTES) return image;
    const compact = await canvas.encode('jpeg', 68);
    if (compact.byteLength >= MAX_IMAGE_BYTES) throw new Error('Page image too large');
    return compact;
  } finally {
    page.cleanup();
  }
}

export async function searchPdf(pdf, query, start) {
  const end = Math.min(pdf.numPages, start + SEARCH_BATCH_SIZE - 1);
  const matches = [];
  for (let number = start; number <= end; number++) {
    const page = await pdf.getPage(number);
    try {
      const content = await page.getTextContent();
      const text = content.items.map(item => item.str || '').join(' ').toLocaleLowerCase('pt-BR');
      if (text.includes(query)) matches.push(number);
    } finally {
      page.cleanup();
    }
  }
  return { matches, scannedThrough: end, next: end < pdf.numPages ? end + 1 : null };
}
