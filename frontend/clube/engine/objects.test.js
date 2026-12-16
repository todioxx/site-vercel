import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDraft,validateDraft,layoutFor,paintTile,eraseObject,createHistory } from './editor-model.js';
import { objectIndex,defaultProperties,propertiesFor,setProperties,resolveAction,booksForObject,portalSpawn,seatPosition,GENRE_AUTO } from './objects.js';
import { DEFAULT_LAYOUT, GARDEN_OFFSET, TILE } from '../map.js';

test('agrupa estantes e mesas: qualquer célula seleciona o mesmo objeto',()=>{
  const draft=freshDraft(),index=objectIndex(draft,'biblioteca');
  const shelf=index.at(1,2);assert.equal(shelf.char,'1');assert.equal(shelf.cells.length,4);
  assert.equal(index.at(4,2).id,shelf.id);
  assert.equal(defaultProperties(shelf).action,'books');
  const table=index.objects.find(o=>o.char==='A');assert.equal(defaultProperties(table).action,'discussion');
  assert.equal(index.at(5,3),null);
});

test('v1 é migrado sem perder os ladrilhos; v3 conserva propriedades sem compartilhar referências',()=>{
  const initial=freshDraft(),legacy={version:1,biblioteca:initial.biblioteca,jardim:initial.jardim};
  const draft=validateDraft(legacy),item=objectIndex(draft,'biblioteca').at(1,2);
  assert.equal(draft.version,3);assert.deepEqual(draft.biblioteca,legacy.biblioteca);
  const props={...defaultProperties(item),name:'Estante da fantasia',genre:'Fantasia',collision:false};
  setProperties(draft,item,props);
  const saved=validateDraft(JSON.parse(JSON.stringify(draft)));
  assert.deepEqual(propertiesFor(saved,item),props);
  assert.notEqual(saved.objects[item.id],draft.objects[item.id]);
});

test('colisão por objeto respeita todas as suas células, sem modificar a sala padrão',()=>{
  const draft=freshDraft(),item=objectIndex(draft,'biblioteca').at(1,2);
  setProperties(draft,item,{...defaultProperties(item),collision:false});
  const layout=layoutFor(draft);
  for(const {x,y} of item.cells){assert.equal(layout.isBlockingTile(x,y),false);assert.equal(DEFAULT_LAYOUT.isBlockingTile(x,y),true);}
  assert.equal(layout.isBlockingTile(0,2),true);
  assert.ok(layout.isWalkable(2*TILE+8,2*TILE+8));
  const chair=objectIndex(draft,'biblioteca').objects.find(o=>o.char==='c');
  setProperties(draft,chair,{...defaultProperties(chair),collision:true});
  assert.equal(layoutFor(draft).isBlockingTile(chair.x,chair.y),true);
  assert.equal(DEFAULT_LAYOUT.isBlockingTile(chair.x,chair.y),false);
  assert.equal(layoutFor(draft).isBlockingTile(-1,0),true);
});

test('campos de ação: gêneros, discussão, portal, mensagem e desativação',()=>{
  const draft=freshDraft(),shelf=objectIndex(draft,'biblioteca').at(1,2);
  const base=defaultProperties(shelf);
  setProperties(draft,shelf,{...base,genre:'Fantasia'});
  assert.deepEqual(resolveAction(draft,shelf),{type:'books',name:'Estante 1',genre:'Fantasia'});
  setProperties(draft,shelf,{...base,action:'discussion',bookId:'book-id'});
  assert.equal(resolveAction(draft,shelf).bookId,'book-id');
  setProperties(draft,shelf,{...base,action:'message',message:'Bem-vindo!'});
  assert.equal(resolveAction(draft,shelf).message,'Bem-vindo!');
  setProperties(draft,shelf,{...base,action:'portal',destination:'jardim'});
  assert.equal(resolveAction(draft,shelf).destination,'jardim');
  setProperties(draft,shelf,{...base,interactive:false});
  assert.equal(resolveAction(draft,shelf),null);
});

test('filtro de catálogo preserva gêneros reais e distribuição automática por estante',()=>{
  const draft=freshDraft(),shelf=objectIndex(draft,'biblioteca').at(1,2);
  const books=[{id:'1',genre:'Terror'},{id:'2',genre:'Fantasia'},{id:'3',genre:'Fantasia'}];
  assert.deepEqual(booksForObject(books,shelf,{genre:'Fantasia'}).map(b=>b.id),['2','3']);
  assert.deepEqual(booksForObject(books,shelf,{genre:GENRE_AUTO}).map(b=>b.id),['2','3']);
  assert.equal(booksForObject(books,shelf,{genre:''}).length,3);
  assert.equal(booksForObject(books,shelf,{genre:'Inexistente'}).length,0);
});

test('portais escolhem pontos caminháveis em cada um dos três destinos',()=>{
  const draft=freshDraft(),layout=layoutFor(draft);
  for(const dest of ['biblioteca','rua','jardim']){
    const p=portalSpawn(layout,dest);assert.ok(p);assert.ok(layout.isWalkable(p.x,p.y));
    if(dest==='jardim')assert.ok(p.y>=GARDEN_OFFSET*TILE);
    if(dest==='rua')assert.ok(p.y>=22*TILE&&p.y<GARDEN_OFFSET*TILE);
    if(dest==='biblioteca')assert.ok(p.y<21*TILE);
  }
  draft.jardim=draft.jardim.map(r=>'#'.repeat(r.length));
  assert.equal(portalSpawn(layoutFor(draft),'jardim'),null);
});

test('histórico inclui propriedades, e alterações vazias não geram ações',()=>{
  const hist=createHistory(freshDraft()),item=objectIndex(hist.draft,'biblioteca').at(1,2);
  assert.equal(hist.commit(hist.snapshot()),false);
  const before=hist.snapshot();setProperties(hist.draft,item,{...defaultProperties(item),name:'Nova estante'});
  assert.ok(hist.commit(before));assert.ok(hist.undo());assert.equal(propertiesFor(hist.draft,item).name,'Estante 1');
  assert.ok(hist.redo());assert.equal(propertiesFor(hist.draft,item).name,'Nova estante');
});

test('apagar objeto elimina seu evento e mesas contíguas conservam configurações independentes',()=>{
  const draft=freshDraft(),shelf=objectIndex(draft,'biblioteca').at(1,2);
  setProperties(draft,shelf,{...defaultProperties(shelf),name:'Estante editada'});
  paintTile(draft,'biblioteca',1,2,'.');
  const remaining=objectIndex(draft,'biblioteca').at(2,2);
  assert.equal(propertiesFor(draft,remaining).name,'Estante editada');
  assert.equal(eraseObject(draft,'biblioteca',3,2),true);
  assert.equal(Object.keys(draft.objects).length,0);
  assert.equal(paintTile(draft,'jardim',7,1,'T'),true);
  assert.equal(paintTile(draft,'jardim',9,1,'T'),true);
  const first=objectIndex(draft,'jardim').at(7,1),second=objectIndex(draft,'jardim').at(10,2);
  assert.notEqual(first.id,second.id);
  setProperties(draft,first,{...defaultProperties(first),name:'Mesa de romance',bookId:'romance'});
  setProperties(draft,second,{...defaultProperties(second),name:'Mesa de fantasia',bookId:'fantasia'});
  assert.equal(eraseObject(draft,'jardim',8,2),true);
  assert.equal(Object.hasOwn(draft.objects,first.id),false);
  assert.equal(propertiesFor(draft,second).bookId,'fantasia');
  assert.equal(draft.jardim[1].slice(9,11),'TX');
});

test('importação recusa ações arbitrárias, propriedade órfã e configuração malformada',()=>{
  const draft=freshDraft(),shelf=objectIndex(draft,'biblioteca').at(1,2);
  assert.throws(()=>setProperties(draft,shelf,{...defaultProperties(shelf),action:'javascript:alert(1)'}));
  draft.objects['biblioteca:99:99:1']=defaultProperties(shelf);assert.throws(()=>validateDraft(draft));
  delete draft.objects['biblioteca:99:99:1'];
  draft.objects[shelf.id]={...defaultProperties(shelf),message:'x'.repeat(401)};assert.throws(()=>validateDraft(draft));
});


test('v2 com mesas antigas é migrado preservando mapa e propriedades',()=>{
  const fresh=freshDraft(),old={...fresh,version:2};
  const table=objectIndex(old,'biblioteca').objects.find(o=>o.char==='B');
  setProperties(old,table,{...defaultProperties(table),name:'Mesa antiga'});
  const next=validateDraft(old);
  assert.equal(next.version,3);assert.equal(propertiesFor(next,table).name,'Mesa antiga');
  assert.deepEqual(next.biblioteca,old.biblioteca);
});

test('mais de quatro mesas novas podem coexistir lado a lado e continuar bloqueadas',()=>{
  const draft=freshDraft();
  for(let x=1;x<=11;x+=2)assert.ok(paintTile(draft,'biblioteca',x,3,'T'));
  const idx=objectIndex(draft,'biblioteca'),tables=idx.objects.filter(o=>o.char==='T');
  assert.equal(tables.length,6);
  for(const table of tables){
    assert.equal(table.cells.length,4);
    for(const c of table.cells){assert.equal(idx.at(c.x,c.y).id,table.id);assert.ok(layoutFor(draft).isBlockingTile(c.x,c.y));}
  }
  assert.deepEqual(validateDraft(draft),draft);
  const bad=structuredClone(draft);bad.biblioteca[3]='.'+bad.biblioteca[3].slice(1).replace('T','.');
  assert.throws(()=>validateDraft(bad));
});

test('borracha preserva outras peças e pode ser desfeita',()=>{
  const hist=createHistory(freshDraft()),before=hist.snapshot();
  const idx=objectIndex(hist.draft,'biblioteca');
  assert.equal(idx.at(1,2).cells.length,4);
  assert.equal(eraseObject(hist.draft,'biblioteca',3,2),true);
  assert.equal(hist.draft.biblioteca[2].slice(1,5),'....');
  assert.equal(hist.draft.biblioteca[2].slice(6,10),'2222');
  assert.equal(eraseObject(hist.draft,'biblioteca',3,2),false);
  assert.ok(hist.commit(before));assert.ok(hist.undo());
  assert.equal(hist.draft.biblioteca[2].slice(1,5),'1111');
});

test('cadeiras e poltronas sentáveis por padrão, com saída livre e direção da mesa',()=>{
  const draft=freshDraft(),idx=objectIndex(draft,'biblioteca'),layout=layoutFor(draft);
  const chair=idx.at(4,11),armchair=idx.objects.find(o=>o.char==='h');
  assert.equal(chair.char,'c');
  for(const item of [chair,armchair]){
    assert.equal(resolveAction(draft,item).type,'sit');
    const pose=seatPosition(layout,item);assert.ok(pose);
    assert.equal(pose.id,item.id);assert.equal(pose.x,item.x*TILE+8);
    assert.ok(layout.isWalkable(pose.stand.x,pose.stand.y));
  }
  assert.equal(seatPosition(layout,chair).dir,'down');
  setProperties(draft,chair,{...defaultProperties(chair),interactive:false});
  assert.equal(resolveAction(draft,chair),null);
  const shelf=idx.at(1,2);
  assert.throws(()=>setProperties(draft,shelf,{...defaultProperties(shelf),action:'sit'}));
});

test('cadeira cercada não deixa o avatar ficar preso',()=>{
  const draft=freshDraft();
  paintTile(draft,'biblioteca',10,3,'c');
  for(const [x,y] of [[10,2],[10,4],[9,3],[11,3]])paintTile(draft,'biblioteca',x,y,'#');
  const chair=objectIndex(draft,'biblioteca').at(10,3);
  assert.equal(seatPosition(layoutFor(draft),chair),null);
});
