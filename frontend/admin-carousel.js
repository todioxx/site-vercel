import { api } from './api-client.js';
import { DEFAULT_CAROUSEL } from './editorial-config.js';

const $=s=>document.querySelector(s);
const form=$('#carousel-form'),fields=$('#carousel-fields'),status=$('#carousel-status');
const slides=$('#carousel-slides'),authors=$('#carousel-authors');
let draft=null,dirty=false,saving=false;
const labels={authors:'Descoberta de autores',infinite:'Visão infinita',random:'Livro aleatório'};
const make=(tag,cls,text,parent)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;parent?.append(el);return el};
function notice(message,error=false){status.textContent=message;status.classList.toggle('error',error);}
function changed(){dirty=true;notice('Alterações não salvas.');}
function button(parent,text,fn){const el=make('button','carousel-button',text,parent);el.type='button';el.onclick=fn;return el;}
function field(parent,item,key,label,max,{wide=false,area=false,required=false,placeholder=''}={}){
  const group=make('label','carousel-field'+(wide?' wide':''),'',parent);
  make('span','',label,group);
  const input=make(area?'textarea':'input','','',group);
  if(!area)input.type='text';else input.rows=3;
  input.maxLength=max;input.required=required;input.value=item[key]||'';input.placeholder=placeholder;
  input.oninput=()=>{item[key]=input.value;changed();};
  return input;
}
function move(list,index,delta,render){
  const target=index+delta;if(target<0||target>=list.length)return;
  [list[index],list[target]]=[list[target],list[index]];changed();render();
}
function renderSlides(){
  slides.replaceChildren();
  draft.slides.forEach((page,i)=>{
    const card=make('article','carousel-item','',slides);
    const head=make('header','','',card);
    make('h3','',labels[page.id],head);
    const actions=make('div','carousel-buttons','',head);
    const check=make('label','carousel-check','',actions);
    const input=make('input','','',check);input.type='checkbox';input.checked=page.enabled;
    make('span','','Ativa',check);
    input.onchange=()=>{if(!input.checked&&draft.slides.filter(s=>s.enabled).length===1){input.checked=true;notice('Mantenha pelo menos uma página ativa.',true);return;}page.enabled=input.checked;changed();};
    const up=button(actions,'↑',()=>move(draft.slides,i,-1,renderSlides));up.disabled=i===0;up.setAttribute('aria-label','Mover '+labels[page.id]+' para cima');
    const down=button(actions,'↓',()=>move(draft.slides,i,1,renderSlides));down.disabled=i===draft.slides.length-1;down.setAttribute('aria-label','Mover '+labels[page.id]+' para baixo');
    const grid=make('div','carousel-fields','',card);
    field(grid,page,'title','Título',100,{required:true});
    field(grid,page,'preview','Nome no card lateral',60,{required:true});
    field(grid,page,'description','Descrição',320,{wide:true,area:true});
    field(grid,page,'background','Imagem de fundo (URL HTTPS ou caminho do site)',2048,{wide:true,placeholder:'https://…'});
    field(grid,page,'button',page.id==='authors'?'Texto do botão de obras':'Texto do botão',60,{required:true});
  });
}
function renderAuthors(openIndex=-1){
  authors.replaceChildren();
  $('#add-author').disabled=draft.authors.length>=40;
  if(!draft.authors.length)make('p','','Nenhum autor cadastrado.',authors);
  draft.authors.forEach((author,i)=>{
    const card=make('details','carousel-item author-item','',authors);
    card.open=i===openIndex;
    const summary=make('summary','',author.name||'Novo autor',card);
    const grid=make('div','carousel-fields','',card);
    const name=field(grid,author,'name','Nome do autor',120,{required:true});
    name.addEventListener('input',()=>summary.textContent=name.value||'Novo autor');
    field(grid,author,'country','País',100);
    field(grid,author,'years','Período ou nascimento e falecimento',80);
    field(grid,author,'genre','Gênero literário',100);
    field(grid,author,'photo','Retrato (URL HTTPS ou caminho do site)',2048,{wide:true,placeholder:'https://…'});
    field(grid,author,'bio','Biografia',1800,{area:true,wide:true});
    const actions=make('div','carousel-buttons','',card);
    const up=button(actions,'↑ Mover',()=>move(draft.authors,i,-1,()=>renderAuthors(i-1)));up.disabled=i===0;
    const down=button(actions,'↓ Mover',()=>move(draft.authors,i,1,()=>renderAuthors(i+1)));down.disabled=i===draft.authors.length-1;
    button(actions,'Remover autor',()=>{if(!confirm('Remover '+(author.name||'este autor')+' do carrossel?'))return;draft.authors.splice(i,1);changed();renderAuthors();});
  });
}
$('#add-author').onclick=()=>{
  if(draft.authors.length>=40)return;
  draft.authors.push({name:'',photo:'',country:'',years:'',genre:'',bio:''});
  changed();renderAuthors(draft.authors.length-1);
  authors.lastElementChild.querySelector('input')?.focus();
};
$('#restore-defaults').onclick=()=>{
  if(!confirm('Restaurar as três páginas e autores padrão? As alterações só serão aplicadas ao salvar.'))return;
  draft=structuredClone(DEFAULT_CAROUSEL);renderSlides();renderAuthors();changed();
};
// Collapsed author forms are opened before native validation focuses a missing field.
form.addEventListener('invalid',e=>{const card=e.target.closest('details');if(card)card.open=true;},true);
form.onsubmit=async e=>{
  e.preventDefault();if(!draft||saving)return;
  fields.disabled=true;saving=true;notice('Salvando no banco de dados…');
  try{
    const result=await api('/api/carousel',{method:'PUT',body:{config:draft}});
    draft=result.config;dirty=false;renderSlides();renderAuthors();notice('Carrossel salvo com sucesso. Atualize a página inicial para conferir.');
  }catch(error){notice(error.message,true);}
  finally{saving=false;fields.disabled=false;}
};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
try{
  const result=await api('/api/carousel?admin=1');draft=result.config;
  renderSlides();renderAuthors();form.hidden=false;notice('');
}catch(error){notice(error.message,true);}
