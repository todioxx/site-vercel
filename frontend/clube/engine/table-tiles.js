// Uma mesa nova é um carimbo 2x2, identificado pela âncora T.
// Marcadores distintos permitem encostar mesas iguais sem fundir suas identidades.
export const TABLE_ANCHOR='T';
export const TABLE_PATTERN=['TX','YZ'];
export const TABLE_TILES='ABCDTXYZ';
export const isTableTile=char=>typeof char==='string'&&char.length===1&&TABLE_TILES.includes(char);
export const isNewTableTile=char=>typeof char==='string'&&char.length===1&&'TXYZ'.includes(char);
const offsets={T:[0,0],X:[1,0],Y:[0,1],Z:[1,1]};
export function newTableAt(rows,x,y){
  const offset=offsets[rows[y]?.[x]];
  if(!offset)return null;
  const ax=x-offset[0],ay=y-offset[1];
  if(ax<0||ay<0||!TABLE_PATTERN.every((row,dy)=>rows[ay+dy]?.slice(ax,ax+2)===row))return null;
  return {x:ax,y:ay,cells:[{x:ax,y:ay},{x:ax+1,y:ay},{x:ax,y:ay+1},{x:ax+1,y:ay+1}]};
}
