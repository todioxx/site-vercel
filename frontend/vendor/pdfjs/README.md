# PDF.js (vendorizado)

Cópia do [PDF.js](https://github.com/mozilla/pdf.js) usada pelo leitor (`/reader.html`).
Fica hospedada no próprio site para não depender de CDN.

- Pacote: `pdfjs-dist` 6.2.108, build `legacy` (compatível com navegadores mais antigos)
- Licença: Apache-2.0 (arquivo `LICENSE`)
- `standard_fonts/`: fontes para PDFs que não embutem as fontes padrão
- `wasm/`: decodificadores de imagens JBIG2/JPEG 2000, comuns em livros escaneados

Para atualizar, substitua `pdf.min.mjs`, `pdf.worker.min.mjs`, `standard_fonts/` e `wasm/`
pelos arquivos da mesma versão do pacote `pdfjs-dist` (pasta `legacy/build/` para os `.mjs`).
