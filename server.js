// DAZ server — tanpa dependensi. Jalankan: node server.js  (PORT default 3000)
const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto");
const PORT=+process.env.PORT||3000,DATA=process.env.DAZ_DATA||path.join(__dirname,"data"),ADMIN=process.env.DAZ_ADMIN||"";
const MAXHTML=3*1024*1024,ONLINE_MS=45000;
fs.mkdirSync(path.join(DATA,"games"),{recursive:true});
const DBF=path.join(DATA,"db.json");
let db={users:{},games:{},seq:1};
try{db=Object.assign(db,JSON.parse(fs.readFileSync(DBF,"utf8")))}catch(e){}
let dirty=false;const save=()=>{dirty=true};
setInterval(()=>{if(!dirty)return;dirty=false;const t=DBF+".tmp";fs.writeFileSync(t,JSON.stringify(db));fs.renameSync(t,DBF)},2000);
process.on("SIGTERM",()=>{dirty=true;try{fs.writeFileSync(DBF,JSON.stringify(db))}catch(e){}process.exit(0)});
const rid=n=>crypto.randomBytes(n).toString("hex");
const CH="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const mkcode=()=>{let c;do{c="";for(let i=0;i<6;i++)c+=CH[crypto.randomInt(CH.length)]}while(Object.values(db.users).some(u=>u.code===c));return c};
const clean=(s,n)=>String(s==null?"":s).replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,n);
const byTok=t=>t&&Object.values(db.users).find(u=>u.token===t);
const rate={};const limited=(k,max,ms)=>{const n=Date.now(),a=(rate[k]||[]).filter(x=>n-x<ms);if(a.length>=max){rate[k]=a;return true}a.push(n);rate[k]=a;return false};
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type,x-token","Access-Control-Allow-Methods":"GET,POST,DELETE,OPTIONS"};
const send=(res,code,obj,type)=>{res.writeHead(code,Object.assign({"content-type":type||"application/json; charset=utf-8","cache-control":"no-store"},CORS));res.end(type?obj:JSON.stringify(obj))};
const body=(req)=>new Promise((ok,no)=>{let b=[],n=0;req.on("data",c=>{n+=c.length;if(n>MAXHTML+200000){no(new Error("big"));req.destroy()}else b.push(c)});req.on("end",()=>{try{ok(JSON.parse(Buffer.concat(b).toString()||"{}"))}catch(e){no(e)}});req.on("error",no)});
const pubGame=g=>({id:g.id,title:g.title,icon:g.icon,color:g.color,desc:g.desc,author:g.author,authorId:g.authorId,plays:g.plays,likes:Object.keys(g.likes||{}).length,created:g.created,size:g.size});
const pubUser=u=>({id:u.id,name:u.name,color:u.color,code:u.code});
const online=u=>Date.now()-(u.seen||0)<ONLINE_MS;
const friendView=u=>({id:u.id,name:u.name,color:u.color,code:u.code,online:online(u),game:online(u)?u.game||null:null,room:online(u)?u.room||null:null});
const routes=[];const R=(m,re,fn)=>routes.push([m,re,fn]);
const auth=(req)=>byTok(req.headers["x-token"]);

R("POST",/^\/api\/register$/,async(req,res)=>{
  const ip=String(req.headers["x-forwarded-for"]||req.socket.remoteAddress).split(",")[0].trim();if(limited("reg"+ip,30,3600e3))return send(res,429,{error:"Terlalu banyak pendaftaran, coba lagi nanti"});
  const b=await body(req);const name=clean(b.name,14)||"Pemain";
  const u={id:"u"+rid(5),token:rid(24),name,color:Math.floor(+b.color||0)%12,code:mkcode(),friends:[],reqs:[],seen:Date.now()};
  db.users[u.id]=u;save();send(res,200,{token:u.token,me:Object.assign(pubUser(u))});
});
R("GET",/^\/api\/me$/,async(req,res)=>{
  const u=auth(req);if(!u)return send(res,401,{error:"login"});u.seen=Date.now();
  const fr=u.friends.map(i=>db.users[i]).filter(Boolean).map(friendView).sort((a,b)=>b.online-a.online||a.name.localeCompare(b.name));
  const rq=u.reqs.map(i=>db.users[i]).filter(Boolean).map(pubUser);
  send(res,200,{me:pubUser(u),friends:fr,requests:rq,online:Object.values(db.users).filter(online).length});
});
R("POST",/^\/api\/profile$/,async(req,res)=>{const u=auth(req);if(!u)return send(res,401,{error:"login"});const b=await body(req);
  if(b.name!=null)u.name=clean(b.name,14)||u.name;if(b.color!=null)u.color=Math.floor(+b.color||0)%12;save();send(res,200,{me:pubUser(u)})});
R("POST",/^\/api\/ping$/,async(req,res)=>{const u=auth(req);if(!u)return send(res,401,{error:"login"});const b=await body(req);
  u.seen=Date.now();u.game=b.game?clean(b.game,40):null;u.room=b.room?{game:clean(b.game,40),gid:clean(b.gid,40),code:clean(b.room,12)}:null;send(res,200,{ok:1})});
R("POST",/^\/api\/friends\/add$/,async(req,res)=>{
  const u=auth(req);if(!u)return send(res,401,{error:"login"});if(limited("fa"+u.id,20,3600e3))return send(res,429,{error:"Terlalu cepat"});
  const b=await body(req);const code=clean(b.code,8).toUpperCase();const t=Object.values(db.users).find(x=>x.code===code);
  if(!t)return send(res,404,{error:"Kode teman tidak ditemukan"});if(t.id===u.id)return send(res,400,{error:"Itu kodemu sendiri"});
  if(u.friends.includes(t.id))return send(res,400,{error:"Sudah berteman"});
  if(u.reqs.includes(t.id)){u.reqs=u.reqs.filter(i=>i!==t.id);u.friends.push(t.id);t.friends.push(u.id);save();return send(res,200,{status:"friends",name:t.name})}
  if(!t.reqs.includes(u.id))t.reqs.push(u.id);save();send(res,200,{status:"sent",name:t.name});
});
R("POST",/^\/api\/friends\/(accept|decline|remove)$/,async(req,res,m)=>{
  const u=auth(req);if(!u)return send(res,401,{error:"login"});const b=await body(req);const id=clean(b.id,20),t=db.users[id];if(!t)return send(res,404,{error:"?"});
  if(m[1]==="accept"&&u.reqs.includes(id)){u.reqs=u.reqs.filter(i=>i!==id);if(!u.friends.includes(id))u.friends.push(id);if(!t.friends.includes(u.id))t.friends.push(u.id)}
  else if(m[1]==="decline")u.reqs=u.reqs.filter(i=>i!==id);
  else if(m[1]==="remove"){u.friends=u.friends.filter(i=>i!==id);t.friends=t.friends.filter(i=>i!==u.id)}
  save();send(res,200,{ok:1});
});
R("GET",/^\/api\/games$/,async(req,res)=>send(res,200,{games:Object.values(db.games).sort((a,b)=>b.plays-a.plays||b.created-a.created).map(pubGame)}));
R("POST",/^\/api\/games$/,async(req,res)=>{
  const u=auth(req);if(!u)return send(res,401,{error:"Login dulu"});if(limited("up"+u.id,6,3600e3))return send(res,429,{error:"Batas 6 upload per jam"});
  let b;try{b=await body(req)}catch(e){return send(res,413,{error:"File terlalu besar (maks 3 MB)"})}
  const html=String(b.html||"");if(html.length<30||!/<(html|canvas|script|body|div)/i.test(html))return send(res,400,{error:"Itu bukan file HTML game yang valid"});
  if(Buffer.byteLength(html)>MAXHTML)return send(res,413,{error:"File terlalu besar (maks 3 MB)"});
  const title=clean(b.title,32);if(title.length<2)return send(res,400,{error:"Judul minimal 2 huruf"});
  const id="g"+(db.seq++).toString(36)+rid(2);fs.writeFileSync(path.join(DATA,"games",id+".html"),html);
  const g={id,title,icon:clean(b.icon,4)||"🎮",color:Math.floor(+b.color||0)%12,desc:clean(b.desc,160),author:u.name,authorId:u.id,plays:0,likes:{},created:Date.now(),size:Buffer.byteLength(html)};
  db.games[id]=g;save();send(res,200,{game:pubGame(g)});
});
R("GET",/^\/api\/games\/([\w]+)\/html$/,async(req,res,m)=>{const g=db.games[m[1]];if(!g)return send(res,404,{error:"Game tidak ada"});
  try{send(res,200,fs.readFileSync(path.join(DATA,"games",g.id+".html")),"text/plain; charset=utf-8")}catch(e){send(res,404,{error:"hilang"})}});
R("POST",/^\/api\/games\/([\w]+)\/(play|like)$/,async(req,res,m)=>{const g=db.games[m[1]];if(!g)return send(res,404,{error:"?"});const u=auth(req);
  if(m[2]==="play"){g.plays++}else{if(!u)return send(res,401,{error:"login"});g.likes=g.likes||{};if(g.likes[u.id])delete g.likes[u.id];else g.likes[u.id]=1}save();send(res,200,{game:pubGame(g)})});
R("DELETE",/^\/api\/games\/([\w]+)$/,async(req,res,m)=>{const g=db.games[m[1]];if(!g)return send(res,404,{error:"?"});const u=auth(req);
  const adm=ADMIN&&req.headers["x-admin"]===ADMIN;if(!adm&&(!u||u.id!==g.authorId))return send(res,403,{error:"Bukan game kamu"});
  delete db.games[g.id];try{fs.unlinkSync(path.join(DATA,"games",g.id+".html"))}catch(e){}save();send(res,200,{ok:1})});

const page=()=>{try{return fs.readFileSync(path.join(__dirname,"DAZ.html"))}catch(e){return null}};
http.createServer(async(req,res)=>{
  try{
    if(req.method==="OPTIONS"){res.writeHead(204,CORS);return res.end()}
    const url=req.url.split("?")[0];
    if(url.startsWith("/api/")){for(const[m,re,fn]of routes){const x=re.exec(url);if(m===req.method&&x)return await fn(req,res,x)}return send(res,404,{error:"?"})}
    if(url==="/"||url==="/index.html"||url==="/DAZ.html"){const p=page();if(!p)return send(res,404,"DAZ.html tidak ada di folder server","text/plain");res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-cache"});return res.end(p)}
    if(url==="/ping")return send(res,200,"ok","text/plain");
    send(res,404,"404","text/plain");
  }catch(e){try{send(res,400,{error:"Permintaan tidak valid"})}catch(_){}}
}).listen(PORT,()=>console.log("DAZ server jalan di port "+PORT));
