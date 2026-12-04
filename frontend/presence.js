import { api } from '/api-client.js';

let stopped=false;
async function heartbeat(){
  if(stopped||document.visibilityState==='hidden')return;
  try{await api('/api/presence/heartbeat',{method:'POST'});}catch{/* Usuários deslogados não registram presença. */}
}
heartbeat();
const interval=setInterval(heartbeat,20000);
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')heartbeat();
});
window.addEventListener('pagehide',()=>{stopped=true;clearInterval(interval);});