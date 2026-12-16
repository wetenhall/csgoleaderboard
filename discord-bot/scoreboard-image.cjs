const {createCanvas}=require('@napi-rs/canvas');

const columns=[
  ['Kills','totalKills',70],['Assists','totalAssists',70],['Deaths','totalDeaths',70],
  ['K/D','kdRatio',75],['ADR','dpr',70],['KAST','kast',76],
  ['2K','multi2k',56],['3K','multi3k',56],['4K','multi4k',56],['5K','multi5k',56],
  ['HLTV Rating','hltvRating',114],['Leetify Rating','leetifyRating',130],
  ['Personal Performance','personalPerformanceRating',176]
];
const green='#47ce9d',red='#fa805e',muted='#a6a3b2';
function metric(key,value){
  if(!Number.isFinite(value))return '—';
  if(key==='kast')return Math.round(value*100)+'%';
  if(key==='kdRatio'||key==='hltvRating')return value.toFixed(2);
  if(key==='leetifyRating'||key==='personalPerformanceRating')return (value>0?'+':'')+(value*100).toFixed(2);
  return String(Math.round(value));
}
function renderScoreboard(match,id){
  const players=match.playerStats;
  if(!Array.isArray(players)||!players.length||players.length>64)throw Error('Unavailable scoreboard');
  const mine=players.find(p=>p.steam64Id===id)?.initialTeamNumber;
  const teams=[...new Set(players.map(p=>p.initialTeamNumber))].sort((a,b)=>Number(b===mine)-Number(a===mine));
  if(teams.length!==2)throw Error('Incomplete teams');
  const left=252,width=24+left+columns.reduce((sum,c)=>sum+c[2],0),height=38+2*52+players.length*49;
  const canvas=createCanvas(width,height),ctx=canvas.getContext('2d');
  function box(x,y,w,h,color,r=6){ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();}
  function label(value,x,y,align='center',color='#faf9fc',bold=false,max=200){
    ctx.font=(bold?'bold ':'')+'16px Segoe UI, sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(value,x,y,max);
  }
  ctx.fillStyle='#19171f';ctx.fillRect(0,0,width,height);
  let y=12;
  for(const team of teams){
    const roster=players.filter(p=>p.initialTeamNumber===team),first=roster[0];
    const won=first.ctRoundsWon+first.tRoundsWon,lost=first.ctRoundsLost+first.tRoundsLost;
    const accent=won===lost?muted:won>lost?green:red;
    box(12,y,left-2,49,'#302d39');
    label(mine==null?'Team '+team:team===mine?'My Team':'Enemy Team',26,y+24,'left',undefined,true);
    const result=won===lost?'DRAW':won>lost?'WIN':'LOSS';
    box(145,y+9,97,31,accent+'35');
    label(result+'  '+won+'–'+lost,194,y+25,'center',accent,true,90);
    let x=12+left;
    for(const [title,,w] of columns){box(x,y,w-2,49,'#302d39');label(title,x+w/2,y+24,'center',undefined,true,w-8);x+=w;}
    y+=52;
    for(const p of roster){
      box(12,y,width-24,46,'#25232e');box(12,y,5,46,accent,2);
      const rank=match.matchmakingGameStats?.find?.(v=>v.steam64Id===p.steam64Id)?.rank;
      const premier=Number.isInteger(rank)&&rank>100;
      if(premier){box(25,y+9,65,28,'#363147');label(rank.toLocaleString('en-US'),57,y+23,'center','#d5b6ff',true,57);}
      label(String(p.name||'Unknown'),premier?100:28,y+23,'left',undefined,true,premier?145:214);
      x=12+left;
      for(const [,key,w] of columns){
        const value=p[key],rating=['hltvRating','leetifyRating','personalPerformanceRating'].includes(key);
        let color='#faf9fc';
        if(Number.isFinite(value)&&(rating||key==='kdRatio')){
          const neutral=key==='hltvRating'||key==='kdRatio'?1:0;
          color=value>neutral?green:value<neutral?red:muted;
          if(rating)box(x+(w-65)/2,y+6,65,34,color+'20');
        }
        label(metric(key,value),x+w/2,y+23,'center',color);x+=w;
      }
      y+=49;
    }
    y+=10;
  }
  return canvas.toBuffer('image/png');
}
module.exports={renderScoreboard};
