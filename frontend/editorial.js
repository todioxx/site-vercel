const root=document.querySelector('#editorial-banner');
const make=(tag,cls,text,parent)=>{const el=document.createElement(tag);el.className=cls||'';el.textContent=text||'';parent?.append(el);return el};
const initials=name=>name.split(/\s+/).filter(Boolean).map(s=>s[0]).slice(0,2).join('');
const portrait=(author,parent,cls)=>{const box=make('div',cls,'',parent);if(author.photo){const img=make('img','','',box);img.src=author.photo;img.alt=author.name;img.onerror=()=>{img.remove();box.textContent=initials(author.name)}}else box.textContent=initials(author.name);return box};
async function init(){
 const response=await fetch('/editorial-authors.json');if(!response.ok)throw Error('Autores indisponíveis');const data=await response.json();
 const authors=data.authors||[];let slide=1,detail=false;
 const stage=make('div','editorial-stage','',root), controls=make('div','editorial-controls','',root);
 const slides=['Autores','Visão infinita','Surpreenda-me'];
 const previews=['Descubra novos autores','Mundo infinito','Surpreenda-me'];
 const left=make('button','editorial-preview editorial-left','',root),right=make('button','editorial-preview editorial-right','',root);
 left.onclick=()=>show(slide+1);right.onclick=()=>show(slide+2);
 const updatePreviews=()=>{left.textContent=previews[(slide+1)%3];right.textContent=previews[(slide+2)%3];left.dataset.theme=(slide+1)%3;right.dataset.theme=(slide+2)%3;};
 const show=(index)=>{slide=(index+slides.length)%slides.length;detail=false;updatePreviews();stage.replaceChildren();stage.className='editorial-stage editorial-slide-'+slide;
 if(slide===0&&data.background)stage.style.backgroundImage='linear-gradient(90deg,#0002,#0005),url('+JSON.stringify(data.background)+')';else stage.style.backgroundImage='';
 const panel=make('div','editorial-glass','',stage);
 make('small','editorial-kicker','TODIOX · DESCOBERTA LITERÁRIA',panel);
 make('h2','',slide===0?'Conheça novos autores':slide===1?'Entre em um mundo infinito':'Não sabe o que ler?',panel);
 make('p','',slide===0?'Descubra as mentes por trás de grandes histórias.':slide===1?'Explore o catálogo sem limites.':'Deixe o acaso escolher sua próxima história.',panel);
 if(slide===0){const grid=make('div','editorial-authors','',panel);for(const author of authors){const btn=make('button','editorial-author','',grid);btn.type='button';portrait(author,btn,'editorial-avatar');make('span','',author.name,btn);btn.onclick=()=>openAuthor(author)}}
 else if(slide===1){const link=make('a','editorial-action','Explorar universo →',panel);link.href='/infinite.html'}
 else{const btn=make('button','editorial-action','Surpreenda-me',panel);btn.onclick=()=>{const cards=[...document.querySelectorAll('#rows .card[data-book-id]')];if(cards.length)cards[Math.floor(Math.random()*cards.length)].click();else btn.textContent='Aguarde o catálogo carregar'};}
 controls.querySelectorAll('[data-slide]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.slide)===slide)));
 };
 const openAuthor=author=>{detail=true;stage.replaceChildren();stage.className='editorial-stage editorial-detail';stage.style.backgroundImage='';portrait(author,stage,'editorial-portrait');const bio=make('div','editorial-bio','',stage);const back=make('button','editorial-action','← Outros autores',bio);back.onclick=()=>show(0);make('h2','',author.name,bio);make('p','editorial-meta',[author.years,author.country,author.genre].filter(Boolean).join(' · '),bio);make('p','',author.bio,bio);const shelf=make('div','editorial-shelf','',stage);make('h3','','Estante do autor',shelf);const books=make('div','editorial-books','',shelf);const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');const key=norm(author.name);const matches=[...new Map([...document.querySelectorAll('#rows .card[data-book-id]')].filter(card=>norm(card.querySelector(':scope > span:not(.heart)')?.textContent||'')===key).map(card=>[card.dataset.bookId,card])).values()];for(let i=matches.length-1;i>0;i--){const k=Math.floor(Math.random()*(i+1));[matches[i],matches[k]]=[matches[k],matches[i]]}for(const original of matches.slice(0,3)){const book=make('button','editorial-book',original.querySelector('b')?.textContent,books);book.style.background=original.style.background;book.onclick=()=>original.click()}if(!matches.length)make('p','','Nenhuma obra vinculada encontrada no catálogo.',books);const link=make('button','editorial-action','Buscar obras no catálogo',bio);link.onclick=()=>{const input=document.querySelector('#search');input.value=author.name;input.dispatchEvent(new Event('input'));document.querySelector('#rows').scrollIntoView({behavior:'smooth'})};back.focus();};
 const prev=make('button','editorial-arrow','‹',controls);prev.setAttribute('aria-label','Anterior');prev.onclick=()=>show(slide+1);
 slides.forEach((label,i)=>{const btn=make('button','editorial-dot','',controls);btn.dataset.slide=i;btn.setAttribute('aria-label',label);btn.onclick=()=>show(i)});
 const next=make('button','editorial-arrow','›',controls);next.setAttribute('aria-label','Próximo');next.onclick=()=>show(slide+2);
 show(1);
}
if(root)init().catch(e=>{console.error(e);root.hidden=true});
