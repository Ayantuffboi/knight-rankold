import {firebaseConfig} from './firebase-config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signInWithRedirect,onAuthStateChanged,signOut} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {getDatabase,ref as R,get,set,remove,push,onValue,runTransaction,query,orderByChild,limitToLast} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js';
const fbApp=initializeApp(firebaseConfig),auth=getAuth(fbApp),rtdb=getDatabase(fbApp);
/* tiny document-style wrapper over the Realtime Database; games are written as whole nodes in transactions so the security rules can check them */
const norm=d=>{if(d&&d.mode!==undefined){d.moves=d.moves?(Array.isArray(d.moves)?d.moves:Object.values(d.moves)):[]}return d};
const snap=s=>({exists:s.exists(),id:s.key,data:()=>norm(s.val())});
const db={doc:p=>{const r=R(rtdb,p);return{id:r.key,get:async()=>snap(await get(r)),set:v=>set(r,v),delete:()=>remove(r),
  update:patch=>runTransaction(r,cur=>({...(cur||{}),...patch})),onSnapshot:(ok,err)=>onValue(r,x=>ok(snap(x)),err)}}};

const D=document,$=s=>D.querySelector(s);
function h(t,a,...k){const e=D.createElement(t);for(const x in a||{}){const v=a[x];if(x==='class')e.className=v;else if(x.startsWith('on'))e[x]=v;else e.setAttribute(x,v)}e.append(...k);return e}
const DP=Object.fromEntries(['wK','wQ','wR','wB','wN','wP','bK','bQ','bR','bB','bN','bP'].map(k=>[k,'assets/pieces/'+k+'.svg']));
const MODES=['bullet','blitz','rapid','daily'];
const TC=[['bullet','Bullet 1+0',60,0],['bullet','Bullet 2+1',120,1],['blitz','Blitz 3+0',180,0],['blitz','Blitz 3+2',180,2],['blitz','Blitz 5+0',300,0],['rapid','Rapid 10+0',600,0],['rapid','Rapid 15+10',900,10],['daily','Daily 1 day per move',1,0],['daily','Daily 3 days per move',3,0],['daily','Daily 7 days per move',7,0]];
const GL={k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
const QL=['Excellent','Good','Inaccuracy','Mistake','Blunder'];
let uid,prof,cur=null,unsubG=null,games=[],players=[],lbMode='blitz',sel=null,hint=new Set();
let myGames=[],lbUnsub=null,ONL=false,TX={url:null,t:55},assist=false,PC={},SN={},vol=.8,sndOn=true,ac=null,bests=[];
const applying=new Set(),RV={};
TC.forEach((t,i)=>$('#tc').append(h('option',{value:i},t[1])));$('#tc').value=4;

/* ---------- Stockfish 19 (embedded, runs in a worker) ---------- */
let sf=null,sfFail=false,busy=null;const jobs=[];
function engine(){
  if(sf)return sf;if(sfFail)return null;
  try{
    sf=new Worker('assets/stockfish/stockfish-19-lite-single.js');
    sf.onerror=()=>{sfFail=true;sf=null;if(busy){busy.res(null);busy=null}jobs.splice(0).forEach(j=>j.res(null))};
    sf.onmessage=e=>{const l=typeof e.data==='string'?e.data:'';if(!busy)return;
      if(l.startsWith('info')){const m=l.match(/score (cp|mate) (-?\d+)/);if(m){const k=+((l.match(/multipv ([0-9]+)/)||[0,1])[1]),v=+m[2],pv=(l.match(/ pv (.+)$/)||[0,''])[1].split(' ');(busy.L=busy.L||{})[k]={t:m[1],v,pv};if(k===1)busy.s=m[1]==='cp'?v:(v>0?1:-1)*(10000-Math.abs(v)*10)}}
      else if(l.startsWith('bestmove')){const j=busy;busy=null;j.res({s:j.s||0,best:l.split(' ')[1],L:j.L});pump()}};
    sf.postMessage('uci');sf.postMessage('setoption name Hash value 16');sf.postMessage('isready');
  }catch(e){sfFail=true;sf=null}
  return sf;
}
function pump(){if(busy||!jobs.length||!sf)return;busy=jobs.shift();sf.postMessage('setoption name MultiPV value '+(busy.mpv||1));{const e=busy.elo||0;sf.postMessage('setoption name UCI_LimitStrength value '+(e>=1320));if(e>=1320)sf.postMessage('setoption name UCI_Elo value '+e);sf.postMessage('setoption name Skill Level value '+(e&&e<1320?skl(e):20))}sf.postMessage('position fen '+busy.fen);sf.postMessage(busy.mt?'go movetime '+busy.mt:'go depth '+busy.depth)}
const skl=e=>Math.max(0,Math.min(8,Math.round((e-400)/115)));
const ask=(fen,depth,mpv,front,elo,mt)=>new Promise(res=>{const j={fen,depth,mpv,res,elo,mt};front?jobs.unshift(j):jobs.push(j);pump()});
async function evalFen(fen){const c=new Chess(fen);if(c.game_over())return{s:c.in_checkmate()?(c.turn()==='w'?-1e4:1e4):0,best:''};
  if(!engine())return null;const o=await ask(fen,12);return o&&{s:c.turn()==='w'?o.s:-o.s,best:o.best}}
const wp=cp=>50+50*(2/(1+Math.exp(-.00368208*Math.max(-1e3,Math.min(1e3,cp))))-1);
function qual(r,i){if(r.ev[i]==null||r.ev[i-1]==null)return null;const w=i%2===1,a=w?r.ev[i-1]:-r.ev[i-1],b=w?r.ev[i]:-r.ev[i];
  const loss=Math.max(0,wp(a)-wp(b));return{acc:Math.max(0,Math.min(100,103.1668*Math.exp(-.04354*loss)-3.1669)),k:loss<2?0:loss<5?1:loss<10?2:loss<20?3:4}}
async function review(){
  const id=cur.id,g=cur.g,r=RV[id]||(RV[id]={ev:[],best:[]});if(r.busy||r.fail)return;r.busy=true;
  try{const c=new Chess(),fens=[c.fen()];g.moves.forEach(m=>{c.move(m);fens.push(c.fen())});
    for(let k=r.ev.length;k<fens.length;k++){const o=await evalFen(fens[k]);if(!o){r.fail=true;break}r.ev[k]=o.s;r.best[k]=o.best;if(cur&&cur.id===id)drawMoves()}
  }finally{r.busy=false}
  if(!r.fail&&cur&&cur.id===id&&cur.g.moves.length+1>r.ev.length)review();else if(cur&&cur.id===id)drawMoves();
}

/* ---------- helpers ---------- */
const seatColor=g=>g.white&&g.white.id===uid?'w':g.black&&g.black.id===uid?'b':null;
const seat=(g,c)=>c==='w'?g.white:g.black;
const chessOf=(g,n)=>{const c=new Chess();g.moves.slice(0,n==null?g.moves.length:n).forEach(m=>c.move(m));return c};
const code6=()=>Array.from({length:6},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random()*32|0]).join('');
function rem(g,c){const run=g.status==='active'&&g.turn===c&&(g.daily||g.moves.length>=1);const base=g.daily?g.daily*864e5:(c==='w'?g.wt:g.bt);return run?base-(Date.now()-g.t):base}
function fmt(ms,d){ms=Math.max(0,ms);if(d){return Math.floor(ms/864e5)+'d '+Math.floor(ms%864e5/36e5)+'h'}const s=Math.ceil(ms/1e3);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
const rating=(m)=>prof.r[m];
async function loadProfile(){
  const ref=db.doc('players/'+uid);
  for(let i=0;i<3;i++){const s=await ref.get();
    if(s.exists)return s.data();
    if(!(s.metadata&&s.metadata.fromCache)){const p={name:(auth.currentUser.displayName||'Player').split(' ')[0].slice(0,20),photo:auth.currentUser.photoURL||'',r:{bullet:1200,blitz:1200,rapid:1200,daily:1200},n:{bullet:0,blitz:0,rapid:0,daily:0}};await ref.set(p);return p}
    await new Promise(r=>setTimeout(r,800))}
  return null}

/* ---------- lobby ---------- */
function chips(){const c=$('#chips');c.textContent='';MODES.forEach(m=>c.append(h('div',{class:'stat m-'+m},h('small',{},m),h('b',{},rating(m)+(prof.n[m]<10?'?':'')))))}
function lobbyLists(){
  const pub=$('#pub');pub.textContent='';const open=games.filter(g=>g.status==='waiting'&&g.vis==='public');
  if(!open.length)pub.append(h('p',{class:'mut'},'No open games right now. Create one!'));
  open.forEach(g=>{const o=g.white||g.black,mine=o.id===uid;pub.append(h('div',{class:'item'},h('span',{class:'gi'},h('b',{},g.label),h('small',{},' · '+o.name+' ('+o.r+')')),h('button',{class:'pri',onclick:()=>mine?openGame(g.id):join(g.id)},mine?'Open':'Join')))});
  const m=$('#mine');m.textContent='';if(!myGames.length)m.append(h('p',{class:'mut'},'Nothing in progress.'));
  myGames.forEach(g=>{const o=g[seatColor(g)==='w'?'black':'white'];m.append(h('div',{class:'item'},h('span',{class:'gi'},h('b',{},g.label),h('small',{},o?' · vs '+o.name:' · waiting for an opponent'+(g.vis==='private'?', code '+g.id:''))),h('button',{onclick:()=>openGame(g.id)},'Resume')))})}
async function refreshMine(){if(!uid)return;const s=await get(R(rtdb,'userGames/'+uid)),ids=Object.keys(s.val()||{}),out=[];
  await Promise.all(ids.map(async id=>{const x=await db.doc('games/'+id).get();if(!x.exists||x.data().status==='done'){remove(R(rtdb,'userGames/'+uid+'/'+id));return}out.push({id,...x.data()})}));myGames=out;lobbyLists()}
function subLb(){if(lbUnsub)lbUnsub();lbUnsub=onValue(query(R(rtdb,'players'),orderByChild('r/'+lbMode),limitToLast(20)),s=>{players=[];s.forEach(c=>{players.push({id:c.key,...c.val()})});lbDraw()})}
function lbDraw(){
  const t=$('#lbt');t.textContent='';MODES.forEach(m=>t.append(h('button',{class:m===lbMode?'pri':'',onclick:()=>{lbMode=m;subLb()}},m)));
  const rows=players.filter(p=>p.n&&p.n[lbMode]>0).sort((a,b)=>b.r[lbMode]-a.r[lbMode]).slice(0,10),l=$('#lb');l.textContent='';
  if(!rows.length)l.append(h('p',{class:'mut'},'No rated games in '+lbMode+' yet.'));
  rows.forEach((p,i)=>l.append(h('div',{class:'item'},h('span',{},'#'+(i+1)+' '+p.name+(p.id===uid?' (you)':'')),h('b',{},String(p.r[lbMode])))))}
async function create(){
  const [mode,label,b,i]=TC[+$('#tc').value],vis=$('#vis').value,daily=mode==='daily'?b:0,id=vis==='private'?code6():push(R(rtdb,'games')).key,
    me={id:uid,name:prof.name,r:rating(mode)},w=Math.random()<.5,sd=w?'white':'black',t=Date.now();
  try{await set(R(rtdb,'games/'+id),{mode,label,vis,status:'waiting',creator:uid,daily,inc:i*1e3,wt:b*1e3,bt:b*1e3,[sd]:me,turn:'w',t,created:t});
    await set(R(rtdb,'userGames/'+uid+'/'+id),true);
    if(vis==='public')await set(R(rtdb,'lobby/'+id),{label,mode,vis,status:'waiting',creator:uid,[sd]:me,created:t})}
  catch(e){$('#lmsg').textContent='Couldn’t create the game. Check the database rules in the README.';return}
  openGame(id)}
async function join(id){
  $('#lmsg').textContent='';const ref=db.doc('games/'+id),s=await ref.get();
  if(!s.exists){$('#lmsg').textContent='No game with that code.';return}
  const g=s.data();if(seatColor(g))return openGame(id);
  if(g.status!=='waiting'||(g.white&&g.black)){$('#lmsg').textContent='That game already started.';return}
  const me={id:uid,name:prof.name,r:rating(g.mode)},sd=g.white?'black':'white';
  try{await ref.update({[sd]:me,status:'active',t:Date.now()})}catch(e){$('#lmsg').textContent='Couldn’t join that game.';return}
  const v=(await ref.get()).data();if(!v||!seatColor(v)){$('#lmsg').textContent='Someone else took that seat.';return}set(R(rtdb,'userGames/'+uid+'/'+id),true);remove(R(rtdb,'lobby/'+id));
  openGame(id)}

/* ---------- game ---------- */
function openGame(id){
  if(unsubG)unsubG();sel=null;hint=new Set();cur={id,g:null};
  $('#lobby').hidden=true;$('#gv').hidden=false;
  unsubG=db.doc('games/'+id).onSnapshot(s=>{if(!s.exists){leave();return}cur.g=s.data();onGame()},()=>{})}
function leave(){if(unsubG)unsubG();unsubG=null;cur=null;$('#gv').hidden=true;$('#lobby').hidden=false;$('#ov').hidden=true;$('#pm').hidden=true;refreshMine()}
function onGame(){
  const g=cur.g,first=cur.n===undefined;if(first&&g.status==='done')cur.es=1;if(!first){if(g.status==='done'&&!cur.es){cur.es=1;play('end')}else if(g.moves.length>cur.n){const s=g.moves[g.moves.length-1];play(/[+#]/.test(s)?'check':s.includes('x')?'capture':'move')}}cur.n=g.moves.length;markAssist();drawBoard();drawMoves();updClocks();runAssist();$('#lp').hidden=cur.vp==null;
  const my=seatColor(g)||'w',o=my==='w'?'b':'w';
  bar('#nT',seat(g,o),'Waiting for an opponent…');
  bar('#nB',seat(g,my),'');
  const st=$('#st');
  if(g.status==='waiting')st.textContent='Waiting for an opponent. '+(g.vis==='private'?'Share this code: '+cur.id:'Your game is listed in the lobby.');
  else if(g.status==='active')st.textContent=g.turn===seatColor(g)?'Your move.':(seatColor(g)?'Opponent’s move.':(g.turn==='w'?'White':'Black')+' to move.');
  else{const c=seatColor(g),win=(g.result==='1-0'&&c==='w')||(g.result==='0-1'&&c==='b');
    st.textContent=(g.result==='aborted'?'Game aborted.':g.result==='1/2-1/2'?'Draw':c?(win?'You won':'You lost'):g.result)+(g.reason&&g.result!=='aborted'?' · '+g.reason:'')+(cur.delta!=null?' · rating '+(cur.delta>=0?'+':'')+cur.delta:'')}
  if(g.as_w||g.as_b)st.textContent+=' Engine assist was used in this game, so it’s unrated.';{const ov=$('#ov');if(g.status!=='done')ov.hidden=true;else if(!cur.ov){cur.ov=1;ov.hidden=false}if(!ov.hidden){const [t,...r]=st.textContent.split(' · ');ov.textContent='';ov.append(h('b',{},t),h('span',{},r.join(' · ')),h('small',{},'Tap to dismiss'))}}$('#rs').textContent=g.status==='waiting'?'Cancel game':'Resign';$('#rs').disabled=g.status==='done'||!seatColor(g);
  if(g.status==='done')applyRating(cur.id,g);
  if(g.status!=='waiting')review();
}
function updClocks(){const g=cur&&cur.g;if(!g)return;const my=seatColor(g)||'w',o=my==='w'?'b':'w';
  [['#cT',o],['#cB',my]].forEach(([s,c])=>{const e=$(s);e.textContent=g.status==='waiting'?'--':g.untimed?'∞':fmt(rem(g,c),g.daily);e.className='clk'+(g.status==='active'&&g.turn===c?' on':'')+(!g.untimed&&!g.daily&&g.status==='active'&&rem(g,c)<1e4?' low':'')})}
function drawBoard(){
  const g=cur.g,c=chessOf(g,cur.vp),b=$('#board'),fl=seatColor(g)==='b',hs=c.history({verbose:true}),lm=hs[hs.length-1]||{},n=hs.length,an=cur.dn!=null&&n===cur.dn+1,fg=lm.flags||'',mv=[];cur.dn=n;b.textContent='';
  const col=s=>{const x='abcdefgh'.indexOf(s[0]);return fl?7-x:x},row=s=>{const y=8-s[1];return fl?7-y:y};
  if(lm.from)mv.push([lm.from,lm.to]);
  if(/[kq]/.test(fg)){const rk=lm.color==='w'?'1':'8',ks=fg.includes('k');mv.push([(ks?'h':'a')+rk,(ks?'f':'d')+rk])}
  for(let r=0;r<8;r++)for(let f=0;f<8;f++){const rr=fl?7-r:r,ff=fl?7-f:f,sq='abcdefgh'[ff]+(8-rr),p=c.get(sq);
    const e=h('button',{class:'sq '+((rr+ff)%2?'d':'l')+(sel===sq?' sel':'')+(hint.has(sq)?' hint':'')+(hint.has(sq)&&p?' cap':'')+(sq===lm.from||sq===lm.to?' last':'')+(bests.includes(sq)?' best':''),'aria-label':sq+(p?' '+p.color+p.type:'')});
    if(f===0)e.append(h('i',{class:'co r'},String(8-rr)));if(r===7)e.append(h('i',{class:'co f'},'abcdefgh'[ff]));
    if(p){const el=pieceEl(p),a=an&&mv.find(x=>x[1]===sq);if(a){el.classList.add('mv');if(sq===lm.to&&fg.includes('p'))el.classList.add('promo');el.style.setProperty('--dx',col(a[0])-col(a[1]));el.style.setProperty('--dy',row(a[0])-row(a[1]));e.classList.add('anim')}e.append(el)}
    e.onclick=()=>clickSq(sq);b.append(e)}}
function clickSq(sq){
  const g=cur.g;if(cur.vp!=null||g.status!=='active')return;const c=chessOf(g),my=seatColor(g);if(!my||c.turn()!==my)return;
  if(sel&&hint.has(sq)){const f=sel,pp=c.get(f);sel=null;hint=new Set();if(pp&&pp.type==='p'&&(sq[1]==='8'||sq[1]==='1'))return promote(f,sq,my);return tryMove(f,sq)}
  const p=c.get(sq);if(p&&p.color===my){sel=sq;hint=new Set(c.moves({square:sq,verbose:true}).map(m=>m.to))}else{sel=null;hint=new Set()}drawBoard()}
async function tryMove(from,to,pr){
  const g=cur.g,c=chessOf(g),m=c.move({from,to,promotion:pr||'q'});if(!m)return;
  const now=Date.now();let wt=g.wt,bt=g.bt;
  if(!g.daily&&g.moves.length>=1){const el=now-g.t;if(g.turn==='w')wt+=g.inc-el;else bt+=g.inc-el}
  const u={moves:[...g.moves,m.san],turn:c.turn(),wt,bt,t:now};
  if(c.game_over()){u.status='done';u.result=c.in_checkmate()?(m.color==='w'?'1-0':'0-1'):'1/2-1/2';
    u.reason=c.in_checkmate()?'Checkmate':c.in_stalemate()?'Stalemate':c.in_threefold_repetition()?'Repetition':c.insufficient_material()?'Insufficient material':'Draw'}
  Object.assign(g,u);onGame();if(cur.bot){botTurn();return}await db.doc('games/'+cur.id).update(u)}
function finish(u){if(!cur)return;u.status='done';Object.assign(cur.g,u);const id=cur.id;onGame();if(!cur.bot)db.doc('games/'+id).update(u)}
$('#rs').onclick=async()=>{const g=cur.g,c=seatColor(g);
  if(g.status==='waiting'){const id=cur.id;leave();await db.doc('games/'+id).delete();remove(R(rtdb,'lobby/'+id));remove(R(rtdb,'userGames/'+uid+'/'+id));return}
  finish(g.moves.length<2?{result:'aborted',reason:'Aborted'}:{result:c==='w'?'0-1':'1-0',reason:'Resignation'})};
$('#lv').onclick=leave;
function drawMoves(){
  if(!cur||!cur.g)return;const g=cur.g,r=RV[cur.id]||{ev:[],best:[]},done=g.status==='done',my=seatColor(g),box=$('#mv');box.textContent='';
  const acc={w:[],b:[]};
  g.moves.forEach((m,i)=>{const ply=i+1,col=ply%2?'w':'b';
    if(col==='w')box.append(h('b',{},Math.ceil(ply/2)+'.'));
    const q=qual(r,ply),span=h('span',{'data-p':ply,class:cur.vp===ply?'cp':'',onclick:()=>viewAt(ply)},m);
    if(q){acc[col].push(q.acc);if(done||col===my)span.append(h('i',{class:'dot q'+q.k,title:QL[q.k]+(done&&r.best[i]?' · engine preferred '+r.best[i]:'')}))}
    box.append(span)});
  const avg=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):'–';
  const mine=my||'w',oth=mine==='w'?'b':'w';
  $('#rev').textContent=sfFail||r.fail?'Stockfish couldn’t start in this view, so there’s no review.':
    'Stockfish 19 review: '+Math.max(0,r.ev.length-1)+'/'+g.moves.length+' moves · accuracy '+(my?'you ':'white ')+avg(acc[mine])+(done?' · opponent '+avg(acc[oth]):'');
  const eb=$('#ebar');eb.hidden=!(done&&r.ev.length);if(!eb.hidden)eb.firstChild.style.width=wp(r.ev[r.ev.length-1])+'%'}
async function applyRating(id,g){
  const c=seatColor(g);if(!c||g.result==='aborted'||g['a_'+c]||g.bot||g.as_w||g.as_b||applying.has(id))return;applying.add(id);
  try{const o=seat(g,c==='w'?'b':'w'),S=g.result==='1/2-1/2'?.5:((g.result==='1-0')===(c==='w')?1:0),m=g.mode;
    const r0=prof.r[m],E=1/(1+Math.pow(10,(o.r-r0)/400)),K=prof.n[m]<20?40:24,r1=Math.max(100,Math.round(r0+K*(S-E)));
    prof.r[m]=r1;prof.n[m]++;await db.doc('players/'+uid).set(prof);
    await db.doc('games/'+id).update({['a_'+c]:true});
    if(cur&&cur.id===id){cur.delta=r1-r0;onGame()}chips()}catch(e){applying.delete(id)}}

/* ---------- settings: pieces, sounds, codes ---------- */
const ls={get(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}};
const PN={k:'king',q:'queen',r:'rook',b:'bishop',n:'knight',p:'pawn'},VS=String.fromCharCode(65038),PK=[],SK=[['move','Move'],['capture','Capture'],['check','Check'],['end','Game over']];
['w','b'].forEach(c=>Object.keys(PN).forEach(t=>PK.push(c+t.toUpperCase())));
const pName=k=>(k[0]==='w'?'White ':'Black ')+PN[k[1].toLowerCase()];
function pieceEl(p){const k=p.color+p.type.toUpperCase();return h('img',{class:'pc',src:PC[k]||DP[k],alt:'',draggable:'false'})}
function saveSet(){const ok=ls.set('kr-p',PC)&ls.set('kr-s',Object.fromEntries(Object.entries(SN).map(([k,v])=>[k,v.url])))&ls.set('kr-v',{vol,sndOn})&ls.set('kr-t',TX);$('#smsg').textContent=ok?'Saved in this browser.':'Couldn’t save (storage full or blocked). It will last until you close this page.'}
function shrink(f,mx,ty,q){mx=mx||160;return new Promise((res,rej)=>{const r=new FileReader();r.onerror=rej;r.onload=()=>{const im=new Image();im.onerror=rej;im.onload=()=>{const w=im.width||160,hh=im.height||160,s=Math.min(1,mx/Math.max(w,hh)),cv=D.createElement('canvas');cv.width=Math.max(1,Math.round(w*s));cv.height=Math.max(1,Math.round(hh*s));cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);res(cv.toDataURL(ty||'image/png',q))};im.src=r.result};r.readAsDataURL(f)})}
function pKey(n){const m=n.toLowerCase().replace(/[.][^.]*$/,'').match(/^(white|black|w|b)[^a-z0-9]*(king|queen|rook|bishop|knight|pawn|k|q|r|b|n|p)$/);if(!m)return null;const t=Object.keys(PN).find(x=>PN[x]===m[2])||m[2];return m[1][0]+t.toUpperCase()}
async function addPieces(files,key){let n=0,ch='';for(const f of files){const k=key||pKey(f.name);if(!k)continue;try{const u=await shrink(f),ks=key&&$('#both').checked?['w'+k[1],'b'+k[1]]:[k];ks.forEach(x=>{PC[x]=u;ch+=x});n++}catch(e){}}
  saveSet();renderSet();drawPrev(ch);if(cur&&cur.g)drawBoard();if(!n)$('#smsg').textContent='No pieces matched. Name files like wK.png or black-queen.svg, or use a slot.'}
function actx(){try{ac=ac||new (window.AudioContext||window.webkitAudioContext)();if(ac.state==='suspended')ac.resume()}catch(e){}return ac}
async function decode(k){const a=actx(),b=atob(SN[k].url.split(',')[1]),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);SN[k].buf=await a.decodeAudioData(u.buffer)}
function play(k){const s=SN[k];if(!sndOn||!s||!s.buf||!ac)return;actx();const src=ac.createBufferSource(),g=ac.createGain();g.gain.value=vol;src.buffer=s.buf;src.connect(g);g.connect(ac.destination);src.start()}
async function addSound(f,k){if(f.size>300e3){$('#smsg').textContent='That file is over 300 KB. Pick a shorter clip.';return}
  const url=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)});
  SN[k]={url};try{await decode(k)}catch(e){delete SN[k];$('#smsg').textContent='Couldn’t read that audio file.';return}saveSet();renderSet();play(k)}
function renderSet(){const pg=$('#pgrid');pg.textContent='';
  PK.forEach(k=>{const inp=h('input',{type:'file',accept:'image/*'});inp.onchange=()=>inp.files[0]&&addPieces([inp.files[0]],k);
    pg.append(h('div',{class:'tile'},h('label',{},h('img',{src:PC[k]||DP[k],alt:''}),pName(k),inp),PC[k]?h('button',{class:'x',title:'Back to default',onclick:()=>{delete PC[k];saveSet();renderSet();drawPrev(k);if(cur&&cur.g)drawBoard()}},'× default'):h('span',{class:'mut'},'default')))});
  const sg=$('#sgrid');sg.textContent='';
  SK.forEach(([k,n])=>{const inp=h('input',{type:'file',accept:'audio/*'});inp.onchange=()=>inp.files[0]&&addSound(inp.files[0],k);
    sg.append(h('div',{class:'tile'},h('label',{},n+(SN[k]?' ✓':''),h('br'),h('span',{},SN[k]?'Replace':'Upload'),inp),SN[k]?h('div',{class:'row'},h('button',{onclick:()=>play(k)},'▶'),h('button',{class:'x',title:'Remove',onclick:()=>{delete SN[k];saveSet();renderSet()}},'×')):''))})}
const PFEN='r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
function drawPrev(fk){const b=$('#prev'),c=new Chess(PFEN);b.textContent='';
  for(let r=0;r<8;r++)for(let f=0;f<8;f++){const sq='abcdefgh'[f]+(8-r),p=c.get(sq),e=h('div',{class:'sq '+((r+f)%2?'d':'l')});
    if(p){const el=pieceEl(p);if(fk&&fk.includes(p.color+p.type.toUpperCase()))el.classList.add('flash');e.append(el)}b.append(e)}}
function applyTex(){const r=D.documentElement.style,on=!!TX.url,a=(90-.8*TX.t)/100;
  r.setProperty('--tex',on?'url("'+TX.url+'")':'none');r.setProperty('--lt','rgba(255,255,255,'+a+')');r.setProperty('--dt','rgba(15,25,15,'+a+')');
  D.querySelectorAll('.board').forEach(b=>b.classList.toggle('tex',on));$('#tr').value=TX.t;$('#trv').textContent=TX.t+'%'}
$('#tex').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{TX.url=await shrink(f,900,'image/jpeg',.85);saveSet();applyTex()}catch(x){$('#smsg').textContent='Couldn’t read that image.'}};
$('#texx').onclick=()=>{TX.url=null;saveSet();applyTex()};
$('#tr').oninput=e=>{TX.t=+e.target.value;applyTex()};$('#tr').onchange=saveSet;
$('#sall').onclick=()=>{if(!Object.values(SN).some(x=>x.buf)){$('#smsg').textContent='Upload a sound first.';return}SK.forEach(([k],i)=>setTimeout(()=>play(k),i*750))};
/* engine assist (code: test) */
let aTok=0;
function markAssist(){if(!assist||!cur||!cur.g||cur.bot)return;const g=cur.g,c=seatColor(g);if(c&&g.status!=='done'&&!g['as_'+c]){g['as_'+c]=true;db.doc('games/'+cur.id).update({['as_'+c]:true})}}
function viewAt(p){if(!cur||!cur.g)return;cur.vp=p>=cur.g.moves.length?null:p;sel=null;hint=new Set();drawBoard();drawMoves();runAssist();$('#lp').hidden=cur.vp==null}
async function runAssist(){const box=$('#asst');
  if(!assist||!cur||!cur.g||cur.g.status==='waiting'){box.hidden=true;if(cur)cur.ak=null;if(bests.length){bests=[];if(cur&&cur.g)drawBoard()}return}
  const g=cur.g,c=chessOf(g,cur.vp),fen=c.fen();if(cur.ak===fen)return;cur.ak=fen;bests=[];drawBoard();box.hidden=false;
  if(c.game_over()){box.textContent='Engine assist: this position is a finished game.';return}
  if(!engine()){box.textContent='Engine assist unavailable: Stockfish couldn’t start.';return}
  box.textContent='Engine assist: analyzing…';const tok=++aTok,o=await ask(fen,15,3,true);
  if(tok!==aTok||!o||!o.L||!assist||!cur||cur.ak!==fen)return;
  const sg=c.turn()==='w'?1:-1,fm=l=>l.t==='cp'?((l.v*sg>=0?'+':'')+(l.v*sg/100).toFixed(2)):((l.v*sg>0?'+':'-')+'M'+Math.abs(l.v));
  const san=pv=>{const x=new Chess(fen),r=[];for(const u of pv.slice(0,7)){const m=x.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});if(!m)break;r.push(m.san)}return r};
  const L1=o.L[1],e=L1.t==='cp'?L1.v*sg/100:(L1.v*sg>0?99:-99),who=e>0?'White':'Black';
  const verdict=Math.abs(e)<.3?'Equal position':Math.abs(e)<1?'Slight edge for '+who:Math.abs(e)<3?'Clear advantage for '+who:(L1.t==='mate'?'Forced mate for ':'Winning for ')+who;
  const val={p:1,n:3,b:3,r:5,q:9};let mat=0;c.board().forEach(r=>r.forEach(s=>{if(s&&val[s.type])mat+=(s.color==='w'?1:-1)*val[s.type]}));
  box.textContent='';box.append(h('b',{},verdict+' ('+fm(L1)+')'),h('div',{class:'mut'},(c.turn()==='w'?'White':'Black')+' to move · material '+(mat?(mat>0?'White +':'Black +')+Math.abs(mat):'level')+(c.in_check()?' · in check':'')+' · depth 15'));
  [1,2,3].forEach(k=>{const l=o.L[k];if(l)box.append(h('div',{},k+'. '+fm(l)+'  '+san(l.pv).join(' ')))});
  const b1=L1.pv[0];bests=[b1.slice(0,2),b1.slice(2,4)];drawBoard()}
function applyCode(){const c=$('#cd').value.trim().toLowerCase(),m=$('#cdm');$('#cd').value='';
  if(c==='test'){assist=!assist;m.textContent=assist?'Engine assist is on: best moves and board analysis show beside the board. Games where you use it are marked unrated.':'Engine assist is off.';markAssist();if(cur){cur.ak=null;onGame()}}
  else if(c==='help')m.textContent='Codes: test (toggle engine assist), help.';
  else m.textContent='Unknown code. Type help.'}
$('#pall').onchange=e=>addPieces([...e.target.files]);
$('#prst').onclick=()=>{PC={};saveSet();renderSet();drawPrev();if(cur&&cur.g)drawBoard()};
$('#snon').onchange=e=>{sndOn=e.target.checked;saveSet()};$('#vol').oninput=e=>{vol=+e.target.value};$('#vol').onchange=saveSet;
$('#cdb').onclick=applyCode;$('#cd').onkeydown=e=>{if(e.key==='Enter')applyCode()};$('#lp').onclick=()=>viewAt(1e9);
D.addEventListener('pointerdown',()=>{if(ac)actx()});
(()=>{PC=ls.get('kr-p')||{};TX=ls.get('kr-t')||TX;const s=ls.get('kr-s')||{},v=ls.get('kr-v');if(v){vol=v.vol;sndOn=v.sndOn}$('#vol').value=vol;$('#snon').checked=sndOn;
  Object.keys(s).forEach(k=>{SN[k]={url:s[k]};decode(k).catch(()=>delete SN[k]).then(renderSet)});renderSet();applyTex();drawPrev()})();

/* ---------- bots + lobby controls ---------- */
const LV=e=>e<600?'Beginner':e<900?'Casual':e<1200?'Improving':e<1500?'Intermediate':e<1800?'Club player':e<2100?'Advanced':e<2400?'Expert':e<2700?'Master':e<3190?'Grandmaster':'Full-strength Stockfish';
let bcol='r';
function segs(id,k,cb){const box=$(id);box.onclick=e=>{const b=e.target.closest('button');if(!b)return;[...box.children].forEach(x=>x.classList.toggle('on',x===b));cb(b.dataset[k])}}
segs('#vseg','v',v=>{$('#vis').value=v});segs('#cseg','c',c=>{bcol=c});
(()=>{const g=$('#tcg');MODES.forEach(m=>{const row=h('div',{class:'tcr'},h('span',{class:'tl'},m));TC.forEach((t,i)=>{if(t[0]===m)row.append(h('button',{class:i===4?'on':'','data-i':i},t[1].split(' ').slice(1).join(' ').replace(' per move','')))});g.append(row)});
  g.onclick=e=>{const b=e.target.closest('button');if(!b)return;$('#tc').value=b.dataset.i;g.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b))}})();
$('#belo').oninput=()=>{const v=+$('#belo').value;$('#belv').textContent='· '+v+' · '+LV(v)};$('#belo').oninput();
$('#ov').onclick=()=>{$('#ov').hidden=true};
function startBot(){
  const elo=+$('#belo').value,me={id:uid,name:prof.name,r:'–'},bot={id:'bot',name:'Stockfish '+elo,r:elo},w=bcol==='r'?Math.random()<.5:bcol==='w';
  if(unsubG)unsubG();unsubG=null;sel=null;hint=new Set();
  cur={id:'bot'+Date.now(),bot:true,g:{mode:'bot',label:'vs Stockfish '+elo,vis:'bot',bot:true,elo,untimed:true,status:'active',daily:0,inc:0,wt:1e12,bt:1e12,white:w?me:bot,black:w?bot:me,moves:[],turn:'w',t:Date.now(),result:null}};
  $('#lobby').hidden=true;$('#gv').hidden=false;onGame();botTurn()}
async function botTurn(){
  const id=cur.id,g=cur.g;if(!cur.bot||g.status!=='active'||g.turn===seatColor(g))return;
  if(!engine()){$('#st').textContent='The bot’s engine couldn’t start in this view.';return}
  const elo=g.elo,low=elo<1320,t0=Date.now(),o=await ask(chessOf(g).fen(),low?1+(skl(elo)>>1):30,1,true,elo>=3190?0:elo,low?0:Math.round(300+Math.random()*600));
  await new Promise(r=>setTimeout(r,Math.max(0,500-(Date.now()-t0))));
  if(!cur||cur.id!==id||cur.g.status!=='active'||!o||!o.best||o.best==='(none)')return;
  tryMove(o.best.slice(0,2),o.best.slice(2,4),o.best[4])}
$('#bgo').onclick=startBot;

/* ---------- boot ---------- */
setInterval(()=>{const g=cur&&cur.g;if(!g)return;updClocks();
  if(g.status==='active'&&seatColor(g)&&rem(g,g.turn)<=0&&!cur.flag){cur.flag=1;finish({result:g.turn==='w'?'0-1':'1-0',reason:'Timeout'})}},250);
$('#mk').onclick=create;$('#jc').onclick=()=>{const c=$('#code').value.trim().toUpperCase();if(c)join(c)};
$('#nm').onchange=async()=>{if(!prof)return;prof.name=$('#nm').value.trim().slice(0,16)||prof.name;$('#unm').textContent=prof.name;if(ONL)await db.doc('players/'+uid).set(prof)};
function bar(sel,p,empty){const e=$(sel);e.textContent='';if(!p){e.append(empty);return}
  const hu=[...String(p.id)].reduce((a,c)=>a+c.charCodeAt(0),0)%360;
  e.append(h('span',{class:'av',style:'background:hsl('+hu+',38%,42%)'},p.id==='bot'?'AI':(p.name||'?')[0].toUpperCase()),h('span',{class:'nm'},p.name,h('small',{},' ('+p.r+')')))}
function promote(f,t,col){const pm=$('#pm');pm.textContent='';
  ['q','r','b','n'].forEach(x=>{const k=col+x.toUpperCase();pm.append(h('button',{onclick:()=>{pm.hidden=true;tryMove(f,t,x)}},h('img',{src:PC[k]||DP[k],alt:x})))});pm.hidden=false;drawBoard()}
$('#pm').onclick=e=>{if(e.target.id==='pm')$('#pm').hidden=true};
function showTab(t){D.querySelectorAll('#lobby [data-tab]').forEach(e=>{e.hidden=e.dataset.tab!==t});D.querySelectorAll('#nav [data-go]').forEach(b=>b.classList.toggle('on',b.dataset.go===t))}
function go(t){if(cur)leave();$('#lobby').hidden=false;showTab(t)}
D.querySelectorAll('#nav [data-go]').forEach(b=>{b.onclick=()=>go(b.dataset.go)});
const THEMES={Green:['#eeeed2','#769656'],Brown:['#f0d9b5','#b58863'],Blue:['#dee3e6','#8ca2ad'],Purple:['#efefef','#8877b7'],Night:['#9aa0a6','#545b63']};
function setTheme(n){const t=THEMES[n]||THEMES.Green,r=D.documentElement.style;r.setProperty('--l',t[0]);r.setProperty('--d',t[1]);ls.set('kr-th',n);[...$('#thm').children].forEach(b=>b.classList.toggle('on',b.dataset.n===n))}
Object.keys(THEMES).forEach(n=>$('#thm').append(h('button',{'data-n':n},n)));$('#thm').onclick=e=>{const b=e.target.closest('button');if(b)setTheme(b.dataset.n)};setTheme(ls.get('kr-th')||'Green');
function drawMini(b,fen){const c=new Chess(fen);b.textContent='';for(let r=0;r<8;r++)for(let f=0;f<8;f++){const p=c.get('abcdefgh'[f]+(8-r)),e=h('div',{class:'sq '+((r+f)%2?'d':'l')});if(p)e.append(pieceEl(p));b.append(e)}}
drawMini($('#lbd'),'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5');
/* ---------- Google sign-in ---------- */
const gp=new GoogleAuthProvider();
const why=e=>e.code==='auth/unauthorized-domain'?'This site’s domain isn’t authorized yet. In Firebase, open Authentication, Settings, Authorized domains and add it.':e.code==='auth/operation-not-allowed'?'Google sign-in is switched off. Enable it in Firebase under Authentication, Sign-in method.':(e.message||'Sign-in failed.');
$('#gbtn').onclick=async()=>{$('#lerr').textContent='';try{await signInWithPopup(auth,gp)}catch(e){
  if(e.code==='auth/popup-blocked'||e.code==='auth/operation-not-supported-in-this-environment'){try{await signInWithRedirect(auth,gp)}catch(x){$('#lerr').textContent=why(x)}}
  else if(e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request')$('#lerr').textContent=why(e)}};
D.querySelectorAll('.so').forEach(b=>{b.onclick=async()=>{await signOut(auth);location.reload()}});
onAuthStateChanged(auth,async u=>{
  if(!u){$('#shell').hidden=true;$('#login').hidden=false;return}
  $('#login').hidden=true;$('#shell').hidden=false;$('#boot').hidden=false;$('#boot').textContent='Loading…';uid=u.uid;
  try{prof=await loadProfile()}catch(e){prof=null}
  if(!prof){$('#boot').textContent='Couldn’t load your profile. Make sure the Realtime Database rules from the README are published.';return}
  ONL=true;$('#boot').hidden=true;$('#lobby').hidden=false;$('#nm').value=prof.name;$('#unm').textContent=prof.name;$('#uav').src=u.photoURL||'';chips();
  onValue(query(R(rtdb,'lobby'),orderByChild('created'),limitToLast(30)),x=>{games=[];x.forEach(c=>{games.push({id:c.key,...c.val()})});games.reverse();if(!cur){lobbyLists();refreshMine()}});
  subLb();showTab('play');refreshMine()});
