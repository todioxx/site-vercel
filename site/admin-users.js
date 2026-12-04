import { api } from '/api-client.js';
const requestsList=document.querySelector('#users');
const membersList=document.querySelector('#all-users');
const notice=document.querySelector('#notice');
const say=(message)=>{notice.textContent=message;};
const date=value=>value?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(value)):'—';
function empty(container,message){const node=document.createElement('p');node.className='empty';node.textContent=message;container.append(node);}
function addText(parent,tag,value,className=''){const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;}
async function load(){
 try{
  const {users=[],allUsers=[]}=await api('/api/admin/users');
  requestsList.textContent='';
  if(!users.length)empty(requestsList,'Nenhuma solicitação pendente ou rejeitada no momento.');
  for(const user of users){
   const card=document.createElement('article');card.className='user-card';
   addText(card,'h3',[user.firstName,user.lastName].filter(Boolean).join(' ')||'Sem nome informado');
   addText(card,'p',user.email);
   addText(card,'p','Cadastro: '+date(user.createdAt));
   addText(card,'div',user.status==='pending_approval'?'Aguardando aprovação':'Acesso rejeitado','user-status');
   const actions=document.createElement('div');actions.className='user-actions';
   const approve=document.createElement('button');approve.className='approve';approve.textContent='Aprovar';approve.onclick=()=>change(user,'approved');
   const reject=document.createElement('button');reject.className='reject';reject.textContent='Rejeitar';reject.onclick=()=>change(user,'rejected');
   actions.append(approve,reject);card.append(actions);requestsList.append(card);
  }
  membersList.textContent='';
  if(!allUsers.length)empty(membersList,'Nenhum usuário encontrado no banco de dados.');
  for(const user of allUsers){
   const card=document.createElement('article');card.className='user-card';
   addText(card,'h3',[user.firstName,user.lastName].filter(Boolean).join(' ')||'Nome não informado');
   addText(card,'p','Nome: '+(user.firstName||'—'));
   addText(card,'p','Sobrenome: '+(user.lastName||'—'));
   addText(card,'p','E-mail: '+user.email);
   addText(card,'p','Criado em: '+date(user.createdAt));
   const role=user.role==='admin'?'Administrador':'Membro';
   const status=user.status==='approved'?'Ativo':user.status==='pending_approval'?'Aguardando aprovação':user.status==='pending_email'?'Aguardando confirmação de e-mail':user.status==='rejected'?'Rejeitado':user.status;
   const info=document.createElement('div');info.className='member-meta';
   const roleBadge=addText(info,'span',role,'role-badge '+(user.role==='admin'?'is-admin':'is-member'));
   addText(info,'span','Status da conta: '+status,'account-status');
   card.append(info);membersList.append(card);
  }
 }catch(e){requestsList.textContent='';membersList.textContent='';say(e.message);if(e.message.toLowerCase().includes('administrador'))location.replace('/');}
}
async function change(user,status){
 const action=status==='approved'?'aprovar':'rejeitar';
 if(!confirm('Deseja '+action+' o acesso de '+user.email+'?'))return;
 try{await api('/api/admin/users',{method:'PATCH',body:{userId:user.id,status}});say(status==='approved'?'Usuário aprovado com sucesso.':'Usuário rejeitado.');await load();}
 catch(e){say(e.message);}
}
document.querySelector('#logout').onclick=async()=>{try{await api('/api/auth/logout',{method:'POST'});}finally{location.replace('/login.html');}};
load();
