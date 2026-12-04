export function json(res, status, data) { res.status(status).setHeader('Content-Type','application/json; charset=utf-8').end(JSON.stringify(data)); }
export async function readBody(req) { if (req.body && typeof req.body === 'object') return req.body; const chunks=[]; for await (const c of req) chunks.push(c); try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; } }
export function cookie(req, name) { const raw=req.headers.cookie||''; for (const part of raw.split(';')) { const i=part.indexOf('='); if(i>0 && part.slice(0,i).trim()===name) return decodeURIComponent(part.slice(i+1).trim()); } return ''; }
export function setSessionCookie(res, value, maxAge) { res.setHeader('Set-Cookie', `todiox_session=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`); }
export function clearSessionCookie(res) { setSessionCookie(res,'',0); }
export function method(req,res,allowed) { if(!allowed.includes(req.method)) { res.setHeader('Allow',allowed.join(', ')); json(res,405,{message:'Método não permitido.'}); return false; } return true; }
