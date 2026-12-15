import { mountPortal } from './editorial-portal.js';
export function mountCat(parent,link){
 const gate=document.createElement('a');gate.className='editorial-cat';gate.href=link.href;gate.draggable=false;gate.setAttribute('aria-label','Acordar o gato e entrar no Mundo Infinito');
 const video=document.createElement('video');video.src='/editorial-cat.mp4';video.poster='/editorial-cat-poster.jpg';video.preload='metadata';video.muted=true;video.playsInline=true;video.setAttribute('aria-hidden','true');gate.append(video);parent.append(gate);
 let entering=false,failed=false,timer;
 function fallback(){if(failed||entering)return;failed=true;gate.remove();parent.removeEventListener('click',enter);mountPortal(parent,link);}
 video.addEventListener('error',()=>{if(entering)finish();else fallback();});
 function finish(){clearTimeout(timer);location.assign(link.href);}
 function enter(e){if(failed||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||matchMedia('(prefers-reduced-motion: reduce)').matches)return;if(e.target.closest('a')&&e.target.closest('a')!==gate&&e.target.closest('a')!==link)return;e.preventDefault();if(entering)return;entering=true;gate.classList.add('entering');parent.classList.add('cat-entering');video.currentTime=0;video.play().catch(finish);timer=setTimeout(finish,8000);}
 parent.addEventListener('click',enter);video.addEventListener('ended',finish,{once:true});
}
