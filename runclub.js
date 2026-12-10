/* RUN CLUB
   Běžecký klub funguje jako posilovna: vybereš si ho na Domů, má svoji zeď v Komunitě, členy a pozvánky
   (u klubu = společný běh). Místo strojů má: Běhy, Trasy (s vlastním žebříčkem), Žebříčky, Výzvy a Moje.
   Klub = řádek v tabulce gyms s kind "run", členství = jeho id v profiles.prefs.gyms.
   Běhy (tabulka runs) se zapisují ručně, s odkazem ze Stravy, nebo se importují přes funkci "strava". */

const rcSb=()=>window.gymBackend&&window.gymBackend.sb;
const RC_FN=((window.GYMAPP_CONFIG||{}).url||"")+"/functions/v1/strava";
const rcRefresh=k=>{try{window.gymBackend.refresh(k)}catch(e){}};
const RC=()=>S.rc=S.rc||{runs:[],routes:[],chal:[],ok:null,st:null,at:0};

/* ---------- čísla ---------- */
const rcKm=(m,d)=>(Math.round(m/(d===1?100:10))/(d===1?10:100)).toFixed(d===1?1:2).replace(".",",");
const rcKmT=m=>{const k=m/1000;return(k>=100?Math.round(k):Math.round(k*10)/10).toString().replace(".",",")};
const rcDur=s=>{s=Math.round(s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return h?`${h}:${String(m).padStart(2,"0")}:${String(x).padStart(2,"0")}`:`${m}:${String(x).padStart(2,"0")}`};
const rcPace=(s,m)=>m>0?rcDur(s/(m/1000)):"–";
function rcParseDur(v){v=String(v||"").trim().replace(",",".");if(!v)return null;
  const p=v.split(":").map(Number);if(p.some(x=>!isFinite(x)||x<0))return null;
  const s=p.length===3?p[0]*3600+p[1]*60+p[2]:p.length===2?p[0]*60+p[1]:p[0]*60;return s>0?Math.round(s):null}
const rcPl=(n,a,b,c)=>`${n} ${n===1?a:n>1&&n<5?b:c}`;
const rcDate=d=>{const t=new Date(d+"T12:00:00");return isNaN(t)?"":t.toLocaleDateString("cs-CZ",{weekday:"short",day:"numeric",month:"numeric"})};

/* ---------- mapa: zakódovaná trasa ze Stravy → SVG ---------- */
function rcDecode(str){const pts=[];let i=0,lat=0,lng=0;if(!str)return pts;
  while(i<str.length){for(const k of [0,1]){let b,sh=0,r=0;do{b=str.charCodeAt(i++)-63;r|=(b&31)<<sh;sh+=5}while(b>=32&&i<=str.length);const d=r&1?~(r>>1):r>>1;if(k)lng+=d;else lat+=d}pts.push([lat/1e5,lng/1e5])}
  return pts}
function rcMap(poly,big){const P=rcDecode(poly);if(P.length<2)return"";
  const W=320,H=big?200:150,pad=14,c=Math.cos(P[0][0]*Math.PI/180);
  const xs=P.map(p=>p[1]*c),ys=P.map(p=>-p[0]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const k=Math.min((W-2*pad)/((x1-x0)||1e-6),(H-2*pad)/((y1-y0)||1e-6)),ox=(W-(x1-x0)*k)/2,oy=(H-(y1-y0)*k)/2;
  const pt=i=>[(xs[i]-x0)*k+ox,(ys[i]-y0)*k+oy];
  const step=Math.max(1,Math.floor(P.length/400));let d="";for(let i=0;i<P.length;i+=step){const [x,y]=pt(i);d+=(d?"L":"M")+x.toFixed(1)+" "+y.toFixed(1)}
  const [ex,ey]=pt(P.length-1),[sx,sy]=pt(0);d+="L"+ex.toFixed(1)+" "+ey.toFixed(1);
  return`<svg class="rcmap" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${d}" class="rcl2"/><path d="${d}" class="rcl"/><circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="5" class="rcs"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="5" class="rce"/></svg>`}
const rcEnds=poly=>{const P=rcDecode(poly);return P.length>1?[P[0],P[P.length-1]]:null};
const rcDist=(a,b)=>{const R=6371e3,r=Math.PI/180,dl=(b[0]-a[0])*r,dg=(b[1]-a[1])*r,x=Math.sin(dl/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dg/2)**2;return 2*R*Math.asin(Math.sqrt(x))};

/* ---------- data ---------- */
const rcRun=r=>({id:r.id,userId:r.user_id,date:r.date,name:r.name||"",dist:+r.dist_m,time:+r.time_s,elev:r.elev_m!=null?+r.elev_m:null,poly:r.poly||"",source:r.source,url:r.url||"",routeId:r.route_id||"",note:r.note||"",createdAt:r.created_at});
const rcMissing=e=>{const m=String(e&&(e.message||e.code)||"");return/42P01|PGRST20[05]|does not exist|schema cache|kind/.test(m)};
async function rcLoad(force){const sb=rcSb(),R=RC();if(!sb||!S.me||R.loading)return;if(!force&&Date.now()-R.at<60e3)return;
  R.loading=true;R.at=Date.now();
  try{const [ru,ro,ch]=await Promise.all([sb.from("runs").select("*").order("date",{ascending:false}).limit(3000),sb.from("run_routes").select("*").order("name"),sb.from("run_challenges").select("*").order("end_d",{ascending:false})]);
    for(const x of [ru,ro,ch])if(x.error)throw x.error;
    R.runs=ru.data.map(rcRun);R.routes=ro.data.map(r=>({id:r.id,clubId:r.club_id,name:r.name,note:r.note||"",dist:+r.dist_m,poly:r.poly||"",url:r.url||"",createdBy:r.created_by}));
    R.chal=ch.data.map(c=>({id:c.id,clubId:c.club_id,title:c.title,goal:+c.goal_km,start:c.start_d,end:c.end_d,createdBy:c.created_by}));R.ok=true}
  catch(e){R.ok=rcMissing(e)?false:R.ok;R.err=String(e&&e.message||e)}
  try{const {data,error}=await sb.rpc("strava_status");R.st=!error&&data&&data[0]?data[0]:null}catch(e){}
  R.loading=false;render();
  if(R.st&&!R.synced&&(!R.st.last_sync||Date.now()-new Date(R.st.last_sync)>20*60e3)){R.synced=true;rcStrava("sync",true)}}
const rcMine=()=>RC().runs.filter(r=>r.userId===S.me);
/* první načtení (a nové pokusy, když se nepovedlo) */
function rcEnsure(){const R=RC();if(S.me&&rcSb()&&!R.loading&&R.ok==null&&Date.now()-R.at>15e3)setTimeout(()=>rcLoad(true),0)}
function rcMyDates(){rcEnsure();return rcMine().map(r=>r.date)}
const rcMyClubs=()=>selClubs();
const rcClub=()=>(S.clubs||[]).find(c=>c.id===S.rcClub);
function rcMembers(cid){return Object.keys(S.profiles).filter(id=>{if(id!==S.me&&ghost(id))return false;const p=prof(id).prefs;return p&&Array.isArray(p.gyms)&&p.gyms.includes(cid)})}
function rcClubRuns(cid){const m=new Set(rcMembers(cid));return RC().runs.filter(r=>m.has(r.userId))}
const rcWeek=d=>wk(d)===wk(todayStr());

/* ---------- Domů ---------- */
function rcCard(c){const rs=rcClubRuns(c.id).filter(r=>rcWeek(r.date)),km=rs.reduce((a,r)=>a+r.dist,0),n=rcMembers(c.id).length;
  return`<button class="gym rcc" data-act="rcopen" data-id="${esc(c.id)}"><div class="strip rcstrip">${logo(c)?`<span class="lg"><img src="${esc(logo(c))}" alt="Logo ${esc(c.name)}"></span>`:`<span class="lg nm">🏃 ${esc(c.name)}</span>`}</div>
   <div class="txt"><h2>${esc(c.name)}</h2><div class="meta">${esc(c.city||"")}${c.city?" · ":""}${rcPl(n,"člen","členové","členů")}${km?` · ${rcKmT(km)} km tento týden`:""}</div></div><span class="go">Otevřít</span></button>`}
function rcHomeHtml(){if(!S.me)return"";rcEnsure();const mine=rcMyClubs();
  return`<div class="shrow" style="margin-top:18px"><h2 class="sh">Run club</h2>${mine.length?`<button class="lnk" data-act="rcsel">Upravit</button>`:""}</div>
   ${mine.length?`<div class="gyms">${mine.map(rcCard).join("")}</div>`:`<button class="trrow" data-act="rcsel"><span><strong>🏃 Přidej se do run clubu</strong><small class="meta">Běhy, trasy, žebříčky a společné běhy. Funguje zvlášť od posilovny.</small></span><span class="meta">›</span></button>`}`}

/* ---------- stránka klubu ---------- */
const RC_TABS=[["runs","Běhy"],["routes","Trasy"],["lb","Žebříčky"],["chal","Výzvy"],["me","Moje"]];
function rcView(){const c=rcClub(),R=RC();if(!c){S.view="home";return home()}
  if(!R.loading&&Date.now()-R.at>60e3)setTimeout(()=>rcLoad(),0);
  const tab=S.rcTab||"runs",n=rcMembers(c.id).length;
  const head=`<button class="lnk rcback" data-act="home">‹ Domů</button>
   <div class="wallh rch">${logo(c)?`<span class="lg"><img src="${esc(logo(c))}" alt=""></span>`:`<span class="lg rclg">🏃</span>`}<span><small class="meta">Run club</small><b>${esc(c.name)}</b><small class="meta">${esc(c.city||"")}${c.city?" · ":""}${rcPl(n,"člen","členové","členů")}</small></span><button class="btn sm" data-act="rcwall" data-id="${esc(c.id)}">Zeď ›</button></div>
   <div class="tabs">${RC_TABS.map(([k,v])=>`<button class="tab${tab===k?" on":""}" data-act="rctab" data-t="${k}">${v}</button>`).join("")}</div>`;
  if(R.ok===false)return head+`<div class="note">Run club ještě není zapnutý v databázi. Je potřeba jednou spustit soubor 30-run-club.sql v Supabase.</div>`;
  if(R.ok==null)return head+(R.err&&!R.loading?`<div class="note">Nepovedlo se načíst běhy: ${esc(R.err)}</div>`:`<p class="lead">Načítám…</p>`);
  return head+({runs:rcRunsTab,routes:rcRoutesTab,lb:rcLbTab,chal:rcChalTab,me:rcMeTab}[tab]||rcRunsTab)(c);
}
function rcRunsTab(c){const rs=rcClubRuns(c.id).filter(r=>rcWeek(r.date)),km=rs.reduce((a,r)=>a+r.dist,0);
  const inv=S.posts.filter(p=>p.kind==="invite"&&p.gymId===c.id&&(!p.toUser||p.toUser===S.me||p.userId===S.me)&&(p.whenAt?new Date(p.whenAt)>Date.now()-6*3600e3:Date.now()-new Date(p.createdAt)<2*864e5));
  const feed=S.posts.filter(p=>p.kind==="run"&&p.gymId===c.id&&!ghost(p.userId));
  return`<button class="btn red" style="width:100%;margin-bottom:12px" data-act="rcadd">+ Přidat běh</button>
   <div class="rcsum"><span><b>${rcKmT(km)}</b><small>km tento týden</small></span><span><b>${rs.length}</b><small>${rs.length===1?"běh":rs.length>1&&rs.length<5?"běhy":"běhů"}</small></span><span><b>${new Set(rs.map(r=>r.userId)).size}</b><small>běžců</small></span></div>
   ${fold("rcinv"+c.id,"🏃 Společné běhy",`${inv.length?inv.map(postCard).join(""):`<p class="meta" style="margin:0 0 10px">Teď nikdo nesvolává. Napiš kdy a odkud běžíš a kdo se přidá, uvidíš tady.</p>`}${S.banned?"":`<button class="btn" style="width:100%" data-act="rcinvite" data-id="${esc(c.id)}">Pozvat na společný běh</button>`}`,inv.length>0,inv.length?String(inv.length):"")}
   ${feed.length?feed.map(postCard).join(""):`<div class="empty"><h2>Zatím žádný běh</h2><p class="lead">Přidej svůj běh ručně, s odkazem ze Stravy, nebo si v záložce Moje propoj Stravu.</p></div>`}`}
/* trasy */
function rcRouteTimes(rt){const ends=rt.poly&&rcEnds(rt.poly),best={};
  for(const r of rcClubRuns(rt.clubId)){let ok=r.routeId===rt.id;
    if(!ok&&ends&&r.poly&&Math.abs(r.dist-rt.dist)/rt.dist<.07){const e2=rcEnds(r.poly);ok=!!e2&&rcDist(ends[0],e2[0])<250&&rcDist(ends[1],e2[1])<250}
    if(ok&&(!best[r.userId]||r.time<best[r.userId].time))best[r.userId]=r}
  return Object.values(best).sort((a,b)=>a.time-b.time)}
function rcRoutesTab(c){const rts=RC().routes.filter(r=>r.clubId===c.id);
  return`<p class="meta" style="margin-top:0">Oblíbené trasy klubu. Každá má svůj žebříček nejrychlejších časů. Běh ze Stravy se k trase přiřadí sám, když má stejný start, cíl i délku.</p>
   ${rts.map(rt=>{const t=rcRouteTimes(rt),b=t[0];return`<button class="rcrt" data-act="rcroute" data-id="${esc(rt.id)}">${rt.poly?rcMap(rt.poly):`<span class="rcnomap">🗺️</span>`}<span class="rcrtx"><strong>${esc(rt.name)}</strong><small class="meta">${rcKm(rt.dist)} km${t.length?` · ${rcPl(t.length,"běžec","běžci","běžců")}`:""}</small>${b?`<small>🥇 ${esc(who(b.userId))} · ${rcDur(b.time)}</small>`:`<small class="meta">Zatím bez času</small>`}</span></button>`}).join("")||`<div class="empty"><h2>Žádná trasa</h2><p class="lead">Přidej trasu, kterou běháte nejčastěji.</p></div>`}
   ${S.banned?"":`<button class="btn" style="width:100%;margin-top:6px" data-act="rcnewroute">+ Přidat trasu</button>`}`}
/* žebříčky */
const RC_LB=[["week","Týden"],["month","Měsíc"],["long","Nejdelší běh"],["5","5 km"],["10","10 km"],["21","Půlmaraton"],["streak","Série týdnů"]];
function rcStreak(runs){const ws=new Set(runs.map(r=>wk(r.date)));let d=new Date(todayStr()+"T12:00:00"),n=0;
  if(!ws.has(wk(todayStr())))d.setDate(d.getDate()-7);
  for(;;){const k=wk(d.toISOString().slice(0,10));if(!ws.has(k))break;n++;d.setDate(d.getDate()-7)}return n}
function rcBest(runs,km){const m=km==="21"?21097.5:+km*1000;let b=null;for(const r of runs)if(r.dist>=m*.98){const t=r.time/r.dist*m;if(!b||t<b.t)b={t,r}}return b}
function rcBoard(cid,k){const by={};for(const r of rcClubRuns(cid))(by[r.userId]=by[r.userId]||[]).push(r);const mo=todayStr().slice(0,7);
  const rows=Object.entries(by).map(([u,rs])=>{
    if(k==="week"){const v=rs.filter(r=>rcWeek(r.date)).reduce((a,r)=>a+r.dist,0);return v&&{u,v,s:rcKmT(v)+" km",d:rcPl(rs.filter(r=>rcWeek(r.date)).length,"běh","běhy","běhů")}}
    if(k==="month"){const x=rs.filter(r=>r.date.startsWith(mo)),v=x.reduce((a,r)=>a+r.dist,0);return v&&{u,v,s:rcKmT(v)+" km",d:rcPl(x.length,"běh","běhy","běhů")}}
    if(k==="long"){const r=rs.reduce((a,b)=>b.dist>a.dist?b:a);return{u,v:r.dist,s:rcKm(r.dist)+" km",d:rcDate(r.date)}}
    if(k==="streak"){const v=rcStreak(rs);return v&&{u,v,s:rcPl(v,"týden","týdny","týdnů"),d:"aspoň 1 běh každý týden"}}
    const b=rcBest(rs,k);return b&&{u,v:-b.t,s:rcDur(b.t),d:`${rcPace(b.r.time,b.r.dist)} /km · ${rcDate(b.r.date)}`}}).filter(Boolean).sort((a,b)=>b.v-a.v);
  return rows}
function rcLbTab(c){const k=S.rcLb||"week",rows=rcBoard(c.id,k);
  return`<div class="chips">${RC_LB.map(([x,l])=>`<button class="chip${x===k?" on":""}" data-act="rclb" data-v="${x}">${l}</button>`).join("")}</div>
   ${/^\d+$/.test(k)?`<p class="meta" style="margin-top:0">Odhad z průměrného tempa běhu dlouhého aspoň ${k==="21"?"21,1":k} km.</p>`:""}
   ${rows.length?`<div class="rclb">${rows.map((r,i)=>`<div class="rcrow${r.u===S.me?" me":""}"><span class="rcrk">${i<3?["🥇","🥈","🥉"][i]:i+1+"."}</span>${avatar(r.u)}<span class="rcnm"><b data-uid="${esc(r.u)}">${esc(who(r.u))}</b><small class="meta">${esc(r.d)}</small></span><b class="rcv">${esc(r.s)}</b></div>`).join("")}</div>`:`<div class="empty"><p class="lead">Zatím tu nic není.</p></div>`}`}
/* výzvy */
function rcChalProg(ch){const rs=rcClubRuns(ch.clubId).filter(r=>r.date>=ch.start&&r.date<=ch.end),by={};let km=0;
  for(const r of rs){km+=r.dist/1000;by[r.userId]=(by[r.userId]||0)+r.dist/1000}
  return{km,top:Object.entries(by).sort((a,b)=>b[1]-a[1])}}
function rcChalCard(ch){const p=rcChalProg(ch),f=Math.min(1,p.km/ch.goal),t=todayStr(),left=Math.ceil((new Date(ch.end+"T12:00:00")-new Date(t+"T12:00:00"))/864e5),mine=(p.top.find(x=>x[0]===S.me)||[0,0])[1];
  return`<div class="rcch"><div class="rcchh"><strong>${esc(ch.title)}</strong>${ch.createdBy===S.me||S.admin?`<button class="lnk" data-act="rcdelchal" data-id="${esc(ch.id)}">smazat</button>`:""}</div>
   <small class="meta">${rcDate(ch.start)} – ${rcDate(ch.end)}${t>ch.end?" · skončila":t<ch.start?" · ještě nezačala":` · ${rcPl(left+1,"den","dny","dní")} do konce`}</small>
   <div class="rcbar"><i style="width:${(f*100).toFixed(1)}%"></i></div>
   <div class="rcchn"><b>${String(Math.round(p.km*10)/10).replace(".",",")} / ${String(ch.goal).replace(".",",")} km</b><span class="meta">${f>=1?"Splněno 🎉":Math.round(f*100)+" %"}</span></div>
   ${p.top.length?`<div class="rcchtop">${p.top.slice(0,5).map(([u,v])=>`<span class="gp">${avatar(u)}${esc(who(u))} <small class="meta">${String(Math.round(v*10)/10).replace(".",",")} km</small></span>`).join("")}</div>`:""}
   ${mine?`<small class="meta">Tvůj příspěvek: ${String(Math.round(mine*10)/10).replace(".",",")} km</small>`:""}</div>`}
function rcChalTab(c){const t=todayStr(),all=RC().chal.filter(x=>x.clubId===c.id),act=all.filter(x=>x.end>=t),old=all.filter(x=>x.end<t);
  return`${act.length?act.map(rcChalCard).join(""):`<div class="empty"><h2>Žádná výzva</h2><p class="lead">Vyhlas společný cíl, třeba 100 km za měsíc. Počítají se běhy všech členů.</p></div>`}
   ${S.banned?"":`<button class="btn" style="width:100%;margin:4px 0 12px" data-act="rcnewchal">+ Vyhlásit výzvu</button>`}
   ${old.length?fold("rcold"+c.id,"Skončené výzvy",old.map(rcChalCard).join(""),false,String(old.length)):""}`}
/* moje */
function rcStats(){const rs=rcMine(),t=todayStr(),mo=t.slice(0,7),y=t.slice(0,4),sum=x=>x.reduce((a,r)=>a+r.dist,0);
  const w=rs.filter(r=>rcWeek(r.date)),m=rs.filter(r=>r.date.startsWith(mo)),yr=rs.filter(r=>r.date.startsWith(y));
  const pm=m.length?rcPace(m.reduce((a,r)=>a+r.time,0),sum(m)):"–",lg=rs.length?rs.reduce((a,b)=>b.dist>a.dist?b:a):null;
  const pr=[["5","5 km"],["10","10 km"],["21","Půlmaraton"]].map(([k,l])=>{const b=rcBest(rs,k);return`<span><small>${l}</small><b>${b?rcDur(b.t):"–"}</b></span>`}).join("");
  return`<div class="rcsum"><span><b>${rcKmT(sum(w))}</b><small>km týden</small></span><span><b>${rcKmT(sum(m))}</b><small>km měsíc</small></span><span><b>${rcKmT(sum(yr))}</b><small>km rok</small></span></div>
   <div class="rcsum"><span><b>${pm}</b><small>tempo /km (měsíc)</small></span><span><b>${lg?rcKm(lg.dist,1):"–"}</b><small>nejdelší km</small></span><span><b>${rcStreak(rs)}</b><small>týdnů v řadě</small></span></div>
   <h3 style="margin:6px 0 8px">Osobní rekordy</h3><div class="rcsum rcpr">${pr}</div>`}
function rcMyRunsHtml(){const rs=rcMine();if(!rs.length)return`<p class="meta" style="margin:0">Zatím žádný běh.</p>`;
  return`<div class="hist">${rs.slice(0,60).map(r=>`<button data-act="rcedit" data-id="${esc(r.id)}"><strong>${esc(r.name||"Běh")} <small class="meta">${rcDate(r.date)}${r.source==="strava"?" · Strava":""}</small></strong><span>${rcKm(r.dist)} km · ${rcDur(r.time)} · ${rcPace(r.time,r.dist)} /km</span></button>`).join("")}</div>`}
function rcStravaHtml(){const st=RC().st;
  if(!st)return`<p class="meta" style="margin:0 0 10px">Propoj svůj účet Strava a běhy se ti sem budou načítat samy (při otevření aplikace). Vidí je jen členové tvých klubů. Bez propojení můžeš běh přidat ručně nebo vložit odkaz ze Stravy.</p>
    <button class="btn rcstrava" data-act="rcconnect">Propojit se Stravou</button><small class="meta rcpow">Powered by Strava</small>`;
  return`<p style="margin:0 0 6px">✅ Propojeno se Stravou${st.athlete_name?`: <b>${esc(st.athlete_name)}</b>`:""}</p>
   <small class="meta">${st.last_sync?`Naposledy načteno ${esc(ago(st.last_sync))}${/^\d/.test(ago(st.last_sync))?" zpět":""}`:"Zatím nenačteno"}</small>
   <label class="rcchk"><input type="checkbox" id="rc_share"${st.share?" checked":""}> Nové běhy ze Stravy sdílet na zeď mých klubů</label>
   <div class="actions" style="border:0;padding-top:4px"><button class="btn" data-act="rcsync">Načíst nové běhy</button><button class="btn ghost" data-act="rcunlink">Odpojit</button></div><small class="meta rcpow">Powered by Strava</small>`}
function rcMeTab(){return`${rcStats()}${fold("rcmine","Moje běhy",rcMyRunsHtml(),false,String(rcMine().length))}${fold("rcstrava","Strava",rcStravaHtml(),!RC().st)}`}
/* pro Profil */
function rcStravaFold(){if(!S.me)return"";rcEnsure();return fold("rcstrava","🏃 Strava a běhy",rcStravaHtml(),false)}

/* ---------- karta běhu na zdi ---------- */
function rcWeekRank(uid,cid,date){if(!cid||!rcWeek(date))return null;const rows=rcBoard(cid,"week"),i=rows.findIndex(r=>r.u===uid);return i<0?null:{i:i+1,s:rows[i].s}}
function rcPostBody(p){const e=p.extra||{},r=RC().runs.find(x=>x.id===e.run),d=r||{name:e.name,dist:+e.d,time:+e.t,date:e.date,poly:e.poly,url:e.url,source:e.src};
  if(!(d.dist>0))return"";const rk=rcWeekRank(p.userId,p.gymId,d.date),u=okUrl(d.url)?d.url:"";
  return`<div class="rcpost"><div class="rcpt"><b>${esc(d.name||"Běh")}</b><small class="meta">${rcDate(d.date)}${d.source==="strava"?" · ze Stravy":""}</small></div>
   <div class="rcsum rcin"><span><b>${rcKm(d.dist)}</b><small>km</small></span><span><b>${rcDur(d.time)}</b><small>čas</small></span><span><b>${rcPace(d.time,d.dist)}</b><small>/km</small></span></div>
   ${d.poly?rcMap(d.poly):""}${rk?`<small class="meta rcrkx">${rk.i<4?["","🥇","🥈","🥉"][rk.i]:"🏅"} ${rk.i}. v klubu tento týden · ${esc(rk.s)}</small>`:""}
   ${u?`<a class="ttl2 rcopen" href="${esc(u)}" target="_blank" rel="noopener">${/strava/.test(u)?"Otevřít ve Stravě ↗":"Otevřít odkaz ↗"}</a>`:""}</div>`}

/* ---------- okna ---------- */
function rcSheet(sh){const x=`<button class="btn sm ghost" data-act="close" aria-label="Zavřít">✕</button>`;
  if(sh.type==="rcsel"){const mine=new Set(prefs().gyms),all=(S.clubs||[]).slice().sort((a,b)=>String(a.name).localeCompare(b.name,"cs"));
    return`<div class="top"><h2>Run club</h2>${x}</div><form id="rcSelForm"><p class="meta" style="margin-top:0">Vyber kluby, ve kterých běháš. Uvidíš jejich běhy, trasy, žebříčky a zeď.</p>
     ${all.length?`<div class="gsel">${all.map(c=>`<label class="gsi"><input type="checkbox" name="rcs" value="${esc(c.id)}"${mine.has(c.id)?" checked":""}><span class="lg">${logo(c)?`<img src="${esc(logo(c))}" alt="">`:"🏃"}</span><span><b>${esc(c.name)}</b><small class="meta">${esc(c.city||"")} · ${rcPl(rcMembers(c.id).length,"člen","členové","členů")}</small></span></label>`).join("")}</div>`:`<p class="note">Zatím tu žádný run club není. Založ první.</p>`}
     <div class="actions">${S.banned||S.locked?"<span></span>":`<button type="button" class="btn" data-act="rcnew">+ Nový run club</button>`}<button class="btn red" type="submit">Uložit výběr</button></div></form>`}
  if(sh.type==="rcnew")return`<div class="top"><h2>Nový run club</h2>${x}</div><form id="rcNewForm">
     <label class="f">Název<input id="rn_name" required maxlength="60" placeholder="např. Pardubice Run Club"></label>
     <label class="f">Město<input id="rn_city" maxlength="60"></label>
     <label class="f">Popis <small>nepovinné</small><textarea id="rn_note" rows="2" maxlength="300" placeholder="např. Běháme každé úterý v 18:00 od zámku"></textarea></label>
     <label class="f">Logo <small>nepovinné</small><input type="file" id="rn_logo" accept="image/*"></label>
     <div class="actions"><span></span><button class="btn red" type="submit">Založit a přidat se</button></div></form>`;
  if(sh.type==="rcrun"){const r=sh.id&&RC().runs.find(z=>z.id===sh.id),cl=rcMyClubs(),rts=RC().routes.filter(z=>cl.some(c=>c.id===z.clubId)),pre=r?r.routeId:S.rcRoutePre||"";
    return`<div class="top"><h2>${r?"Upravit běh":"Přidat běh"}</h2>${x}</div><form id="rcRunForm" data-id="${esc(r?r.id:"")}">
     <div class="rc2"><label class="f">Vzdálenost (km)<input id="rr_km" inputmode="decimal" required placeholder="např. 8,2" value="${r?rcKm(r.dist):""}"${r&&r.source==="strava"?" readonly":""}></label>
     <label class="f">Čas<input id="rr_time" inputmode="numeric" required placeholder="např. 42:30" value="${r?rcDur(r.time):""}"${r&&r.source==="strava"?" readonly":""}></label></div>
     <p class="meta" id="rr_pace" style="margin:-4px 0 10px">${r?`Tempo ${rcPace(r.time,r.dist)} /km`:"Čas napiš jako minuty:sekundy (42:30) nebo hodiny:minuty:sekundy (1:05:00)."}</p>
     <label class="f">Datum<input type="date" id="rr_date" required value="${esc(r?r.date:todayStr())}" max="${todayStr()}"></label>
     <label class="f">Název <small>nepovinné</small><input id="rr_name" maxlength="80" value="${esc(r?r.name:"")}" placeholder="např. Ranní kolečko kolem zámku"></label>
     ${r&&r.source==="strava"?"":`<label class="f">Odkaz ze Stravy <small>nepovinné · ve Stravě dej Sdílet → Kopírovat odkaz</small><input type="url" id="rr_url" inputmode="url" value="${esc(r?r.url:"")}" placeholder="https://strava.app.link/…"></label>`}
     ${rts.length?`<label class="f">Trasa klubu <small>nepovinné · čas se zapíše do žebříčku trasy</small><select id="rr_route"><option value="">Žádná</option>${rts.map(z=>`<option value="${esc(z.id)}"${z.id===pre?" selected":""}>${esc(z.name)} (${rcKm(z.dist)} km)</option>`).join("")}</select></label>`:""}
     ${!r&&cl.length?`<fieldset><legend>Sdílet na zeď klubu</legend>${cl.map(c=>`<label class="rcchk"><input type="checkbox" name="rr_club" value="${esc(c.id)}" checked> ${esc(c.name)}</label>`).join("")}</fieldset>`:""}
     <div class="actions">${r?`<button type="button" class="btn ghost" data-act="rcdelrun" data-id="${esc(r.id)}">Smazat</button>`:"<span></span>"}<button class="btn red" type="submit">${r?"Uložit":"Přidat běh"}</button></div></form>`}
  if(sh.type==="rcroute"){const rt=RC().routes.find(z=>z.id===sh.id);if(!rt)return`<div class="top"><h2>Trasa</h2>${x}</div><p class="meta">Trasa už neexistuje.</p>`;const t=rcRouteTimes(rt);
    return`<div class="top"><h2>${esc(rt.name)}</h2>${x}</div><p class="meta" style="margin-top:0">${rcKm(rt.dist)} km${rt.note?" · "+esc(rt.note):""}</p>
     ${rt.poly?rcMap(rt.poly,true):""}${okUrl(rt.url)?`<a class="btn" style="width:100%;margin:6px 0" href="${esc(rt.url)}" target="_blank" rel="noopener">🗺️ Otevřít mapu ↗</a>`:""}
     <h3 style="margin:10px 0 8px">Nejrychlejší časy</h3>
     ${t.length?`<div class="rclb">${t.map((r,i)=>`<div class="rcrow${r.userId===S.me?" me":""}"><span class="rcrk">${i<3?["🥇","🥈","🥉"][i]:i+1+"."}</span>${avatar(r.userId)}<span class="rcnm"><b>${esc(who(r.userId))}</b><small class="meta">${rcPace(r.time,r.dist)} /km · ${rcDate(r.date)}</small></span><b class="rcv">${rcDur(r.time)}</b></div>`).join("")}</div>`:`<p class="meta">Zatím nikdo. Buď první!</p>`}
     <div class="actions">${rt.createdBy===S.me||S.admin?`<button class="btn ghost" data-act="rcdelroute" data-id="${esc(rt.id)}">Smazat trasu</button>`:"<span></span>"}<button class="btn red" data-act="rcadd" data-id="${esc(rt.id)}">+ Zapsat čas</button></div>`}
  if(sh.type==="rcnewroute"){const mine=rcMine().filter(r=>r.poly).slice(0,30);
    return`<div class="top"><h2>Nová trasa</h2>${x}</div><form id="rcRouteForm">
     <label class="f">Název<input id="rt_name" required maxlength="60" placeholder="např. Kolečko kolem zámku"></label>
     ${mine.length?`<label class="f">Podle mého běhu <small>převezme mapu a délku</small><select id="rt_run"><option value="">Nechci, zadám délku</option>${mine.map(r=>`<option value="${esc(r.id)}">${esc(rcDate(r.date))} · ${esc(r.name||"Běh")} · ${rcKm(r.dist)} km</option>`).join("")}</select></label>`:""}
     <label class="f">Délka (km)<input id="rt_km" inputmode="decimal" placeholder="např. 5,4"></label>
     <label class="f">Odkaz na mapu <small>nepovinné · Mapy.cz, Strava…</small><input type="url" id="rt_url" inputmode="url"></label>
     <label class="f">Poznámka <small>nepovinné</small><input id="rt_note" maxlength="140" placeholder="např. start u kašny, převážně po rovině"></label>
     <div class="actions"><span></span><button class="btn red" type="submit">Přidat trasu</button></div></form>`}
  if(sh.type==="rcnewchal"){const t=new Date(),y=t.getFullYear(),m=t.getMonth(),f=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    const mn=t.toLocaleDateString("cs-CZ",{month:"long"});const mn6={leden:"lednu",únor:"únoru",březen:"březnu",duben:"dubnu",květen:"květnu",červen:"červnu",červenec:"červenci",srpen:"srpnu",září:"září",říjen:"říjnu",listopad:"listopadu",prosinec:"prosinci"}[mn]||mn;
    return`<div class="top"><h2>Výzva klubu</h2>${x}</div><form id="rcChalForm">
     <label class="f">Název<input id="ch_title" required maxlength="80" value="100 km v ${esc(mn6)}"></label>
     <label class="f">Cíl (km dohromady)<input id="ch_goal" inputmode="decimal" required value="100"></label>
     <div class="rc2"><label class="f">Od<input type="date" id="ch_from" required value="${f(new Date(y,m,1))}"></label><label class="f">Do<input type="date" id="ch_to" required value="${f(new Date(y,m+1,0))}"></label></div>
     <p class="meta">Počítají se kilometry všech členů klubu v tom období.</p>
     <div class="actions"><span></span><button class="btn red" type="submit">Vyhlásit</button></div></form>`}
  return"";
}

/* ---------- akce ---------- */
async function rcStrava(action,quiet){const sb=rcSb();if(!sb)return;
  try{const {data}=await sb.auth.getSession(),tok=data&&data.session&&data.session.access_token;if(!tok)throw new Error("Nejsi přihlášený");
    const r=await fetch(RC_FN,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+tok,apikey:(window.GYMAPP_CONFIG||{}).anonKey||""},body:JSON.stringify({action,app:location.origin+location.pathname})});
    const j=await r.json().catch(()=>({}));if(!r.ok||j.error)throw new Error(j.error||("HTTP "+r.status));
    if(action==="start"&&j.url){location.href=j.url;return}
    if(action==="sync"){if(!quiet||j.added)toast(j.added?`Načteno ze Stravy: ${rcPl(j.added,"nový běh","nové běhy","nových běhů")}`:"Žádné nové běhy");if(j.added)rcRefresh("posts")}
    if(action==="unlink")toast("Strava odpojena");
    await rcLoad(true)}
  catch(e){if(!quiet)toast(/Failed to fetch|NetworkError|Load failed/.test(String(e&&e.message))?"Propojení se Stravou ještě není v Supabase zapnuté":"Strava: "+(e.message||e))}}
async function rcAct(a,t){const id=t.dataset.id,sb=rcSb();
  if(a==="rcopen"){S.rcClub=id;S.view="club";S.rcTab=S.rcTab||"runs";closeSheet();scrollTo(0,0);rcLoad();return}
  if(a==="rctab"){S.rcTab=t.dataset.t;render();return}
  if(a==="rclb"){S.rcLb=t.dataset.v;render();return}
  if(a==="rcsel"){openSheet("rcsel",null);return}
  if(a==="rcnew"){if(S.locked)return;openSheet("rcnew",null);return}
  if(a==="rcwall"){S.cgym=id;S.ctab="feed";S.view="comm";scrollTo(0,0);render();return}
  if(a==="rcinvite"){S.cgym=id;S.inviteTo="";openSheet("post","invite");return}
  if(a==="rcadd"){if(RC().ok===false){toast("Nejdřív je potřeba spustit 30-run-club.sql v Supabase");return}S.rcRoutePre=id||"";openSheet("rcrun",null);return}
  if(a==="rcedit"){openSheet("rcrun",id);return}
  if(a==="rcroute"){openSheet("rcroute",id);return}
  if(a==="rcnewroute"){openSheet("rcnewroute",null);return}
  if(a==="rcnewchal"){openSheet("rcnewchal",null);return}
  if(a==="rcconnect"){toast("Přesměrovávám na Stravu…");rcStrava("start");return}
  if(a==="rcsync"){t.classList.add("busy");await rcStrava("sync");return}
  if(a==="rcunlink"){if(t.dataset.ok!=="1"){t.dataset.ok="1";t.textContent="Opravdu odpojit?";return}rcStrava("unlink");return}
  const conf=lab=>{if(t.dataset.ok==="1")return true;t.dataset.ok="1";t.textContent=lab;return false};
  try{
    if(a==="rcdelrun"){if(!conf("Opravdu smazat?"))return;const {error}=await sb.from("runs").delete().eq("id",id);if(error)throw error;
      for(const p of S.posts.filter(p=>p.kind==="run"&&p.userId===S.me&&p.extra&&p.extra.run===id)){await sb.from("posts").delete().eq("id",p.id);S.posts=S.posts.filter(x=>x.id!==p.id)}
      RC().runs=RC().runs.filter(r=>r.id!==id);closeSheet();toast("Běh smazán");rcRefresh("posts");return}
    if(a==="rcdelroute"){if(!conf("Opravdu smazat trasu?"))return;const {error}=await sb.from("run_routes").delete().eq("id",id);if(error)throw error;RC().routes=RC().routes.filter(r=>r.id!==id);closeSheet();toast("Trasa smazána");return}
    if(a==="rcdelchal"){if(!conf("Opravdu smazat?"))return;const {error}=await sb.from("run_challenges").delete().eq("id",id);if(error)throw error;RC().chal=RC().chal.filter(r=>r.id!==id);render();toast("Výzva smazána");return}
  }catch(e){toast("Nepovedlo se: "+(e.message||e))}
}
document.addEventListener("change",async e=>{if(e.target.id!=="rc_share")return;const on=e.target.checked;
  try{const {error}=await rcSb().rpc("strava_share",{on_:on});if(error)throw error;RC().st.share=on;toast(on?"Běhy ze Stravy se budou sdílet do klubu":"Běhy ze Stravy uvidíš jen ty")}catch(err){e.target.checked=!on;toast("Nepovedlo se uložit")}});
document.addEventListener("input",e=>{if(e.target.id!=="rr_km"&&e.target.id!=="rr_time")return;const el=document.getElementById("rr_pace");if(!el)return;
  const km=+String(document.getElementById("rr_km").value).replace(",","."),s=rcParseDur(document.getElementById("rr_time").value);
  el.textContent=km>0&&s?`Tempo ${rcPace(s,km*1000)} /km`:"Čas napiš jako minuty:sekundy (42:30) nebo hodiny:minuty:sekundy (1:05:00)."});

/* ---------- formuláře ---------- */
async function rcSubmit(f,btn){const sb=rcSb(),v=id=>{const el=document.getElementById(id);return el?el.value.trim():""},stop=m=>{btn.classList.remove("busy");toast(m)};
  try{if(!sb||!S.me)throw new Error("Zapisovat jde jen přihlášený a online");
    if(f.id==="rcSelForm"){const ids=[...f.querySelectorAll("input[name=rcs]:checked")].map(i=>i.value);
      await setPrefs(p=>{p.gyms=[...p.gyms.filter(x=>!isClub(x)),...ids]});closeSheet();toast(ids.length?"Run cluby uloženy":"Žádný run club");rcLoad(true);return}
    if(f.id==="rcNewForm"){const name=v("rn_name");if(!name)return stop("Napiš název");const id=uid(),now=new Date().toISOString();
      const row={id,kind:"run",name,city:v("rn_city"),note:v("rn_note"),unit:"kg",created_at:now,updated_at:now};
      const lf=document.getElementById("rn_logo").files[0];if(lf){btn.textContent="Nahrávám logo…";const p=await storePhoto(lf,true);row.logo_path=p.photoId;row.logo_url=p.photoUrl}
      const {error}=await sb.from("gyms").insert(row);if(error){if(rcMissing(error))return stop("Nejdřív je potřeba spustit 30-run-club.sql v Supabase");throw error}
      S.clubs=[...(S.clubs||[]),{id,kind:"run",name:row.name,city:row.city,note:row.note,logoId:row.logo_path,logoUrl:row.logo_url,createdBy:S.me}];
      await setPrefs(p=>{p.gyms.push(id)});S.rcClub=id;S.view="club";S.rcTab="runs";closeSheet();scrollTo(0,0);toast("Run club založen");rcRefresh("gyms");rcLoad(true);return}
    if(f.id==="rcRunForm"){const old=f.dataset.id&&RC().runs.find(r=>r.id===f.dataset.id);
      const km=+v("rr_km").replace(",","."),s=rcParseDur(v("rr_time")),date=v("rr_date");
      if(!(km>0&&km<400))return stop("Zadej vzdálenost v km, třeba 8,2");if(!s)return stop("Zadej čas, třeba 42:30");if(!date)return stop("Zadej datum");
      const url=v("rr_url");if(url&&!/^https:\/\//.test(url))return stop("Odkaz musí začínat https://");
      const row={date,name:v("rr_name"),route_id:v("rr_route")||null,updated_at:new Date().toISOString()};
      if(!old||old.source!=="strava"){row.dist_m=Math.round(km*1000);row.time_s=s;row.url=url||null;row.source=url?"link":"manual"}
      const id=old?old.id:uid();
      const {error}=old?await sb.from("runs").update(row).eq("id",id):await sb.from("runs").insert({...row,id});if(error){if(rcMissing(error))return stop("Nejdřív je potřeba spustit 30-run-club.sql v Supabase");throw error}
      const run={...(old||{source:row.source,poly:""}),id,userId:S.me,date,name:row.name,routeId:row.route_id||"",dist:row.dist_m||old.dist,time:row.time_s||old.time,url:row.url!==undefined?row.url||"":old.url};
      RC().runs=[run,...RC().runs.filter(r=>r.id!==id)].sort((a,b)=>b.date.localeCompare(a.date));
      const extra={run:id,d:run.dist,t:run.time,date,name:run.name,url:run.url||"",poly:run.poly||"",src:run.source};
      if(old){for(const p of S.posts.filter(p=>p.kind==="run"&&p.userId===S.me&&p.extra&&p.extra.run===id)){p.extra=extra;await sb.from("posts").update({extra,updated_at:row.updated_at}).eq("id",p.id)}}
      else for(const c of [...f.querySelectorAll("input[name=rr_club]:checked")].map(i=>i.value)){const pid=uid(),now=new Date().toISOString();
        const {error:pe}=await sb.from("posts").insert({id:pid,kind:"run",text:"",gym_id:c,extra,created_at:now,updated_at:now});
        if(!pe)S.posts.unshift({id:pid,userId:S.me,kind:"run",text:"",gymId:c,extra,createdAt:now,updatedAt:now})}
      closeSheet();toast(old?"Uloženo":"Běh přidán 🏃");rcRefresh("posts");return}
    if(f.id==="rcRouteForm"){const c=rcClub();if(!c)return stop("Nejdřív otevři klub");const run=v("rt_run")&&RC().runs.find(r=>r.id===v("rt_run"));
      const km=+v("rt_km").replace(",","."),dist=run?run.dist:Math.round(km*1000);if(!(dist>0))return stop("Zadej délku trasy nebo vyber běh");
      const url=v("rt_url");if(url&&!/^https:\/\//.test(url))return stop("Odkaz musí začínat https://");
      const row={id:uid(),club_id:c.id,name:v("rt_name"),note:v("rt_note"),dist_m:dist,poly:run?run.poly:null,url:url||null};
      const {error}=await sb.from("run_routes").insert(row);if(error)throw error;
      RC().routes.push({id:row.id,clubId:c.id,name:row.name,note:row.note,dist,poly:row.poly||"",url:row.url||"",createdBy:S.me});closeSheet();toast("Trasa přidána");return}
    if(f.id==="rcChalForm"){const c=rcClub();if(!c)return stop("Nejdřív otevři klub");const goal=+v("ch_goal").replace(",","."),a=v("ch_from"),b=v("ch_to");
      if(!(goal>0))return stop("Zadej cíl v km");if(!a||!b||b<a)return stop("Zkontroluj datum od–do");
      const row={id:uid(),club_id:c.id,title:v("ch_title"),goal_km:goal,start_d:a,end_d:b};const {error}=await sb.from("run_challenges").insert(row);if(error)throw error;
      RC().chal.unshift({id:row.id,clubId:c.id,title:row.title,goal,start:a,end:b,createdBy:S.me});closeSheet();toast("Výzva vyhlášena 🔥");return}
  }catch(e){btn.classList.remove("busy");toast("Nepovedlo se: "+(e.message||e))}
}

/* návrat ze Stravy (#strava-ok / #strava-err) */
(()=>{const h=location.hash;if(!/^#strava-/.test(h))return;history.replaceState(null,"",location.pathname+location.search);
  const ok=h==="#strava-ok";setTimeout(()=>{S.view="me";S.open=S.open||{};S.open.rcstrava=true;render();toast(ok?"Strava propojena ✅ Načítám běhy…":"Propojení se Stravou se nepovedlo. Zkus to znovu.");if(ok)rcLoad(true)},900)})();

/* ---------- vzhled ---------- */
document.head.insertAdjacentHTML("beforeend",`<style>
.rcc .rcstrip{background:linear-gradient(135deg,#0f2a1f,#14532d 55%,#16a34a);height:96px}
.rcc .rcstrip .lg.nm{font-size:30px}
.rcback{display:inline-block;margin:2px 0 8px;text-decoration:none}
.rch{align-items:center}.rch>span:nth-child(2){flex:1}.rch small{display:block}.rclg{font-size:24px;background:linear-gradient(135deg,#14532d,#16a34a)!important}
.rcsum{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 12px}
.rcsum span{background:var(--panel);border-radius:12px;padding:10px 8px;text-align:center}
.rcsum b{display:block;font:700 22px/1.1 "Barlow Condensed",system-ui,sans-serif}
.rcsum small{display:block;font-size:12px;color:var(--mute);margin-top:2px}
.rcsum.rcin{margin:8px 0}.rcsum.rcpr small{margin:0 0 2px}
.rcmap{display:block;width:100%;height:auto;border-radius:12px;background:light-dark(#eef3ef,#17201a);margin:6px 0}
.rcmap .rcl{fill:none;stroke:#fc4c02;stroke-width:3.2;stroke-linejoin:round;stroke-linecap:round}
.rcmap .rcl2{fill:none;stroke:light-dark(#fff,#0c0c0c);stroke-width:7;stroke-linejoin:round;stroke-linecap:round;opacity:.9}
.rcmap .rcs{fill:#16a34a;stroke:#fff;stroke-width:2}.rcmap .rce{fill:#d7261e;stroke:#fff;stroke-width:2}
.rcpost{border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin:6px 0}
.rcpt b{display:block;font-size:17px}.rcrkx{display:block;margin:2px 0}.rcopen{color:#fc4c02;font-weight:600;font-size:14px;margin-top:6px}
.rcrt{display:grid;grid-template-columns:120px minmax(0,1fr);gap:12px;align-items:center;width:100%;text-align:left;border:1px solid var(--line);border-radius:14px;padding:8px;margin-bottom:8px;background:var(--bg);color:inherit;font:inherit}
.rcrt .rcmap{margin:0}.rcrtx strong{display:block;font-size:17px}.rcrtx small{display:block}
.rcnomap{display:grid;place-items:center;height:80px;border-radius:12px;background:var(--panel);font-size:30px}
.rclb{display:grid;gap:6px}
.rcrow{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:12px;padding:8px 12px}
.rcrow.me{border-color:var(--red)}.rcrk{width:28px;text-align:center;font-weight:700}.rcnm{flex:1}.rcnm b,.rcnm small{display:block}
.rcv{font:700 19px/1 "Barlow Condensed",system-ui,sans-serif;white-space:nowrap}
.rcch{border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px}
.rcchh{display:flex;justify-content:space-between;gap:10px;align-items:baseline}.rcchh strong{font-size:18px}
.rcbar{height:12px;border-radius:8px;background:var(--panel);overflow:hidden;margin:10px 0 6px}.rcbar i{display:block;height:100%;background:linear-gradient(90deg,#16a34a,#fc4c02);border-radius:8px}
.rcchn{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px}
.rcchtop{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.rc2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.rcchk{display:flex;align-items:center;gap:8px;margin:10px 0;font-weight:500}
.rcstrava{background:#fc4c02;border-color:#fc4c02;color:#fff;width:100%}
.rcpow{display:block;text-align:center;margin-top:6px;font-size:11px;letter-spacing:.04em}
</style>`);
try{if(window.S&&S.me)render()}catch(e){}
