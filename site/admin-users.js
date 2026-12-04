import { api } from '/api-client.js';
const requestsList=document.querySelector('#users');
const membersList=document.querySelector('#all-users');
const notice=document.querySelector('#notice');
const overlay=document.querySelector('#presence-overlay');
const presenceList=document.querySelector('#presence-list');
const say=message=>{notice.textContent=message;};
const date=value=>value?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(value)):'—';
const timeAgo=value=>{
 if(!value)return 'Nunca esteve online nesta sessão de presença';
 const seconds=Math.max(0,Math.floor((Date.now()-new Date(value).getTime())/1000));
 if(seconds<60)return 'Ativo agora';
 if(seconds<3600)return 'Visto há '+Math.floor(seconds/60)+' min';
 if(seconds<86400)return 'Visto há '+Math.floor(seconds/3600)+' h';
 return 'Última atividade: '+new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value));
};
let presenceUsers=[],poller=null,lastFocus=null;
function empty(container,message){const node=document.createElement('p');node.className='empty';node.textContent=message;container.append(node);}
function addText(parent,tag,value,className=''){const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;}
function presenceBadge(user){
 const status=addText(document.createElement('span'),'span',user.online?'Online':'Offline','presence-state'+(user.online?'':' offline'));
 const dot=document.createElement('i');dot.className='presence-dot';status.prepend(dot);return status;
}
function openPresence(){
 lastFocus=document.activeElement;
 overlay.classList.add('open');overlay.setAttribute('aria-hidden','false');
 document.body.style.overflow='hidden';
 refreshPresence();
 document.querySelector('#presence-close').focus();
 if(!poller)poller=setInterval(refreshPresence,10000);
}
function closePresence(){
 overlay.classList.remove('open');overlay.setAttribute('aria-hidden','true');
 document.body.style.overflow='';

 lastFocus?.focus?.();
}
document.querySelector('#presence-close').addEventListener('click',closePresence);
overlay.addEventListener('click',event=>{if(event.target===overlay)closePresence();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&overlay.classList.contains('open'))closePresence();});
async function refreshPresence(){
 try{
  const data=await api('/api/admin/presence');
  presenceUsers=data.users||[];
  const onlineCount=Number(data.onlineCount||0);
  const launchCount=document.querySelector('#presence-launch-count');
  if(launchCount)launchCount.textContent=onlineCount+' online';
  const launchSub=document.querySelector('#presence-launch-sub');
  if(launchSub)launchSub.textContent=presenceUsers.length+' usuários monitorados · atualiza a cada 10 segundos';
  document.querySelector('#presence-online-total').textContent=onlineCount+' online';
  document.querySelector('#presence-total').textContent=presenceUsers.length+' usuários';
  presenceList.replaceChildren();
  if(!presenceUsers.length){addText(presenceList,'div','Nenhum usuário aprovado encontrado.','presence-empty');return;}
  presenceUsers.forEach(user=>{
   const row=document.createElement('div');row.className='presence-user';
   const info=document.createElement('div');
   addText(info,'strong',user.username||'Usuário');
   addText(info,'small',(user.role==='admin'?'Administrador':'Membro')+' · '+timeAgo(user.lastSeenAt));
   row.append(info,presenceBadge(user));presenceList.append(row);
  });
  const onlineIds=new Set(presenceUsers.filter(user=>user.online).map(user=>String(user.id)));
  membersList.querySelectorAll('[data-user-id]').forEach(card=>{
   const userId=card.dataset.userId;
   const state=card.querySelector('.member-presence');
   const user=presenceUsers.find(item=>String(item.id)===userId);
   if(state&&user){state.replaceChildren(presenceBadge(user));}
  });
 }catch(error){
  presenceList.replaceChildren();addText(presenceList,'div',error.message||'Não foi possível carregar a presença.','presence-empty');
 }
}
function addPresenceLauncher(){
 const button=document.createElement('button');button.type='button';button.className='presence-launch';button.addEventListener('click',openPresence);
 addText(button,'span','PRESENÇA EM TEMPO REAL','dashboard-eyebrow');
 addText(button,'strong','Ver quem está online');
 addText(button,'span','Carregando…','presence-count');
 const sub=addText(button,'small','Clique para ver a lista completa.');sub.id='presence-launch-sub';
 button.querySelector('.presence-count').id='presence-launch-count';
 membersList.append(button);
}
async function load(){
 try{
  const {users=[],allUsers=[],currentUserId}=await api('/api/admin/users');
  requestsList.textContent='';
  if(!users.length)empty(requestsList,'Nenhuma solicitação pendente no momento.');
  for(const user of users){
   const card=document.createElement('article');card.className='user-card';
   addText(card,'h3',user.username||'Usuário sem nome');
   addText(card,'p','Cadastro: '+date(user.createdAt));
   addText(card,'div','Aguardando aprovação','user-status');
   const actions=document.createElement('div');actions.className='user-actions';
   const approve=document.createElement('button');approve.className='approve';approve.textContent='Aprovar';approve.onclick=()=>change(user,'approved');
   const reject=document.createElement('button');reject.className='reject';reject.textContent='Rejeitar';reject.onclick=()=>change(user,'rejected');
   actions.append(approve,reject);card.append(actions);requestsList.append(card);
  }
  membersList.textContent='';
  addPresenceLauncher();
  if(!allUsers.length)empty(membersList,'Nenhum usuário encontrado no banco de dados.');
  for(const user of allUsers){
   const card=document.createElement('article');card.className='user-card';card.dataset.userId=String(user.id);
   addText(card,'h3',user.username||'Usuário sem nome');
   addText(card,'p','Criado em: '+date(user.createdAt));
   const isAdmin=user.role==='admin';
   const info=document.createElement('div');info.className='member-meta';
   addText(info,'span',isAdmin?'Administrador':'Membro','role-badge '+(isAdmin?'is-admin':'is-member'));
   const status=document.createElement('div');status.className='member-presence';status.append(presenceBadge({online:false}));info.append(status);
   card.append(info);
   if(String(user.id)!==String(currentUserId)){
    const actions=document.createElement('div');actions.className='user-actions';
    const roleButton=document.createElement('button');roleButton.className=isAdmin?'role-demote':'role-promote';
    roleButton.textContent=isAdmin?'Tornar membro':'Tornar admin';roleButton.onclick=()=>toggleRole(user,isAdmin);
    const deleteButton=document.createElement('button');deleteButton.className='reject';deleteButton.textContent='Deletar usuário';deleteButton.onclick=()=>removeUser(user);
    actions.append(roleButton,deleteButton);card.append(actions);
   }
   membersList.append(card);
  }
  await refreshPresence();
  if(!poller)poller=setInterval(()=>{if(document.visibilityState==='visible')refreshPresence();},10000);
 }catch(error){requestsList.textContent='';membersList.textContent='';say(error.message);if(error.message.toLowerCase().includes('administrador'))location.replace('/');}
}
async function change(user,status){
 if(status==='rejected'){
  if(!confirm('Tem certeza que deseja rejeitar '+(user.username||'este usuário')+'? A conta será excluída permanentemente do banco de dados, incluindo favoritos e sessões. Esta ação não pode ser desfeita.'))return;
 }else if(!confirm('Deseja aprovar esta solicitação?'))return;
 try{await api('/api/admin/users',{method:'PATCH',body:{userId:user.id,status}});say(status==='approved'?'Usuário aprovado com sucesso.':'Solicitação rejeitada e conta excluída permanentemente.');await load();}
 catch(error){say(error.message);}
}
async function toggleRole(user,isAdmin){
 if(!confirm('Deseja '+(isAdmin?'rebaixar para membro':'promover a administrador')+' este usuário?'))return;
 try{await api('/api/admin/users',{method:'PATCH',body:{userId:user.id,action:'toggle-role'}});say(isAdmin?'Usuário agora é membro.':'Usuário agora é administrador.');await load();}
 catch(error){say(error.message);}
}
async function removeUser(user){
 if(!confirm('Tem certeza que deseja excluir '+(user.username||'este usuário')+'? Esta ação apaga a conta e seus favoritos e sessões, e não pode ser desfeita.'))return;
 try{await api('/api/admin/users',{method:'PATCH',body:{userId:user.id,action:'delete'}});say('Usuário excluído com sucesso.');await load();}
 catch(error){say(error.message);}
}
load();