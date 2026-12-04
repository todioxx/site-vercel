import { api } from '/api-client.js';

const notice=document.querySelector('#notice');
const palette=['#8b7cf6','#39b8a5','#e5a14b','#e16d91','#5d9de5','#b18bd9','#9da85a','#d17b53','#65a9ad','#b879b0'];
const $=selector=>document.querySelector(selector);
const number=value=>Number(value||0).toLocaleString('pt-BR');

function renderGenres(books){
  const counts=new Map();
  for(const book of books){const genre=String(book.genre||'Outros').trim()||'Outros';counts.set(genre,(counts.get(genre)||0)+1);}
  const entries=[...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'pt-BR'));
  const root=$('#genre-chart');
  root.replaceChildren();
  if(!entries.length){root.innerHTML='<div class="empty-chart">Ainda não há livros cadastrados.</div>';return;}
  const max=Math.max(...entries.map(item=>item[1]));
  entries.forEach(([genre,count],index)=>{
    const row=document.createElement('div');row.className='genre-row';
    const name=document.createElement('span');name.className='genre-name';name.textContent=genre;
    const track=document.createElement('div');track.className='genre-track';
    const fill=document.createElement('div');fill.className='genre-fill';fill.style.width=(count/max*100)+'%';fill.style.background=palette[index%palette.length];track.append(fill);
    const value=document.createElement('span');value.className='genre-count';value.textContent=number(count);
    row.append(name,track,value);root.append(row);
  });
}

function renderUsers(stats){
  const total=Number(stats.total||0),admins=Number(stats.admins||0),members=Number(stats.members||0);
  $('#users-donut-total').textContent=number(total);
  const adminAngle=total?admins/total*360:0;
  const memberAngle=total?members/total*360:0;
  const donut=$('#users-donut');
  donut.style.background=total
    ? 'conic-gradient(#8b7cf6 0deg '+adminAngle+'deg,#39b8a5 '+adminAngle+'deg '+(adminAngle+memberAngle)+'deg,#777 '+(adminAngle+memberAngle)+'deg 360deg)'
    : 'conic-gradient(#ffffff20 0deg 360deg)';
  const legend=$('#users-legend');legend.replaceChildren();
  [['Administradores',admins,'#8b7cf6'],['Membros',members,'#39b8a5']].forEach(([label,count,color])=>{
    const item=document.createElement('div');item.className='legend-item';
    const dot=document.createElement('span');dot.className='legend-dot';dot.style.background=color;
    const name=document.createElement('span');name.className='legend-name';name.textContent=label;
    const value=document.createElement('strong');value.className='legend-value';value.textContent=number(count);
    item.append(dot,name,value);legend.append(item);
  });
}

async function loadDashboard(){
  const button=$('#refresh-stats');button.disabled=true;button.textContent='Atualizando…';notice.textContent='';
  try{
    const [bookData,userData]=await Promise.all([api('/api/admin/books'),api('/api/admin/users')]);
    const books=Array.isArray(bookData.books)?bookData.books:[];
    const stats=userData.userStats||{total:(userData.allUsers||[]).length+(userData.users||[]).length,admins:0,members:0};
    $('#total-books').textContent=number(books.length);
    $('#total-users').textContent=number(stats.total);
    renderGenres(books);renderUsers(stats);
    const pending=(userData.users||[]).filter(user=>user.status==='pending_approval').length;
    const badge=$('#pending-count');badge.hidden=!pending;badge.textContent=number(pending);
  }catch(error){
    notice.textContent=error.message||'Não foi possível carregar os indicadores.';
    if((error.message||'').toLowerCase().includes('administrador'))location.replace('/');
  }finally{button.disabled=false;button.textContent='↻ Atualizar dados';}
}
$('#refresh-stats').addEventListener('click',loadDashboard);
await loadDashboard();