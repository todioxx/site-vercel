export const ROOM_WIDTH=12,ROOM_HEIGHT=8;
export const ROOM_ITEMS={'.':'Piso',r:'Tapete','1':'Estante',c:'Cadeira',h:'Poltrona',p:'Planta',L:'Luminária',A:'Mesa'};
export function cleanRoomRows(rows){
 if(!Array.isArray(rows)||rows.length!==ROOM_HEIGHT)return null;
 for(let y=0;y<ROOM_HEIGHT;y++){if(typeof rows[y]!=='string'||rows[y].length!==ROOM_WIDTH)return null;for(let x=0;x<ROOM_WIDTH;x++){const edge=y===0||y===ROOM_HEIGHT-1||x===0||x===ROOM_WIDTH-1;const c=rows[y][x];if(edge?c!==(y===7&&x===5?'d':'#'):!Object.hasOwn(ROOM_ITEMS,c))return null;}}
 if(rows[6][5]!=='.'&&rows[6][5]!=='r')return null;
 return [...rows];
}
export function paintRoom(rows,x,y,item){if(!Number.isInteger(x)||!Number.isInteger(y)||x<1||x>10||y<1||y>6||!Object.hasOwn(ROOM_ITEMS,item))return null;const next=[...rows];next[y]=next[y].slice(0,x)+item+next[y].slice(x+1);return cleanRoomRows(next);}
