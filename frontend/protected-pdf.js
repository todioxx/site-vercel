const worker = 'https://biblioteca-proxy.todiox0811.workers.dev';
const chunkSize = 1024 * 1024;

async function authorize(id, mode) {
  const res = await fetch('/api/book-download?id=' + encodeURIComponent(id), {
    headers: { 'X-PDF-Mode': mode }, credentials: 'same-origin',
    redirect: 'error', cache: 'no-store'
  });
  const data = await res.json();
  if (!res.ok || !data.ticket) throw Object.assign(new Error(data.message || 'Reabra o livro no catálogo.'), {status:res.status,retryAfter:data.retryAfter});
  return data.ticket;
}

// Native download, without buffering a PDF in JS or putting the grant in the URL.
export async function protectedDownload(id) {
  const ticket = await authorize(id, 'download');
  const form = document.createElement('form');
  form.method = 'post';
  form.action = worker + '/baixar';
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'ticket';
  input.value = ticket;
  form.append(input);
  document.body.append(form);
  try { form.submit(); } finally { form.remove(); }
}

export async function protectedSource(id, pdfjs, onFailure) {
  let grant, renewedAt, pending, stopped = false;
  const controller = new AbortController();
  async function currentGrant() {
    if (grant && performance.now() - renewedAt < 20000) return grant;
    if (!pending) {
      renewedAt = performance.now();
      pending = authorize(id, 'read').then(value => grant = value)
        .finally(() => { pending = null; });
    }
    return pending;
  }

  async function part(begin, end, retry = true) {
    const ticket = await currentGrant();
    const res = await fetch(worker + '/leitura', {
      headers: { Authorization: 'Bearer ' + ticket, Range: 'bytes=' + begin + '-' + (end - 1) },
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal
    });
    if (res.status === 401 && retry) {
      if (grant === ticket) grant = null;
      return part(begin, end, false);
    }
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get('Content-Range') || '');
    if (res.status !== 206 || !range || +range[1] !== begin ||
        +range[2] !== Math.min(end, +range[3]) - 1) throw new Error('Intervalo indisponível.');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length !== +range[2] - begin + 1) throw new Error('Leitura incompleta.');
    return {bytes, total: +range[3]};
  }

  const first = await part(0, chunkSize);
  if (first.bytes.length === first.total) return {data: first.bytes};
  class Transport extends pdfjs.PDFDataRangeTransport {
    abort() { stopped = true; controller.abort(); }
    async requestDataRange(begin, end) {
      try {
        const block = new Uint8Array(end - begin);
        for (let pos = begin; pos < end; pos += chunkSize) {
          const piece = await part(pos, Math.min(pos + chunkSize, end));
          if (piece.total !== first.total) throw new Error('Arquivo alterado.');
          block.set(piece.bytes, pos - begin);
        }
        if (!stopped) this.onDataRange(begin, block);
      } catch (error) {
        if (!stopped) { this.abort(); onFailure(error); }
      }
    }
  }
  return {
    range: new Transport(first.total, first.bytes), rangeChunkSize: chunkSize,
    disableStream: true, disableAutoFetch: true
  };
}
