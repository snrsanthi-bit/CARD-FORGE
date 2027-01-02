// 対戦の始めのコイントス。結果は先に決まっていて（G.first）、それを見せるだけ。
// 出ている間は、BOTの行動と相手のカットインが待つ（tossing / tossWait）。「演出」がOFFなら main.js が呼ばない
const pi=Math.PI,tau=2*pi,FLIGHT=1.19,SETTLE=.63,HOLD=1.7;
let box,canvas,c,width,height,faces,now=null,frame=0,timer=0;
export const tossing=()=>!!now;
export const tossWait=()=>now?Math.max(0,now.until-performance.now()):0;
const circle=(g,r,fill,line,w=1)=>{g.beginPath();g.arc(0,0,r,0,tau);if(fill){g.fillStyle=fill;g.fill()}if(line){g.lineWidth=w;g.strokeStyle=line;g.stroke()}};
function face(side,label){
 const el=document.createElement('canvas');el.width=el.height=640;
 const g=el.getContext('2d');g.translate(320,320);
 const metal=g.createLinearGradient(-230,-280,180,280);
 ['#69380c','#f6c865','#fff1b2','#c08123','#ffe098','#98611d','#f5c865'].forEach((v,i)=>metal.addColorStop(i/6,v));
 circle(g,318,metal,'#5b310e',3);circle(g,308,null,'#ffeca4',4);circle(g,300,null,'#754419',3);
 for(let i=0;i<100;i++){g.rotate(tau/100);g.fillStyle='#744317';g.fillRect(-3,275,7,16);g.fillStyle='#ffe79e';g.fillRect(-1,274,5,15)}
 circle(g,268,side?'#6d251e':'#10332b','#70421c',4);
 circle(g,264,null,'#f9d88d',5);
 circle(g,206,metal,'#eaba67',4);circle(g,195,null,'#81491a',3);
 g.save();g.rotate(-pi/100);for(let i=0;i<80;i++){g.rotate(tau/80);g.fillStyle='#6a37132e';g.fillRect(-1,88,2,103)}g.restore();
 function arcText(str,lower){
  g.font='bold 31px Georgia';g.textAlign='center';g.fillStyle='#ffe1a0';
  [...str].forEach((ch,i)=>{g.save();g.rotate((i-(str.length-1)/2)*(lower?-1:1)*.137);g.fillText(ch,0,lower?247:-224);g.restore()})
 }
 arcText('CARD FORGE',false);arcText(label,true);
 for(const sign of [-1,1]){g.save();g.translate(sign*235,0);g.fillStyle=metal;g.beginPath();g.moveTo(0,-25);g.lineTo(12,0);g.lineTo(0,25);g.lineTo(-12,0);g.fill();g.restore()}
 const mark=new Path2D(side?'M0 -155L105 0 0 155 -105 0Z':'M0 -155 C-26 -100 -136 -57 -136 25 C-136 102 -46 120 -14 61 Q-13 112 -57 139 H57 Q13 112 14 61 C46 120 136 102 136 25 C136 -57 26 -100 0 -155Z');
 g.translate(0,5);g.strokeStyle='#fff1ad';g.lineWidth=11;g.stroke(mark);g.translate(0,-6);g.strokeStyle='#75431f';g.lineWidth=7;g.stroke(mark);g.fillStyle=side?'#782f23':'#12362c';g.fill(mark);
 g.scale(.87,.87);g.lineWidth=2;g.strokeStyle='#f5ce76';g.stroke(mark);
 return el;
}
function paint(angle,lift=0,tilt=0,glint=-2,pulse=-1){
 const r=Math.min(width*.181,height*.242,92),y=height*.626;
 c.clearRect(0,0,width,height);c.save();c.translate(width/2,y);
 c.save();c.scale(1,.84);circle(c,r*1.24,null,'#d9bb733d',1);circle(c,r*1.31,null,'#d9bb7328',1);
 if(pulse>=0&&pulse<1)circle(c,r*(1.05+pulse*.6),null,'rgba(255,220,146,'+(.55*(1-pulse))+')',2);
 c.restore();
 c.save();c.translate(0,r*.17);c.scale(1,.86);const shadow=c.createRadialGradient(0,0,0,0,0,r*1.25);
 shadow.addColorStop(0,'rgba(0,0,0,'+(.69-.54*lift)+')');shadow.addColorStop(.72,'rgba(0,0,0,'+(.45-.39*lift)+')');shadow.addColorStop(1,'transparent');circle(c,r*1.25,shadow);c.restore();
 c.translate(r*.14*Math.sin(lift*pi),-lift*(y-1.18*r));c.rotate(tilt);c.scale(1+lift*.09,1+lift*.09);
 const cs=Math.cos(angle),sy=Math.abs(cs),depth=r*.121*Math.abs(Math.sin(angle)),dir=Math.sin(angle)*cs<0?-1:1;
 // Ridged edge, projected onto the table
 if(depth>.02){
 const edge=c.createLinearGradient(-r,0,r,0);['#5e3311','#be8229','#ffe69c','#9d6118','#e8af50','#5d2f0a'].forEach((v,i)=>edge.addColorStop(i/5,v));
 c.fillStyle=edge;c.fillRect(-r,-depth/2,2*r,depth);
 c.beginPath();c.ellipse(0,dir*depth/2,r,sy*r,0,0,tau);c.fill();
 for(let j=0;j<92;j++){let a=j*pi/92,x=r*Math.cos(a);c.fillStyle='#3c21067d';c.fillRect(x,dir*sy*r*Math.sin(a)-depth/2,.85,depth)}
 }
 c.translate(0,-dir*depth/2);
 if(sy>.002){
 c.scale(1,sy);c.drawImage(faces[cs<0?1:0],-r,-r,2*r,2*r);
 if(glint>-1.6&&glint<1.6){c.beginPath();c.arc(0,0,r-1,0,tau);c.clip();c.rotate(.35);const a=glint*r,g=c.createLinearGradient(a-r*.45,0,a+r*.45,0);g.addColorStop(0,'transparent');g.addColorStop(.5,'#fff8c88c');g.addColorStop(1,'transparent');c.fillStyle=g;c.fillRect(-r,-r,2*r,2*r)}
 }
 c.restore()
}
function size(){
 const dpr=Math.min(devicePixelRatio||1,3);width=canvas.clientWidth;height=canvas.clientHeight;
 canvas.width=width*dpr;canvas.height=height*dpr;c.setTransform(dpr,0,0,dpr,0,0);
 if(now&&now.phase==='result')paint(now.first*pi+.16);
}
function build(){
 box=document.createElement('div');box.id='toss';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','コイントス');
 box.addEventListener('click',e=>{e.stopPropagation();next()});
 document.body.append(box);
 addEventListener('resize',()=>{if(now)size()});
 document.addEventListener('keydown',e=>{if(!now)return;if(['Enter',' ','Escape'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)next()}},true);
}
// 1回目の操作で結果まで飛ばし、2回目で対戦を始める
function next(){if(!now)return;if(now.phase==='spin'){if(!now.landed)now.sound(.7,true);result()}else close()}
function close(){
 if(!now)return;const d=now.done;now=null;cancelAnimationFrame(frame);clearTimeout(timer);
 box.classList.remove('show');box.innerHTML='';document.body.classList.remove('tossing');document.getElementById('root').inert=false;d();
}
function result(){
 cancelAnimationFrame(frame);now.phase='result';const w=now.first;paint(w*pi+.16);
 box.querySelector('.tossres').textContent=now.me?(w?'あなたは後攻です':'あなたが先攻です'):`${now.names[w]}が先攻です`;
 box.querySelector('.tosssub').textContent=now.me?(w?'♦ 相手のターンから始まります。':'♠ あなたのターンから始まります。'):`${w?'♦':'♠'} ${now.names[w]}のターンから始まります。`;
 box.querySelectorAll('.tossp').forEach((e,i)=>{e.classList.add(i===w?'win':'lose');e.querySelector('small').textContent=i===w?'先攻':'後攻'});
 const b=box.querySelector('button');b.textContent='対戦をはじめる';b.classList.add('go');
 now.until=performance.now()+HOLD*1000;timer=setTimeout(close,HOLD*1000);
}
function step(t0){
 if(!now||now.phase!=='spin')return;
 const t=Math.max(0,(t0-now.at)/1000),w=now.first;
 if(t<FLIGHT){const u=t/FLIGHT;paint(.16+pi*(8+w)*u,4*u*(1-u),.24*Math.sin(u*pi),3.2*((u*4)%1)-1.6)}
 else{
  if(!now.landed){now.landed=true;now.sound(1,true)}
  const k=t-FLIGHT;if(k>=SETTLE)return result();
  paint(w*pi+.16+.59*Math.sin(37*k)*Math.exp(-7*k),k<.17?.087*4*(k/.17)*(1-k/.17):0,.09*Math.sin(k*40)*Math.exp(-6*k),k*6-1.8,k*1.9);
 }
 frame=requestAnimationFrame(step);
}
/** コイントスを見せる。first: 先攻の席（0か1）　names: 2人の呼び名　me: 席0が自分か　net: フレンド戦か　sound(強さ, 着地か)　done: 終わったとき */
export function toss({first,names,me,net,sound,done}){
 if(!box)build();now=null;clearTimeout(timer);cancelAnimationFrame(frame);
 const low=net?['YOU','RIVAL']:['PLAYER 1','PLAYER 2'];faces=[face(0,low[0]),face(1,low[1])];
 const side=i=>`<div class="tossp p${i}"><span class="tossicon" aria-hidden="true">${i?'♦':'♠'}</span><b></b><small>${low[i]}</small></div>`;
 box.innerHTML=`<div class="tosstable"><i class="tc"></i><i class="tc"></i><i class="tc"></i><i class="tc"></i><h2>COIN TOSS</h2><div class="tossorn" aria-hidden="true">✦</div><div class="tossstage"><canvas aria-hidden="true"></canvas>${side(0)}${side(1)}</div><div aria-live="polite"><div class="tossres">コイントス中…</div><p class="tosssub"></p></div><button type="button">演出をスキップ</button></div>`;
 box.querySelectorAll('.tossp b').forEach((e,i)=>{e.textContent=names[i]});box.querySelector('.tosssub').textContent=`♠ なら${names[0]}、♦ なら${names[1]}が先攻です。`;
 canvas=box.querySelector('canvas');c=canvas.getContext('2d');
 now={first,names,me,sound,done,phase:'spin',landed:false,at:performance.now(),until:performance.now()+(FLIGHT+SETTLE+HOLD)*1000};
 document.getElementById('root').inert=true;document.body.classList.add('tossing');box.classList.add('show');size();box.querySelector('button').focus({preventScroll:true});
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){now.landed=true;return result()}
 paint(.16);sound(.85,false);frame=requestAnimationFrame(step);
}
