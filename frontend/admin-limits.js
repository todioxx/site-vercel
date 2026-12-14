import {api} from './api-client.js';

const $ = id => document.getElementById(id);
const endpoint = '/api/admin/pdf-limits';
const fields = {
  gap_seconds:['Intervalo entre downloads (s)',0,60],
  per_book:['Mesmo livro em 5 min',1,500],
  per_minute:['Downloads em 1 min',1,500],
  per_hour:['Downloads em 1 hora',1,1000],
  per_day:['Downloads em 24 horas',1,2000],
  read_minute:['Autorizações de leitura em 1 min',1,500],
  strikes:['Recusas para bloquear em 1 min',2,100],
  block_minutes:['Bloqueio temporário (min)',1,1440]
};
const reasons = {gap:'Intervalo mínimo',book:'Mesmo livro',minute:'Cota por minuto',hour:'Cota por hora',
  day:'Cota diária',read:'Cota de leitura',blocked:'Bloqueio temporário',reset:'Contagem zerada',
  exempt:'Isenção concedida',enforce:'Isenção removida'};
const kinds = {read:'Leitura',download:'Download',account:'Conta'};
const fmt = value => new Date(value).toLocaleString('pt-BR');
let data, busy=false;

function add(parent,tag,text) {
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  parent.append(el);
  return el;
}
for (const [key,[title,min,max]] of Object.entries(fields)) {
  const input=add(add($('fields'),'label',title),'input');
  Object.assign(input,{name:key,type:'number',min,max,step:1,required:true});
}
function explain(){
  const el=$('rules').elements;
  $('explain').textContent=el.enabled.checked
    ? 'Após '+el.strikes.value+' recusas em 1 min, a ação fica bloqueada por '+el.block_minutes.value+' min. As outras cotas continuam valendo.'
    : 'Limites desativados. As autorizações deixam de ser contadas até a reativação.';
}
function accounts(){
  const filter=$('search').value.trim().toLowerCase();
  const body=$('accounts');
  body.replaceChildren();
  for(const u of data.accounts.filter(u=>u.username.toLowerCase().includes(filter))){
    const row=add(body,'tr');
    for(const v of [u.username,u.hourly,u.downloads,u.reads]) add(row,'td',v);
    const blocks=['download','read'].filter(k=>u[k+'_block']).map(k=>kinds[k]+' até '+fmt(u[k+'_block']));
    const status=!data.settings.enabled?'Pausado':u.exempt?'Isento':blocks.join(' · ')||'Ativo';
    add(row,'td',status).className=status==='Ativo'?'good':'warn';
    const actions=add(row,'td');
    for(const [action,label] of [['reset','Zerar e desbloquear'],u.exempt?['enforce','Remover isenção']:['exempt','Isentar']]){
      const btn=add(actions,'button',label);
      btn.onclick=()=>{
        if(confirm(label+' para '+u.username+'? As contagens e bloqueios de leitura e download serão zerados.'))
          refresh({action,userId:u.id});
      };
    }
  }
  if(!body.children.length)add(add(body,'tr'),'td','Nenhuma conta encontrada.').colSpan=6;
}
function render(){
  const el=$('rules').elements;
  for(const key of Object.keys(fields))el[key].value=data.settings[key];
  el.enabled.checked=data.settings.enabled;
  explain();
  accounts();
  $('events').replaceChildren();
  for(const e of data.events){
    const row=add($('events'),'tr');
    for(const v of [fmt(e.created_at),e.username,kinds[e.kind],reasons[e.reason]||e.reason,e.title||'—'])add(row,'td',v);
  }
  if(!data.events.length)add(add($('events'),'tr'),'td','Nenhuma ocorrência registrada.').colSpan=5;
  $('content').hidden=false;
}
async function refresh(body){
  if(busy)return;
  busy=true;
  $('feedback').className='';
  $('feedback').textContent='Atualizando…';
  $('content').inert=true;
  try{
    if(body)await api(endpoint,{method:'PATCH',body});
    data=await api(endpoint);
    render();
    $('feedback').textContent=(body?'Alterações salvas · ':'Atualizado · ')+new Date().toLocaleTimeString('pt-BR');
  }catch(e){
    $('feedback').className='error';
    $('feedback').textContent=e.message;
    if(!body)$('content').hidden=true;
  }finally{busy=false;$('content').inert=false;}
}
$('rules').oninput=explain;
$('rules').onsubmit=e=>{
  e.preventDefault();
  const el=e.target.elements;
  const settings={enabled:el.enabled.checked};
  for(const key of Object.keys(fields))settings[key]=el[key].valueAsNumber;
  refresh({action:'save',settings});
};
$('restore').onclick=()=>{if(confirm('Restaurar as regras padrão sem zerar o consumo?'))refresh({action:'restore'});};
$('refresh').onclick=()=>refresh();
$('search').oninput=accounts;
refresh();
