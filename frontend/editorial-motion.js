// Signed positions in a circular cover flow; crossing the outer edge wraps an
// invisible card so the center card and its neighbors move without a jump.
export function wrapIndex(index,count){return ((index%count)+count)%count;}
export function cardPosition(index,active,count,progress,direction=1){
  let pos=wrapIndex(index-active,count);
  if(pos>count/2||(count===2&&pos===1&&direction<0))pos-=count;
  pos-=progress;
  if(count>2){
    while(pos>count/2)pos-=count;
    while(pos< -count/2)pos+=count;
  }
  return pos;
}
export function cardAppearance(pos){
  const abs=Math.abs(pos);
  return {scale:1-.19*Math.min(abs,1.5),
    opacity:Math.max(0,1-.30*Math.min(abs,1)-1.4*Math.max(0,abs-1)),
    contentOpacity:1-.42*Math.min(abs,1),
    labelOpacity:Math.max(0,Math.min(1,(abs-.55)*2.2)),
    zIndex:10-Math.round(abs*6)};
}
export function dragProgress(dx,spacing){return Math.max(-1,Math.min(1,-dx/spacing));}
export function releaseDelta(progress,velocity,elapsed,cancel=false){
  const fast=elapsed<110&&Math.abs(velocity)>.55&&Math.abs(progress)>.08&&Math.sign(velocity)===-Math.sign(progress);
  return !cancel&&(Math.abs(progress)>.27||fast)?Math.sign(progress):0;
}
