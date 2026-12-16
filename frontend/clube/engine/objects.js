// Modelo de objetos do mapa. Somente ações declarativas; nenhum código arbitrário.
import { BLOCKING_TILES } from './tile-world.js';
import { GARDEN_OFFSET, TILE } from '../map.js';
import { isTableTile, isNewTableTile, newTableAt } from './table-tiles.js';

export const OBJECT_AREAS = ['biblioteca','jardim'];
export const DESTINATIONS = ['biblioteca','rua','jardim'];
export const ACTIONS = ['books','discussion','portal','message','sit'];
export const GENRE_AUTO = '@estante';
const objectTiles = '#WwdchpLbf12345678ABCDTXYZ';
export const isSeatTile=char=>char==='c'||char==='h';
const groupTiles = 'd12345678ABCDf';
const keyOf = (x,y) => x+','+y;

export function listObjects(draft, area) {
  const rows=draft[area], visited=new Set(), objects=[];
  for(let y=0;y<rows.length;y++)for(let x=0;x<rows[y].length;x++){
    const char=rows[y][x];
    if(!objectTiles.includes(char)||visited.has(keyOf(x,y)))continue;
    if(isTableTile(char)){
      const cells=[{x,y}];visited.add(keyOf(x,y));
      for(let i=0;i<cells.length;i++)for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx=cells[i].x+dx,ny=cells[i].y+dy,k=keyOf(nx,ny);
        if(isTableTile(rows[ny]?.[nx])&&!visited.has(k)){visited.add(k);cells.push({x:nx,y:ny});}
      }
      const kind=isNewTableTile(char)?'T':char;
      objects.push({id:area+':'+x+':'+y+':'+kind,area,char:kind,x,y,cells});
      continue;
    }
    const cells=[{x,y}];visited.add(keyOf(x,y));
    if(groupTiles.includes(char)){
      for(let i=0;i<cells.length;i++){
        const cell=cells[i];
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
          const nx=cell.x+dx,ny=cell.y+dy,k=keyOf(nx,ny);
          if(rows[ny]?.[nx]===char&&!visited.has(k)){visited.add(k);cells.push({x:nx,y:ny});}
        }
      }
    }
    objects.push({id:area+':'+x+':'+y+':'+char,area,char,x,y,cells});
  }
  return objects;
}

export function objectIndex(draft,area){
  const objects=listObjects(draft,area), byCell=new Map();
  for(const object of objects)for(const {x,y} of object.cells)byCell.set(keyOf(x,y),object);
  return {objects,at:(x,y)=>byCell.get(keyOf(x,y))||null};
}

const names={'#':'Parede',W:'Parede frontal',w:'Janela',d:'Porta',c:'Cadeira',h:'Poltrona',p:'Planta',L:'Luminária',b:'Banco',f:'Fonte'};
export function defaultProperties(object){
  const c=object.char, shelf=/^[1-8]$/.test(c), table=isTableTile(c), door=c==='d', seat=isSeatTile(c);
  return {name:shelf?'Estante '+c:table?(c==='T'?'Mesa': 'Mesa '+c):names[c],collision:BLOCKING_TILES.includes(c),
    interactive:shelf||table||door||seat,action:shelf?'books':table?'discussion':door?'portal':seat?'sit':'message',
    genre:shelf?GENRE_AUTO:'',bookId:'',destination:'rua',message:''};
}
export function propertiesFor(draft,object){
  return {...defaultProperties(object),...(draft.objects?.[object.id]||{})};
}
const string = (value,max,label) => {
  if(typeof value!=='string'||value.length>max)throw new Error(label+' inválido.');
  return value.trim();
};
export function cleanProperties(raw) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.collision!=='boolean'||typeof raw.interactive!=='boolean'||!ACTIONS.includes(raw.action)||!DESTINATIONS.includes(raw.destination))throw new Error('Propriedades de objeto inválidas.');
  return {name:string(raw.name,80,'Nome'),collision:raw.collision,interactive:raw.interactive,action:raw.action,
    genre:string(raw.genre,160,'Gênero'),bookId:string(raw.bookId,200,'Livro'),destination:raw.destination,message:string(raw.message,400,'Mensagem')};
}
export function setProperties(draft,object,raw){
  const current=objectIndex(draft,object.area).at(object.x,object.y);
  if(!current||current.id!==object.id)throw new Error('Objeto não encontrado.');
  const props=cleanProperties(raw);
  if(props.action==='sit'&&!isSeatTile(current.char))throw new Error('Só cadeiras e poltronas aceitam a ação de sentar.');
  if(!props.name)props.name=defaultProperties(current).name;
  if(props.genre===GENRE_AUTO&&!/^[1-8]$/.test(current.char))props.genre='';
  if(JSON.stringify(props)===JSON.stringify(defaultProperties(current)))delete draft.objects[current.id];
  else draft.objects[current.id]=props;
  return props;
}

// Ao pintar, conserva propriedades no componente remanescente de maior área.
export function captureOverrides(draft){
  if(!Object.keys(draft.objects||{}).length)return [];
  return OBJECT_AREAS.flatMap(area=>listObjects(draft,area))
    .filter(o=>Object.hasOwn(draft.objects,o.id)).map(o=>({object:o,props:draft.objects[o.id]}));
}
export function reconcileOverrides(draft, previous){
  if(!previous.length)return;
  const indexes=Object.fromEntries(OBJECT_AREAS.map(area=>[area,objectIndex(draft,area)]));
  const next={},assigned=new Set();
  const ordered=[...previous].sort((a,b)=>Number(!indexes[a.object.area].objects.some(o=>o.id===a.object.id))-Number(!indexes[b.object.area].objects.some(o=>o.id===b.object.id)));
  for(const {object:old,props} of ordered){
    const overlaps=new Map();
    for(const cell of old.cells){
      const obj=indexes[old.area].at(cell.x,cell.y);
      if(obj&&(obj.char===old.char||(isTableTile(obj.char)&&isTableTile(old.char))))overlaps.set(obj,(overlaps.get(obj)||0)+1);
    }
    const target=[...overlaps.entries()].sort((a,b)=>b[1]-a[1]||a[0].id.localeCompare(b[0].id))[0]?.[0];
    if(target&&!assigned.has(target.id)){
      assigned.add(target.id);next[target.id]=props;
    }
  }
  draft.objects=next;
}

export function collisionOverrides(draft){
  const map=new Map();
  for(const area of OBJECT_AREAS){
    const offset=area==='jardim'?GARDEN_OFFSET:0;
    for(const {id,cells,char} of listObjects(draft,area)){
      const override=draft.objects?.[id];
      if(override&&override.collision!==BLOCKING_TILES.includes(char))
        for(const {x,y} of cells)map.set(keyOf(x,y+offset),override.collision);
    }
  }
  return (x,y)=>map.get(keyOf(x,y));
}

// Catálogo real, em memória durante a sessão administrativa. Mantém o mesmo
// particionamento automático de gêneros da estante original.
export function booksForObject(books,object,properties){
  let genre=properties.genre;
  if(genre===GENRE_AUTO && /^[1-8]$/.test(object.char)){
    const genres=[...new Set(books.map(b=>String(b.genre||'').trim()||'Outros'))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const index=Number(object.char)-1, selected=index===7?genres.slice(index):genres.slice(index,index+1);
    return books.filter(b=>selected.includes(String(b.genre||'').trim()||'Outros'));
  }
  return genre && genre!==GENRE_AUTO ? books.filter(b=>(String(b.genre||'').trim()||'Outros')===genre):books;
}
export function resolveAction(draft,object){
  const props=propertiesFor(draft,object);
  if(!props.interactive)return null;
  switch(props.action){
    case 'books': return {type:'books',name:props.name,genre:props.genre};
    case 'discussion': return {type:'discussion',name:props.name,bookId:props.bookId};
    case 'portal': return {type:'portal',name:props.name,destination:props.destination};
    case 'message': return {type:'message',name:props.name,message:props.message};
    case 'sit': return isSeatTile(object.char)?{type:'sit',name:props.name}:null;
    default:return null;
  }
}

// Área fixa da fase atual: portais escolhem destino seguro dentro da zona.
// Rua e biblioteca compartilham a mesma imagem, mas não o mesmo ponto inicial.
export function portalSpawn(layout,destination){
  if(!DESTINATIONS.includes(destination))return null;
  const area=destination==='jardim'?'jardim':'biblioteca';
  const offset=area==='jardim'?layout.gardenOffset:0;
  const rows=area==='jardim'?layout.gardenRows:layout.rows;
  const min=destination==='rua'?22:0,max=destination==='biblioteca'?Math.min(21,rows.length):rows.length;
  const target=destination==='rua'?{x:248,y:376}:destination==='jardim'?{x:248,y:552}:{x:248,y:312};
  let best=null,d=Infinity;
  for(let y=min;y<max;y++)for(let x=0;x<layout.width;x++){
    const px=x*TILE+8,py=(offset+y)*TILE+8,dist=Math.hypot(px-target.x,py-target.y);
    if(dist<d&&layout.isWalkable(px,py)){d=dist;best={area,x:px,y:py};}
  }
  return best;
}


// O jogador se senta em um ponto específico da cadeira; a saída é sempre
// um ladrilho livre adjacente, sem atravessar colisões ou trocar de área.
export function seatPosition(layout,object){
  if(!isSeatTile(object.char))return null;
  const offset=object.area==='jardim'?layout.gardenOffset:0;
  const tx=object.x,ty=object.y+offset;
  const directions=[[0,1,'down'],[0,-1,'up'],[-1,0,'left'],[1,0,'right']];
  const facing=object.char==='c'?directions.find(([dx,dy])=>isTableTile(layout.tileAt(tx+dx,ty+dy)))?.[2]:null;
  const stand=directions.map(([dx,dy])=>({x:(tx+dx)*TILE+8,y:(ty+dy)*TILE+8,tx:tx+dx,ty:ty+dy}))
    .filter(p=>p.tx>=0&&p.tx<layout.width&&p.ty>=offset&&p.ty<offset+(object.area==='jardim'?layout.gardenRows.length:layout.rows.length)&&layout.isWalkable(p.x,p.y)&&!isSeatTile(layout.tileAt(p.tx,p.ty)))[0];
  if(!stand)return null;
  return {id:object.id,x:tx*TILE+8,y:ty*TILE+13,dir:facing||'down',stand:{x:stand.x,y:stand.y}};
}
