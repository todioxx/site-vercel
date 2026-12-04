import { api } from '/api-client.js';
const notice=document.querySelector('#notice');
try{const {users}=await api('/api/admin/users');const count=users.filter(u=>u.status==='pending_approval').length;const badge=document.querySelector('#pending-count');if(count){badge.hidden=false;badge.textContent=String(count);}}catch(e){notice.textContent=e.message;if(e.message.toLowerCase().includes('administrador'))location.replace('/');}
document.querySelector('#logout').onclick=async()=>{try{await api('/api/auth/logout',{method:'POST'});}finally{location.replace('/login.html');}};