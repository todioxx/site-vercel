export async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin'
  });

  const raw = response.status === 204 ? '' : await response.text();
  let data = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {};
  }

  if (!response.ok) {
    const status = [response.status, response.statusText].filter(Boolean).join(' ');
    const fallback = `Erro HTTP ${status}. A API não retornou uma mensagem detalhada.`;
    const cleanupDetails = Array.isArray(data.cleanup)
      ? data.cleanup
          .filter(item => item.state === 'blocked' || item.state === 'cleanup_pending')
          .map(item => `${item.provider || 'Armazenamento'}: ${item.message || item.reason || item.state}`)
          .join(' | ')
      : '';
    throw new Error([data.message || fallback, cleanupDetails && `Detalhes: ${cleanupDetails}`].filter(Boolean).join(' '));
  }

  return data;
}
