import {api} from '/api-client.js';
const $=id=>document.getElementById(id);
const names={github:'GitHub',backblaze:'Backblaze B2',coritan:'Coritan'};
const labels={verified:'Verificado',unverified:'Não verificado',pending:'Pendente',missing:'Ausente',quarantined:'Em quarentena'};
let data;let inventoryMode='books';let radarRows=[];let radarMissing=[];let radarKind='covers';const radarHashes=new Map();let fileSizeSort='desc';
const fmt=n=>n==null?'Desconhecido':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(Number(n)/1e6)+' MB';
function el(tag,text,parent){const node=document.createElement(tag);if(text!=null)node.textContent=text;if(parent)parent.append(node);return node;}
function card(parent,label,value,note){const c=el('article',null,parent);c.className='storage-card '+(parent.id==='providers'?'provider-card':'metric-card');if(parent.id==='providers')c.dataset.provider=Object.keys(names).find(k=>names[k]===label)||'';el('small',label,c);el('strong',value,c);if(note)el('small',note,c);return c;}
function render(){
  $('totals').replaceChildren();$('providers').replaceChildren();$('cleanup-queue').replaceChildren();$('operations-list').replaceChildren();$('integrity-summary').replaceChildren();$('integrity-actions').replaceChildren();
  card($('totals'),'Arquivos',data.totals.files);
  card($('totals'),'Hashes cadastrados',data.totals.hashed);
  card($('totals'),'Fila de exclusão',data.totals.queued);
  card($('totals'),'Reservas ativas',data.totals.reserved);
  card($('integrity-summary'),'Ativos cadastrados',data.totals.files);card($('integrity-summary'),'Hashes registrados',data.totals.hashed);card($('integrity-summary'),'Réplicas aposentadas',(data.allReplicas||[]).filter(r=>r.state==='retired').length);card($('integrity-summary'),'Operações em revisão',(data.recovery||[]).length);
  for(const [id,name] of Object.entries(names)){
    const p=data.providers.find(x=>x.provider===id)||{files:0,bytes:0,verified:0,unknown_size:0,unlinked:0};
    const c=card($('providers'),name,fmt(p.bytes),p.files+' registros · '+p.verified+' verificados · '+(p.missing||0)+' ausentes · '+p.unlinked+' sem vínculo');
    if(p.unknown_size)el('p',p.unknown_size+' tamanhos desconhecidos',c);
    if(id!=='github'){const bar=el('progress',null,c);bar.max=9e9;bar.value=Math.min(Number(p.bytes),bar.max);bar.setAttribute('aria-label','Consumo catalogado em relação à referência de 9 GB');el('small','Referência preventiva: 9 GB',c);}
  }
  const reservations=data.reservations||[];
  el('h3','Reservas de upload', $('cleanup-queue'));
  el('p',reservations.length+' reservas registradas. Reservas expiradas podem ser substituídas automaticamente em um novo envio.',$('cleanup-queue'));
  if(!reservations.length)el('p','Nenhuma reserva registrada.',$('cleanup-queue'));
  for(const r of reservations){
    const line=el('article',null,$('cleanup-queue'));line.className='storage-card';
    el('strong',r.book_titles||'Arquivo ainda sem livro vinculado',line);
    el('div','SHA-256: '+r.sha256,line);
    el('div',(names[r.provider]||r.provider||'Provedor ainda não definido')+' · '+(r.object_key||'Objeto ainda não finalizado'),line);
    el('div',(r.reservation_state==='expired'?'Reserva expirada':'Reserva ativa')+' · expira em '+new Date(r.expires_at).toLocaleString('pt-BR'),line);
    el('small',r.active_operation?'Protegida por operação ativa.':'Sem operação de armazenamento ativa.',line);
    if(!r.active_operation){
      const b=el('button','Cancelar reserva',line);b.type='button';
      b.onclick=async()=>{if(!window.confirm('Cancelar somente esta reserva? O arquivo definitivo não será apagado. O staging associado ficará elegível para limpeza.'))return;b.disabled=true;try{const result=await api('/api/admin/storage',{method:'POST',body:{action:'reservation-cancel',sha256:r.sha256,ownerToken:r.owner_token,confirm:true}});$('notice').textContent=result.message;await load();}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}};
    }
  }
  const queue=data.assets.filter(a=>a.eligible_at);
  if(!queue.length)el('p','Nenhum arquivo na fila exibida.', $('cleanup-queue'));
  for(const a of queue)el('p',a.object_key+' — '+(a.deletion_started_at?'Exclusão iniciada':'Elegível em '+new Date(a.eligible_at).toLocaleString('pt-BR'))+' · '+a.reference_count+' vínculos',$('cleanup-queue'));
  for(const op of data.operations||[]){const line=el('p','Operação #'+op.id+' · '+op.action+' · arquivo '+op.asset_id+' · '+op.state,$('operations-list'));if(op.state==='requested'){const b=el('button','Executar operação',line);b.type='button';b.onclick=async()=>{if(!window.confirm('Executar operação #'+op.id+' agora?'))return;b.disabled=true;try{await api('/api/admin/storage',{method:'POST',body:{action:'execute',operationId:op.id,confirm:true}});await load();}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}};}}
  if(data.recoveryTestEnabled){
    const auditAsset=el('select',null,$('integrity-actions'));auditAsset.setAttribute('aria-label','Livro para auditoria física');
    const eligibleAuditAssets=(data.assets||[]).filter(a=>a.status==='verified'&&Number(a.reference_count)>0&&String(a.object_key||'').startsWith('PDFs/'));
    auditAsset.add(new Option('Selecione um PDF para auditar',''));
    for(const a of eligibleAuditAssets){const title=a.book_titles||('Ativo #'+a.id);auditAsset.add(new Option(title+' · '+(names[a.provider]||a.provider),String(a.id)));}
    const audit=el('button','Verificar fisicamente as réplicas (sem excluir)', $('integrity-actions'));audit.type='button';audit.disabled=!eligibleAuditAssets.length;
    audit.onclick=async()=>{const assetId=auditAsset.value;if(!assetId){$('notice').textContent='Selecione um livro antes de iniciar a auditoria.';return;}if(!window.confirm('Ler e conferir SHA-256 e tamanho da cópia principal e das réplicas aposentadas deste livro? Nenhum arquivo será apagado.'))return;audit.disabled=true;try{const result=await api('/api/admin/storage',{method:'POST',body:{action:'cleanup-physical-audit-preview',assetId,confirm:true}});const wrap=el('article',null,$('integrity-summary'));wrap.className='storage-card';el('strong','Auditoria física — '+result.base.bookTitles,wrap);el('p','Principal '+result.base.activeProvider+': SHA-256 e tamanho conferidos. '+result.base.bookReferences+' vínculo(s).',wrap);if(!result.replicas.length)el('p','Nenhuma réplica aposentada registrada para este arquivo.',wrap);for(const item of result.replicas){const line=el('div',null,wrap);el('strong',item.provider+' · '+item.objectKey,line);el('div',item.physical+' — '+item.reason,line);}el('p','Modo somente leitura: nenhuma data alterada e nenhuma exclusão executada.',wrap);$('notice').textContent='Auditoria física concluída.';}catch(e){$('notice').textContent=e.message;}finally{audit.disabled=false;}};
    const latest=(data.operations||[]).find(o=>String(o.asset_id)==='186');
    const a=data.assets.find(a=>String(a.id)==='186'&&a.status==='verified');
    if(a&&latest&&latest.action==='migrate'&&latest.destination==='coritan'){
      const requested=latest.state==='requested';
      const stale=latest.state==='running'&&latest.error_message==='Preview recovery test: simulated stale running';
      const failed=latest.state==='failed'&&latest.error_message==='Preview recovery test: simulated stale running';
      if(requested||stale||failed){
        const line=el('p','Teste de recuperação de execução travada — teste9 · operação #'+latest.id ,$('cleanup-queue'));
        const action=requested?'recovery-test-stuck':(stale||failed)?'recovery-test-run-stuck':null;
        if(action){
          const b=el('button',requested?'Simular execução travada':'Recuperar operação travada',line);b.type='button';
          b.onclick=async()=>{if(!window.confirm(requested?'Marcar a operação como running há 16 minutos?':'Recuperar automaticamente a operação travada?'))return;b.disabled=true;try{const result=await api('/api/admin/storage',{method:'POST',body:{action,operationId:latest.id,confirm:true}});await load();$('notice').textContent=result.message||'Recuperação executada: '+result.execution?.state;}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}};
        }else el('small','Operação marcada como travada. Atualize o inventário.',line);
      }
    }
  }
  const preview=data.cleanupPreview||[];
  const stagingButton=el('button','Revisar e limpar temporários manualmente',$('cleanup-queue'));stagingButton.type='button';stagingButton.onclick=async()=>{if(!window.confirm('Executar agora a limpeza física dos objetos temporários elegíveis? Serão processados até 2 itens. Nenhum PDF ativo, capa ou réplica será apagado.'))return;stagingButton.disabled=true;try{const result=await api('/api/admin/storage',{method:'POST',body:{action:'staging-cleanup-manual',confirm:true}});$('notice').textContent=result.message+' Concluídos: '+result.completed+' · Falhas: '+result.failed+' · Ignorados: '+result.skipped;await load();}catch(e){$('notice').textContent=e.message;}finally{stagingButton.disabled=false;}};
  el('h3','Prévia de limpeza — somente auditoria',$('cleanup-queue'));
  el('p',preview.length+' réplicas aposentadas analisadas. Nenhuma exclusão será executada nesta tela.',$('cleanup-queue'));
  if(data.recoveryTestEnabled){
    const accelerated=el('button','Simular carência de 24 horas (Preview)', $('cleanup-queue'));
    accelerated.type='button';
    accelerated.onclick=async()=>{
      if(!window.confirm('Simular 24 horas para as réplicas do teste9? Isto não altera datas e não apaga arquivos.'))return;
      accelerated.disabled=true;
      try{
        const result=await api('/api/admin/storage',{method:'POST',body:{action:'cleanup-accelerated-preview',confirm:true}});
        const wrap=el('article',null,$('cleanup-queue'));wrap.className='storage-card';
        el('strong','Resultado da simulação acelerada — '+result.replicas.length+' réplicas',wrap);
        el('p','Modo somente auditoria. Datas reais preservadas; exclusão física não executada.',wrap);
        for(const replica of result.replicas){
          const item=el('div',null,wrap);
          el('strong',replica.book_titles||'Sem livro vinculado',item);
          el('div',replica.provider+' · '+replica.object_key,item);
          el('div','SHA-256: '+replica.sha256,item);
          el('strong',replica.simulated_eligible?'Elegível no cenário acelerado':'Bloqueada pelas proteções',item);
          if(!replica.simulated_eligible)el('small','Verifique estado principal, réplica ativa, operação concorrente e vínculo.',item);
        }
        $('notice').textContent='Simulação concluída. Nenhuma exclusão realizada.';
      }catch(e){$('notice').textContent=e.message;}
      finally{accelerated.disabled=false;}
    };
  }
  if(!preview.length)el('p','Nenhuma réplica aposentada encontrada.',$('cleanup-queue'));
  for(const r of preview){
    const age=Math.max(0,Math.floor((Date.now()-Date.parse(r.retired_at))/3600000));
    const line=el('article',null,$('cleanup-queue'));line.className='storage-card';
    el('strong',r.book_titles||'Sem livro vinculado',line);
    el('div','SHA-256: '+r.sha256,line);
    el('div','Réplica: '+r.provider+' · '+r.object_key,line);
    el('div','Principal: '+r.active_provider+' · '+r.active_object_key,line);
    el('div','Aposentada há '+age+' horas · '+r.book_references+' vínculo(s)',line);
    el('strong',r.preview_reason,line);
    const existing=(data.replicaCleanupOperations||[]).find(op=>String(op.replica_id)===String(r.replica_id)&&['requested','running','completed'].includes(op.state));
    if(r.active_replica_verified&&!r.operation_in_progress&&r.is_not_active&&!existing){
      const b=el('button','Solicitar exclusão desta réplica',line);b.type='button';
      b.onclick=async()=>{if(!window.confirm('Solicitar exclusão física desta réplica? A cópia principal será preservada.'))return;b.disabled=true;try{const result=await api('/api/admin/storage',{method:'POST',body:{action:'replica-cleanup-request',replicaId:r.replica_id,confirm:true}});await load();$('notice').textContent=result.message;}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}};
    }else if(existing)el('small','Limpeza #'+existing.id+' · '+existing.state,line);
  }
  for(const op of data.replicaCleanupOperations||[]){
    const line=el('p','Limpeza de réplica #'+op.id+' · réplica '+op.replica_id+' · '+op.state,$('operations-list'));
    if(op.state==='requested'){
      const b=el('button','Executar exclusão confirmada',line);b.type='button';
      b.onclick=async()=>{if(!window.confirm('Executar exclusão física da réplica #'+op.replica_id+'? O sistema verificará novamente carência, hash e cópia principal.'))return;b.disabled=true;try{const result=await api('/api/admin/storage',{method:'POST',body:{action:'replica-cleanup-execute',operationId:op.id,confirm:true}});await load();$('notice').textContent=result.message;}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}};
    }
  }
  for(const r of data.recovery||[])el('p','Auditoria necessária: operação interrompida #'+r.id,$('operations-list'));
  for(const r of data.retired||[])el('p','Réplica aposentada elegível para auditoria: '+(r.book_titles||'Livro não identificado')+' · '+r.provider+' / '+r.object_key,$('cleanup-queue'));
  filter();
}
function showBookDetails(book){
  $('book-detail').hidden=false;
  $('book-detail-title').textContent=book.title||'Livro sem título';
  const root=$('book-detail-content');root.replaceChildren();
  const grid=el('div',null,root);grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px';
  const pdf=el('article',null,grid);pdf.className='storage-card';
  el('small','CÓPIA ATIVA DO PDF',pdf);
  el('span','PROVEDOR',pdf).className='inventory-secondary';el('strong',book.pdf_provider?names[book.pdf_provider]||book.pdf_provider:'Não indexada',pdf);
  el('span','BUCKET',pdf).className='inventory-secondary';el('code',book.pdf_bucket||'—',pdf);
  el('span','CAMINHO FÍSICO',pdf).className='inventory-secondary';el('code',book.pdf_key||'PDF não indexado',pdf);
  el('span','SHA-256',pdf).className='inventory-secondary';el('code',book.pdf_sha256||'SHA-256 não cadastrado',pdf);
  const pdfDownload=el('button','↓ Baixar PDF',pdf);pdfDownload.type='button';pdfDownload.disabled=!book.pdf_asset_id||!book.pdf_provider||!book.pdf_key;pdfDownload.title=pdfDownload.disabled?'PDF ativo não disponível para download':'Baixar a cópia ativa do PDF';pdfDownload.style.marginTop='14px';pdfDownload.onclick=()=>{window.location.href='/api/book-download?id='+encodeURIComponent(book.id)+'&download=1';};
  const cover=el('article',null,grid);cover.className='storage-card';
  el('small','CAPA INDEXADA',cover);el('span','PROVEDOR',cover).className='inventory-secondary';el('strong',book.cover_provider?names[book.cover_provider]||book.cover_provider:'Não indexada',cover);
  if(book.cover_url){const img=el('img',null,cover);img.src=book.cover_url;img.alt='Capa de '+(book.title||'livro');img.loading='lazy';img.style.cssText='width:100%;max-width:150px;aspect-ratio:2/3;object-fit:cover;border-radius:10px;margin:10px 0'}
  el('span','BUCKET',cover).className='inventory-secondary';el('code',book.cover_bucket||'—',cover);el('span','CAMINHO FÍSICO',cover).className='inventory-secondary';el('code',book.cover_key||'Capa não indexada',cover);el('span','SHA-256',cover).className='inventory-secondary';el('code',book.cover_sha256||'SHA-256 não cadastrado',cover);
  const coverDownload=el('button','↓ Baixar capa',cover);coverDownload.type='button';coverDownload.disabled=!book.cover_asset_id||book.cover_provider!=='github'||!book.cover_key;coverDownload.title=coverDownload.disabled?'Capa ativa não disponível para download':'Baixar a cópia ativa da capa';coverDownload.style.marginTop='14px';coverDownload.onclick=()=>{window.location.href='/api/admin/storage?action=cover-download&bookId='+encodeURIComponent(book.id)+'&assetId='+encodeURIComponent(book.cover_asset_id);};
  el('p','ID do livro: '+book.id,root);
  $('book-detail').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function filter(){
  if(!data)return;
  const q=$('search').value.toLowerCase().trim(),p=$('provider').value,s=$('state').value,kind=$('file-kind')?.value||'',sort=$('file-sort')?.value||'size-desc';
  let assets=data.assets.filter(a=>(!p||a.provider===p)&&(!q||[a.object_key,a.sha256,a.bucket,a.book_titles].some(v=>String(v||'').toLowerCase().includes(q)))&&(!s||(s==='unlinked'?Number(a.reference_count)===0:s==='queued'?!!a.eligible_at:s==='deleting'?!!a.deletion_started_at:s==='retired'?false:a.status===s)));
  if(inventoryMode==='files'){assets=assets.filter(a=>!kind||(kind==='pdf'?String(a.object_key).startsWith('PDFs/'):String(a.object_key).startsWith('book-covers/')));assets.sort((a,b)=>{if(sort==='name-asc'||sort==='name-desc')return sort==='name-asc'?a.object_key.localeCompare(b.object_key):b.object_key.localeCompare(a.object_key);const av=Number(a.size_bytes)||-1,bv=Number(b.size_bytes)||-1;return sort==='size-asc'?((av<0?Infinity:av)-(bv<0?Infinity:bv)):((bv<0?Infinity:bv)-(av<0?Infinity:av));});}
  const head=$('inventory-head');head.replaceChildren();$('assets').replaceChildren();
  const row=(values,parent,tag='td')=>{const tr=el('tr',null,parent);for(const value of values)el(tag,value,tr);return tr;};
  if(inventoryMode==='books'){
    const books=new Map();for(const a of assets)for(const b of a.linked_books||[])books.set(String(b.id),b);
    $('count').textContent=books.size+' livros encontrados';
    row(['Livro','PDF ativo','Capa indexada','Detalhes'],head,'th');
    for(const b of books.values()){const tr=el('tr',null,$('assets'));const titleCell=el('td',null,tr),wrap=el('div',null,titleCell);wrap.className='inventory-book';if(b.cover_url){const img=el('img',null,wrap);img.src=b.cover_url;img.alt='';img.loading='lazy';}const meta=el('div',null,wrap);meta.className='book-meta';el('strong',b.title,meta);el('span','Registro editorial',meta).className='inventory-secondary';const pdfCell=el('td',null,tr);el('span',(names[b.pdf_provider]||b.pdf_provider||'Não indexado'),pdfCell).className='inventory-secondary';el('span',b.pdf_key||'PDF não indexado',pdfCell).className='inventory-path';const coverCell=el('td',null,tr);el('span',(names[b.cover_provider]||b.cover_provider||'Não indexada'),coverCell).className='inventory-secondary';el('span',b.cover_key||'Capa não indexada',coverCell).className='inventory-path';const td=el('td',null,tr);const btn=el('button','Detalhes',td);btn.type='button';btn.onclick=()=>showBookDetails(b);}
  }else if(inventoryMode==='files'){
    $('count').textContent=assets.length+' arquivos de '+data.totals.files;
    const header=el('tr',null,head);
    for(const title of ['Livro / arquivo / SHA-256','Provedor'])el('th',title,header);
    const sizeHead=el('th',null,header);
    const sizeButton=el('button','Tamanho ↕',sizeHead);sizeButton.type='button';sizeButton.title='Ordenar pelo controle de ordenação acima';sizeButton.onclick=()=>{$('file-sort').value=$('file-sort').value==='size-desc'?'size-asc':'size-desc';filter();};
    for(const title of ['Integridade','Vínculos','Limpeza'])el('th',title,header);
    for(const a of assets){const tr=el('tr',null,$('assets'));const cell=el('td',null,tr);el('strong',a.book_titles||'Sem livro vinculado',cell);el('span',a.object_key,cell).className='inventory-path';el('code',a.sha256||'Sem hash',cell);el('td',names[a.provider]||a.provider,tr);const sizeCell=el('td',null,tr);el('span',fmt(a.size_bytes),sizeCell).className='inventory-size';const status=el('td',null,tr);const pill=el('span',labels[a.status]||a.status,status);pill.className='status-pill status-'+a.status;el('td',a.reference_count,tr);const actions=el('td',a.deletion_started_at?'Iniciada':a.eligible_at?'Na fila':'—',tr);if(a.status==='verified'&&!a.deletion_started_at&&a.object_key.startsWith('PDFs/')&&Number(a.reference_count)>0){const select=el('select',null,actions);for(const [id,name] of Object.entries(names))if(id!==a.provider){const opt=el('option',name,select);opt.value=id;}const b=el('button','Migrar',actions);b.type='button';b.onclick=()=>requestOperation(a,'migrate',select.value);}}
  }else{
    const showDeleted=$('show-deleted-replicas')?.checked===true;
    const allowedStates=showDeleted?['verified','staging','retired','deleted']:['verified','staging','retired'];
    const reps=(data.allReplicas||[]).filter(r=>allowedStates.includes(r.state)&&(!p||r.provider===p)&&(!s||r.state===s)&&(!q||[r.book_titles,r.object_key,r.sha256].some(v=>String(v||'').toLowerCase().includes(q))));
    $('count').textContent=reps.length+' réplicas encontradas';
    row(['Livro','Provedor','Caminho físico','Estado','Data / histórico','SHA-256'],head,'th');
    for(const r of reps){const tr=el('tr',null,$('assets'));el('td',r.book_titles||'Sem vínculo',tr);el('td',names[r.provider]||r.provider,tr);el('td',r.object_key,tr);const td=el('td',null,tr);const pill=el('span',r.state,td);pill.className='status-pill status-'+(r.state==='verified'?'verified':r.state==='deleted'?'missing':'pending');const history=el('td',null,tr);const stamp=r.state==='deleted'?(r.retired_at||r.verified_at):r.retired_at;el('span',stamp?new Date(stamp).toLocaleString('pt-BR'):'—',history);if(r.state==='deleted')el('small','Registro preservado; objeto físico marcado como removido.',history).className='replica-history';el('td',r.sha256,tr);}
  }
}
async function requestOperation(a,action,destination){
  const message=(action==='delete'?'Solicitar exclusão física de ':'Solicitar migração de ')+a.object_key+(destination?' para '+names[destination]:'')+'? A solicitação não executa a operação imediatamente.';
  if(!window.confirm(message))return;
  try{const result=await api('/api/admin/storage',{method:'POST',body:{assetId:a.id,action,destination,confirmHash:a.sha256}});await load();$('notice').textContent=result.message;}catch(e){$('notice').textContent=e.message;}
}

function radarProviderKind(row){return row.key.startsWith('assets-site/book-covers/')?'covers':row.key.startsWith('book-covers/')?'covers':'pdfs';}
function renderDuplicateGroups(){
 const target=$('radar-duplicate-groups'),summary=$('radar-duplicate-summary');
 target.replaceChildren();summary.replaceChildren();
 const groups=new Map(),provider=$('radar-provider').value;
 for(const r of radarRows){
  const kind=radarProviderKind(r),key=provider+':'+r.key;
  const fingerprint=radarHashes.get(key)||r.asset?.sha256||r.sha||null;
  if(!fingerprint)continue;
  const id=kind+':'+fingerprint;
  if(!groups.has(id))groups.set(id,{kind,fingerprint,items:[],method:radarHashes.has(key)?'SHA-256 calculado do conteúdo físico':r.asset?.sha256?'SHA-256 cadastrado no Neon':'SHA-256 do nome físico'});
  groups.get(id).items.push(r);
 }
 const duplicates=[...groups.values()].filter(g=>g.items.length>1);
 card(summary,'Grupos com SHA-256 coincidente',duplicates.length);
 card(summary,'Arquivos nos grupos',duplicates.reduce((n,g)=>n+g.items.length,0));
 if(!duplicates.length){el('p','Nenhuma duplicidade confirmada pelos SHA-256 disponíveis. Calcule o SHA-256 dos arquivos ainda não verificados para ampliar a comparação.',target);return;}
 for(const group of duplicates){
  const box=el('article',null,target);box.className='storage-card';box.style.marginBottom='12px';
  el('strong',(group.kind==='covers'?'Capas':'PDFs')+' · '+group.items.length+' cópias',box);
  el('code','SHA-256: '+group.fingerprint,box);el('small',group.method,box);
  for(const item of group.items){const line=el('p',null,box);el('strong',item.asset?.book_titles||'Sem livro vinculado',line);el('code',item.key,line);el('small',(item.asset?'Ativo #'+item.asset.id+' · ':'Sem ativo no Neon · ')+(item.size==null?'tamanho desconhecido':fmt(item.size)),line);}
  el('small','Grupo identificado para revisão. Nenhuma cópia foi excluída.',box);
 }
}
function renderRadarTable(){
 const body=$('radar-objects');body.replaceChildren();
 const visible=radarRows.filter(r=>radarProviderKind(r)===radarKind);
 const missing=radarMissing.filter(a=>a.kind===radarKind);
 for(const r of visible){
  const tr=el('tr',null,body),first=el('td',null,tr);
  el('strong',r.asset?.book_titles||(radarKind==='covers'?'Capa sem livro vinculado':'PDF sem livro vinculado'),first);el('code',r.key,first);
  el('td',r.size==null?'—':fmt(r.size),tr);el('td',r.lastModified?new Date(r.lastModified).toLocaleString('pt-BR'):'—',tr);
  const state=el('td',r.classification,tr);state.style.color=r.classification==='Endereçado'?'#6ee7b7':'#fbbf24';
  el('td',r.asset?'Ativo #'+r.asset.id+' · '+r.asset.status:'Nenhum endereço cadastrado',tr);
  const action=el('td',null,tr);
  const hashKey=$('radar-provider').value+':'+r.key;
  const currentHash=radarHashes.get(hashKey)||r.asset?.sha256||r.sha;
  if(currentHash){el('small','SHA-256 disponível',action);el('code',currentHash,action);}
  else{
   const hashButton=el('button','Calcular SHA-256',action);hashButton.type='button';
   hashButton.onclick=async()=>{hashButton.disabled=true;hashButton.textContent='Calculando…';try{const result=await api('/api/admin/storage',{method:'POST',body:{action:'physical-hash',provider:$('radar-provider').value,key:r.key,confirm:true}});radarHashes.set(hashKey,result.sha256);renderDuplicateGroups();hashButton.textContent='SHA-256 calculado';el('code',result.sha256,action);$('radar-status').textContent='Hash calculado para '+r.key+' ('+result.sizeBytes+' bytes). Nenhum arquivo foi alterado.';}catch(e){hashButton.disabled=false;hashButton.textContent='Tentar SHA-256 novamente';$('radar-status').textContent='Falha ao calcular hash: '+e.message;}}; 
  }
  if(!r.asset&&!r.retiredReplica&&['coritan','github'].includes($('radar-provider').value)){
   const del=el('button','Excluir agora',action);del.type='button';del.style.borderColor='#fb7185';del.style.color='#fda4af';
   del.onclick=async()=>{
    const typed=window.prompt('EXCLUSÃO FÍSICA IMEDIATA\\nDigite exatamente o caminho para confirmar:\\n\\n'+r.key);
    if(typed!==r.key)return;
    del.disabled=true;
    try{
     const result=await api('/api/admin/storage',{method:'POST',body:{action:'physical-delete-unlinked',provider:$('radar-provider').value,key:r.key,expectedKey:r.key,confirm:true}});
     $('radar-status').textContent=result.message||'Objeto excluído e ausência confirmada.';
     await load();await loadRadar();
    }catch(e){$('radar-status').textContent='Exclusão bloqueada/falhou: '+e.message;}
    finally{del.disabled=false;}
   };
  }else el('span',r.asset?'Protegido':r.retiredReplica?'Preservado no histórico':'—',action);
 }
 for(const a of missing){
  const tr=el('tr',null,body),first=el('td',null,tr);el('strong',a.book_titles||'Ativo sem livro identificado',first);el('code',a.object_key,first);
  el('td','—',tr);el('td','—',tr);const state=el('td','Registrado, mas ausente fisicamente',tr);state.style.color='#fda4af';el('td','Ativo #'+a.id+' · '+a.status,tr);el('td','Não aplicável',tr);
 }
 if(!visible.length&&!missing.length){const tr=el('tr',null,body),td=el('td','Nenhum arquivo nesta categoria.',tr);td.colSpan=6;}
}
async function loadRadar(){
 const button=$('radar-refresh'),body=$('radar-objects'),summary=$('radar-summary'),status=$('radar-status');
 const provider=$('radar-provider').value;
 button.disabled=true;status.textContent='Consultando objetos físicos diretamente em '+provider+'…';body.replaceChildren();summary.replaceChildren();
 try{
  const physical=await api('/api/admin/storage?action=physical-list&provider='+encodeURIComponent(provider));
  const catalog=(data?.assets||[]).filter(a=>a.provider===provider);
  const normalizeKey=a=>provider==='github'&&a.bucket==='todioxx/assets-site'?'assets-site/'+a.object_key:a.object_key;
  const byKey=new Map(catalog.map(a=>[normalizeKey(a),a]));
  const replicaRows=(data?.allReplicas||[]).filter(r=>r.provider===provider);
  const retiredByKey=new Map(replicaRows.filter(r=>r.state==='retired'||r.state==='deleted').map(r=>[provider==='github'&&r.bucket==='todioxx/assets-site'?'assets-site/'+r.object_key:r.object_key,r]));
  const seen=new Set();
  const hashOf=key=>{const m=key.match(/--([a-f0-9]{64})--[a-f0-9]{32}[.]pdf$/)||key.match(/([a-f0-9]{64})(?:-[a-f0-9]{32})?[.]pdf$/);return m?.[1]||null;};
  const physicalSha=o=>o.sha||hashOf(o.key)||o.etag?.replaceAll('"','')||null;
  radarRows=physical.objects.map(o=>{
   const asset=byKey.get(o.key),retiredReplica=retiredByKey.get(o.key);if(asset)seen.add(o.key);
   const sha=hashOf(o.key),fingerprint=physicalSha(o);
   const dup=fingerprint&&physical.objects.some(x=>x.key!==o.key&&physicalSha(x)===fingerprint);
   const classification=asset?(dup?'Endereçado · possível duplicado':'Endereçado'):retiredReplica?(retiredReplica.state==='deleted'?'Histórico · excluído':'Réplica aposentada'):'Órfão físico';
   return {...o,asset,retiredReplica,sha,fingerprint,classification};
  });
  radarMissing=catalog.filter(a=>!seen.has(normalizeKey(a))).map(a=>({...a,kind:a.bucket==='todioxx/assets-site'?'covers':'pdfs'}));
  const kinds=['pdfs','covers'];
  const counts=Object.fromEntries(kinds.map(kind=>{
   const rows=radarRows.filter(r=>radarProviderKind(r)===kind),miss=radarMissing.filter(a=>a.kind===kind);
   return [kind,{physical:rows.length,addressed:rows.filter(r=>r.asset).length,orphans:rows.filter(r=>!r.asset).length,duplicates:rows.filter(r=>r.classification.includes('duplicado')).length,missing:miss.length}];
  }));
  const covers=counts.covers.physical,pdfs=counts.pdfs.physical;
  $('radar-github-tabs').hidden=provider!=='github';
  $('radar-covers-count').textContent='('+covers+')';$('radar-pdfs-count').textContent='('+pdfs+')';
  if(provider==='coritan')radarKind='pdfs';
  document.querySelectorAll('[data-radar-kind]').forEach(b=>b.classList.toggle('active',b.dataset.radarKind===radarKind));
  card(summary,'PDFs físicos',pdfs);
  if(provider==='github')card(summary,'Capas físicas',covers);
  card(summary,'PDFs endereçados',counts.pdfs.addressed);
  card(summary,'PDFs órfãos',counts.pdfs.orphans);
  card(summary,'PDFs ausentes',counts.pdfs.missing);
  if(provider==='github'){
   card(summary,'Capas endereçadas',counts.covers.addressed);
   card(summary,'Capas órfãs',counts.covers.orphans);
   card(summary,'Capas ausentes',counts.covers.missing);
  }
  card(summary,'Possíveis duplicados',counts.pdfs.duplicates+counts.covers.duplicates);
  renderRadarTable();
  renderDuplicateGroups();
  const totalMissing=radarMissing.length,totalOrphans=radarRows.filter(r=>!r.asset).length;
  status.textContent='Auditoria concluída em '+new Date(physical.generatedAt).toLocaleString('pt-BR')+' · '+physical.total+' objetos físicos · '+totalOrphans+' órfãos físicos · '+totalMissing+' registros ausentes. Origem: '+physical.bucket+(physical.truncated?' · ATENÇÃO: listagem incompleta.':'')+'.';
 }catch(e){status.textContent='Falha na consulta física: '+e.message;}
 finally{button.disabled=false;}
}
async function load(){ $('refresh').disabled=true;$('notice').textContent='Atualizando inventário…';try{data=await api('/api/admin/storage');render();$('content').hidden=false;$('notice').textContent='Atualizado em '+new Date(data.generatedAt).toLocaleString('pt-BR');}catch(e){$('content').hidden=true;$('notice').textContent=e.message;}finally{$('refresh').disabled=false;}}
document.querySelectorAll('[data-tab]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===btn));document.querySelectorAll('[data-panel]').forEach(x=>x.classList.toggle('active',x.dataset.panel===btn.dataset.tab));}));document.querySelectorAll('[data-inventory]').forEach(btn=>btn.addEventListener('click',()=>{inventoryMode=btn.dataset.inventory;document.querySelectorAll('[data-inventory]').forEach(x=>x.classList.toggle('active',x===btn));filter();}));$('refresh').addEventListener('click',load);$('file-kind').addEventListener('change',filter);$('file-sort').addEventListener('change',filter);$('show-deleted-replicas').addEventListener('change',filter);$('radar-refresh').addEventListener('click',loadRadar);document.querySelectorAll('[data-radar-kind]').forEach(b=>b.addEventListener('click',()=>{radarKind=b.dataset.radarKind;document.querySelectorAll('[data-radar-kind]').forEach(x=>x.classList.toggle('active',x===b));renderRadarTable();}));$('book-detail-close').addEventListener('click',()=>{$('book-detail').hidden=true;});$('search').addEventListener('input',filter);$('provider').addEventListener('change',filter);$('state').addEventListener('change',filter);load();
