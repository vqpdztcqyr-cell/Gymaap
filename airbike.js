/* PEDÁLOVÉ PEKLO – AIRBIKE LEAGUE
   Jen v posilovně SKP Judo (tlačítko 🔥 Airbike). Čtou všichni, zapisuje admin.
   Body se nikde neukládají: vždy se počítají z uložených výsledků (abCompute),
   takže oprava starého výsledku automaticky přepočítá body, rekordy i žebříček. */

const AB_DISC=["500","1000"];
const abIsJudo=g=>!!g&&/judo/i.test(g.name||"");
const abT=s=>{if(s==null||s==="")return"–";return(Math.round(Number(s)*10)/10).toFixed(1).replace(".",",")+" s"};
const abSec=v=>{if(v==null||v==="")return"–";const n=Math.round(Number(v)*10)/10;return(n>0?"":"")+String(n).replace(".",",")+" s"};
function abParseTime(str){str=String(str||"").trim().replace(",",".");if(!str)return null;
  const m=str.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);if(m){const v=+m[1]*60+ +m[2];return +m[2]<60&&v>0?v:null}
  const v=Number(str);return v>0?v:null}
const abPl=(n,a,b,c)=>`${n} ${n===1?a:n>1&&n<5?b:c}`;
const abTprev=v=>{const n=Number(v);if(!(n>0))return"Napiš jen číslo, třeba 62,4.";const m=Math.floor(n/60),r=Math.round((n-m*60)*10)/10;return`= ${m?m+" min ":""}${String(r).replace(".",",")} s`};
document.addEventListener("input",e=>{if(e.target.id==="ab_time"){const el=document.getElementById("ab_tprev"),v=abParseTime(e.target.value);if(el)el.textContent=v?abTprev(v):`Napiš jen číslo, třeba ${e.target.placeholder||"62,4"}.`}});
const abNum=v=>{v=String(v==null?"":v).trim().replace(",",".");if(v==="")return null;const n=Number(v);return isFinite(n)&&n>=0?n:null};
const abF=(v,d)=>v==null||v===""?"–":String(Math.round(Number(v)*(d?10:1))/(d?10:1)).replace(".",",");

async function abLoad(force){
  const A=S.ab=S.ab||{tab:"lb"};if(A.loading||(A.data&&!force))return;
  A.loading=true;try{A.data=await window.gymBackend.ab.load();A.err=null}catch(e){A.err=String(e&&e.message||e)}A.loading=false;render()}

/* ---------- výpočet ligy ---------- */
function abCompute(D){
  const P=(D.settings&&D.settings.points&&D.settings.points.length?D.settings.points:[10,8,6,5,4,3,2,1]).map(Number),bonus=Number(D.settings&&D.settings.pr_bonus!=null?D.settings.pr_bonus:5);
  const ptsFor=rank=>rank<=P.length?P[rank-1]:P[P.length-1];
  const riders={};for(const r of D.riders)riders[r.id]=r;
  const rounds=[...D.rounds].sort((a,b)=>String(a.date).localeCompare(b.date)||String(a.created_at).localeCompare(b.created_at));
  const best={},lastT={},league={},prs=[],out={},abs={"500":[],"1000":[]};let standPrev=null,standNow=[];
  const L=id=>league[id]=league[id]||{id,pts:0,wins:0,prs:0,rounds:0,hist:[]};
  const standings=()=>{const a=Object.values(league).filter(x=>riders[x.id]).sort((x,y)=>y.pts-x.pts||y.wins-x.wins||String(riders[x.id].name).localeCompare(riders[y.id].name,"cs"));
    let rk=0;return a.map((x,i)=>{if(i===0||x.pts!==a[i-1].pts)rk=i+1;return{id:x.id,rank:rk,pts:x.pts}})};
  for(const r of rounds){
    const o={round:r,disc:{},total:{},winners:[],prs:[]};
    for(const d of AB_DISC){
      const rs=D.results.filter(x=>x.round_id===r.id&&x.disc===d&&riders[x.rider_id]).sort((a,b)=>Number(a.time_s)-Number(b.time_s));
      let rk=0;o.disc[d]=rs.map((x,i)=>{if(i===0||Number(x.time_s)!==Number(rs[i-1].time_s))rk=i+1;
        const k=x.rider_id+"|"+d,prev=best[k],t=Number(x.time_s),isPr=!!prev&&t<prev.t,p=ptsFor(rk),b=isPr?bonus:0;
        o.total[x.rider_id]=(o.total[x.rider_id]||0)+p+b;
        const lt=lastT[k];return{res:x,rank:rk,pts:p,bonus:b,pr:isPr,prev:prev?prev.t:null,impr:isPr?Math.round((prev.t-t)*100)/100:null,last:lt!=null?lt:null,dl:lt!=null?Math.round((t-lt)*10)/10:null}});
    }
    const tot=Object.entries(o.total),mx=Math.max(0,...tot.map(x=>x[1]));
    o.winners=tot.length?tot.filter(x=>x[1]===mx).map(x=>x[0]):[];
    o.order=tot.sort((a,b)=>b[1]-a[1]);
    if(r.closed){
      standPrev=Object.keys(league).length?standings():null;
      for(const d of AB_DISC)for(const row of o.disc[d]){const x=row.res,k=x.rider_id+"|"+d,t=Number(x.time_s);
        if(row.pr){const ev={rider:x.rider_id,disc:d,old:row.prev,neu:t,impr:row.impr,date:r.date,round:r.id,bonus:row.bonus};prs.push(ev);o.prs.push(ev);L(x.rider_id).prs++}
        if(!best[k]||t<best[k].t)best[k]={t,date:r.date,round:r.id};lastT[k]=t;
        const a=abs[d],cur=a.length?a[a.length-1].t:Infinity;if(t<cur)a.push({t,rider:x.rider_id,date:r.date,round:r.id})}
      for(const [id,v] of Object.entries(o.total)){const l=L(id);l.pts+=v;l.rounds++;l.hist.push({round:r.id,date:r.date,pts:v})}
      for(const id of o.winners)L(id).wins++;
      standNow=standings();
    }
    out[r.id]=o;
  }
  const prevRank={};if(standPrev)for(const s of standPrev)prevRank[s.id]=s.rank;
  const table=standNow.map(s=>({...s,change:prevRank[s.id]!=null?prevRank[s.id]-s.rank:null,l:league[s.id]}));
  /* aktivní závodníci bez výsledku na konci tabulky s 0 body */
  for(const r of D.riders)if(r.active&&!league[r.id])table.push({id:r.id,rank:table.length+1,pts:0,change:null,l:{id:r.id,pts:0,wins:0,prs:0,rounds:0,hist:[]}});
  return{riders,rounds,out,best,table,prs,abs,P,bonus,closed:rounds.filter(r=>r.closed)}
}

/* ---------- vzhled ---------- */
/* rekordy a historii vidí každý jen svoje (podle propojeného účtu), admin všechno */
const abMine=()=>S.ab&&S.ab.data&&S.me?S.ab.data.riders.find(r=>r.user_id===S.me):null;
const abCanSee=id=>S.admin||(abMine()&&abMine().id===id);
function abName(id){const r=S.ab&&S.ab.data&&S.ab.data.riders.find(x=>x.id===id);return r?r.name:"?"}
function abAv(id){const r=S.ab.data.riders.find(x=>x.id===id);if(r&&r.user_id&&S.profiles[r.user_id])return avatar(r.user_id);return`<span class="av">${esc(((r&&r.name)||"?")[0].toUpperCase())}</span>`}
function abView(){
  const A=S.ab=S.ab||{tab:"lb"};if(!A.data&&!A.loading&&!A.err)setTimeout(()=>abLoad(),0);
  const head=`<div class="abhead"><button class="lnk" data-act="abback">← ${esc((gym()||{}).name||"Zpět")}</button>${S.admin?`<button class="lnk" data-act="abadmin">⚙︎ Správa ligy</button>`:""}</div>
   <div class="abtitle"><b>PEDÁLOVÉ PEKLO</b><span>AIRBIKE LEAGUE</span><em>„ŽÁDNÉ VÝMLUVY. JEN WATTY.“</em></div>
   <div class="abtabs">${[["lb","Žebříček"],["rounds","Kola"],["riders","Závodníci"],["rec",S.admin?"Rekordy":"Moje rek."],["hist","Historie"]].map(([k,v])=>`<button class="${A.tab===k?"on":""}" data-act="abtab" data-t="${k}">${v}</button>`).join("")}</div>`;
  let body="";
  if(A.err)body=`<div class="abbox">Liga ještě není zapnutá v databázi. Je potřeba jednou spustit soubor <b>20-airbike-liga.sql</b> v Supabase.<br><small>${esc(A.err)}</small></div>`;
  else if(!A.data)body=`<div class="abbox">Načítám…</div>`;
  else{const C=abCompute(A.data);
    if(A.round&&C.out[A.round])body=abRoundView(C,A.round);
    else if(A.rider&&C.riders[A.rider]&&abCanSee(A.rider))body=abRiderView(C,A.rider);
    else body=A.tab==="rounds"?abRoundsView(C):A.tab==="riders"?abRidersView(C):A.tab==="rec"?(S.admin?abRecView(C):abMyRec(C)):A.tab==="hist"?abHistView(C):abLbView(C)}
  return`<div class="ab">${head}${body}</div>`;
}
const abChg=c=>c==null?`<span class="abchg">•</span>`:c>0?`<span class="abchg up">▲${c}</span>`:c<0?`<span class="abchg dn">▼${-c}</span>`:`<span class="abchg">=</span>`;
function abLbView(C){
  const last=C.closed[C.closed.length-1],lo=last&&C.out[last.id];
  return`${C.table.length?`<div class="ablb">${C.table.map((s,i)=>{const r=C.riders[s.id],king=s.rank===1&&s.pts>0;
    return`<button class="abrow${king?" abking":""}" data-act="abrider" data-id="${esc(s.id)}"><span class="abrk">${s.rank}</span>${abChg(s.change)}${abAv(s.id)}<span class="abnm"><b>${esc(r.name)}</b>${king?`<small>👑 ${r.female?"KRÁLOVNA":"KRÁL"} PEKLA</small>`:`<small>${abCanSee(s.id)?(()=>{const ts=abTimes(C,s.id),l5=ts.find(t=>t.d==="500"),l1=ts.find(t=>t.d==="1000");return ts.length?`⏱ poslední: ${l5?abT(l5.res.time_s):"–"} / ${l1?abT(l1.res.time_s):"–"} · ${esc(dcz(ts[0].date))}`:"zatím nejel"})():`${abPl(s.l.prs,"rekord","rekordy","rekordů")} · ${abPl(s.l.wins,"výhra","výhry","výher")}`}</small>`}</span><span class="abpts">${s.pts}<small>bodů</small></span></button>`}).join("")}</div>`:`<div class="abbox">Zatím žádné vyhodnocené kolo.</div>`}
   ${lo&&lo.winners.length?`<button class="abcard" data-act="abround" data-id="${esc(last.id)}"><small>Poslední kolo · ${esc(dczy(last.date))}</small><b>🏆 Vítěz dne: ${esc(lo.winners.map(abName).join(", "))}</b><span>${lo.total[lo.winners[0]]} bodů · klepni pro výsledky</span></button>`:""}
   ${C.table.length&&S.admin?`<div class="abact"><button class="abbtn" data-act="abimg" data-k="league">📣 Poslat žebříček do komunity</button></div>`:""}
   <p class="abnote">Body: ${C.P.map((p,i)=>`${i+1}.${i===C.P.length-1?" a další":""} ${p}`).join(" · ")}. Osobní rekord +${C.bonus}. Do ligy se počítají jen vyhodnocená kola.</p>`;
}
function abRoundsView(C){
  const rs=[...C.rounds].reverse();
  return`${S.admin?`<button class="abbtn red wide" data-act="abnewround">+ Nové kolo</button>`:""}
   ${rs.length?rs.map(r=>{const o=C.out[r.id],n=new Set(AB_DISC.flatMap(d=>o.disc[d].map(x=>x.res.rider_id))).size;
     return`<button class="abrow" data-act="abround" data-id="${esc(r.id)}"><span class="abnm"><b>${esc(dczy(r.date))} ${esc(r.date.slice(0,4))}</b><small>${r.closed?"✅ Vyhodnocené":"⏳ Otevřené"} · ${n} závodníků${o.winners.length&&r.closed?` · 🏆 ${esc(o.winners.map(abName).join(", "))}`:""}</small></span><span class="abgo">›</span></button>`}).join(""):`<div class="abbox">Zatím žádné kolo.</div>`}`;
}
function abResTable(C,o,d){
  const rows=o.disc[d];if(!rows.length)return`<p class="abnote">Bez výsledků.</p>`;
  return`<div class="abtbl"><div class="abth"><span>#</span><span>Závodník</span><span>Čas</span><span>Body</span></div>${rows.map(x=>`<button class="abtr${x.rank===1?" gold":""}" ${S.admin?`data-act="abedit" data-id="${esc(x.res.id)}"`:"disabled"}><span class="abrk">${x.rank}</span><span class="abnm"><b>${esc(abName(x.res.rider_id))}${x.pr?` <i class="abpr">PR −${abF(x.impr,1)} s</i>`:""}</b><small>${x.dl==null?"první zápis":x.dl<0?`<span class="abup">▼ ${abF(-x.dl,1)} s</span> oproti minule (${abT(x.last)})`:x.dl>0?`<span class="abdn">▲ ${abF(x.dl,1)} s</span> oproti minule (${abT(x.last)})`:`stejně jako minule`}</small></span><span class="abtime">${abT(x.res.time_s)}</span><span class="abpts">${x.pts}${x.bonus?`<small>+${x.bonus}</small>`:""}</span></button>`).join("")}</div>`;
}
function abRoundView(C,id){
  const o=C.out[id],r=o.round;
  return`<button class="lnk" data-act="abclose">← Zpět</button>
   <h2 class="abh">Kolo ${esc(dczy(r.date))} ${esc(r.date.slice(0,4))} <small>${r.closed?"✅ vyhodnocené":"⏳ otevřené, body jsou zatím předběžné"}</small></h2>
   ${r.note?`<p class="abnote">${esc(r.note)}</p>`:""}
   ${S.admin?`<div class="abact"><button class="abbtn red" data-act="abaddres" data-id="${esc(id)}">+ Zapsat výsledek</button>${r.closed?`<button class="abbtn" data-act="abreopen" data-id="${esc(id)}">Znovu otevřít</button>`:`<button class="abbtn red" data-act="abcloseround" data-id="${esc(id)}">🏁 Vyhodnotit kolo</button>`}</div>`:""}
   ${o.winners.length?`<div class="abcard win"><small>${r.closed?"Vítěz dne":"Zatím vede"}</small><b>🏆 ${esc(o.winners.map(abName).join(", "))}</b><span>${o.total[o.winners[0]]} bodů včetně bonusů</span></div>`:""}
   <h3 class="abh3">AirBike 500 m</h3>${abResTable(C,o,"500")}
   <h3 class="abh3">AirBike 1000 m</h3>${abResTable(C,o,"1000")}
   ${o.order.length?`<h3 class="abh3">Celkové pořadí kola</h3><div class="abtbl">${o.order.map(([rid,p],i)=>`<div class="abtr"><span class="abrk">${i&&p===o.order[i-1][1]?"":i+1}</span><span class="abnm"><b>${esc(abName(rid))}</b></span><span></span><span class="abpts">${p}</span></div>`).join("")}</div>`:""}
   ${o.prs.length?`<h3 class="abh3">Osobní rekordy</h3>${o.prs.map(p=>`<p class="abprl">🔥 <b>${esc(abName(p.rider))}</b> ${p.disc} m: ${abT(p.old)} → <b>${abT(p.neu)}</b> (−${abF(p.impr,1)} s, +${p.bonus} b.)</p>`).join("")}`:""}
   ${o.order.length&&S.admin&&o.round.closed?`<h3 class="abh3">Poslat do komunity SKP Judo</h3><p class="abnote" style="margin-top:-4px">Po vyhodnocení se do komunity pošle jeden souhrnný obrázek kola. Po opravě výsledku ho tady můžeš poslat znovu.</p><button class="abbtn wide" data-act="abimg" data-k="round" data-id="${esc(id)}">📣 Poslat souhrn kola</button>`:""}
   ${S.admin?`<div class="abact" style="margin-top:22px"><button class="abbtn ghost" data-act="abeditround" data-id="${esc(id)}">Upravit datum / poznámku</button></div>`:""}`;
}
function abRidersView(C){
  return C.table.map(s=>{const r=C.riders[s.id],b5=C.best[s.id+"|500"],b1=C.best[s.id+"|1000"];
    return`<button class="abrow" data-act="abrider" data-id="${esc(s.id)}">${abAv(s.id)}<span class="abnm"><b>${esc(r.name)}</b><small>${abCanSee(s.id)?(()=>{const ts=abTimes(C,s.id),l5=ts.find(t=>t.d==="500"),l1=ts.find(t=>t.d==="1000");return ts.length?`poslední: 500 m ${l5?abT(l5.res.time_s):"–"} · 1000 m ${l1?abT(l1.res.time_s):"–"} · ${esc(dcz(ts[0].date))}`:"zatím nejel"})():`${s.rank}. místo v lize`}</small></span><span class="abpts">${s.pts}<small>bodů</small></span></button>`}).join("")||`<div class="abbox">Žádní závodníci.</div>`;
}
function abChart(C,rid,d){
  const pts=[];for(const r of C.rounds){const x=(C.out[r.id].disc[d]||[]).find(y=>y.res.rider_id===rid);if(x)pts.push({t:Number(x.res.time_s),date:r.date})}
  if(pts.length<2)return`<p class="abnote">${d} m: ${pts.length?"zatím jeden výsledek":"zatím bez výsledků"}.</p>`;
  const W=320,H=120,pad=26,mn=Math.min(...pts.map(p=>p.t)),mx=Math.max(...pts.map(p=>p.t)),rg=Math.max(1,mx-mn);
  const X=i=>pad+i*(W-pad*2)/(pts.length-1),Y=t=>12+(t-mn)/rg*(H-34);
  return`<svg class="abchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vývoj času ${d} m"><text x="4" y="10" class="abcl">${d} m (výš = rychleji)</text>
   <polyline points="${pts.map((p,i)=>X(i).toFixed(1)+","+Y(p.t).toFixed(1)).join(" ")}" class="abln"/>
   ${pts.map((p,i)=>`<circle cx="${X(i).toFixed(1)}" cy="${Y(p.t).toFixed(1)}" r="3.5" class="abdt"/><text x="${X(i).toFixed(1)}" y="${(Y(p.t)-7).toFixed(1)}" text-anchor="middle" class="abcv">${abT(p.t)}</text><text x="${X(i).toFixed(1)}" y="${H-3}" text-anchor="middle" class="abcl">${esc(dcz(p.date))}</text>`).join("")}</svg>`;
}
/* jednoduchá evidence: všechny časy podle data (admin všech, ostatní jen svoje) */
function abHistView(C){const f=S.ab.hf2||"vše",m=abMine();
  if(!S.admin&&!m)return`<div class="abbox">${S.me?"Tvůj účet zatím není propojený se závodníkem ligy. Napiš adminovi.":"Přihlas se a uvidíš svoje časy."}</div>`;
  const rows=[];for(const rd of C.rounds)for(const d of AB_DISC)for(const x of C.out[rd.id].disc[d])if(S.admin||x.res.rider_id===m.id)if(f==="vše"||f===d)rows.push({date:rd.date,d,x,rd});
  rows.sort((a,b)=>String(b.date).localeCompare(a.date)||Number(a.d)-Number(b.d)||Number(a.x.res.time_s)-Number(b.x.res.time_s));
  return`<div class="abchips">${["vše",...AB_DISC].map(k=>`<button class="${f===k?"on":""}" data-act="abhf2" data-t="${k}">${k==="vše"?"Vše":k+" m"}</button>`).join("")}</div>
   ${rows.length?`<table class="abhist"><thead><tr><th>Datum</th><th>Závodník</th><th>Trať</th><th>Čas</th></tr></thead><tbody>${rows.map((r,i)=>`<tr${i&&rows[i-1].date!==r.date?' class="nd"':""}><td>${esc(dcz(r.date))}${r.date.slice(0,4)!==String(new Date().getFullYear())?" "+r.date.slice(0,4):""}</td><td>${esc(abName(r.x.res.rider_id))}${r.x.pr?" 🔥":""}</td><td>${r.d} m</td><td><b>${abT(r.x.res.time_s)}</b></td></tr>`).join("")}</tbody></table><p class="abnote">${rows.length} ${rows.length===1?"záznam":rows.length<5?"záznamy":"záznamů"} · 🔥 osobní rekord</p>`:`<div class="abbox">Zatím žádné časy.</div>`}`}
let A_noBack=false;
function abMyRec(C){const m=abMine();
  if(!S.me)return`<div class="abbox">Přihlas se a uvidíš svoje rekordy.</div>`;
  if(!m)return`<div class="abbox">Tvůj účet zatím není propojený se závodníkem ligy. Napiš adminovi, ať tě propojí.</div>`;
  A_noBack=true;try{return abRiderView(C,m.id)}finally{A_noBack=false}}
/* všechny časy závodníka, od nejnovějšího (i z otevřených kol) */
function abTimes(C,id){const out=[];for(const rd of C.rounds)for(const d of AB_DISC){const x=C.out[rd.id].disc[d].find(y=>y.res.rider_id===id);if(x)out.push({...x,d,date:rd.date,round:rd.id,closed:rd.closed})}
  return out.sort((a,b)=>String(b.date).localeCompare(a.date)||String(b.res.created_at).localeCompare(a.res.created_at))}
function abLastHtml(C,id){const ts=abTimes(C,id);
  return`<div class="ablast">${AB_DISC.map(d=>{const l=ts.find(t=>t.d===d),b=C.best[id+"|"+d],gap=l&&b?Math.round((Number(l.res.time_s)-b.t)*10)/10:null;
    return`<div><small>Poslední ${d} m</small><b>${l?abT(l.res.time_s):"–"}</b><span>${l?esc(dczy(l.date))+(l.dl!=null?` · ${l.dl<0?`<em class="abup">▼ ${abF(-l.dl,1)} s</em>`:l.dl>0?`<em class="abdn">▲ ${abF(l.dl,1)} s</em>`:"stejně"}`:""):"zatím nejel"}</span>${l&&b?`<span>${gap>0?`do rekordu (${abT(b.t)}) chybí ${abF(gap,1)} s`:"🔥 to je jeho rekord"}</span>`:""}</div>`}).join("")}</div>`}
function abRiderView(C,id){
  const r=C.riders[id],s=C.table.find(x=>x.id===id)||{pts:0,rank:"–",l:{wins:0,prs:0,rounds:0,hist:[]}},b5=C.best[id+"|500"],b1=C.best[id+"|1000"];
  const hist=[...C.rounds].reverse().map(rd=>{const o=C.out[rd.id],g=d=>o.disc[d].find(x=>x.res.rider_id===id);const a=g("500"),b=g("1000");if(!a&&!b)return"";
    return`<button class="abtr" data-act="abround" data-id="${esc(rd.id)}"><span class="abrk">${o.winners.includes(id)&&rd.closed?"🏆":""}</span><span class="abnm"><b>${esc(dczy(rd.date))}${rd.closed?"":" ⏳"}</b><small>500 m ${a?abT(a.res.time_s)+(a.pr?" PR":""):"–"} · 1000 m ${b?abT(b.res.time_s)+(b.pr?" PR":""):"–"}</small></span><span></span><span class="abpts">${o.total[id]||0}</span></button>`}).join("");
  const mine=C.prs.filter(p=>p.rider===id).reverse();
  return`${A_noBack?"":`<button class="lnk" data-act="abclose">← Zpět</button>`}
   <div class="abprof">${abAv(id)}<div><h2 class="abh" style="margin:0">${esc(r.name)}</h2><small>${s.rank}. místo v lize${r.user_id&&S.profiles[r.user_id]?` · účet ${esc(who(r.user_id))}`:""}</small></div></div>
   ${abLastHtml(C,id)}
   <div class="abstats">${[["Body",s.pts],["Nejlepší 500 m",b5?abT(b5.t):"–"],["Nejlepší 1000 m",b1?abT(b1.t):"–"],["Výhry",s.l.wins],["Účasti",s.l.rounds],["Osobní rekordy",s.l.prs]].map(([k,v])=>`<div><b>${esc(String(v))}</b><small>${k}</small></div>`).join("")}</div>
   <h3 class="abh3">Vývoj výkonu</h3>${abChart(C,id,"500")}${abChart(C,id,"1000")}
   ${mine.length?`<h3 class="abh3">Osobní rekordy</h3>${mine.map(p=>`<p class="abprl">${esc(dcz(p.date))} · ${p.disc} m: ${abT(p.old)} → <b>${abT(p.neu)}</b> (−${abF(p.impr,1)} s, +${p.bonus} b.)</p>`).join("")}`:""}
   <h3 class="abh3">Historie všech časů</h3>${(()=>{const ts=abTimes(C,id);if(!ts.length)return`<p class="abnote">Zatím žádný čas.</p>`;
     return`<div class="abchips">${["vše",...AB_DISC].map(k=>`<button class="${(S.ab.hf||"vše")===k?"on":""}" data-act="abhf" data-t="${k}">${k==="vše"?"Vše":k+" m"}</button>`).join("")}</div><div class="abtbl">${ts.filter(t=>(S.ab.hf||"vše")==="vše"||t.d===S.ab.hf).map(t=>`<button class="abtr" data-act="abround" data-id="${esc(t.round)}"><span class="abrk">${t.rank}.</span><span class="abnm"><b>${esc(dczy(t.date))} ${esc(t.date.slice(0,4))}${t.closed?"":" ⏳"}</b><small>${t.d} m${t.pr?" · 🔥 rekord":""}${t.dl!=null?` · ${t.dl<0?`<span class="abup">▼ ${abF(-t.dl,1)} s</span>`:t.dl>0?`<span class="abdn">▲ ${abF(t.dl,1)} s</span>`:"stejně"}`:""}</small></span><span class="abtime">${abT(t.res.time_s)}</span><span class="abpts">${t.pts+t.bonus}</span></button>`).join("")}</div>`})()}
   <h3 class="abh3">Body po trénincích</h3>${hist?`<div class="abtbl">${hist}</div>`:`<p class="abnote">Zatím žádný trénink.</p>`}`;
}
function abRecView(C){
  const absb=d=>{const a=C.abs[d];return a.length?a[a.length-1]:null};
  const maxBy=f=>{const a=C.table.filter(s=>f(s)>0).sort((x,y)=>f(y)-f(x));return a.length?a.filter(s=>f(s)===f(a[0])):[]};
  const wins=maxBy(s=>s.l.wins),prc=maxBy(s=>s.l.prs),imp=[...C.prs].sort((a,b)=>b.impr-a.impr)[0];
  const card=(lab,val,sub)=>`<div class="abrec"><small>${lab}</small><b>${val}</b><span>${sub||""}</span></div>`;
  const a5=absb("500"),a1=absb("1000");
  return`<div class="abrecs">
   ${card("Absolutní rekord 500 m",a5?abT(a5.t):"–",a5?esc(abName(a5.rider))+" · "+esc(dcz(a5.date)):"")}
   ${card("Absolutní rekord 1000 m",a1?abT(a1.t):"–",a1?esc(abName(a1.rider))+" · "+esc(dcz(a1.date)):"")}
   ${card("Nejvíce vítězství",wins.length?String(wins[0].l.wins):"–",esc(wins.map(s=>abName(s.id)).join(", ")))}
   ${card("Nejvíce osobních rekordů",prc.length?String(prc[0].l.prs):"–",esc(prc.map(s=>abName(s.id)).join(", ")))}
   ${card("Největší zlepšení",imp?"−"+abF(imp.impr,1)+" s":"–",imp?esc(abName(imp.rider))+` · ${imp.disc} m · ${esc(dcz(imp.date))}`:"")}</div>
   ${AB_DISC.map(d=>C.abs[d].length?`<h3 class="abh3">Historie absolutního rekordu ${d} m</h3>${[...C.abs[d]].reverse().map(x=>`<p class="abprl">${esc(dcz(x.date))} · <b>${abT(x.t)}</b> · ${esc(abName(x.rider))}</p>`).join("")}`:"").join("")}
   ${C.prs.length?`<h3 class="abh3">Všechny osobní rekordy</h3>${[...C.prs].reverse().map(p=>`<p class="abprl">${esc(dcz(p.date))} · <b>${esc(abName(p.rider))}</b> ${p.disc} m: ${abT(p.old)} → <b>${abT(p.neu)}</b> (−${abF(p.impr,1)} s)</p>`).join("")}`:""}`;
}

/* ---------- formuláře (jen admin) ---------- */
function abSheet(sh){
  const D=S.ab&&S.ab.data;if(!D)return"";
  const top=t=>`<div class="top"><h2>${t}</h2><button class="btn sm ghost" data-act="close" aria-label="Zavřít">✕</button></div>`;
  if(sh.type==="abround"){const r=sh.id?D.rounds.find(x=>x.id===sh.id):null;
    return top(r?"Upravit kolo":"Nové kolo")+`<form id="abRoundForm" data-id="${esc(r?r.id:"")}"><label class="f">Datum tréninku<input type="date" id="ab_date" value="${esc(r?r.date:todayStr())}" required></label>
     <label class="f">Poznámka <small>nepovinné</small><input type="text" id="ab_note" maxlength="120" value="${esc(r?r.note:"")}"></label>
     <div class="actions">${r?`<button type="button" class="btn danger" data-act="abdelround" data-id="${esc(r.id)}">Smazat kolo</button>`:"<span></span>"}<button class="btn red" type="submit">${r?"Uložit":"Vytvořit kolo"}</button></div></form>`}
  if(sh.type==="abres"){const ex=sh.res?D.results.find(x=>x.id===sh.res):null,rid=sh.id,rd=D.rounds.find(x=>x.id===rid);if(!rd)return"";
    const disc=ex?ex.disc:(S.ab.lastDisc||"500"),done=new Set(D.results.filter(x=>x.round_id===rid&&x.disc===disc).map(x=>x.rider_id));
    const riders=D.riders.filter(r=>r.active||(ex&&ex.rider_id===r.id));
    return top(ex?"Opravit výsledek":"Zapsat výsledek")+`<p class="meta" style="margin-top:0">Kolo ${esc(dczy(rd.date))}${rd.closed?" · <b>kolo je vyhodnocené, body se po uložení přepočítají</b>":""}</p>
     <form id="abResForm" data-round="${esc(rid)}" data-id="${esc(ex?ex.id:"")}">
      <fieldset><legend>Disciplína</legend><div class="chips">${AB_DISC.map(d=>`<label class="chip"><input type="radio" name="ab_disc" value="${d}"${d===disc?" checked":""}${ex?" disabled":""}>${d} m</label>`).join("")}</div></fieldset>
      <label class="f">Závodník<select id="ab_rider" required${ex?" disabled":""}><option value="">Vyber…</option>${riders.map(r=>`<option value="${esc(r.id)}"${ex&&ex.rider_id===r.id?" selected":""}>${esc(r.name)}${!ex&&done.has(r.id)?" ✓ už zapsaný":""}</option>`).join("")}</select></label>
      <label class="f">Čas na ${disc} m v sekundách<input type="text" id="ab_time" inputmode="decimal" required placeholder="${disc==="500"?"62,4":"135,8"}" value="${esc(ex?String(Number(ex.time_s)).replace(".",","):"")}"><small id="ab_tprev" class="meta">${ex?abTprev(ex.time_s):`Napiš jen číslo, třeba ${disc==="500"?"62,4":"135,8"}.`}</small></label>
      <div class="actions">${ex?`<button type="button" class="btn danger" data-act="abdelres" data-id="${esc(ex.id)}">Smazat</button>`:"<span></span>"}<button class="btn red" type="submit">${ex?"Uložit opravu":"Uložit a další"}</button></div></form>`}
  if(sh.type==="abadmin"){const pr=Object.keys(S.profiles).filter(id=>prof(id).nick);
    return top("Správa ligy")+`<h3 style="margin:0 0 8px">Závodníci</h3>
     ${D.riders.map(r=>`<form class="abRiderForm" id="abRider_${esc(r.id)}" data-id="${esc(r.id)}"><div class="abrf"><input type="text" name="n" value="${esc(r.name)}" maxlength="30" required aria-label="Jméno">
       <select name="u" aria-label="Účet v aplikaci"><option value="">bez účtu</option>${pr.map(id=>`<option value="${esc(id)}"${r.user_id===id?" selected":""}>${esc(who(id))}</option>`).join("")}</select></div>
       <div class="abrf2"><label class="chip"><input type="checkbox" name="f"${r.female?" checked":""}>žena</label><label class="chip"><input type="checkbox" name="a"${r.active?" checked":""}>aktivní</label><button class="btn sm" type="submit">Uložit</button></div></form>`).join("")}
     <form class="abRiderForm" id="abRider_new" data-id=""><div class="abrf"><input type="text" name="n" placeholder="Nový závodník" maxlength="30" required><select name="u"><option value="">bez účtu</option>${pr.map(id=>`<option value="${esc(id)}">${esc(who(id))}</option>`).join("")}</select></div><div class="abrf2"><label class="chip"><input type="checkbox" name="f">žena</label><input type="hidden" name="a" value="1"><button class="btn sm red" type="submit">+ Přidat</button></div></form>
     <h3 style="margin:18px 0 8px">Bodování</h3>
     <form id="abSetForm"><label class="f">Body za 1., 2., 3. … místo <small>poslední číslo platí i pro všechna další místa</small><input type="text" id="ab_pts" value="${esc((D.settings.points||[]).join(", "))}" required></label>
      <label class="f">Bonus za osobní rekord<input type="number" id="ab_bonus" min="0" step="1" value="${esc(D.settings.pr_bonus)}" required></label><div class="actions"><span></span><button class="btn red" type="submit">Uložit bodování</button></div></form>
     <h3 style="margin:18px 0 8px">Komunita</h3><p class="meta" style="margin:0 0 8px">Smaže z komunity SKP Judo všechny dřívější obrázky z ligy (včetně souhrnů). Souhrn kola pak můžeš poslat znovu v detailu kola.</p><button class="btn" data-act="abclean" style="margin-bottom:6px">🧹 Uklidit obrázky ligy z komunity</button>
     <h3 style="margin:18px 0 8px">Export a záloha</h3><div class="abact wrap light"><button class="btn" data-act="abxlsx">📊 Excel</button><button class="btn" data-act="abpdf">📄 PDF</button></div>
     <h3 style="margin:18px 0 8px">Historie změn</h3><div id="abChanges">${S.ab.changes?abChangesHtml():`<button class="btn" data-act="abchanges">Zobrazit</button>`}</div>`}
  return"";
}
function abChangesHtml(){
  const T={ab_results:"výsledek",ab_rounds:"kolo",ab_riders:"závodník",ab_settings:"bodování"},A={insert:"přidán",update:"upraven",delete:"smazán"};
  return(S.ab.changes||[]).map(c=>{const x=c.new||c.old||{};const d=c.tbl==="ab_results"?`${abName(x.rider_id)} ${x.disc} m ${abT(x.time_s)}${c.action==="update"&&c.old&&c.new&&c.old.time_s!==c.new.time_s?` (dřív ${abT(c.old.time_s)})`:""}`:c.tbl==="ab_rounds"?`${dcz(x.date)}${x.closed?" vyhodnocené":""}`:c.tbl==="ab_riders"?x.name||"":"";
    return`<p class="meta" style="margin:0 0 6px">${esc(new Date(c.at).toLocaleString("cs-CZ",{day:"numeric",month:"numeric",hour:"2-digit",minute:"2-digit"}))} · ${esc(T[c.tbl]||c.tbl)} ${esc(A[c.action]||c.action)} · ${esc(d)}${c.by?` · ${esc(who(c.by))}`:""}</p>`}).join("")||`<p class="meta">Zatím žádné změny.</p>`}

async function abSubmit(f,btn){
  const B=window.gymBackend.ab,D=S.ab.data,done=()=>btn.classList.remove("busy");
  try{
    if(f.id==="abRoundForm"){const r=await B.save("ab_rounds",{...(f.dataset.id?{id:f.dataset.id}:{}),date:$("#ab_date").value,note:$("#ab_note").value.trim()});
      await abLoad(true);closeSheet();S.ab.round=r.id;S.ab.tab="rounds";render();toast(f.dataset.id?"Kolo uloženo":"Kolo vytvořeno");return}
    if(f.id==="abResForm"){const exId=f.dataset.id,ex=exId&&D.results.find(x=>x.id===exId),rid=f.dataset.round;
      const disc=ex?ex.disc:(f.querySelector("input[name=ab_disc]:checked")||{}).value,rider=ex?ex.rider_id:$("#ab_rider").value,t=abParseTime($("#ab_time").value);
      if(!rider){done();toast("Vyber závodníka");return}if(!t){done();toast("Čas zadej v sekundách, např. 62,4");return}
      const dup=!ex&&D.results.find(x=>x.round_id===rid&&x.rider_id===rider&&x.disc===disc);
      if(dup&&!confirmAb(f,dup)){done();toast(`${abName(rider)} už má v tomhle kole ${disc} m (${abT(dup.time_s)}). Klepni znovu na Uložit, jestli ho chceš přepsat.`);return}
      const row={round_id:rid,rider_id:rider,disc,time_s:t};
      await B.save("ab_results",ex?{...row,id:ex.id}:dup?{...row,id:dup.id}:row);S.ab.lastDisc=disc;await abLoad(true);
      if(ex){closeSheet();toast("Opraveno, body přepočítány")}else{toast(`Uloženo: ${abName(rider)} ${disc} m ${abT(t)}`);openSheet("abres",rid)}return}
    if(f.classList.contains("abRiderForm")){const id=f.dataset.id,n=f.elements.n.value.trim(),u=f.elements.u.value||null;
      if(u&&D.riders.some(r=>r.user_id===u&&r.id!==id)){done();toast("Tenhle účet už má jiný závodník");return}
      await B.save("ab_riders",{...(id?{id}:{}),name:n,user_id:u,female:f.elements.f.checked,active:f.elements.a.type==="hidden"?true:f.elements.a.checked});await abLoad(true);S.sheet.key+="x";render();toast("Závodník uložen");return}
    if(f.id==="abSetForm"){const pts=$("#ab_pts").value.split(/[,;\s]+/).map(Number).filter(n=>isFinite(n)&&n>=0);if(!pts.length){done();toast("Zadej body, např. 10, 8, 6, 5, 4, 3, 2, 1");return}
      await B.save("ab_settings",{id:1,points:pts,pr_bonus:Math.max(0,Math.round(+$("#ab_bonus").value||0))});await abLoad(true);S.sheet.key+="x";render();toast("Bodování uloženo, žebříček přepočítán");return}
  }catch(e){done();toast(/row-level|permission/i.test(String(e&&e.message))?"Na tohle nemáš práva (jen admin)":/duplicate|unique/i.test(String(e&&e.message))?"Tenhle výsledek už je zapsaný":"Nepovedlo se uložit");console.error(e)}
}
function confirmAb(f,dup){if(f.dataset.ok===dup.id)return true;f.dataset.ok=dup.id;return false}

async function abAct(a,t){
  const A=S.ab=S.ab||{tab:"lb"},id=t.dataset.id,B=window.gymBackend.ab;
  if(a==="abopen"){S.view="ab";A.round=null;A.rider=null;abLoad(true);render();scrollTo(0,0);return}
  if(a==="abback"){S.view="gym";render();scrollTo(0,0);return}
  if(a==="abtab"){A.tab=t.dataset.t;A.round=null;A.rider=null;render();scrollTo(0,0);return}
  if(a==="abround"){A.round=id;A.rider=null;render();scrollTo(0,0);return}
  if(a==="abrider"){if(!abCanSee(id)){toast("Rekordy a historii vidí jen ten závodník (a admin)");return}A.rider=id;A.round=null;render();scrollTo(0,0);return}
  if(a==="abhf2"){A.hf2=t.dataset.t;render();return}
  if(a==="abhf"){A.hf=t.dataset.t;render();return}
  if(a==="abclose"){A.round=null;A.rider=null;render();return}
  if(a==="abimg"){abImage(t.dataset.k,id);return}
  if(!S.admin){toast("Jen pro admina");return}
  if(a==="abadmin"){openSheet("abadmin",null);return}
  if(a==="abnewround"){openSheet("abround",null);return}
  if(a==="abeditround"){openSheet("abround",id);return}
  if(a==="abaddres"){openSheet("abres",id);return}
  if(a==="abedit"){const r=A.data.results.find(x=>x.id===id);if(r){S.sheet={type:"abres",id:r.round_id,res:id,key:"abres:"+id+Date.now()};render()}return}
  if(a==="abcloseround"||a==="abreopen"){const r=A.data.rounds.find(x=>x.id===id);if(!r)return;
    try{await B.save("ab_rounds",{id,closed:a==="abcloseround"});await abLoad(true);
      if(a==="abcloseround"){toast("🏁 Kolo vyhodnoceno, posílám výsledky do komunity…");const o=abCompute(A.data).out[id];let n=0;
        if(o&&o.order.length&&await abImage("round",id,true))n++;
        toast(n?"🏁 Kolo vyhodnoceno, souhrn je v komunitě SKP Judo":"🏁 Kolo vyhodnoceno")}
      else toast("Kolo je znovu otevřené")}catch(e){toast("Nepovedlo se")}return}
  if(a==="abdelres"){if(t.dataset.sure!=="1"){t.dataset.sure="1";t.textContent="Opravdu smazat?";return}
    try{await B.del("ab_results",id);await abLoad(true);closeSheet();toast("Smazáno, body přepočítány")}catch(e){toast("Nepovedlo se smazat")}return}
  if(a==="abdelround"){if(t.dataset.sure!=="1"){t.dataset.sure="1";t.textContent="Smazat i všechny výsledky?";return}
    try{await B.del("ab_rounds",id);A.round=null;await abLoad(true);closeSheet();toast("Kolo smazáno")}catch(e){toast("Nepovedlo se smazat")}return}
  if(a==="abchanges"){try{A.changes=await B.changes();$("#abChanges").innerHTML=abChangesHtml()}catch(e){toast("Nepovedlo se načíst")}return}
  if(a==="abxlsx"){abExcel();return}
  if(a==="abclean"){const g=abGym(),ps=(S.posts||[]).filter(p=>g&&p.gymId===g.id&&p.userId===S.me&&p.kind==="photo"&&/Jen watty|Pedálové peklo/i.test(p.text||""));
    if(!ps.length){toast("V komunitě žádné obrázky ligy nejsou");return}
    if(t.dataset.sure!=="1"){t.dataset.sure="1";t.textContent=`Opravdu smazat ${ps.length} příspěvků?`;return}
    t.textContent="Mažu…";let n=0;for(const p of ps){try{await window.gaDeletePost(p.id);n++}catch(e){}}
    try{localStorage.removeItem("ab-posted")}catch(e){}t.dataset.sure="";t.textContent="🧹 Uklidit obrázky ligy z komunity";toast(`Smazáno ${n} příspěvků`);render();return}
  if(a==="abpdf"){abPdf();return}
}
/* výběr disciplíny ve formuláři přepočítá, kdo už je zapsaný */
document.addEventListener("change",e=>{if(e.target.name==="ab_disc"&&S.sheet&&S.sheet.type==="abres"){S.ab.lastDisc=e.target.value;const v=$("#ab_rider").value,tm=$("#ab_time").value;S.sheet.key+="x";render();$("#ab_rider").value=v;$("#ab_time").value=tm}});

/* ---------- obrázky pro Instagram (1080×1350) ---------- */
function abDraw(kind,rid){
  const D=S.ab.data;if(!D)return null;const C=abCompute(D),o=rid&&C.out[rid];
  if(kind==="round")return abDrawRound(C,o);
  let sub="",rows=[],hero=null;
  if(kind==="league"){sub="CELKOVÝ ŽEBŘÍČEK";rows=C.table.filter(s=>s.pts>0||s.l.rounds).map(s=>[s.rank,C.riders[s.id].name,s.pts+" b."])}
  else if(kind==="500"||kind==="1000"){sub=`VÝSLEDKY ${kind} M · ${dcz(o.round.date)}`;rows=o.disc[kind].map(x=>[x.rank,abName(x.res.rider_id)+(x.pr?"  🔥PR":""),abT(x.res.time_s)])}
  else if(kind==="win"){sub=`VÍTĚZ DNE · ${dcz(o.round.date)}`;hero=o.winners.map(abName).join(" & ");rows=o.order.map(([id,p],i)=>[i+1,abName(id),p+" b."])}
  else if(kind==="order"){sub=`BODY Z KOLA · ${dcz(o.round.date)}`;rows=o.order.map(([id,p],i)=>{const b=AB_DISC.reduce((n,d)=>n+((o.disc[d].find(x=>x.res.rider_id===id)||{}).bonus||0),0);return[i&&p===o.order[i-1][1]?"":i+1,abName(id)+(b?`  (+${b} PR)`:""),p+" b."]})}
  else if(kind==="prs"){sub=`OSOBNÍ REKORDY · ${dcz(o.round.date)}`;rows=o.prs.map(p=>["🔥",`${abName(p.rider)} ${p.disc} m`,abT(p.neu)])}
  const c=document.createElement("canvas");c.width=1080;c.height=1350;const x=c.getContext("2d");
  x.fillStyle="#0c0c0e";x.fillRect(0,0,1080,1350);
  x.save();x.globalAlpha=.08;x.fillStyle="#e10600";for(let i=-1400;i<1400;i+=90){x.beginPath();x.moveTo(i,0);x.lineTo(i+40,0);x.lineTo(i+40+1350,1350);x.lineTo(i+1350,1350);x.fill()}x.restore();
  const g=x.createLinearGradient(0,0,1080,0);g.addColorStop(0,"#e10600");g.addColorStop(1,"#7a0300");x.fillStyle=g;x.fillRect(0,0,1080,14);x.fillRect(0,1336,1080,14);
  const F=(w,s)=>`${w} ${s}px "Arial Black","Helvetica Neue",Arial,sans-serif`;
  x.textAlign="center";x.fillStyle="#fff";x.font=F(900,96);x.fillText("PEDÁLOVÉ PEKLO",540,150);
  x.fillStyle="#e10600";x.font=F(800,40);x.fillText("AIRBIKE LEAGUE",540,205);
  x.fillStyle="#fff";x.font=F(800,44);x.fillText(sub,540,300);
  let y=360;
  if(hero){x.font=F(900,120);x.fillText("🏆",540,y+110);x.fillStyle="#e10600";x.font=F(900,hero.length>14?70:96);x.fillText(hero.toUpperCase(),540,y+230);y+=290}
  const n=Math.min(rows.length,hero?6:10),rh=Math.min(84,(1180-y)/Math.max(1,n));
  rows.slice(0,n).forEach((r,i)=>{const yy=y+i*rh;x.fillStyle=i===0&&!hero?"rgba(225,6,0,.9)":"rgba(255,255,255,.07)";x.fillRect(80,yy,920,rh-12);
    x.textAlign="left";x.fillStyle="#fff";x.font=F(900,40);x.fillText(String(r[0]),110,yy+rh/2+8);x.font=F(800,40);x.fillText(String(r[1]).toUpperCase(),200,yy+rh/2+8);
    x.textAlign="right";x.font=F(900,42);x.fillText(String(r[2]),970,yy+rh/2+8)});
  if(!rows.length){x.textAlign="center";x.font=F(700,36);x.fillStyle="#aaa";x.fillText("Zatím bez výsledků",540,y+60)}
  x.textAlign="center";x.fillStyle="#e10600";x.font=F(900,40);x.fillText("„ŽÁDNÉ VÝMLUVY. JEN WATTY.“",540,1280);
  const text=kind==="league"?"🔥 Pedálové peklo: celkový žebříček ligy":kind==="win"?`🏆 Vítěz dne ${dcz(o.round.date)}: ${o.winners.map(abName).join(", ")}`:kind==="prs"?`🔥 Osobní rekordy z ${dcz(o.round.date)}`:kind==="order"?`📊 Body z kola ${dcz(o.round.date)} (včetně bonusů za rekordy)`:`🚴 Výsledky ${kind} m z ${dcz(o.round.date)}`;
  return new Promise(res=>c.toBlob(b=>res(b?{blob:b,text:text+"\n„Žádné výmluvy. Jen watty.“"}:null),"image/png"));
}
/* jeden přehledný souhrn kola: vítěz dne, 500 m, 1000 m, rekordy, top ligy */
function abDrawRound(C,o){
  const c=document.createElement("canvas");c.width=1080;c.height=1350;const x=c.getContext("2d");
  const F=(w,s)=>`${w} ${s}px "Arial Black","Helvetica Neue",Arial,sans-serif`,RED="#e10600";
  x.fillStyle="#0c0c0e";x.fillRect(0,0,1080,1350);
  x.save();x.globalAlpha=.06;x.fillStyle=RED;for(let i=-1400;i<1400;i+=90){x.beginPath();x.moveTo(i,0);x.lineTo(i+40,0);x.lineTo(i+40+1350,1350);x.lineTo(i+1350,1350);x.fill()}x.restore();
  x.fillStyle=RED;x.fillRect(0,0,1080,12);x.fillRect(0,1338,1080,12);
  const T=(t,X,Y,f,col,al)=>{x.font=f;x.fillStyle=col||"#fff";x.textAlign=al||"left";x.fillText(t,X,Y)};
  const fit=(t,max,size,w)=>{let s=size;x.font=F(w||800,s);while(s>18&&x.measureText(t).width>max){s-=2;x.font=F(w||800,s)}return F(w||800,s)};
  T("PEDÁLOVÉ PEKLO",540,108,F(900,76),"#fff","center");
  T(`AIRBIKE LEAGUE · KOLO ${dcz(o.round.date)}`,540,156,F(800,32),RED,"center");
  /* vítěz dne */
  x.fillStyle="rgba(225,6,0,.92)";x.beginPath();x.roundRect?x.roundRect(60,190,960,150,24):x.rect(60,190,960,150);x.fill();
  T("🏆 VÍTĚZ DNE",100,240,F(800,28),"#ffd9d6");
  const wn=o.winners.map(abName).join(" & ").toUpperCase()||"–";T(wn,100,312,fit(wn,700,64,900),"#fff");
  T((o.total[o.winners[0]]||0)+" b.",990,312,F(900,56),"#fff","right");
  /* dvě disciplíny vedle sebe */
  const col=(d,X)=>{T(`${d} M`,X,410,F(900,34),RED);const rs=o.disc[d].slice(0,6);
    rs.forEach((r,i)=>{const Y=462+i*58;x.fillStyle=i===0?"rgba(255,255,255,.12)":"rgba(255,255,255,.05)";x.fillRect(X-10,Y-38,470,50);
      T(String(r.rank),X+4,Y,F(900,28));const nm=abName(r.res.rider_id).toUpperCase()+(r.pr?" 🔥":"");T(nm,X+48,Y,fit(nm,170,28,800));
      if(r.dl!=null)T(r.dl<0?`▼${(-r.dl).toFixed(1).replace(".",",")}`:r.dl>0?`▲${r.dl.toFixed(1).replace(".",",")}`:"=",X+300,Y,F(800,20),r.dl<0?"#2fd36b":r.dl>0?"#ff6b60":"#aaa","right");
      T(abT(r.res.time_s),X+450,Y,F(900,28),"#fff","right")});
    if(!rs.length)T("bez výsledků",X,462,F(700,26),"#888");
    if(o.disc[d].length>6)T(`+ ${o.disc[d].length-6} dalších`,X,462+6*58,F(700,22),"#888")};
  col("500",70);col("1000",560);
  const mr=Math.max(1,...AB_DISC.map(d=>Math.min(6,o.disc[d].length)+(o.disc[d].length>6?1:0)));let y=Math.max(700,462+mr*58+60);
  /* osobní rekordy */
  if(o.prs.length){T("🔥 OSOBNÍ REKORDY",70,y,F(900,30),RED);y+=48;
    o.prs.slice(0,3).forEach(p=>{const t=`${abName(p.rider)} ${p.disc} m: ${abT(p.neu)} (−${abF(p.impr,1)} s)`;T(t,70,y,fit(t,940,28,700),"#eee");y+=42});y+=14}
  /* progres od prvního zápisu (jen kdo dnes jel a má aspoň 2 časy) */
  const prog=[];for(const d of AB_DISC)for(const r of o.disc[d]){const rid=r.res.rider_id,first=C.rounds.filter(rr=>rr.closed).map(rr=>C.out[rr.id].disc[d].find(z=>z.res.rider_id===rid)).find(Boolean);
    if(first&&first.res.id!==r.res.id){const df=Math.round((Number(first.res.time_s)-Number(r.res.time_s))*10)/10;if(df>0)prog.push({rid,d,df,from:first.res.time_s,to:r.res.time_s})}}
  prog.sort((a,b)=>b.df-a.df);
  if(prog.length){T("📈 PROGRES OD PRVNÍHO KOLA",70,y,F(900,30),RED);y+=48;
    prog.slice(0,3).forEach(p=>{const t=`${abName(p.rid)} ${p.d} m: ${abT(p.from)} → ${abT(p.to)} (−${abF(p.df,1)} s)`;T(t,70,y,fit(t,940,28,700),"#eee");y+=42});y+=14}
  /* liga top 5 */
  T("👑 LIGA",70,y,F(900,30),RED);y+=46;const top=C.table.filter(s=>s.pts>0).slice(0,5),cw=188;
  top.forEach((s,i)=>{const X=70+i*cw;x.fillStyle=i===0?"rgba(225,6,0,.85)":"rgba(255,255,255,.07)";x.fillRect(X,y-34,cw-12,96);
    T(s.rank+".",X+12,y,F(900,26));const nm=C.riders[s.id].name.toUpperCase();T(nm,X+12,y+38,fit(nm,cw-36,24,800));T(s.pts+" b.",X+cw-24,y,F(900,24),"#fff","right")});
  T("▼ zlepšení / ▲ zhoršení oproti minulému času (s)",540,1252,F(700,20),"#999","center");
  T("„ŽÁDNÉ VÝMLUVY. JEN WATTY.“",540,1300,F(900,32),RED,"center");
  const text=`🏁 Pedálové peklo – kolo ${dcz(o.round.date)}\n🏆 Vítěz dne: ${o.winners.map(abName).join(", ")||"–"}${o.prs.length?` · 🔥 ${o.prs.length}× osobní rekord`:""}\nCelé výsledky najdeš v SKP Judo → 🔥 Airbike.`;
  return new Promise(res=>c.toBlob(b=>res(b?{blob:b,text}:null),"image/png"));
}
const abGym=()=>(S.gyms||[]).find(abIsJudo);
/* obrázek se pošle jako příspěvek na zeď komunity SKP Judo */
async function abImage(kind,rid,quiet){
  const g=abGym();if(!g){toast("Posilovna SKP Judo nenalezena");return false}
  if(!S.admin){toast("Do komunity posílá výsledky admin");return false}
  const k="ab-posted:"+kind+":"+(rid||"")+":"+(kind==="league"?abSig():"");let done={};try{done=JSON.parse(localStorage.getItem("ab-posted")||"{}")}catch(e){}
  if(done[k]&&!quiet&&!confirmPost(k)){toast("Tenhle obrázek už v komunitě je. Klepni znovu, jestli ho chceš poslat ještě jednou.");return false}
  if(done[k]&&quiet)return false;
  try{const x=await abDraw(kind,rid);if(!x)return false;await window.gaPostImage(x.blob,x.text,g.id);
    done[k]=Date.now();try{localStorage.setItem("ab-posted",JSON.stringify(done))}catch(e){}
    if(!quiet)toast("Posláno do komunity "+g.name);return true}catch(e){if(!quiet)toast("Nepovedlo se poslat do komunity");console.error(e);return false}
}
const abSig=()=>{const C=abCompute(S.ab.data);return C.table.map(s=>s.id.slice(0,4)+s.pts).join(",")};
let abConfirmK=null;function confirmPost(k){if(abConfirmK===k){abConfirmK=null;return true}abConfirmK=k;return false}

/* ---------- export ---------- */
function abRows(){const D=S.ab.data,C=abCompute(D);const res=[];
  for(const r of C.rounds)for(const d of AB_DISC)for(const x of C.out[r.id].disc[d])res.push({Datum:r.date,Kolo:r.closed?"vyhodnocené":"otevřené",Závodník:abName(x.res.rider_id),Disciplína:d+" m",Čas:abT(x.res.time_s),"Čas (s)":Number(x.res.time_s),Pořadí:x.rank,Body:x.pts,"Bonus PR":x.bonus});
  const lb=C.table.map(s=>({Pořadí:s.rank,Závodník:C.riders[s.id].name,Body:s.pts,Výhry:s.l.wins,"Osobní rekordy":s.l.prs,Účasti:s.l.rounds,"Nejlepší 500 m":C.best[s.id+"|500"]?abT(C.best[s.id+"|500"].t):"","Nejlepší 1000 m":C.best[s.id+"|1000"]?abT(C.best[s.id+"|1000"].t):""}));
  const pr=C.prs.map(p=>({Datum:p.date,Závodník:abName(p.rider),Disciplína:p.disc+" m","Původní rekord":abT(p.old),"Nový rekord":abT(p.neu),"Zlepšení (s)":p.impr,Bonus:p.bonus}));
  const rd=C.rounds.map(r=>({Datum:r.date,Stav:r.closed?"vyhodnocené":"otevřené","Vítěz dne":C.out[r.id].winners.map(abName).join(", "),Poznámka:r.note}));
  return{C,res,lb,pr,rd}}
function abExcel(){
  const go=()=>{const {res,lb,pr,rd}=abRows(),wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(lb),"Žebříček");XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(res),"Výsledky");
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rd),"Kola");XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(pr),"Osobní rekordy");
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(S.ab.data.riders.map(r=>({Jméno:r.name,Aktivní:r.active?"ano":"ne",Účet:r.user_id?who(r.user_id):""}))),"Závodníci");
    XLSX.writeFile(wb,`pedalove-peklo-${todayStr()}.xlsx`)};
  if(window.XLSX)return go();toast("Připravuju Excel…");
  const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";s.onload=go;s.onerror=()=>toast("Excel se nepodařilo připravit");document.head.append(s)}
function abPdf(){
  const {C,lb}=abRows(),tbl=(rows)=>rows.length?`<table><tr>${Object.keys(rows[0]).map(k=>`<th>${esc(k)}</th>`).join("")}</tr>${rows.map(r=>`<tr>${Object.values(r).map(v=>`<td>${esc(v==null?"":String(v))}</td>`).join("")}</tr>`).join("")}</table>`:"<p>Bez dat.</p>";
  const rounds=[...C.rounds].reverse().map(r=>{const o=C.out[r.id];return`<h2>${esc(dczy(r.date))} ${esc(r.date.slice(0,4))} ${r.closed?"":"(otevřené)"}${o.winners.length?` · vítěz dne ${esc(o.winners.map(abName).join(", "))}`:""}</h2>${AB_DISC.map(d=>`<h3>${d} m</h3>${tbl(o.disc[d].map(x=>({"#":x.rank,Závodník:abName(x.res.rider_id),Čas:abT(x.res.time_s),Body:x.pts+(x.bonus?" +"+x.bonus+" PR":"")})))}`).join("")}`}).join("");
  const html=`<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Pedálové peklo – výsledky</title><style>body{font:13px Arial,sans-serif;margin:24px;color:#111}h1{margin:0;color:#c00}h2{margin:22px 0 6px;font-size:16px}h3{margin:10px 0 4px;font-size:13px}table{border-collapse:collapse;width:100%;margin-bottom:8px}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#111;color:#fff}</style></head><body><h1>PEDÁLOVÉ PEKLO – AIRBIKE LEAGUE</h1><p>Stav k ${esc(new Date().toLocaleDateString("cs-CZ"))}. „Žádné výmluvy. Jen watty.“</p><h2>Ligový žebříček</h2>${tbl(lb)}${rounds}<script>setTimeout(()=>print(),300)<\/script></body></html>`;
  const w=window.open("","_blank");if(!w){toast("Povol vyskakovací okna");return}w.document.write(html);w.document.close()}
