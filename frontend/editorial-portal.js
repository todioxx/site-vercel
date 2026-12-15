export function mountPortal(parent,link){
 const gate=document.createElement('a');gate.className='literary-portal';gate.href=link.href;gate.setAttribute('aria-label','Atravessar o portal para a visão infinita');gate.draggable=false;
 const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');gate.append(canvas);parent.append(gate);
 const ctx=canvas.getContext('2d');if(!ctx)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let entering=false,hover=false,last=0,frame=0,visible=true;
 const particles=Array.from({length:24},(_,i)=>({r:i/24,a:i*2.399,img:null}));
 const load=()=>{const books=(window.todioxEditorialCatalog?.books||[]).filter(b=>b.cover);for(let i=books.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[books[i],books[j]]=[books[j],books[i]];}particles.forEach((p,i)=>{if(!books.length)return;const img=new Image();img.decoding='async';img.src=books[i%books.length].cover;p.img=img;img.onload=()=>{if(reduced.matches)draw(performance.now());};});};
 load();if(!window.todioxEditorialCatalog)window.addEventListener('todiox-catalog-ready',load,{once:true});
 function draw(t){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
 const d=Math.min(devicePixelRatio||1,1.5);if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);}
 ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
 const x=w/2,y=h/2,R=Math.min(w,h)*.43,dt=Math.min(40,last?t-last:16);last=t;
 const gr=ctx.createRadialGradient(x,y,0,x,y,R*1.25);gr.addColorStop(0,'#01030a');gr.addColorStop(.28,'#020611');gr.addColorStop(.39,'#79caff');gr.addColorStop(.44,'#2868c4');gr.addColorStop(.58,'#173b7855');gr.addColorStop(1,'#08132700');ctx.fillStyle=gr;ctx.fillRect(0,0,w,h);
 for(let i=0;i<100;i++){const a=i*2.399+(reduced.matches?0:t*.00012),r=(i*31%100)/100*R*1.15;ctx.fillStyle='rgba(155,204,255,'+(.15+i%5*.12)+')';ctx.fillRect(x+Math.cos(a)*r,y+Math.sin(a)*r,1.4,1.4);}
 for(const p of particles){if(!reduced.matches){p.r-=dt*(entering?.0018:hover?.00024:.0001);if(p.r<0)p.r+=1;}const a=p.a+(reduced.matches?0:t*.00045)+(1-p.r)*5,r=R*p.r*1.2,s=.12+p.r;const bw=R*.23*s,bh=bw*1.5;if(!p.img?.complete||!p.img.naturalWidth)continue;ctx.save();ctx.translate(x+Math.cos(a)*r,y+Math.sin(a)*r*.86);ctx.rotate(a+1.5);ctx.globalAlpha=Math.min(1,p.r*5);ctx.shadowColor='#000';ctx.shadowBlur=6;ctx.drawImage(p.img,-bw/2,-bh/2,bw,bh);ctx.restore();}
 ctx.beginPath();ctx.arc(x,y,R*.33,0,Math.PI*2);ctx.fillStyle='#02040b';ctx.fill();ctx.font=R*.37+'px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#bde4ff';ctx.fillText('∞',x,y);
 }
 function tick(t){frame=0;if(!visible||document.hidden||!gate.isConnected)return;draw(t);if(!reduced.matches)frame=requestAnimationFrame(tick);}
 function wake(){if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(tick);}
 const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)wake();else{cancelAnimationFrame(frame);frame=0;}});
 observer.observe(gate);new ResizeObserver(wake).observe(gate);document.addEventListener('visibilitychange',wake);reduced.addEventListener?.('change',wake);gate.addEventListener('pointerenter',()=>hover=true);gate.addEventListener('pointerleave',()=>hover=false);
 function enter(e){if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||reduced.matches)return;e.preventDefault();if(entering)return;entering=true;const overlay=document.createElement('div');overlay.className='literary-portal-transition';document.body.append(overlay);gate.classList.add('entering');setTimeout(()=>location.assign(link.href),850);}
 gate.addEventListener('click',enter);link.addEventListener('click',enter);wake();
}
