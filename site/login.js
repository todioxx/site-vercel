import { api } from '/api-client.js';
const $ = selector => document.querySelector(selector);
const loginForm = $('#loginForm');
const signupForm = $('#signupForm');
const verifyForm = $('#verifyForm');
const approval = $('#approval');
const panels = [loginForm, signupForm, verifyForm, approval];
const captions = {
  loginForm: ['Entrar', 'Entre com uma conta aprovada para acessar o catálogo.'],
  signupForm: ['Solicitar acesso', 'Preencha seus dados. O administrador vai revisar seu pedido.'],
  verifyForm: ['Confirme seu e-mail', 'Enviamos um link de confirmação para seu endereço de e-mail.'],
  approval: ['Aguardando aprovação', 'Seu e-mail foi confirmado. O administrador precisa aprovar seu acesso.']
};
function destination() {
  const target = new URLSearchParams(location.search).get('returnTo');
  if (!target) return '/';
  try { const url = new URL(target, location.origin); if (url.origin !== location.origin || url.pathname.startsWith('/login')) return '/'; return url.pathname + url.search + url.hash; }
  catch { return '/'; }
}
function showOnly(id, focus = true) {
  panels.forEach(panel => { panel.hidden = panel.id !== id; });
  const [title, lead] = captions[id];
  $('#authTitle').textContent = title;
  $('#authLead').textContent = lead;
  $('#authLead').hidden = !lead;
  if (focus) $('#authTitle').focus();
}
function error(form, message) { form.querySelector('.err').textContent = message; }
function showAuthResult(result, form) {
  if (result.state === 'SUCCESS') { location.replace(destination()); return; }
  if (result.state === 'EMAIL_VERIFICATION_REQUIRED') { form.reset(); showOnly('verifyForm'); return; }
  if (result.state === 'OWNER_APPROVAL_REQUIRED') { form.reset(); showOnly('approval'); return; }
  error(form, result.message || 'Não foi possível continuar. Confira seus dados e tente novamente.');
}
async function submit(form, endpoint, payload) {
  const button = form.querySelector('button[type=submit]');
  if (button.disabled || !form.reportValidity()) return;
  error(form, ''); button.disabled = true;
  try { const result = await api(endpoint, { method: 'POST', body: payload(form.elements) }); showAuthResult(result, form); }
  catch (e) { error(form, e.message || 'Não foi possível concluir. Tente novamente.'); }
  finally { button.disabled = false; }
}
document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => showOnly(button.dataset.go)));
loginForm.addEventListener('submit', event => { event.preventDefault(); void submit(loginForm, '/api/auth/login', f => ({ email: f.email.value.trim(), password: f.password.value })); });
signupForm.addEventListener('submit', event => { event.preventDefault(); void submit(signupForm, '/api/auth/register', f => ({ email: f.email.value.trim(), password: f.password.value, firstName: f.firstName.value.trim(), lastName: f.lastName.value.trim() })); });
verifyForm.addEventListener('submit', event => { event.preventDefault(); error(verifyForm, 'Confira seu e-mail e clique no link de confirmação enviado.'); });
showOnly('loginForm', false);
if (new URLSearchParams(location.search).get('verified') === '1') showOnly('approval');
api('/api/me').then(() => location.replace(destination())).catch(() => {});
