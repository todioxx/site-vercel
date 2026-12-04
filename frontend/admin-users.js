import { api } from '/api-client.js';
const requestsList=document.querySelector('#users');
const membersList=document.querySelector('#all-users');
const notice=document.querySelector('#notice');
const say=message=>{notice.textContent=message;};
const date=value=>value?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(value)):'—';
function empty(container,message){const node=document.createElement('p');node.className='empty';node.textContent=message;container.append(node);}
function addText(parent,tag,value,className=''){const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;}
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
  if(!allUsers.length)empty(membersList,'Nenhum usuário encontrado no banco de dados.');
  for(const user of allUsers){
   const card=document.createElement('article');card.className='user-card';card.dataset.userId=String(user.id);
   addText(card,'h3',user.username||'Usuário sem nome');
   addText(card,'p','Criado em: '+date(user.createdAt));
   const isAdmin=user.role==='admin';
   const info=document.createElement('div');info.className='member-meta';
   addText(info,'span',isAdmin?'Administrador':'Membro','role-badge '+(isAdmin?'is-admin':'is-member'));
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