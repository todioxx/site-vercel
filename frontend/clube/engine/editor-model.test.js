import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LAYOUT, GARDEN_OFFSET, ROWS, GARDEN_ROWS, SPAWN, TILE } from '../map.js';
import { freshDraft, validateDraft, layoutFor, paintTile, eraseObject, lineCells, previewSpawn, createHistory } from './editor-model.js';
import { renderMap } from '../tiles.js';

test('rascunho preserva o cenário padrão e não altera o mapa online',()=>{
  const draft=freshDraft();assert.deepEqual(validateDraft(draft),draft);
  const layout=layoutFor(draft);
  for(let y=-1;y<GARDEN_OFFSET+GARDEN_ROWS.length+1;y++)for(let x=-1;x<=32;x++){
    assert.equal(layout.tileAt(x,y),DEFAULT_LAYOUT.tileAt(x,y));
    assert.equal(layout.isBlockingTile(x,y),DEFAULT_LAYOUT.isBlockingTile(x,y));
  }
  assert.ok(layout.isWalkable(SPAWN.x,SPAWN.y));
  paintTile(draft,'biblioteca',5,3,'#');
  assert.equal(layout.isWalkable(5*TILE+8,3*TILE+8),false);
  assert.equal(ROWS[3][5],'.');
  assert.equal(DEFAULT_LAYOUT.isWalkable(5*TILE+8,3*TILE+8),true);
});

test('colisão no jardim utiliza coordenadas globais; valores fora da grade bloqueiam',()=>{
  const draft=freshDraft();paintTile(draft,'jardim',4,4,'p');
  const layout=layoutFor(draft);
  assert.equal(layout.tileAt(4,4+GARDEN_OFFSET),'p');
  assert.equal(layout.isWalkable(72,(4+GARDEN_OFFSET)*16+8),false);
  assert.equal(layout.isWalkable(-20,15),false);
  assert.equal(layout.isWalkable(Infinity,15),false);
});

test('mesas novas ocupam 2x2, preservam as anteriores e apagam inteiras',()=>{
  const draft=freshDraft();
  assert.equal(paintTile(draft,'biblioteca',31,3,'T'),false);
  assert.equal(paintTile(draft,'biblioteca',20,3,'T'),true);
  assert.equal(paintTile(draft,'biblioteca',22,3,'T'),true);
  assert.equal(paintTile(draft,'biblioteca',21,3,'T'),false);
  assert.equal(draft.biblioteca[3].slice(20,24),'TXTX');
  assert.equal(draft.biblioteca[4].slice(20,24),'YZYZ');
  assert.equal(draft.biblioteca.join('').match(/A/g).length,4);
  assert.equal(eraseObject(draft,'biblioteca',21,4),true);
  assert.equal(draft.biblioteca[3].slice(20,24),'....');
  assert.equal(draft.biblioteca[4].slice(20,24),'....');
});

test('histórico recupera traço inteiro, restauração e refaz alterações',()=>{
  const history=createHistory(freshDraft());
  const before=history.snapshot();
  const cells=lineCells({x:5,y:3},{x:10,y:3});
  assert.equal(cells.length,6);
  for(const {x,y} of cells)paintTile(history.draft,'biblioteca',x,y,'r');
  assert.ok(history.commit(before));assert.equal(history.draft.biblioteca[3].slice(5,11),'rrrrrr');
  assert.ok(history.undo());assert.deepEqual(history.draft,before);
  assert.ok(history.redo());assert.equal(history.draft.biblioteca[3].slice(5,11),'rrrrrr');
  assert.ok(history.replace(freshDraft()));assert.ok(history.undo());
  assert.equal(history.draft.biblioteca[3].slice(5,11),'rrrrrr');
});

test('importação rejeita versões, dimensões, caracteres e tipos inválidos',()=>{
  assert.throws(()=>validateDraft({version:9}));
  assert.throws(()=>validateDraft({...freshDraft(),jardim:['.']}));
  const bad=freshDraft();bad.biblioteca[1]='X'.repeat(32);
  assert.throws(()=>validateDraft(bad));
  assert.throws(()=>validateDraft(null));
});

test('prévia encontra um ponto livre em ambas as áreas ou sinaliza mapa fechado',()=>{
  const draft=freshDraft(), layout=layoutFor(draft);
  for(const area of ['biblioteca','jardim']){
    const p=previewSpawn(layout,area);assert.ok(p);assert.ok(layout.isWalkable(p.x,p.y));
  }
  draft.jardim=draft.jardim.map(row=>'#'.repeat(row.length));
  assert.equal(previewSpawn(layoutFor(draft),'jardim'),null);
});

test('renderizador aceita rascunho sem alterar a configuração padrão',()=>{
  const previous=globalThis.document;
  const ops=[];
  globalThis.document={createElement(){return {width:0,height:0,getContext(){return {fillStyle:'',translate(){},fillRect(...args){ops.push([this.fillStyle,...args]);}};}};}};
  try{
    const a=renderMap(),original=JSON.stringify(ops);ops.length=0;
    const draft=freshDraft();paintTile(draft,'biblioteca',5,3,'#');
    const b=renderMap('biblioteca',layoutFor(draft));
    assert.equal(a.width,b.width);assert.equal(a.height,b.height);
    assert.notEqual(JSON.stringify(ops),original);ops.length=0;
    renderMap();assert.equal(JSON.stringify(ops),original);
    const g=renderMap('jardim',layoutFor(draft));assert.equal(g.height,GARDEN_ROWS.length*TILE);
  }finally{globalThis.document=previous;}
});
