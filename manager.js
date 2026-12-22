/* Tournament editing and GitHub persistence. Optional tab-session credentials. */
const MAP_POOLS = {
  1: ['Pool Day','AWP Lego 2','AWP Orange','AWP India','AIM Crash Dust 1on1','AIM Puma','AIM Map Classic','AIM Long Dust'],
  2: ['Inferno','Nuke','Vertigo','Overpass','Poseidon','Debris','Eldorado'],
  3: ['Mirage','Dust2','Inferno','Nuke','Ancient','Anubis','Vertigo','Cache','Train','Overpass','Office','Italy','Cobblestone'],
  4: ['Mirage','Dust2','Inferno','Nuke','Ancient','Anubis','Vertigo','Cache','Train','Overpass','Office','Italy','Cobblestone'],
  5: ['Mirage','Dust2','Inferno','Nuke','Ancient','Anubis','Vertigo','Cache','Train','Overpass','Office','Italy','Cobblestone']
};
// Discord registration allows up to 64 players. Larger teams use one shared map pool.
const MAX_SINGLE_SIZE=32;
for(let n=6;n<=MAX_SINGLE_SIZE;n++)MAP_POOLS[n]=MAP_POOLS[5];
function validTeamSize(size,format){
  return Number.isInteger(size) && size>=1 && size<=(format==='single'?MAX_SINGLE_SIZE:5);
}
function assignMaps(data, maps) {
  if (data.teamSize === 1) {
    delete data.mapPool;
    data.matches.forEach(match => { delete match.map; });
    return data;
  }
  if (!Array.isArray(maps) || !maps.length || new Set(maps).size !== maps.length || maps.some(map => !MAP_POOLS[data.teamSize]?.includes(map))) throw Error('Select at least one available map for this tournament type.');
  data.mapPool = [...maps];
  let bag = [], previous;
  for (const match of orderedMatches(data.matches)) {
    if (!bag.length) {
      bag = shuffle(maps);
      if (bag.length > 1 && bag[0] === previous) [bag[0],bag[1]] = [bag[1],bag[0]];
    }
    match.map = bag.shift(); previous = match.map;
  }
  return data;
}
function repositorySettings(repository, branch, hostname='', pathname='/') {
  if (!repository && /^[a-z0-9-]+\.github\.io$/i.test(hostname)) {
    const owner=hostname.split('.')[0],project=pathname.split('/').filter(Boolean)[0];
    repository=owner+'/'+(project || hostname);
  }
  if (!repository || !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repository)) return null;
  const [owner,repo]=repository.split('/');
  return {owner,repo,branch:branch || 'main',api:'https://api.github.com/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repo)+'/contents/tournament.json'};
}
function randomIndex(length) {
  const range = 4294967296, limit = range - range % length;
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0] >= limit);
  return value[0] % length;
}
function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) { const j = randomIndex(i + 1); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
}
function soloDrawGroups(total, count) {
  if(!Number.isInteger(count) || count<1 || count>4 || !Number.isInteger(total) || total<count*2)throw Error('Choose 1–4 groups with at least two players per group before starting the draw.');
  return Array.from({length:count},(_,group)=>Array.from({length:Math.floor(total/count)+Number(group<total%count)},(_,slot)=>group+slot*count));
}
function doubleElimination(ids) {
  const matches=[];let sequence=0,number=0;
  const capacity=2**Math.ceil(Math.log2(ids.length));
  let seeds=[1,2];while(seeds.length<capacity)seeds=seeds.flatMap(seed=>[seed,seeds.length*2+1-seed]);
  let upper=seeds.map(seed=>ids[seed-1]?{team:ids[seed-1]}:null),lower=[];
  function pair(a,b,bracket,label,round){
    if(!a||!b)return {winner:a||b,loser:null};
    const id='de'+(++number);matches.push({id,round,bracket,label,sources:[a,b],result:null});return {winner:{winner:id},loser:{loser:id}};
  }
  let stage=0;
  while(upper.length>1){
    const next=[],drops=[],round=sequence++;
    for(let i=0;i<upper.length;i+=2){const game=pair(upper[i],upper[i+1],'upper','Winners · Round '+(stage+1),round);next.push(game.winner);drops.push(game.loser);}
    upper=next;
    if(stage===0){
      if(drops.length===1)lower=drops;
      else{const r=sequence++;for(let i=0;i<drops.length;i+=2)lower.push(pair(drops[i],drops[i+1],'lower','Losers · Round 1',r).winner);}
    }else{
      const r=sequence++;lower=lower.map((source,i)=>pair(source,drops[drops.length-1-i],'lower','Losers · Round '+(stage*2),r).winner);
      if(upper.length>1){const merged=[],r=sequence++;for(let i=0;i<lower.length;i+=2)merged.push(pair(lower[i],lower[i+1],'lower','Losers · Round '+(stage*2+1),r).winner);lower=merged;}
    }
    stage++;
  }
  for(let game=1;game<=3;game++)matches.push({id:'f'+game,round:sequence++,bracket:'final',seriesGame:game,label:'Grand final · Game '+game+(game===3?' · if needed':''),sources:[upper[0],lower[0]],result:null});
  return matches;
}
function bestOfThreeFinal(data){
  const next=structuredClone(data);
  if(next.format!=='double' || next.matches.some(m=>m.seriesGame))return next;
  const first=next.matches.find(m=>m.id==='f1'),finals=next.matches.filter(m=>m.bracket==='final' || m.resetOf);
  if(!first || finals.some(m=>m.result))throw Error('The grand final has already started. Keep its existing format.');
  next.matches=next.matches.filter(m=>!finals.includes(m));
  for(let game=1;game<=3;game++){const match={...structuredClone(first),id:'f'+game,round:first.round+game-1,seriesGame:game,label:'Grand final · Game '+game+(game===3?' · if needed':''),result:null};delete match.resetOf;next.matches.push(match);}
  delete next.resultRevisions;
  if(['f2','f3'].includes(next.activeMatchId))delete next.activeMatchId;
  return next;
}
function drawTeamMembers(players,size,total=players.length) {
  const count=total/size;
  return Array.from({length:count},(_,i)=>size>=5?players.filter((player,index)=>index%count===i):players.slice(i*size,(i+1)*size));
}
function makeTournament(players, size, template, groupOrder, groupCount = players.length / size < 6 ? 1 : 2, maps = MAP_POOLS[size], qualifiersPerGroup = 2, format = 'groups') {
  if (!validTeamSize(size,format) || players.length < size * 2 || players.length % size || new Set(players.map(p => p.id)).size !== players.length) throw Error('Select enough unique players for at least two complete teams.');
  if(!['groups','knockout','double','single'].includes(format))throw Error('Invalid tournament format.');
  if(format==='single' && (size<2 || players.length!==size*2))throw Error('Single Game needs exactly '+(size*2)+' players in two '+size+'v'+size+' teams (2v2–32v32 only).');
  if(format==='knockout' || format==='double' || format==='single')groupCount=0;
  const data = structuredClone(template);
  delete data.retiredPlayers;delete data.resultRevisions;delete data.autoHistoryId;delete data.customSession;delete data.verifiedRoster;delete data.discordEventId;delete data.activeMatchId;delete data.mapMethod;delete data.mapVeto;
  data.format=format;
  if(![1,2].includes(qualifiersPerGroup))throw Error('Choose Top 1 or Top 2 from each group.');
  if(groupCount && groupCount*qualifiersPerGroup<2)throw Error('Top 1 needs at least two groups to create a knockout stage.');
  data.qualifiersPerGroup=qualifiersPerGroup;
  data.teams = drawTeamMembers(players,size).map((members,i)=>({id:`t${i+1}`,name:`Team ${String(i+1).padStart(2,'0')}`,tag:String(i+1).padStart(2,'0'),players:members}));
  const ids = groupOrder || shuffle(data.teams.map(t => t.id));
  if (!Number.isInteger(groupCount) || groupCount < 0 || groupCount > 4 || ids.length < groupCount * 2) throw Error('Choose 0–4 groups, with at least two teams per group.');
  if (ids.length !== data.teams.length || new Set(ids).size !== ids.length || ids.some(id => !data.teams.some(t => t.id === id))) throw Error('Invalid team draw order.');
  let offset = 0;
  data.groups = Array.from({length:groupCount}, (_,i) => {
    const count = Math.floor(ids.length/groupCount) + Number(i < ids.length%groupCount);
    const teams = ids.slice(offset,offset+count); offset += count;
    return {id:String.fromCharCode(65+i),teams,tiebreakOrder:[]};
  });
  data.matches = data.groups.flatMap(group => roundRobinPairs(group.teams).map((teams,i) => ({ id: group.id.toLowerCase()+(i+1), group: group.id, teams, result: null })));
  if (data.groups.length === 1 && qualifiersPerGroup===2) data.matches.push({id:'f1',round:1,seeds:[['A',0],['A',1]],result:null});
  else if (data.groups.length === 2 && qualifiersPerGroup===2) data.matches.push({id:'s1',round:0,seeds:[['A',0],['B',1]],result:null},{id:'s2',round:0,seeds:[['B',0],['A',1]],result:null},{id:'f1',round:1,from:['s1','s2'],result:null});
  else {
    // Seed winners above runners-up. Empty seed slots advance as byes, not games.
    const entrants = groupCount ? Array.from({length:qualifiersPerGroup},(_,place)=>place).flatMap(place => data.groups.map(g => ({seed:[g.id,place]}))) : ids.map(team => ({team}));
    const capacity = 2 ** Math.ceil(Math.log2(entrants.length));
    let seeds = [1,2];
    while (seeds.length < capacity) seeds = seeds.flatMap(seed => [seed,seeds.length*2+1-seed]);
    let slots = seeds.map(seed => entrants[seed-1] || null), round = 0;
    while (slots.length > 1) {
      const next = [];
      for (let i=0;i<slots.length;i+=2) {
        const sources = slots.slice(i,i+2);
        if (sources.some(source => !source)) { next.push(sources.find(Boolean) || null); continue; }
        const id = slots.length === 2 ? 'f1' : `k${round+1}-${i/2+1}`;
        data.matches.push({id,round,sources,result:null}); next.push({winner:id});
      }
      slots = next; round++;
    }
  }
  if(format==='double')data.matches=doubleElimination(ids);
  if(format==='single')data.matches[0].label='Single Game · '+size+'v'+size;
  data.teamSize = size;
  data.mode = size === 1 ? '1v1' : size === 2 ? 'duos' : size === 3 ? 'trios' : size === 4 ? 'quads' : size===5 ? 'squads' : size+'v'+size;
  return assignMaps(data,maps);
}
function roundRobinPairs(teams) {
  if (teams.length === 4) return [[0,1],[2,3],[0,2],[1,3],[0,3],[1,2]].map(pair => pair.map(i => teams[i]));
  const ring = [...teams]; if (ring.length % 2) ring.push(null);
  const pairs = [];
  for (let round = 0; round < ring.length - 1; round++) {
    for (let i = 0; i < ring.length / 2; i++) if (ring[i] && ring[ring.length-1-i]) pairs.push([ring[i],ring[ring.length-1-i]]);
    ring.splice(1,0,ring.pop());
  }
  return pairs;
}
function orderedMatches(matches) {
  const groups = [...new Set(matches.filter(m => m.group).map(m => m.group))].sort();
  const lists = groups.map(group => matches.filter(m => m.group === group));
  const order = [];
  for (let i = 0; i < Math.max(0,...lists.map(list => list.length)); i++) for (const list of lists) if (list[i]) order.push(list[i]);
  return order.concat(matches.filter(m => !m.group && !m.skipped).sort((a,b) => a.round-b.round));
}
function resultPlayerStats(data,result) {
  const stats=rawPlayerStats(data,result);
  const guests=new Set([...data.teams.flatMap(t=>t.players||[]),...(data.retiredPlayers||[])].filter(p=>p.guest).map(p=>p.id));
  return Object.fromEntries(Object.entries(stats).filter(([id])=>!guests.has(id)));
}
function rawPlayerStats(data,result) {
  if(!result)return {};
  if(data.teamSize!==1 || result.importSource)return result.players || {};
  return Object.fromEntries(result.teams.map((teamId,i)=>{
    const player=result.lineups?.[teamId]?.[0] || data.teams.find(team=>team.id===teamId)?.players?.[0];
    if(!player)throw Error('A 1v1 result needs one player on each side.');
    return [player.id,{kills:result.scores[i],deaths:result.scores[1-i],assists:0}];
  }));
}
function playerTotals(data) {
  const totals = new Map([...data.teams.flatMap(t => (t.players || []).map(p=>({...p,team:t.name}))),...(data.retiredPlayers||[])].map(p=>[p.id,{...p,games:0,kills:0,deaths:0,assists:0}]));
  for (const match of data.matches) for (const [id, stats] of Object.entries(resultPlayerStats(data,match.result))) {
    const row = totals.get(id);
    if (row) { row.games++; for (const field of ['kills','deaths','assists']) row[field] += stats[field]; }
  }
  return [...totals.values()].filter(p=>!p.guest).sort((a,b) => b.kills-a.kills || a.deaths-b.deaths || a.name.localeCompare(b.name));
}
function award(title,icon,rule,rows,rank,metric,empty='Awaiting more matches') {
  function compare(a,b){const x=rank(a),y=rank(b);for(let i=0;i<x.length;i++){if(x[i]!==y[i])return x[i]>y[i]?-1:1;}return 0;}
  const sorted=[...rows].sort(compare),winners=sorted.length?sorted.filter(row=>compare(row,sorted[0])===0):[];
  return {title,icon,rule,winners,metric:winners.length?metric(winners[0]):empty};
}
function playerAwards(players) {
  const kd=row=>row.deaths?row.kills/row.deaths:row.kills?Infinity:0;
  return [
    award('MVP','👑','Highest kills per recorded game, then K/D.',players,r=>[r.kills/r.games,kd(r)],r=>(r.kills/r.games).toFixed(1)+' kills/game · '+(kd(r)===Infinity?'∞':kd(r).toFixed(2))+' K/D'),
    award('Top Fragger','🎯','Most total recorded kills.',players,r=>[r.kills],r=>r.kills+' kills'),
    award('Wingman','🤝','Most assists per recorded game.',players,r=>[r.assists/r.games],r=>(r.assists/r.games).toFixed(1)+' assists/game'),
    award('Respawn Regular','💀','Most deaths per recorded game.',players,r=>[r.deaths/r.games],r=>(r.deaths/r.games).toFixed(1)+' deaths/game')
  ];
}
function steamPlayerAwards(rows,minimum,{singleMatch=false}={}){
  const players=rows.filter(p=>p.games>=minimum);
  const kd=p=>p.deaths?p.kills/p.deaths:Infinity;
  const awards=[
    ...playerAwards(players),
    award('Damage Dealer','','Highest average damage per round.',players.filter(p=>p.adrCount>=minimum),
      p=>[p.adrSum/p.adrCount],p=>(p.adrSum/p.adrCount).toFixed(2)+' ADR'),
    award('Elite Operator','','Highest average Leetify rating.',players.filter(p=>p.leetifyCount>=minimum),
      p=>[p.leetifySum/p.leetifyCount],p=>(p.leetifySum>0?'+':'')+(100*p.leetifySum/p.leetifyCount).toFixed(2)+' Leetify rating'),
    award('The Executioner','','Highest overall kill-to-death ratio.',players.filter(p=>p.kills || p.deaths),
      p=>[kd(p)],p=>(p.deaths?kd(p).toFixed(2):'∞')+' K/D'),
    award('The Ace','','Most five-kill rounds.',players.filter(p=>p.aces>0),
      p=>[p.aces],p=>p.aces+(p.aces===1?' ace':' aces'),'Awaiting an ace')
  ];
  for(const [count,title] of [[4,'Quad Killer'],[3,'Triple Threat'],[2,'Double Trouble']]){
    const key='multi'+count+'k';
    awards.push(award(title,'','Most '+count+'-kill rounds.',players.filter(p=>p[key]>0),
      p=>[p[key]],p=>p[key]+' '+count+'K round'+(p[key]===1?'':'s'),'Awaiting a '+count+'K'));
  }
  awards.push(award('Survivor','',singleMatch?'Fewest deaths in this match.':'Fewest deaths per game.',
    players,p=>[-p.deaths/p.games],p=>singleMatch?p.deaths+(p.deaths===1?' death':' deaths'):
      (p.deaths/p.games).toFixed(1)+' deaths/game'));
  if(singleMatch)return awards;
  return awards.concat(
    award('Winner Winner','','Highest win percentage.',players.filter(p=>p.wins>0),p=>[p.wins/p.games],
      p=>Number((100*p.wins/p.games).toFixed(1))+'% wins','Awaiting a win'),
    award('Veteran','','Most games played.',players,p=>[p.games],p=>p.games+(p.games===1?' game':' games'))
  );
}
function tournamentAwards(data) {
  const totals=new Map(data.teams.map(team=>[team.id,{...team,games:0,wins:0,difference:0,streak:0,conceded:0,biggestWin:0,closeWins:0,giantWins:0}]));
  // Streaks follow fixture order, so correcting an older result recomputes them.
  for(const match of orderedMatches(data.matches)) {
    if(!match.result)continue;
    match.result.teams.forEach((id,i)=>{const row=totals.get(id);if(!row)return;
      const won=match.result.scores[i]>match.result.scores[1-i] || (match.result.scores[i]===match.result.scores[1-i] && match.result.tiebreakWinner===id);
      const margin=match.result.scores[i]-match.result.scores[1-i];
      row.conceded+=match.result.scores[1-i];
      if(won){row.biggestWin=Math.max(row.biggestWin,margin);if(margin<=2)row.closeWins++;}
      row.games++;row.wins+=Number(won);row.difference+=match.result.scores[i]-match.result.scores[1-i];row.streak=won?row.streak+1:0;
    });
  }
  const teams=[...totals.values()].filter(row=>row.games>=2),players=playerTotals(data).filter(row=>row.games>=2);
  // Recompute upset wins against current standings after every result correction.
  for(const match of data.matches) {
    if(!match.result)continue;
    match.result.teams.forEach((id,i)=>{
      const row=totals.get(id),opponent=totals.get(match.result.teams[1-i]);
      if(!row || !opponent || !row.games || !opponent.games)return;
      const won=match.result.scores[i]>match.result.scores[1-i] || (match.result.scores[i]===match.result.scores[1-i] && match.result.tiebreakWinner===id);
      const above=opponent.wins/opponent.games>row.wins/row.games || (opponent.wins/opponent.games===row.wins/row.games && opponent.difference>row.difference);
      if(won && above)row.giantWins++;
    });
  }
  const difference=row=>(row.difference>0?'+':'')+row.difference+' round difference';
  const winRate=row=>(100*row.wins/row.games).toFixed(0)+'% wins · '+difference(row);
  return {
    teams:[
      award('Top Dogs','🏆','Highest win rate, then round difference.',teams,r=>[r.wins/r.games,r.difference],winRate),
      award('On a Roll','🔥','Longest current winning streak in fixture order.',teams.filter(r=>r.streak>0),r=>[r.streak],r=>r.streak+' consecutive win'+(r.streak===1?'':'s'),teams.length?'No active winning streak':'Awaiting more matches'),
      award('Round Bullies','💥','Best rounds won minus rounds lost.',teams,r=>[r.difference],difference),
      award('Wooden Spoon','🥔','Lowest win rate, then worst round difference.',teams,r=>[-r.wins/r.games,-r.difference],winRate),
      award('Steamrollers','»','Biggest round margin in a single victory.',teams.filter(r=>r.biggestWin>0),r=>[r.biggestWin],r=>'Won by '+r.biggestWin+' rounds',teams.length?'No qualifying victories':'Awaiting more matches'),
      award('Nail-Biters','≈','Most wins decided by two rounds or fewer, including tiebreaks.',teams.filter(r=>r.closeWins>0),r=>[r.closeWins],r=>r.closeWins+' close win'+(r.closeWins===1?'':'s'),teams.length?'No close wins yet':'Awaiting more matches'),
      award('Brick Wall','▥','Fewest rounds conceded per completed game.',teams,r=>[-r.conceded/r.games],r=>(r.conceded/r.games).toFixed(1)+' rounds conceded/game'),
      award('Giant Slayers','⚔','Most wins against teams currently above them by win rate, then round difference.',teams.filter(r=>r.giantWins>0),r=>[r.giantWins],r=>r.giantWins+' win'+(r.giantWins===1?'':'s')+' against higher-ranked teams',teams.length?'No giant slayers yet':'Awaiting more matches')
    ],
    players:playerAwards(players)
  };
}
function updateHeaders(data, brand, banner) {
  if(typeof brand!=='string' || !brand.trim() || brand.trim().length>80 || typeof banner!=='string' || !banner.trim() || banner.trim().length>120) throw Error('Enter both headings: top header up to 80 characters and banner up to 120.');
  return {...data,headers:{...data.headers,brand:brand.trim(),banner:banner.trim()}};
}
// Keep cloud work separate from the legacy Mac polling loop on disk.
function openTracking(data){
  if(data.cloudSession){
    data.customSession=data.cloudSession;
    delete data.cloudSession;
  }
  for(const draw of data.savedDraws||[])if(draw.cloudMatchId){
    draw.leetifyMatchId=draw.cloudMatchId;
    delete draw.cloudMatchId;
  }
  return data;
}
function storeTracking(data){
  const next=structuredClone(data);
  // A Discord server password belongs only to the player's local join dialog.
  if(next.serverPassword && next.serverAddress)next.serverRequiresPassword=true;
  delete next.serverPassword;
  if(next.customSession){
    next.cloudSession=next.customSession;
    delete next.customSession;
  }
  for(const draw of next.savedDraws||[])if(draw.leetifyMatchId){
    draw.cloudMatchId=draw.leetifyMatchId;
    delete draw.leetifyMatchId;
  }
  return next;
}
function validateData(data, resolve) {
  if(data?.cloudSession || Array.isArray(data?.savedDraws))openTracking(data);
  if(data?.headers?.registrationTitle!==undefined && (typeof data.headers.registrationTitle!=='string' || data.headers.registrationTitle.length>80))throw Error('Registration heading must be up to 80 characters.');
  if(data?.headers?.registrationDescription!==undefined && (typeof data.headers.registrationDescription!=='string' || data.headers.registrationDescription.length>500))throw Error('Registration description must be up to 500 characters.');
  if(data?.discordEventId!==undefined && (typeof data.discordEventId!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(data.discordEventId)))throw Error('Invalid Discord event link.');
  if(data?.qualifiersPerGroup!==undefined && ![1,2].includes(data.qualifiersPerGroup))throw Error('Choose Top 1 or Top 2 from each group.');
  if(data?.leetifyProfiles!==undefined && (!data.leetifyProfiles || typeof data.leetifyProfiles!=='object' || Array.isArray(data.leetifyProfiles) || Object.entries(data.leetifyProfiles).some(([name,url])=>!name || name.length>80 || typeof url!=='string' || !/^https:\/\/leetify\.com\/app\/profile\/(?:[0-9]{17}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(url))))throw Error('Invalid Leetify profile links.');
  if(data?.gameProvider!==undefined && !['manual','faceit'].includes(data.gameProvider))throw Error('Invalid game platform.');
  if(data?.format!==undefined && !['groups','knockout','double','single'].includes(data.format))throw Error('Invalid tournament format.');
  if (data?.registrationEnabled !== undefined && typeof data.registrationEnabled !== 'boolean') throw Error('Registration setting must be enabled or disabled.');
  if (!data || typeof data.name !== 'string' || data.name.length > 100 || !Array.isArray(data.teams) || !Array.isArray(data.groups) || data.groups.length > 4 || !Array.isArray(data.matches)) throw Error('Invalid tournament structure.');
  if(data.savedPlayers!==undefined && (!Array.isArray(data.savedPlayers) || data.savedPlayers.some(name=>typeof name!=='string' || !name.trim() || name!==name.trim() || name.length>40 || /[\r\n]/.test(name)) || new Set(data.savedPlayers.map(name=>name.normalize('NFKC').toLocaleLowerCase('en'))).size!==data.savedPlayers.length || data.savedPlayers.join('\n').length>6000))throw Error('Invalid saved players.');
  if(data.serverAddress!==undefined && (typeof data.serverAddress!=='string' || data.serverAddress.length>253 || /[\s;\"'`]/.test(data.serverAddress)))throw Error('Invalid server address.');
  if(data.serverPassword!==undefined && (typeof data.serverPassword!=='string' || data.serverPassword.length>128 || /[;"\r\n\x00-\x1f]/.test(data.serverPassword)))throw Error('Invalid server password.');
  if(data.teams.some(t=>t.captainId!==undefined && !t.players?.some(p=>p.id===t.captainId)))throw Error('Captain must belong to their team.');
  if(data.teams.some(t=>(t.players || []).some(p=>p.rating!==undefined && (!Number.isInteger(p.rating) || p.rating<1 || p.rating>5))))throw Error('Player ratings must be from 1 to 5.');
  if (data.headers !== undefined) updateHeaders(data,data.headers?.brand,data.headers?.banner);
  if(data.format==='single' && ((!validTeamSize(data.teamSize,data.format) || data.teamSize<2) || data.teams.length!==2 || data.groups.length!==0 || data.matches.length!==1 || data.matches[0].id!=='f1'))throw Error('Single Game needs two complete teams and exactly one fixture.');
  if(data.history!==undefined){
    if(!Array.isArray(data.history) || new Set(data.history.map(e=>e?.id)).size!==data.history.length)throw Error('Invalid tournament history.');
    for(const entry of data.history){
      if(!entry || typeof entry.id!=='string' || !entry.id || typeof entry.title!=='string' || !entry.title.trim() || entry.title.length>120 || typeof entry.archivedAt!=='string' || !Number.isFinite(Date.parse(entry.archivedAt)) || !entry.tournament || entry.tournament.history!==undefined || entry.tournament.activeMatchId!==undefined)throw Error('Invalid archived cup.');
      validateData(entry.tournament,resolve);
      const state=resolve(entry.tournament),first=state.matches.find(m=>m.id==='f1');
      const final=state.final;
      if(entry.partial===true){
        if(!state.matches.some(m=>m.result))throw Error('An archived draw needs a result.');
        continue;
      }
      if(!final?.winner || state.matches.some(m=>!m.skipped && !m.result))throw Error('Archived cups must be complete.');
    }
  }
  if(data.activeMatchId!==undefined){const active=resolve(data).matches.find(m=>m.id===data.activeMatchId);if(!active || active.result || active.skipped || !active.ids.every(Boolean))throw Error('The playing fixture must be ready and unfinished.');}
  if (!data.teams.length && !data.groups.length && !data.matches.length && data.mapPool === undefined) return data;
  if (data.teams.length < 2) throw Error('Invalid tournament structure.');
  const teamIds = data.teams.map(t => t.id);
  if (data.mapPool !== undefined && (!Array.isArray(data.mapPool) || !data.mapPool.length || new Set(data.mapPool).size !== data.mapPool.length || data.mapPool.some(map => !MAP_POOLS[data.teamSize]?.includes(map)) || data.matches.some(match => !data.mapPool.includes(match.map)))) throw Error('Fixtures must use maps from the selected tournament map pool.');
  if (data.mapPool === undefined && data.matches.some(match => match.map !== undefined)) throw Error('A selected map pool is required for fixture maps.');
  if (new Set(teamIds).size !== teamIds.length || data.teams.some(t => typeof t.name !== 'string' || !t.name.trim() || t.name.length > 60)) throw Error('Invalid team names or IDs.');
  const assigned = data.groups.flatMap(g => g.teams);
  if (data.groups.length && (assigned.length !== teamIds.length || new Set(assigned).size !== teamIds.length || assigned.some(id => !teamIds.includes(id)) || data.groups.some(g => g.teams.length < 2))) throw Error('Each team must belong to one group.');
  if (new Set(data.matches.map(m => m.id)).size !== data.matches.length) throw Error('Duplicate match IDs.');
  for (const group of data.groups) {
    const games = data.matches.filter(m => m.group === group.id);
    const pairs = games.map(m => [...m.teams].sort().join('|'));
    if (games.length !== group.teams.length*(group.teams.length-1)/2 || new Set(pairs).size !== pairs.length || games.some(m => m.teams.length !== 2 || m.teams[0] === m.teams[1] || m.teams.some(id => !group.teams.includes(id)))) throw Error('Invalid round-robin schedule.');
  }
  const players = data.teams.flatMap(t => t.players || []);
  if(data.retiredPlayers!==undefined && (!Array.isArray(data.retiredPlayers) || data.retiredPlayers.some(p=>!p || typeof p.id!=='string' || typeof p.name!=='string' || !p.name.trim() || p.name.length>40 || !teamIds.includes(p.teamId)) || new Set([...players,...data.retiredPlayers].map(p=>p.id)).size!==players.length+data.retiredPlayers.length))throw Error('Invalid substituted player history.');
  if (players.length && (!validTeamSize(data.teamSize,data.format) || data.teams.some(t => t.players?.length !== data.teamSize) || new Set(players.map(p => p.id)).size !== players.length || players.some(p => typeof p.name !== 'string' || !p.name.trim() || p.name.length > 40))) throw Error('Invalid player rosters.');
  const state = resolve(data);
  if (orderedMatches(state.matches).some(m => !m)) throw Error('Missing scheduled match.');
  for (const match of state.matches) {
    if(match.result?.lineups){
      const known=[...players,...(data.retiredPlayers||[])];
      if(typeof match.result.lineups!=='object' || Object.keys(match.result.lineups).length!==2 || match.ids.some(id=>!Array.isArray(match.result.lineups[id]) || match.result.lineups[id].length!==data.teamSize || match.result.lineups[id].some(p=>!known.some(k=>k.id===p.id && k.name===p.name))))throw Error('Invalid historical match lineup.');
    }
    const eligible = match.result?.lineups?match.ids.flatMap(id=>(match.result.lineups[id]||[]).map(p=>p.id)):data.teams.filter(t => match.ids.includes(t.id)).flatMap(t => (t.players || []).map(p => p.id));
    for (const [id, stats] of Object.entries(match.result?.players || {})) {
      if (!eligible.includes(id) || ['kills','deaths','assists'].some(f => !Number.isSafeInteger(stats[f]) || stats[f] < 0 || stats[f] > 999)) throw Error('Player stats must belong to this match and be whole numbers from 0 to 999.');
    }
  }
  return data;
}
function trackPublishedSingle(data,resolve,at=new Date().toISOString()){
  if(data.format!=='single' || data.gameProvider==='faceit' || !data.discordEventId ||
    !data.verifiedRoster || data.customSession || data.matches.length!==1)return false;
  const state=resolve(data),match=state.matches[0];
  if(!match.map || match.result || !match.ids.every(id=>state.teams.has(id)))return false;
  const teams=match.ids.map(id=>state.teams.get(id).players);
  const ids=teams.map(team=>team.map(p=>p.guest?null:
    Object.hasOwn(data.verifiedRoster,p.name)?data.verifiedRoster[p.name]:undefined));
  const tracked=ids.flat().filter(id=>id!==null);
  if(!tracked.length || tracked.some(id=>typeof id!=='string' || !/^[a-f0-9-]{36}$/.test(id)) ||
     new Set(tracked).size!==tracked.length)return false;
  data.activeMatchId=match.id;
  data.customSession={id:crypto.randomUUID(),at,fixture:match.id,map:match.map,ids,slots:teams.map(t=>t.map(p=>p.id))};
  return true;
}
// Publishing or editing the lineup is not confirmation that a game has begun.
function prepareUpcomingSingle(data){
  if(data.format!=='single')return;
  if(data.matches.some(m=>m.result))throw Error('Create a rematch before changing a completed match.');
  delete data.activeMatchId;
  delete data.confirmedAt;
  delete data.customSession;
  delete data.autoHistoryId;
  delete data.resultRevisions;
  for(const match of data.matches)delete match.hiddenFromTimeline;
}
function confirmSingle(data,resolve,at=new Date().toISOString()){
  const match=data.matches[0];
  if(data.format!=='single' || data.matches.length!==1 || !match?.map || match.result || data.activeMatchId || data.customSession)
    throw Error('Only an upcoming single match with a selected map can be confirmed.');
  const next=structuredClone(data);
  if(!trackPublishedSingle(next,resolve,at)){next.activeMatchId=match.id;next.confirmedAt=at;}
  return next;
}
// Keep one result snapshot per competition, including after corrections.
function updateGameHistory(data,resolve){
  const state=resolve(data);
  const played=state.matches.filter(m=>m.result && !m.skipped);
  const previous=(data.history||[]).filter(e=>e.id!==data.autoHistoryId);
  if(!played.length){
    if(data.autoHistoryId)data.history=previous;
    delete data.autoHistoryId;
    return;
  }
  data.autoHistoryId??=crypto.randomUUID();
  const snapshot={...data};
  for(const key of ['history','savedDraws','pendingGames','confirmedAt','autoHistoryId','activeMatchId','customSession','resultRevisions','serverAddress','serverPassword','serverSetupAt','serverSyncDisabled','serverRequiresPassword','leetifyProfiles','importAliases','verifiedRoster','savedPlayers'])delete snapshot[key];
  const partial=!state.final?.winner || state.matches.some(m=>!m.skipped && !m.result);
  const title=(data.headers?.banner || data.name || 'Game')+(data.format==='single'?' · '+(played[0].map||'Single game'):'');
  data.history=[...previous,{id:data.autoHistoryId,title:title.slice(0,120),archivedAt:new Date().toISOString(),partial,tournament:structuredClone(snapshot)}];
}
function applyResult(data, id, result, resolve) {
  const next = structuredClone(data);
  next.resultRevisions=[...(data.resultRevisions||[]),{fixtureId:id,at:new Date().toISOString(),matches:data.matches.map(m=>({id:m.id,result:structuredClone(m.result||null)})),...(data.activeMatchId?{activeMatchId:data.activeMatchId}:{})}].slice(-10);
  const recordedAt=result.recordedAt || data.matches.find(m=>m.id===id)?.result?.recordedAt || new Date().toISOString();
  const savedResult={...result,recordedAt,...(!result.lineups && data.retiredPlayers?.length?{lineups:Object.fromEntries(result.teams.map(teamId=>[teamId,structuredClone(data.teams.find(t=>t.id===teamId).players)]))}:{})};
  next.matches.find(m => m.id === id).result = {...savedResult,players:resultPlayerStats(data,savedResult)};
  // Recompute later participants. Keep valid results; clear only stale descendants.
  const oldPlayoffs = next.matches.filter(m => !m.group).map(m => [m.id,m.result]);
  next.matches.filter(m => !m.group).forEach(m => { m.result = null; });
  const cleared = [];
  for (const [matchId, old] of oldPlayoffs) {
    if (!old) continue;
    const ids = resolve(next).matches.find(m => m.id === matchId).ids;
    if (old.teams.every((team,i) => team === ids[i])) next.matches.find(m => m.id === matchId).result = old;
    else cleared.push(matchId);
  }
  if(next.activeMatchId){const active=resolve(next).matches.find(m=>m.id===next.activeMatchId);if(!active || active.result || active.skipped || !active.ids.every(Boolean))delete next.activeMatchId;}
  updateGameHistory(next,resolve);
  validateData(next, resolve);
  return { next, cleared };
}
function undoResultChange(data,resolve){
  const next=structuredClone(data),revision=next.resultRevisions?.pop();if(!revision)throw Error('No result change to undo.');
  if(revision.matches.length!==next.matches.length || revision.matches.some(m=>!next.matches.some(n=>n.id===m.id)))throw Error('The fixture structure has changed.');
  revision.matches.forEach(old=>{next.matches.find(m=>m.id===old.id).result=old.result;});delete next.activeMatchId;if(revision.activeMatchId)next.activeMatchId=revision.activeMatchId;updateGameHistory(next,resolve);validateData(next,resolve);return next;
}
function emptyTournament(data) { return {...(data.pendingGames?{pendingGames:structuredClone(data.pendingGames)}:{}),...(data.savedDraws?{savedDraws:structuredClone(data.savedDraws)}:{}),...(data.leetifyProfiles?{leetifyProfiles:structuredClone(data.leetifyProfiles)}:{}),...(data.importAliases?{importAliases:structuredClone(data.importAliases)}:{}),...(data.gameProvider?{gameProvider:data.gameProvider}:{}),...(data.savedPlayers!==undefined?{savedPlayers:structuredClone(data.savedPlayers)}:{}),...(data.serverAddress?{serverAddress:data.serverAddress}:{}),name:data.name,teams:[],groups:[],matches:[],...(data.history?{history:structuredClone(data.history)}:{}),...(data.headers?{headers:structuredClone(data.headers)}:{}),...(data.registrationEnabled!==undefined?{registrationEnabled:data.registrationEnabled}:{})}; }
// A new single draw clears the previous server and session. Only their
// connection metadata can be ignored when checking for concurrent changes.
function sameDrawBase(before,latest){
  function comparable(data){
    const copy=structuredClone(data);
    for(const field of ['serverAddress','serverRequiresPassword','serverSyncDisabled'])delete copy[field];
    // Discord also aligns the tracking start with the connection timestamp.
    const session=copy.customSession;
    if(session){
      if(session.discordConnectedAt && session.at===session.discordConnectedAt)session.at=before.customSession?.at;
      delete session.discordConnectedAt;
    }
    return JSON.stringify(copy);
  }
  return before.format==='single' && latest.format==='single' && comparable(before)===comparable(latest);
}
async function saveTournamentFile({request,readData,base,sha,body,replacingSingle}){
  try{return await request('PUT',{...body,sha});}
  catch(error){
    if(!replacingSingle || error.status!==409)throw error;
    const file=await request('GET');
    if(file.sha===sha || !sameDrawBase(base,readData(file)))throw error;
    return request('PUT',{...body,sha:file.sha});
  }
}
function drawPublishReason(draw,state) {
  if(!state.connected)return 'Connect as organiser to publish teams.';
  if(state.busy)return 'Wait for the current save to finish.';
  if(state.spinning)return 'Wait for the current spin to finish.';
  if(!draw)return 'Complete the player draw with valid tournament settings before publishing.';
  if(draw.teamSize!==state.teamSize || draw.format!==state.format)return 'Tournament settings changed. Reset the draw and create teams again.';
  if(draw.groups.length!==state.groups || draw.qualifiersPerGroup!==state.qualifiers)return 'Review the group count and qualifiers outside expanded view.';
  if(state.teamSize!==1 && !state.maps.length)return 'Select at least one fixture map outside expanded view.';
  if(draw.format==='single' && !state.drawnMap)return 'Choose a map selection method, confirm it, then select the match map before publishing.';
  return '';
}
if (typeof module !== 'undefined') module.exports = { sameDrawBase, saveTournamentFile, openTracking, storeTracking, prepareUpcomingSingle, confirmSingle, steamPlayerAwards, trackPublishedSingle, bestOfThreeFinal, undoResultChange, drawPublishReason, makeTournament, orderedMatches, playerTotals, validateData, applyResult, MAP_POOLS, assignMaps, emptyTournament, tournamentAwards, updateHeaders, repositorySettings, soloDrawGroups, drawTeamMembers };
if (typeof document !== 'undefined') (() => {
  const $ = id => document.getElementById(id);
  const repository=repositorySettings(document.querySelector('meta[name=dashboard-repository]')?.content,document.querySelector('meta[name=dashboard-branch]')?.content,location.hostname,location.pathname);
  const localPreview=location.protocol==='file:' || ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const previewKey='friends-cup.local-tournament';
  const isOrganiser=()=>Boolean(token);
  const project=document.querySelector('meta[name="custom-archive"]')?.content;
  const dashboard=project+'/functions/v1/dashboard/';
  const api=dashboard+'tournament.json';
  let current = openTracking(structuredClone(TOURNAMENT)), token = '', fileSha = '', busy = false;
  function loadPreview(){
    const saved=localStorage.getItem(previewKey);
    return saved?validateData(JSON.parse(saved),resolveTournament):openTracking(structuredClone(TOURNAMENT));
  }
  if(localPreview){
    try { current=loadPreview(); } catch { /* Start with the bundled tournament. */ }
  }
  $('game-provider').value=current.gameProvider || 'manual';
  let setupUI=null,featureUI=null,gameNightUI=null,discordEventUI=null,loadedDiscordEvent=null,customPlayerNames='',rematchSource=null;
  let skippingAnimation=false;
  let lastPick=null;
  let drawnMap=null,manualAssignments=[],manualNames=[],autoSpinTimer=null,captainDraft=null,rosterPlan=null;
  let pool = [], remaining = [], selected = [], draw = null, spinning = false, locked = false, drawOrder = [];
  const tokenStorageKey = 'friends-cup.organiser-token.'+(repository?repository.owner+'/'+repository.repo:'unconfigured');
  try { localStorage.removeItem(tokenStorageKey); sessionStorage.removeItem(tokenStorageKey); } catch {}
  const sessionKey='friends-cup.admin.'+project;
  const say = text => { $('connection-status').textContent = text; if($('options-dialog').open)$('options-status').textContent=text; };
  const announce = (text, isError = false) => {
    const status=$('draw-announcement');
    status.toggleAttribute('data-draw-error',isError);
    status.textContent=text;
  };
  function queueAutoSpin(delay=2000){
    clearTimeout(autoSpinTimer);autoSpinTimer=null;
    if(!$('auto-spin').checked || !isOrganiser() || $('spin').disabled)return;
    autoSpinTimer=setTimeout(()=>{autoSpinTimer=null;if($('auto-spin').checked && isOrganiser() && !$('spin').disabled)$('spin').click();},delay);
  }
  function stopAutoSpin(){clearTimeout(autoSpinTimer);autoSpinTimer=null;$('auto-spin').checked=false;}
  $('auto-spin').onchange=()=>queueAutoSpin(0);
  function controls() {
    if(discordEventUI)loadedDiscordEvent=discordEventUI.getSelectedEvent();
    discordEventUI?.render();
    $('custom-saved-players').hidden=$('game-source').value==='discord';
    $('custom-player-entry').hidden=$('game-source').value==='discord';
    const playerSize=Number($('team-size').value),playerFormat=$('tournament-format').value;
    const playerFormatLabel=playerFormat==='single'?'Single Game':playerFormat==='double'?'Double elimination':playerFormat==='knockout' || Number($('group-count').value)===0?'Knockout':'Groups → playoffs';
    $('player-game-type').textContent=playerSize+'v'+playerSize+' · '+playerFormatLabel;
    $('player-game-context').textContent=(loadedDiscordEvent?.title || 'Custom game')+' · '+(playerFormat==='single'?(playerSize*2)+' players required':'At least '+(playerSize*2)+' players · Complete teams');
    $('player-pool-heading').textContent=loadedDiscordEvent?'Event players':'Player pool';
    $('setup-player-selection').hidden=locked;
    $('player-pool-help').textContent=loadedDiscordEvent?'Select who is playing below, then confirm your players.':'Choose who is playing this time. Add saved players above or enter names below, then load the pool and select your players.';
    const mapCandidates=gameNightUI?.mapCandidates() || [];
    $('skip-animation').disabled=busy || spinning || skippingAnimation || !isOrganiser() || (!remaining.length && !(draw?.format==='single' && !drawnMap && mapCandidates.length)) || (remaining.length>0 && ['manual','captains'].includes($('team-creation').value));
    const manual=$('team-creation').value==='manual';
    const captains=$('team-creation').value==='captains';
    $('captain-case-panel').hidden=!captains || !locked;
    const selectingMap=draw?.format==='single' && !remaining.length;
    const mapSelected=!!(selectingMap && drawnMap);
    $('draw-stage').classList.toggle('map-result-selected',mapSelected);
    $('player-reveal').hidden=!!selectingMap && !mapSelected;
    document.querySelector('.wheel-panel').hidden=(captains && (!draw || draw.format!=='single')) || (selectingMap && !mapSelected && !mapCandidates.length);
    $('draw-animation').closest('label').hidden=selectingMap || (captains && !draw);
    $('draw-stage').classList.toggle('captain-style',captains);
    $('captain-choices').querySelectorAll('select,button').forEach(input=>{input.disabled=busy || spinning || !!captainDraft || !isOrganiser();});
    $('captain-case-grid').querySelectorAll('button').forEach((button,i)=>{button.disabled=busy || spinning || !isOrganiser() || !!captainDraft?.cases[i].opened;});
    $('team-creation').disabled=busy || locked;
    $('start-draw').hidden=locked;
    $('reset-draw').hidden=!locked;
    $('start-draw').textContent='Start team creation';
    $('manual-teams').hidden=!manual || !locked || !manualAssignments.length;
    $('manual-team-list').querySelectorAll('input,select').forEach(input=>{input.disabled=busy || !isOrganiser();});
    $('use-manual-teams').disabled=busy || !isOrganiser() || manualAssignments.some(id=>!id) || !manualAssignments.length || new Set(manualAssignments).size!==manualAssignments.length;
    const planning=locked && !!rosterPlan && !draw;
    const rivalryPlanning=planning && $('team-creation').value==='rivalry';
    const revealPanel=$('roster-reveal');
    const anchor=rivalryPlanning?$('captain-case-panel'):$('manual-teams');
    if(revealPanel.nextElementSibling!==anchor)anchor.before(revealPanel);
    revealPanel.hidden=!planning;
    $('draw-stage').classList.toggle('rivalry-planning',rivalryPlanning);
    $('draw-stage').hidden=!locked || (planning && !rivalryPlanning) || (manual && (!draw || draw.format!=='single'));
    $('draw-panel').classList.toggle('live-draw',locked && !$('draw-stage').hidden);
    $('reset-edit-draw').disabled=busy || spinning || skippingAnimation;
    $('undo-player-pick').hidden=!locked || !lastPick || !!draw?.mapMethod;
    $('undo-player-pick').disabled=!isOrganiser() || busy || spinning || skippingAnimation;
    $('back-live-draw').disabled=$('reset-edit-draw').disabled;
    $('draw-stage').classList.toggle('manual-map',manual);
    document.querySelector('.draw-roster').hidden=manual && !selectingMap;
    $('draft-swap-help').hidden=!selectingMap;
    const canSwap=selectingMap && isOrganiser() && !busy && !spinning && !skippingAnimation;
    $('draw-teams').querySelectorAll('.draft-swap-player').forEach(button=>{
      button.disabled=!canSwap;
      button.draggable=canSwap;
    });
    $('draw-animation').disabled=busy || spinning;
    $('case-reel').setAttribute('aria-label',draw?.format==='single' && !remaining.length?'Map selection case reel':'Player selection case reel');
    $('open-options').hidden = !isOrganiser();
    $('open-waiting-screen').hidden = !isOrganiser();
    $('open-login').hidden = isOrganiser();
    $('open-login').disabled = busy;
    $('open-options').disabled = busy;
    $('save-options').disabled = busy || !isOrganiser();
    $('options-form').hidden = !isOrganiser();

    $('tab-team-setup').hidden = !isOrganiser();
    $('tab-manage-players').hidden = !isOrganiser();
    $('tab-fixture-import').hidden = !isOrganiser();
    $('admin-menu').hidden = !isOrganiser();
    const matchLink=new URLSearchParams(location.search);const viewingMatch=matchLink.get('connect')==='1' && matchLink.get('event')===current.discordEventId;
    const hideTournament=current.registrationEnabled!==false && !isOrganiser() && !viewingMatch;
    ['leaderboard','fixtures','history'].forEach(name=>{$('tab-'+name).hidden=hideTournament;});
    document.querySelector('.overview').hidden=hideTournament;
    const active=tabs.find(tab=>tab.getAttribute('aria-selected')==='true');
    if(active?.hidden && active!==$('tab-team-setup'))selectTab(defaultTab(),false,false);
    if (!isOrganiser() && $('tab-team-setup').getAttribute('aria-selected') === 'true') selectTab(defaultTab());
    $('connected-setup').hidden = !isOrganiser();
    $('team-setup-locked').hidden = isOrganiser();
    $('qualifiers-per-group').disabled = busy || spinning || (locked && !draw) || Number($('group-count').value)===0;
    $('tournament-format').disabled=busy || locked;
    $('group-count').closest('label').hidden=$('tournament-format').value!=='groups';
    $('qualifiers-per-group').closest('label').hidden=$('tournament-format').value!=='groups';
    $('double-note').hidden=$('tournament-format').value!=='double';
    $('single-match-note').hidden=$('tournament-format').value!=='single';
    $('format-preview').hidden=!locked || !draw || $('tournament-format').value==='single';
    $('draw-fixtures').hidden=!locked || !draw || $('tournament-format').value==='single';
    $('group-count').disabled = busy || spinning || (!!captainDraft && !draw) || (locked && Number($('team-size').value)===1);
    $('map-options').querySelectorAll('input').forEach(input=>{input.disabled=busy || spinning || (!!captainDraft && !draw);});
    $('disconnect').hidden = !token;
    $('connect-form').querySelector('button').disabled = busy || isOrganiser() || !repository;
    $('refresh-data').disabled = busy;
    $('clear-tournament').disabled = busy || spinning || !isOrganiser();
    const mapPending=draw?.format==='single' && !remaining.length && !drawnMap;
    const spinActions=document.querySelector('.spin-actions');
    spinActions.hidden=document.querySelector('.wheel-panel').hidden || (!remaining.length && !mapPending);
    $('skip-animation').textContent=mapPending?'Skip map animation':'Skip animation & assign teams';
    $('spin').textContent=mapPending?(draw.mapMethod==='player-vote'?'Open finalist reel':'Spin for map'):'Spin for next player';
    $('wheel').setAttribute('aria-label',selectingMap?'Map selection wheel':'Player selection wheel');
    $('spin').disabled = (captains && (!draw || remaining.length>0)) || busy || spinning || (!remaining.length && !mapPending) || (mapPending && !mapCandidates.length);
    $('disconnect').disabled = busy;

    const publishReason=drawPublishReason(draw,{busy,spinning,connected:isOrganiser(),drawnMap,format:$('tournament-format').value,groups:Number($('group-count').value),qualifiers:Number($('qualifiers-per-group').value),teamSize:Number($('team-size').value),maps:selectedMaps()});
    $('publish-draw').disabled=!!publishReason;$('publish-expanded').disabled=!!publishReason;
    $('publish-draw').hidden=!locked || !manual || draw?.format==='single';$('publish-status').hidden=$('publish-draw').hidden;
    const publishActions=$('publish-expanded').parentElement;
    publishActions.hidden=!draw;
    publishActions.title=publishReason;
    $('publish-status').textContent=publishReason || 'Teams are ready to publish.';
    $('publish-expanded-status').textContent=spinning ? '' : mapPending && !busy && draw.mapMethod ? '' : publishReason;
    document.querySelectorAll('.result-form button, .tie-form button, #fixture-platform select').forEach(b => { b.disabled = busy || !isOrganiser(); });
    document.querySelectorAll('.fixture-import,#fixture-platform,#import-centre').forEach(el=>el.hidden=!isOrganiser());featureUI?.controls();gameNightUI?.controls();setupUI?.render();queueAutoSpin();
  }
  async function request(method, body, credential = token) {
    if(!repository)throw Error('Repository not configured. Deploy with the included GitHub Actions workflow, or set GITHUB_REPOSITORY and GITHUB_REF_NAME when building.');
    const response = await fetch(api + (method === 'GET' ? '?ref='+encodeURIComponent(repository.branch) : ''), { method, cache:'no-store', headers: {Accept:'application/vnd.github+json',Authorization:`Bearer ${credential}`,'Content-Type':'application/json'}, ...(body ? {body:JSON.stringify(body)} : {}) });
    if (!response.ok) {
      if (response.status === 409 || response.status === 422) throw Object.assign(Error('The saved tournament changed. Reload the latest saved tournament before publishing again.'),{status:response.status});
      if ([401,403,404].includes(response.status)) {const error=Error('Admin access denied. Please log in again.');error.status=response.status;throw error;}
      throw Error(`GitHub could not save or load this tournament (${response.status}). Try again.`);
    }
    return response.json();
  }
  const decode = content => new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g,'')),c=>c.charCodeAt(0)));
  const encode = data => btoa(Array.from(new TextEncoder().encode(JSON.stringify(storeTracking(data),null,2)+'\n'),b=>String.fromCharCode(b)).join(''));
  async function publish(next, message, newDraw=false) {
    if (!isOrganiser() || busy) throw Error('Connect as organiser before publishing.');
    if(next.discordEventId && next.verifiedRoster){
      for(const p of next.teams.flatMap(t=>t.players))if(next.verifiedRoster[p.name]===null)p.guest=true;
    }
    if(newDraw){
      if(current.pendingGames)next.pendingGames=structuredClone(current.pendingGames);
      prepareUpcomingSingle(next);
      if(next.format==='single'){
        next.serverSetupAt=new Date().toISOString();
        next.serverAddress='';
        delete next.serverPassword;
        delete next.serverSyncDisabled;
        delete next.serverRequiresPassword;
      }
    }
    if(next.activeMatchId){const active=resolveTournament(next).matches.find(m=>m.id===next.activeMatchId);if(!active || active.result || active.skipped || !active.ids.every(Boolean))delete next.activeMatchId;}
    if(next.customSession && (next.customSession.fixture!==next.activeMatchId || next.gameProvider==='faceit'))delete next.customSession;
    validateData(next, resolveTournament);
    busy = true; controls(); say(localPreview?'Saving to this browser…':'Saving to GitHub…');
    try {
      if(localPreview){
        localStorage.setItem(previewKey,JSON.stringify(next));
        current=next;
        renderAll();
        say('Preview saved in this browser.');
        return;
      }
      const saved=await saveTournamentFile({
        request,base:current,sha:fileSha,body:{message,content:encode(next),branch:repository.branch},
        readData:file=>validateData(JSON.parse(decode(file.content)),resolveTournament),
        replacingSingle:newDraw && next.format==='single' && !next.customSession && !next.serverAddress
      });
      if(saved.pendingGames)next.pendingGames=saved.pendingGames;
      if(saved.savedDraws)next.savedDraws=openTracking({savedDraws:saved.savedDraws}).savedDraws;
      fileSha = saved.content.sha; current = next; renderAll();
      document.querySelector('main').classList.remove('result-saved');void document.querySelector('main').offsetWidth;document.querySelector('main').classList.add('result-saved');
      say('Saved to GitHub. Your stats are updated here; the public site updates after deployment, usually within a minute.');
    } catch(error) { say(error.message); throw error; }
    finally { busy = false; controls(); }
  }
  let historyAdmin=false, refreshTimer;
  async function authRequest(route,body,credential){
    const response=await fetch(dashboard+route,{
      method:body?'POST':'GET',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json',...(credential?{Authorization:'Bearer '+credential}:{})},
      body:body && JSON.stringify(body)
    });
    if(!response.ok)throw Error(response.status===429?'Too many attempts. Try again later.':
      response.status===401?'Invalid username or password.':'Admin service unavailable. Try again later.');
    return response.json();
  }
  async function checkHistoryAdmin(credential){
    try{return !!credential && (await authRequest('session',null,credential)).admin===true;}
    catch{return false;}
  }
  function forget(){
    clearTimeout(refreshTimer);
    token=''; historyAdmin=false; fileSha='';
    try{sessionStorage.removeItem(sessionKey);}catch{}
  }
  function remember(session){
    token=session.access_token;
    historyAdmin=true;
    session.expiresAt ??= Date.now()+session.expires_in*1000;
    try{sessionStorage.setItem(sessionKey,JSON.stringify(session));}catch{}
    refreshTimer=setTimeout(async()=>{
      try{
        const next=await authRequest('refresh',{refresh_token:session.refresh_token});
        if(token===session.access_token)remember(next);
      }catch{
        if(token===session.access_token){forget();location.reload();}
      }
    },Math.max(0,session.expiresAt-Date.now()-60000));
  }
  async function connect(saved){
    busy=true; controls();
    try{
      let session=saved;
      if(!session){
        const password=$('login-password').value;
        $('login-password').value='';
        session=await authRequest('login',{username:$('login-user').value.trim(),password});
      }else if(session.expiresAt<Date.now()+60000){
        session=await authRequest('refresh',{refresh_token:session.refresh_token});
      }
      const file=await request('GET',null,session.access_token);
      current=validateData(JSON.parse(decode(file.content)),resolveTournament);
      fileSha=file.sha;
      remember(session);
      renderAll();
      $('login-dialog').close();
      say('Logged in as admin.');
    }catch(error){
      forget();
      if(saved)say('Please log in again.');
      else $('login-status').textContent=error.message;
    }finally{busy=false; controls();}
  }
  $('open-login').onclick=()=>{
    if(busy || token)return;
    $('login-status').textContent='';
    $('login-dialog').showModal();
  };
  $('close-login').onclick=()=>$('login-dialog').close();
  $('login-dialog').onclose=()=>$('connect-form').reset();
  $('connect-form').onsubmit=event=>{
    event.preventDefault();
    if(busy || token)return;
    if(!project || !repository){$('login-status').textContent='Login requires the deployed site.';return;}
    $('login-status').textContent='Logging in…';
    void connect();
  };
  $('disconnect').onclick=async()=>{
    const credential=token;
    stopAutoSpin(); forget(); busy=true; controls();
    try{await authRequest('logout',{},credential);}
    catch{alert('Signed out of this tab. Server logout could not be confirmed.');}
    location.reload();
  };
  $('refresh-data').onclick = async () => {
    if (busy || !confirm('Reload saved data? Any unsaved score entries will be discarded. The wheel draw is kept.')) return;
    await reloadTournament();
  };
  async function reloadTournament() {
    busy = true; controls();
    try {
      if(localPreview)current=loadPreview();
      else if (token) { const file = await request('GET'); current = validateData(JSON.parse(decode(file.content)),resolveTournament); fileSha = file.sha; }
      else { const response = await fetch(`tournament.json?v=${Date.now()}`,{cache:'no-store'}); if (!response.ok) throw Error('Could not reload the tournament.'); current = validateData(await response.json(),resolveTournament); }
      renderAll(); say(localPreview?'Local preview loaded.':token ? 'Latest repository data loaded.' : 'Latest deployed tournament loaded.');
      return true;
    } catch(error) { say(error.message); return false; } finally { busy = false; controls(); }
  };
  function renderAll() {
    queueMicrotask(syncWatchScreen);
    if(typeof customArchive!=='undefined')customArchive?.setTournament(current,openHistoryMatch);
    renderTournament(current); renderAwards(); renderSchedule(); renderTies(); controls();
    featureUI?.render(current);gameNightUI?.render();
    const registrationOpen=current.registrationEnabled!==false;
    $('tab-register').hidden=!registrationOpen;
    document.body.classList.toggle('registration-mode',registrationOpen);
    if(registrationOpen){
      $('broadcast-status').textContent='REGISTRATION OPEN';
      $('broadcast-status').dataset.state='registration';
    }
    $('registration-submit').disabled=!registrationOpen || registrationSubmitting;
    const activeTab=tabs.find(tab=>tab.getAttribute('aria-selected')==='true');
    if(!activeTab || activeTab.hidden)selectTab(defaultTab(),false,false);
    $('option-brand').value=current.headers?.brand || current.name;
    $('option-banner').value=current.headers?.banner || current.name;
    $('option-registration-title').value=current.headers?.registrationTitle || 'Register to play';
    $('option-registration-description').value=current.headers?.registrationDescription || 'Enter your player name to register for the next tournament.';
    $('option-server').value=current.serverAddress || '';
    $('option-registration').checked=current.registrationEnabled!==false;
  }
  $('open-options').onclick=()=>{
    if(busy || !isOrganiser())return;
    $('option-brand').value=current.headers?.brand || current.name;
    $('option-banner').value=current.headers?.banner || current.name;
    $('option-registration-title').value=current.headers?.registrationTitle || 'Register to play';
    $('option-registration-description').value=current.headers?.registrationDescription || 'Enter your player name to register for the next tournament.';
    $('option-server').value=current.serverAddress || '';
    $('option-registration').checked=current.registrationEnabled!==false;
    $('options-status').textContent=$('connection-status').textContent;
    $('options-dialog').showModal();
    $('option-brand').focus();
  };
  $('close-options').onclick=()=>$('options-dialog').close();
  $('options-dialog').addEventListener('click',event=>{
    const bounds=$('options-dialog').getBoundingClientRect();
    if(event.target===$('options-dialog') && (event.clientX<bounds.left || event.clientX>bounds.right || event.clientY<bounds.top || event.clientY>bounds.bottom))$('options-dialog').close();
  });
  $('options-form').onsubmit=async event=>{
    event.preventDefault();if(busy || !isOrganiser())return;
    try {
      const next=updateHeaders(current,$('option-brand').value,$('option-banner').value);
      next.headers.registrationTitle=$('option-registration-title').value.trim() || 'Register to play';
      next.headers.registrationDescription=$('option-registration-description').value.trim() || 'Enter your player name to register for the next tournament.';
      next.registrationEnabled=$('option-registration').checked;
      next.serverAddress=validServerAddress($('option-server').value);
      if(next.serverAddress!==(current.serverAddress||'')){
        delete next.serverPassword;
        delete next.serverRequiresPassword;
        next.serverSyncDisabled=true;
      }
      await publish(next,'Update page settings');
      if(draw){draw.headers=structuredClone(current.headers);draw.registrationEnabled=current.registrationEnabled;draw.serverAddress=current.serverAddress;}
      say('Settings saved to GitHub. The public page updates after deployment.');
    } catch(error){say(error.message);}
  };
  function resetDrawState() {
    stopAutoSpin();
    captainDraft=null;$('captain-choices').replaceChildren();$('captain-case-grid').replaceChildren();
    manualAssignments=[];manualNames=[];$('manual-team-list').replaceChildren();rematchSource=null;drawnMap=null;pool=[];remaining=[];selected=[];draw=null;drawOrder=[];lock(false);
    $('pool-input').value='';$('pool-list').replaceChildren();$('draw-teams').replaceChildren();$('draw-fixtures').replaceChildren();
    $('group-count').value='1';renderMapOptions();gameNightUI?.renderDraft();
    $('format-preview').textContent='Choose the format before publishing. Each group needs at least two teams.';
    $('wheel').style.transition='none';$('wheel').style.transform='none';paintWheel([]);resetReveal();selectionCount();setupUI?.reset();controls();
  }
  $('clear-tournament').onclick = async () => {
    if (busy || spinning || !isOrganiser()) return;
    if (!confirm('Clear the current draw for everyone? Saved games stay in History. This discards the unfinished draw in this tab. Previously archived cups are kept. Use Archive & start new tournament to preserve a completed cup.')) return;
    try {
      await publish(emptyTournament(current),'Clear tournament ready for a new draw');
      resetDrawState();
      announce('Tournament cleared. Load players to start a new draw.');
      say('Tournament cleared and saved to GitHub. The public page updates after deployment. Your organiser connection is still active.');
    } catch(error) { say(error.message); }
  };
  function numeric(label, value, max=999) {
    const wrap = element('label','',label); const input = element('input');
    input.type='number'; input.min='0'; input.max=String(max); input.step='1'; input.value=value ?? ''; input.inputMode='numeric'; wrap.append(input); return {wrap,input};
  }
  async function saveImportedFixture(id,result,aliases){
    if(busy || !isOrganiser())throw Error('Connect as organiser before importing.');
    const live=resolveTournament(current).matches.find(m=>m.id===id);if(!live || JSON.stringify(live.ids)!==JSON.stringify(result.teams))throw Error('Fixture teams changed. Reload the fixture.');
    if(importedGameUsage(current,result.importSource.id).some(use=>use.archived || use.fixtureId!==id))throw Error('This game is already imported elsewhere.');
    if(live.result && !confirm('Replace the saved result and player stats with this imported game?'))return;
    const {next,cleared}=applyResult(current,id,result,resolveTournament);if(result.importSource.provider==='faceit')next.importAliases={...current.importAliases,faceit:aliases};
    if(cleared.length && !confirm('Importing this result clears changed playoff results: '+cleared.join(', ')+'. Continue?'))return;
    await publish(next,'Import '+(result.importSource.provider==='leetify'?'Leetify':'FACEIT')+' result for '+id);
    broadcastResult(next,id);
  }
  function renderSchedule() {
    document.getElementById('fixture-platform')?.remove();document.getElementById('import-centre')?.remove();$('player-links').replaceChildren();
    if(isOrganiser()){const centre=createImportCentre({dedicated:true,playerContainer:$('player-links'),data:structuredClone(current),resolve:resolveTournament,isBusy:()=>busy,isOrganiser:()=>isOrganiser(),saveImport:saveImportedFixture,saveProfiles:async profiles=>{const next=structuredClone(current);next.leetifyProfiles=profiles;await publish(next,'Update Leetify player profile links');},saveAliases:async aliases=>{const next=structuredClone(current);next.importAliases={...current.importAliases,faceit:aliases};await publish(next,'Update FACEIT player name links');},undo:async()=>{await publish(undoResultChange(current,resolveTournament),'Undo last result change');}});centre.id='import-centre';$('fixture-import-centre').replaceChildren(centre);}

    if(isOrganiser()){const label=element('label','fixture-platform','Game platform'),select=element('select');label.id='fixture-platform';for(const [value,text] of [['manual','Other · Manual results'],['faceit','FACEIT · Pull up gang queue']]){const o=element('option','',text);o.value=value;select.append(o);}select.value=current.gameProvider || 'manual';select.disabled=busy;select.onchange=async()=>{try{const next=structuredClone(current);next.gameProvider=select.value;await publish(next,'Update fixture game platform');}catch(error){say(error.message);select.value=current.gameProvider || 'manual';}};label.append(select);$('schedule').after(label);}

    const schedule=$('schedule');
    schedule.replaceChildren();
    const {state,active,next:[nextMatch]}=matchNight(current,resolveTournament,orderedMatches);
    if (!state.matches.length) { $('schedule').append(element('p','rules','No fixtures yet. Create and publish a tournament in Team setup.')); return; }
    const matches = orderedMatches(state.matches);
    const featured = nextMatch || active;
    const remaining = matches.filter(match=>match.id!==featured?.id);
    const featuredSection=featured?element('section','fixture-section fixture-feature'):null;
    if(featured){
      const heading=element('h3','fixture-heading',nextMatch?'Next match':'Match in progress');
      heading.id='fixtures-featured';
      featuredSection.setAttribute('aria-labelledby',heading.id);
      featuredSection.append(heading);
      schedule.append(featuredSection);
    }
    const sections = {};
    for (const [key, title] of [['upcoming','Upcoming games'],['played','Played games']]) {
      const played=key==='played';
      const count=remaining.filter(match=>Boolean(match.result)===played).length;
      if(!count && (featured || played))continue;
      const section=element(played?'details':'section','fixture-section'+(played?' fixture-results':''));
      const heading=element(played?'summary':'h3','fixture-heading',title+' · '+count);
      heading.id='fixtures-'+key;
      if(!played)section.setAttribute('aria-labelledby',heading.id);
      section.append(heading);
      if(!count)section.append(element('p','rules','All games complete.'));
      sections[key]=element('div','fixture-list');
      section.append(sections[key]);
      schedule.append(section);
    }
    matches.forEach((match,index) => {
      const isFeatured=match.id===featured?.id;
      const container=isFeatured?featuredSection:sections[match.result?'played':'upcoming'];
      const details=element('details','scheduled-match'+(isFeatured?' next-match':''));
      const ready=match.ids.every(Boolean),playing=match.id===active?.id;
      const names = match.ids.map((id,i) => state.teams.has(id) ? teamDisplayLabel({...state.teams.get(id),...(match.result?.lineups?.[id]?{players:match.result.lineups[id]}:{})}) : matchPlaceholder(match,i));
      const summary=element('summary','fixture-summary');
      if(isFeatured)setMapBackdrop(summary,match.map);
      const meta=element('span','fixture-topline');
      const mapBadge=element('span','fixture-map',match.map || (current.teamSize===1?'Choose map in server':'Map not assigned'));
      setMapBackdrop(mapBadge,match.map);
      if(mapImageUrl(match.map))mapBadge.replaceChildren(glitchLabel(match.map));
      meta.append(element('span','fixture-number','MATCH '+String(index+1).padStart(2,'0')),mapBadge,element('span','fixture-status',match.result?'PLAYED':playing?'PLAYING NOW':isFeatured?'UP NEXT':ready?'SCHEDULED':'AWAITING TEAMS'));
      const versus=element('span','fixture-versus');
      match.ids.forEach((id,i)=>{
        if(i===1)versus.append(element('span','fixture-score',match.result?match.result.scores.join(' : '):'VS'));
        const identity=element('span','fixture-side'),team=state.teams.get(id);
        if(team)identity.append(teamEmblem(team));
        identity.append(element('span','fixture-team',names[i]));versus.append(identity);
      });
      summary.append(meta,versus);
      if(match.seriesGame)summary.append(element('span','fixture-edit-hint','Grand final · Game '+match.seriesGame+' · Best of three · First to two wins'));
      summary.append(element('span','fixture-edit-hint',!ready?'Waiting for qualification':isOrganiser()?(match.result?'Edit match result':'Enter match result'):'View match details'));
      if(match.result?.tiebreakWinner)summary.append(element('span','fixture-decision','Tiebreak winner: '+teamDisplayLabel(state.teams.get(match.result.tiebreakWinner))));
      else if(match.result && match.result.scores[0]===match.result.scores[1])summary.append(element('span','fixture-decision','DRAW'));
      details.append(summary);
      const body = element('div','result-body');
      body.append(element('p','rules',`${match.id.toUpperCase()} · ${match.group ? `Group ${match.group}` : knockoutRoundName(match,state.matches)}`));
      if (!ready) { body.append(element('p','','Teams will appear once qualification is confirmed.')); details.append(body); container.append(details); return; }
      if(typeof customArchive!=='undefined' && customArchive && isOrganiser() && !localPreview && !match.result && current.gameProvider!=='faceit'){
        const tracking=current.customSession?.fixture===match.id;
        const control=element('button','secondary',tracking?'Stop custom tracking':current.format==='single'?'Confirm match · Auto-score':'Start custom game · Auto-score');
        const message=element('p','rules',tracking?'Waiting for Leetify. If a finished game is missing from player history, use its match link below. Reload saved data after import.':'Start before the first round. Guests are excluded from player stats.');
        control.type='button';
        control.onclick=async()=>{
          control.disabled=true;
          try{
            const before=current;
            const next=tracking?structuredClone(current):await customArchive.start(current,match,state);
            if(current!==before)throw Error('The fixture changed. Please retry.');
            if(tracking){delete next.customSession;delete next.activeMatchId;}
            await publish(next,tracking?'Stop custom tracking':'Start verified custom game');
          }catch(error){message.textContent=error.message;control.disabled=false;}
        };
        body.append(control,message);
        if(tracking){
          const link=element('button','secondary',current.customSession.leetifyMatchId?'Change Leetify match':'Use Leetify match link');
          link.type='button';
          link.onclick=async()=>{
            const value=prompt('Paste the Leetify match URL if the game is missing from player history. Leave blank to resume automatic search.',current.customSession.leetifyMatchId||'');
            if(value===null)return;
            try{
              const next=structuredClone(current);
              delete next.customSession.leetifyError;
              if(value.trim())next.customSession.leetifyMatchId=leetifyMatchId(value.trim());
              else delete next.customSession.leetifyMatchId;
              await publish(next,'Update Leetify lookup for tracked fixture');
            }catch(error){message.textContent=error.message;}
          };
          if(current.customSession.leetifyMatchId)message.textContent=current.customSession.leetifyError || 'Checking the linked match against this fixture. Reload saved data after import.';
          body.append(link);
        }
      }
      const solo=current.teamSize===1 && !match.result?.importSource;
      const form = element('form','result-form'); const scores = names.map((name,i) => numeric(`${name} — ${solo?'kills':'rounds won'}`,match.result?.scores[i],99));
      form.append(element('h4','entry-heading',solo?'Match score · Kills':'1. Match score'),element('p','entry-help',solo?'Enter the final score for each side.':'Enter the final number of rounds won by each side, not kills.'));
      const scoreRow = element('div','score-inputs');
      scores.forEach((s,i) => {
        s.input.required=true;s.input.placeholder='0';s.input.inputMode='numeric';
        const card=element('div','score-entry-card');card.append(element('strong','score-entry-name',names[i]),s.wrap);scoreRow.append(card);
      });form.append(scoreRow);
      const outcome=element('p','score-outcome');outcome.setAttribute('aria-live','polite');form.append(outcome);
      let tiebreakSelect,tiebreakBox;
      if (!match.group) {
        tiebreakBox=element('div','match-tiebreak');
        tiebreakBox.append(element('p','entry-help','Knockout games need a winner. Play your deciding round or tiebreak, then choose who advances.'));
        const label=element('label','','Who won the tiebreak?');
        tiebreakSelect=element('select');const placeholder=element('option','','Select winner');placeholder.value='';tiebreakSelect.append(placeholder);
        match.ids.forEach((id,i)=>{const option=element('option','',names[i]);option.value=id;tiebreakSelect.append(option);});
        tiebreakSelect.value=match.result?.tiebreakWinner || '';label.append(tiebreakSelect);tiebreakBox.append(label);form.append(tiebreakBox);
      }
      const updateOutcome=()=>{
        const entered=scores.every(s=>s.input.value!=='' && s.input.validity.valid),values=scores.map(s=>Number(s.input.value)),tied=entered && values[0]===values[1];
        if(tiebreakBox){tiebreakBox.hidden=!tied;tiebreakSelect.required=tied;}
        outcome.textContent=!entered?'Enter both scores to see the result.':tied?(match.group?'Draw — both players or teams receive a drawn game.':tiebreakSelect.value?names[match.ids.indexOf(tiebreakSelect.value)]+' advances after the tiebreak.':'Scores are level — select the tiebreak winner below.'):
          names[values[0]>values[1]?0:1]+' wins '+Math.max(...values)+'–'+Math.min(...values)+'.';
      };
      scores.forEach(s=>s.input.addEventListener('input',updateOutcome));
      if(tiebreakSelect)tiebreakSelect.addEventListener('change',updateOutcome);
      updateOutcome();
      const stats=element('details','stats-entry');
      stats.open=Boolean(match.result?.players && Object.keys(match.result.players).length);
      stats.append(element('summary','','2. Steam player stats · optional'),element('p','entry-help','Kills = opponents eliminated · Deaths = times eliminated · Assists = assisted eliminations. For each player, fill all three fields or leave all three blank.'));
      const inputs = [];
      for (const teamId of solo?[]:match.ids) {
        const team = {...state.teams.get(teamId),...(match.result?.lineups?.[teamId]?{players:match.result.lineups[teamId]}:{})};
        const teamStats=element('fieldset','stats-team');teamStats.append(element('legend','',teamDisplayLabel(team)));
        for (const player of team.players || []) {
          if(player.guest || !Object.hasOwn(current.verifiedRoster||{},player.name) || !current.verifiedRoster[player.name])continue;
          const row = element('div','player-entry'); row.append(element('strong','',player.name));
          const fields = ['kills','deaths','assists'].map(key => numeric(key[0].toUpperCase()+key.slice(1),match.result?.players?.[player.id]?.[key])); fields.forEach(field => {field.input.placeholder='—';field.input.inputMode='numeric';row.append(field.wrap);});
          teamStats.append(row); inputs.push({id:player.id,fields});
        }
        if(teamStats.querySelector("input"))stats.append(teamStats);
      }
      if(inputs.length)form.append(stats);
      const note = element('p','form-note'); note.setAttribute('role','status');
      const update = element('button','', match.result?'Save corrected result':'Save match result'); update.type='submit';
      const actions=element('div','result-actions');actions.append(update,element('p','entry-help',isOrganiser()?'Saves the score and any entered stats, then updates standings and knockout places.':'Open Organiser settings to enter and save results.'));form.append(actions,note);
      form.onsubmit = async event => {
        event.preventDefault(); if (!isOrganiser() || busy) return;
        try {
          const players = {...match.result?.players};
          for (const {id,fields} of inputs) {
            delete players[id];
            const values = fields.map(f=>f.input.value);
            if (values.every(v=>v==='')) continue;
            if (values.some(v=>v==='')) throw Error('Enter kills, deaths and assists together, or leave all three blank.');
            players[id] = Object.fromEntries(['kills','deaths','assists'].map((key,i)=>[key,Number(values[i])]));
          }
          const result = {...(match.result?.lineups?{lineups:structuredClone(match.result.lineups)}:{}),teams:match.ids,scores:scores.map(s=>Number(s.input.value)),players,...(match.result?.importSource?{importSource:structuredClone(match.result.importSource)}:{})};
          if (!match.group && result.scores[0]===result.scores[1]) {
            if (!tiebreakSelect.value) throw Error('Select the tiebreak winner so a team can advance.');
            result.tiebreakWinner=tiebreakSelect.value;
          }
          const {next,cleared} = applyResult(current,match.id,result,resolveTournament);
          if (cleared.length && !confirm(`This changes playoff participants and clears results and player stats for ${cleared.join(', ')}. Publish this correction?`)) return;
          await publish(next,`Update ${match.id.toUpperCase()} result and player stats`);
          broadcastResult(next,match.id);
        } catch(error) {note.textContent=error.message;}
      };
      if(isOrganiser() && current.gameProvider==='faceit')body.append(createFixtureImporter({data:structuredClone(current),fixture:match,isBusy:()=>busy,isOrganiser:()=>isOrganiser(),save:(result,aliases)=>saveImportedFixture(match.id,result,aliases)}));
      if(match.result?.importSource?.provider==='leetify' && /^[a-f0-9-]{36}$/i.test(match.result.importSource.matchId)){const source=element('a','leetify-source','View on Leetify');source.href='https://leetify.com/app/match-details/'+match.result.importSource.matchId;source.target='_blank';source.rel='noopener noreferrer';const attribution=element('a','leetify-attribution'),badge=element('img');attribution.href='https://leetify.com/';badge.src='assets/images/leetify-data-badge.png';badge.alt='Data Provided by Leetify';attribution.append(badge);body.append(source,attribution);}
      body.append(form); details.append(body); container.append(details);
    });
  }
  function renderAwards() {
    const awards=tournamentAwards(current);
    const container=$('team-awards');container.replaceChildren();
    for(const award of awards.teams) {
        const card=element('article','award-card'+(!award.winners.length?' award-pending':''));
        const heading=element('h3','award-title');const icon=element('span','award-icon',({'Top Dogs':'01','On a Roll':'↑','Round Bullies':'+','Wooden Spoon':'↓','Steamrollers':'»','Nail-Biters':'≈','Brick Wall':'▥','Giant Slayers':'⚔','MVP':'★','Top Fragger':'⌖','Wingman':'Ⅱ','Respawn Regular':'↺'})[award.title]);icon.setAttribute('aria-hidden','true');heading.append(icon,document.createTextNode(award.title));card.append(heading);
        card.append(element('p','award-winner',award.winners.length?award.winners.map(row=>teamDisplayLabel(row)).join(' / '):'Still up for grabs'));
        card.append(element('p','award-metric',(award.winners.length>1?'Joint award · ':'')+award.metric),element('p','award-rule',award.rule));container.append(card);
    }
  }
  function renderTies() {
    const qualifiers=current.qualifiersPerGroup ?? 2;
    $('tie-controls').replaceChildren(); const state=resolveTournament(current);
    for(const group of state.groups.filter(g=>g.tied)) {
      const form=element('form','tie-form');
      form.append(element('h3','entry-heading',`Group ${group.id} · Decide knockout places`),element('p','entry-help','Group games are complete, but players or teams are level on wins and round difference. Play a deciding match or agree a tiebreak, then record the finishing positions below. These are positions, not match scores.'));
      const list=element('div','tie-positions');
      const fields=group.rows.map((row,index)=>{
        const peers=group.rows.map((other,i)=>({row:other,position:i+1})).filter(other=>other.row.wins===row.wins && other.row.difference===row.difference);
        const needsDecision=peers.length>1 && peers.some(peer=>peer.position<=qualifiers);
        const card=element('div','tie-position'+(needsDecision?' needs-decision':'')),identity=element('div');
        const name=teamDisplayLabel(state.teams.get(row.id));
        identity.append(element('strong','',name),element('p','entry-help',row.wins+' wins · '+(row.difference>0?'+':'')+row.difference+' round difference'));card.append(identity);
        let input;
        if(needsDecision){
          const label=element('label','','Finishing position');input=element('select');input.required=true;input.setAttribute('aria-label',name+' finishing position');
          const blank=element('option','','Choose position');blank.value='';input.append(blank);
          peers.forEach(peer=>{const position=peer.position;const option=element('option','',position+(position===1?'st':position===2?'nd':position===3?'rd':'th')+(position<=qualifiers?' · Qualifies':' · Eliminated'));option.value=String(position);input.append(option);});
          label.append(input);card.append(label);
        }else card.append(element('span','fixed-position',(index+1)+(index===0?'st':index===1?'nd':index===2?'rd':'th')+' · '+(index<qualifiers?'Qualifies':'Eliminated')));
        list.append(card);return {id:row.id,name,input,position:index+1};
      });
      const preview=element('p','score-outcome');preview.setAttribute('aria-live','polite');
      const ranks=()=>fields.map(field=>field.input?Number(field.input.value):field.position);
      const refresh=()=>{
        const positions=ranks();
        preview.textContent=positions.includes(0)?`Choose a different finishing position for each highlighted player or team. Top ${qualifiers} qualify.`:new Set(positions).size!==positions.length?'Two entries have the same position. Choose a different position for each.':'Will qualify: '+Array.from({length:qualifiers},(_,i)=>i+1).map(position=>fields[positions.indexOf(position)].name).join(' and ')+'.';
      };
      fields.forEach(field=>field.input?.addEventListener('change',refresh));refresh();
      const button=element('button','','Confirm order & update knockouts');button.type='submit';
      const note=element('p','form-note');note.setAttribute('role','status');
      form.append(list,preview,element('p','entry-help','Only tied positions can change. Recorded match scores, wins and round difference stay unchanged.'),button,note);
      form.onsubmit=async e=>{
        e.preventDefault();if(!isOrganiser() || busy)return;
        try{
          const positions=ranks();
          if(positions.includes(0) || new Set(positions).size!==group.rows.length)throw Error('Choose a different finishing position for each highlighted player or team.');
          const next=structuredClone(current);next.groups.find(g=>g.id===group.id).tiebreakOrder=fields.map((field,i)=>({id:field.id,rank:positions[i]})).sort((a,b)=>a.rank-b.rank).map(field=>field.id);
          await publish(next,`Resolve Group ${group.id} tiebreak`);
        }catch(error){note.textContent=error.message;}
      };$('tie-controls').append(form);
    }
  }
  function selectionCount() {
    const count=$('pool-list').querySelectorAll('input:checked').length,size=Number($('team-size').value),teams=Math.floor(count/size),extra=count%size,groups=Number($('group-count').value);
    const qualifiers=Number($('qualifiers-per-group').value);
    if($('team-creation').value==='captains' && count!==size*2){$('pool-count').textContent=count+' / '+(size*2)+' selected · Captain cases create exactly two teams.';$('start-draw').disabled=true;return;}
    if($('tournament-format').value==='single'){
      $('pool-count').textContent=count+' / '+(size*2)+' players selected · Single Game · Two teams of '+size+(count===size*2?' · Ready to draw.':count<size*2?' · Select '+(size*2-count)+' more.':' · Deselect '+(count-size*2)+' players.');
      $('start-draw').disabled=locked || size<2 || count!==size*2;return;
    }
    if(groups===1 && qualifiers===1){$('pool-count').textContent='Top 1 needs at least two groups to create a knockout stage.';$('start-draw').disabled=true;return;}
    if(size===1 && $('tournament-format').value==='groups' && Number($('group-count').value)>0){
      const valid=groups>=1 && count>=groups*2;
      $('pool-count').textContent=count+' players selected · '+groups+' groups · '+(valid?'Top '+qualifiers+' per group advance.':'Select at least '+groups*2+' players.');
      $('start-draw').disabled=locked || !valid;return;
    }
    $('pool-count').textContent=`${count} selected · ${teams} ${size===1?'solo players':size===2?'complete duo teams':size+'v'+size+' teams'}`+(extra ? ` · Select ${size-extra} more or deselect ${extra} to make full teams.` : teams<2 ? ' · At least 2 entrants needed.' : $('tournament-format').value==='double' ? ' · Ready for double elimination.' : ' · Choose your group count before publishing.');$('start-draw').disabled=locked || teams<2 || extra!==0;
  }
  function selectedMaps() { return [...$('map-options').querySelectorAll('input:checked')].map(input=>input.value); }
  const maxSetupSize=10;
  for(let size=6;size<=maxSetupSize;size++){
    const mode=size+'v'+size;
    $('team-size').append(new Option(mode+' · '+size+' players per team',String(size)));
  }
  function renderMapOptions() {
    $('map-options').replaceChildren();
    const solo = Number($('team-size').value) === 1;
    const large=Number($('team-size').value)>5;
    for(const option of $('tournament-format').options)if(option.value!=='single')option.disabled=large;
    if(large)$('tournament-format').value='single';
    $('team-creation-label').hidden=false;
    for(const value of ['manual','captains'])$('team-creation').querySelector('option[value="'+value+'"]').disabled=solo;
    if(solo && ['manual','captains'].includes($('team-creation').value))$('team-creation').value='wheel';
    const singleOption=$('tournament-format').querySelector('option[value="single"]');
    singleOption.hidden=singleOption.disabled=solo;
    singleOption.textContent='Single Game · '+$('team-size').value+'v'+$('team-size').value;
    $('single-match-note').textContent='Select exactly '+(Number($('team-size').value)*2)+' players for two teams. Create your teams, then select a map for the match.';
    if(singleOption.disabled && $('tournament-format').value==='single'){$('tournament-format').value='groups';$('group-count').value='1';}
    const twoTeams=!solo && $('tournament-format').value==='single';
    for(const value of ['rivalry','balanced'])$('team-creation').querySelector('option[value="'+value+'"]').disabled=!twoTeams;
    if(!twoTeams && ['rivalry','balanced'].includes($('team-creation').value))$('team-creation').value='wheel';
    if($('tournament-format').value==='single')$('group-count').value='0';
    $('map-selection').hidden = solo;
    $('solo-map-note').hidden = !solo;
    $('solo-group-note').hidden = !solo || $('tournament-format').value==='double';
    $('group-count').querySelector('option[value="0"]').disabled=false;
    if($('tournament-format').value!=='groups')$('group-count').value='0';
    document.querySelector('.draw-roster h3').textContent=solo && $('tournament-format').value==='groups'?'Group draw':'Team draft';
    document.querySelector('.draw-stage-toolbar>span').textContent=solo && $('tournament-format').value==='groups'?'LIVE GROUP DRAW':'LIVE TEAM DRAW';
    if (solo) return;
    for (const map of MAP_POOLS[Number($('team-size').value)]) {
      const label=element('label','map-picker-card'),input=element('input');
      input.type='checkbox'; input.value=map; input.checked=true;
      setMapBackdrop(label,map);
      input.onchange=()=>{drawnMap=null;if(draw)draw.mapVeto=[];updateMapCount();configureDraw();controls();};
      const name=glitchLabel(map);name.classList.add('map-picker-name');
      label.append(input,name);
      $('map-options').append(label);
    }
    updateMapCount();
  }
  function updateMapCount() { const count=selectedMaps().length; $('map-count').textContent=count ? count+' maps selected' : 'Select at least one map before publishing.'; }
  $('tournament-format').onchange=()=>{if($('tournament-format').value!=='groups')$('group-count').value='0';else $('group-count').value='1';renderMapOptions();selectionCount();controls();};
  $('team-size').onchange=()=>{
    if(Number($('team-size').value)>=5){
      const singleOption=$('tournament-format').querySelector('option[value="single"]');
      singleOption.hidden=singleOption.disabled=false;
      $('tournament-format').value='single';$('group-count').value='0';
    }
    renderMapOptions();selectionCount();controls();
  };
  $('pool-input').addEventListener('input',()=>{if(!loadedDiscordEvent)customPlayerNames=$('pool-input').value;});
  function loadPlayerPool(){
    if(locked || busy)return;
    const names=loadedDiscordEvent ? [...loadedDiscordEvent.players] : $('pool-input').value.split(/\r?\n/).map(n=>n.trim()).filter(Boolean);
    if(!names.length || names.some(n=>n.length>40) || new Set(names.map(n=>n.toLowerCase())).size!==names.length){announce('Use distinct names, one per line, up to 40 characters each.');return;}
    pool=names.map((name,i)=>({id:`p${i+1}`,name}));$('pool-list').replaceChildren();
    pool.forEach(player=>{
      const label=element('label','player-picker-tile'),box=element('input');
      const icon=element('span','player-picker-icon');
      icon.ariaHidden='true';
      box.type='checkbox';box.value=player.id;box.checked=true;box.onchange=selectionCount;
      label.append(box,icon,element('span','player-picker-name',player.name));
      $('pool-list').append(label);
    });
    selectionCount();announce('Select your players, then lock the pool.');
  };
  $('load-pool').onclick=loadPlayerPool;

  const teamColours=drawCanvasColours;
  let soundEnabled=true,audioContext=null;
  function playTone(frequency,duration=0.035,waveform='sine',volume=0.045) {
    if(!soundEnabled || !audioContext || audioContext.state!=='running')return;
    try { const oscillator=audioContext.createOscillator(),gain=audioContext.createGain();
      oscillator.type=waveform;oscillator.frequency.value=frequency;gain.gain.setValueAtTime(volume,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(0.001,audioContext.currentTime+duration);
      oscillator.connect(gain);gain.connect(audioContext.destination);oscillator.start();oscillator.stop(audioContext.currentTime+duration);
    } catch { /* Sound is optional. */ }
  }
  async function prepareSound(){
    try { if(soundEnabled){const Audio=window.AudioContext || window.webkitAudioContext;if(!Audio)throw Error();audioContext ||= new Audio();await audioContext.resume();} }
    catch {soundEnabled=false;}
    for(const id of ['sound-toggle','captain-sound']){$(id).setAttribute('aria-pressed',String(soundEnabled));$(id).textContent=soundEnabled?'Sound on · Mute':'Sound off';}
  }
  $('captain-sound').onclick=()=>$('sound-toggle').click();
  $('sound-toggle').onclick=async()=>{
    soundEnabled=!soundEnabled;await prepareSound();
    if(soundEnabled)playTone(660,0.1);
  };
  let menuTap;
  document.addEventListener('click',event=>{
    const control=event.target.closest('button[role="tab"],.setup-navigation>button,.draw-toolbar-actions>button');
    if(!event.isTrusted || !control || control.disabled || !soundEnabled)return;
    if (!menuTap) {
      menuTap = new Audio('assets/audio/menu-tap.wav');
      menuTap.volume = 0.12;
    }
    menuTap.currentTime=0;
    menuTap.play().catch(()=>{}); // Navigation still works when playback is blocked.
  });
  let wheelFrame = [[],0,-1,false];
  const wheelMapImages=new Map();
  document.fonts?.ready.then(()=>{if(!spinning)paintWheel(...wheelFrame);});
  function mapWheelImage(name){
    const url=mapImageUrl(name);
    if(!url)return null;
    if(!wheelMapImages.has(url)){
      const image=new Image();
      wheelMapImages.set(url,image);
      image.onload=()=>{if(!spinning && wheelFrame[3])paintWheel(...wheelFrame);};
      image.src=url;
    }
    const image=wheelMapImages.get(url);
    return image.complete && image.naturalWidth && image.naturalHeight ? image : null;
  }
  let wheelPanX=0,wheelPanY=0,wheelPanFrame=0;
  function panWheelArtwork(x,y){
    if(x===wheelPanX && y===wheelPanY)return;
    wheelPanX=x;
    wheelPanY=y;
    if(!spinning && wheelFrame[3] && !wheelPanFrame){
      wheelPanFrame=requestAnimationFrame(()=>{
        wheelPanFrame=0;
        if(!spinning && wheelFrame[3])paintWheel(...wheelFrame);
      });
    }
  }
  const wheelMotion=window.matchMedia('(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)');
  $('wheel').addEventListener('pointermove',event=>{
    if(!wheelMotion.matches || event.pointerType!=='mouse' || !wheelFrame[3])return;
    const bounds=event.currentTarget.getBoundingClientRect();
    panWheelArtwork((event.clientX-bounds.left)/bounds.width-.5,(event.clientY-bounds.top)/bounds.height-.5);
  });
  $('wheel').addEventListener('pointerleave',()=>panWheelArtwork(0,0));
  wheelMotion.addEventListener('change',()=>panWheelArtwork(0,0));
  function paintMapWheelSlice(ctx,name,mid,angle,count,active){
    drawMapSlice(ctx,name,mid,angle,count,active,mapWheelImage(name),wheelMotion.matches?8:0,wheelPanX,wheelPanY);
  }
  function paintWheel(names,angle=0,highlight=-1,mapWheel=false) {
    wheelFrame=[names,angle,highlight,mapWheel];
    renderDrawCanvas({wheel:$('wheel'),reel:$('case-reel'),mode:$('draw-animation').value,names,angle,highlight,mapWheel,paintMapWheelSlice,mapPick:draw?.format==='single' && !remaining.length});
  }
  $('draw-animation').onchange=()=>{
    const reel=$('draw-animation').value==='case';if(['wheel','case'].includes($('team-creation').value))$('team-creation').value=reel?'case':'wheel';$('case-reel-wrap').hidden=!reel;document.querySelector('.wheel-wrap').hidden=reel;$('draw-stage').classList.toggle('case-style',reel);paintWheel(...wheelFrame);controls();
  };
  function resetReveal(){ liveReveal=null;queueMicrotask(()=>sendLiveDraw()); $('reveal-avatar').textContent='?';$('reveal-label').textContent='NEXT RECRUIT';$('reveal-name').textContent='Who’s joining your team?';$('player-reveal').classList.remove('revealed');setMapBackdrop($('player-reveal'));$('draw-progress').value=0;$('draw-progress-label').textContent='Load players to start'; }
  function addDraftFaction(label,index){
    if($('tournament-format').value!=='single')return;
    label.classList.add('draft-faction-heading');
    const caption=element('span','draft-team-caption',label.textContent);
    label.replaceChildren(caption,factionLogo(index));
  }
  function showDrawTeams(latestId=null) {
    queueMicrotask(()=>sendLiveDraw());
    $('draw-teams').replaceChildren();const size=Number($('team-size').value),total=selected.length+remaining.length;
    const review=$('draft-swap-help');
    review.hidden=draw?.format!=='single' || remaining.length>0;
    $('draft-swap-status').textContent='';
    const balance=$('draw-balance-summary');
    balance.hidden=!rosterPlan?.ratings || !draw;
    if(!balance.hidden){
      const totals=draw.teams.map(team=>team.players.reduce((sum,player)=>sum+rosterPlan.ratings.get(player.id),0));
      balance.textContent=draw.teams.map((team,i)=>team.name+' · '+totals[i]+' stars').join('  /  ')+' · Gap '+Math.abs(totals[0]-totals[1]);
    }
    $('draw-progress').max=Math.max(1,total);$('draw-progress').value=selected.length;
    if(size===1 && total && $('tournament-format').value==='groups' && Number($('group-count').value)>0){
      const count=Number($('group-count').value),groups=soloDrawGroups(total,count);
      $('draw-progress-label').textContent=selected.length+' of '+total+' players drawn · '+(remaining.length?'Next: Group '+String.fromCharCode(65+selected.length%count):'All groups complete');
      groups.forEach((slots,i)=>{
        const members=slots.map(index=>selected[index]),complete=members.every(Boolean);
        const card=element('div','draw-team'+(complete?' team-complete':'')+(members.some(p=>p?.id===latestId)?' team-flash':''));
        card.classList.toggle('on-the-clock',remaining.length>0 && slots.includes(selected.length));
        if(members.some(p=>p?.id===latestId))$('draw-stage').style.setProperty('--pick-colour',teamColours[i]);
        card.style.setProperty('--team-colour',teamColours[i]);card.append(element('h3','','Group '+String.fromCharCode(65+i)));
        members.forEach((player,j)=>{
          const slot=element('div','draft-slot'+(player?' filled':'')+(player?.id===latestId?' player-arrives':''));
          slot.append(element('span','slot-avatar',player?initials(player.name):String(j+1)),element('span','',player?.name || 'Awaiting player'));card.append(slot);
        });
        card.append(element('p','team-state',complete?'GROUP COMPLETE · TOP '+$('qualifiers-per-group').value+' ADVANCE':members.filter(Boolean).length+' / '+slots.length+' PLAYERS'));$('draw-teams').append(card);
      });
      return;
    }
    const nextTeam=captainDraft?captainDraft.turn%2:size>=5?selected.length%(total/size):Math.floor(selected.length/size);
    $('draw-progress-label').textContent=total?selected.length+' of '+total+' players selected · '+(remaining.length?'Next: Team '+String(nextTeam+1).padStart(2,'0'):'All teams complete'):'Load players to start';
    const drawnTeams=draw?draw.teams.map(t=>t.players):captainDraft?captainDraft.teams.map(t=>t.players):drawTeamMembers(selected,size,total);
    let swapSelection, dragPlayer;
    function swapPlayers(source,target){
      if(source.disabled || target.disabled || source.dataset.team===target.dataset.team)return;
      const first=source.dataset.player,second=target.dataset.player;
      const teams=swapDraftPlayers(draw.teams,first,second);
      if(rosterPlan?.pairs.some(([a,b])=>teams.some(team=>team.players.some(p=>p.id===a) && team.players.some(p=>p.id===b)))){
        $('draft-swap-status').textContent='That swap would put a rivalry pair on the same team.';
        return;
      }
      draw.teams=teams;
      if($('team-creation').value==='manual'){
        manualAssignments=draw.teams.flatMap(team=>team.players.map(player=>player.id));
        updateManualSlots();
      }
      showDrawTeams();
      controls();
      $('draw-teams').querySelectorAll('.draft-swap-player').forEach(button=>{
        if(button.dataset.player===first)button.focus({preventScroll:true});
      });
      $('draft-swap-status').textContent=source.dataset.name+' swapped with '+target.dataset.name+'.';
    }
    for(let i=0;i<total/size;i++){
      const members=drawnTeams[i],complete=members.length===size,latest=members.some(p=>p.id===latestId);
      const card=element('div','draw-team'+(complete?' team-complete':'')+(latest&&complete?' team-flash':''));card.style.setProperty('--team-colour',teamColours[i%teamColours.length]);
      card.classList.toggle('on-the-clock',remaining.length>0 && i===nextTeam && ($('team-creation').value!=='captains' || !!captainDraft));
      if(latest)$('draw-stage').style.setProperty('--pick-colour',teamColours[i%teamColours.length]);
      const label=element('label','', 'Team '+String(i+1).padStart(2,'0')),name=element('input');name.value=draw?.teams[i].name || 'Team '+String(i+1).padStart(2,'0');name.maxLength=60;name.disabled=!draw;name.oninput=()=>{draw.teams[i].name=name.value.trim();};addDraftFaction(label,i);label.append(name);card.append(label);
      if(!review.hidden && $('team-creation').value==='manual')name.readOnly=true;
      for(let j=0;j<size;j++){
        const player=members[j],editable=player && !review.hidden;
        const slot=element(editable?'button':'div','draft-slot'+(player?' filled':'')+(player?.id===latestId?' player-arrives':'')+(editable?' draft-swap-player':''));
        const captainId=(draw?.teams[i] || captainDraft?.teams[i])?.captainId;
        const avatar=element('span','slot-avatar',player?initials(player.name):String(j+1));
        if(editable)avatar.setAttribute('aria-hidden','true');
        slot.append(avatar,element('span','',player?player.name+(captainId===player.id?' · Captain':''):'Awaiting player'));
        if(editable){
          slot.type='button';
          slot.dataset.player=player.id;
          slot.dataset.name=player.name;
          slot.dataset.team=draw.teams[i].id;
          slot.setAttribute('aria-pressed','false');
          slot.onclick=()=>{
            if(swapSelection && swapSelection.dataset.team!==slot.dataset.team){
              swapPlayers(swapSelection,slot);
              return;
            }
            swapSelection?.setAttribute('aria-pressed','false');
            swapSelection=swapSelection===slot?null:slot;
            swapSelection?.setAttribute('aria-pressed','true');
            $('draft-swap-status').textContent=swapSelection?'Select a player on the other team to swap with '+player.name+'.':'';
          };
          slot.ondragstart=event=>{
            if(!slot.draggable){event.preventDefault();return;}
            dragPlayer=slot;
            event.dataTransfer.effectAllowed='move';
            event.dataTransfer.setData('text/plain',player.name);
          };
          slot.ondragend=()=>{
            dragPlayer=null;
            $('draw-teams').querySelectorAll('.swap-drop-target').forEach(button=>button.classList.remove('swap-drop-target'));
          };
          slot.ondragover=event=>{
            if(!dragPlayer || slot.disabled || dragPlayer.dataset.team===slot.dataset.team)return;
            event.preventDefault();
            event.dataTransfer.dropEffect='move';
            slot.classList.add('swap-drop-target');
          };
          slot.ondragleave=()=>slot.classList.remove('swap-drop-target');
          slot.ondrop=event=>{
            if(!dragPlayer)return;
            event.preventDefault();
            slot.classList.remove('swap-drop-target');
            swapPlayers(dragPlayer,slot);
            dragPlayer=null;
          };
        }
        card.append(slot);
      }
      card.append(element('p','team-state',complete?'TEAM COMPLETE':members.length+' / '+size+' PLAYERS'));
      if(draw)card.append(element('p','accent',draw.groups.length?'Group '+draw.groups.find(g=>g.teams.includes(draw.teams[i].id)).id:draw.format==='single'?'Single Game':'Knockout'));
      $('draw-teams').append(card);
    }
  }
  $('team-creation').onchange=()=>{const mode=$('team-creation').value;if(['captains','rivalry','balanced'].includes(mode))stopAutoSpin();if(['wheel','case'].includes(mode)){$('draw-animation').value=mode;$('draw-animation').onchange();}selectionCount();controls();};
  function invalidateManualTeams(){draw=null;drawnMap=null;gameNightUI?.renderDraft();$('draw-teams').replaceChildren();$('draw-fixtures').replaceChildren();$('format-preview').textContent='Assign every selected player, then click Use these teams.';controls();}
  function updateManualSlots(){
    $('manual-team-list').querySelectorAll('select').forEach((select,slot)=>{
      const value=manualAssignments[slot],blank=element('option','','Choose player');blank.value='';select.replaceChildren(blank);
      selected.filter(player=>player.id===value || !manualAssignments.includes(player.id)).forEach(player=>{const option=element('option','',player.name);option.value=player.id;select.append(option);});select.value=value;
    });
    $('manual-status').textContent=manualAssignments.filter(Boolean).length+' / '+selected.length+' players assigned';controls();
  }
  function renderManualTeams(){
    const root=$('manual-team-list'),size=Number($('team-size').value);root.replaceChildren();
    manualNames.forEach((name,i)=>{
      const card=element('div','draw-team'),label=element('label','','Team '+String(i+1).padStart(2,'0')+' name'),input=element('input');input.value=name;input.maxLength=60;input.oninput=()=>{manualNames[i]=input.value;invalidateManualTeams();};addDraftFaction(label,i);label.append(input);card.append(label);
      card.style.setProperty('--team-colour',teamColours[i%teamColours.length]);
      for(let j=0;j<size;j++){const slot=i*size+j,label=element('label','','Team '+String(i+1).padStart(2,'0')+' · Player '+(j+1)),select=element('select'),blank=element('option','','Choose player');blank.value='';select.append(blank);selected.forEach(player=>{const option=element('option','',player.name);option.value=player.id;select.append(option);});select.value=manualAssignments[slot];select.onchange=()=>{manualAssignments[slot]=select.value;invalidateManualTeams();updateManualSlots();};label.append(select);card.append(label);}
      root.append(card);
    });updateManualSlots();
  }
  $('use-manual-teams').onclick=()=>{
    if(busy || !isOrganiser() || $('team-creation').value!=='manual')return;
    try{
      const size=Number($('team-size').value),rosters=manualRosters(selected,manualAssignments,size);
      if(manualNames.some(name=>!name.trim()))throw Error('Give every team a name.');
      draw=makeTournament(selected,size,current,undefined,Number($('group-count').value),selectedMaps(),Number($('qualifiers-per-group').value),$('tournament-format').value);
      draw.teams.forEach((team,i)=>{team.players=rosters[i];team.name=manualNames[i].trim();});drawOrder=draw.teams.map(team=>team.id);configureDraw();$('manual-status').textContent='Teams ready. '+(draw.format==='single'?'Choose your map, then publish.':'Publish when you are ready.');controls();
    }catch(error){$('manual-status').textContent=error.message;}
  };
  function showCaptainChoices(){
    const root=$('captain-choices');root.replaceChildren();$('captain-case-status').textContent='Choose two captains. Each captain starts on their own team, then takes turns choosing a numbered case.';
    const picks=[0,1].map(i=>{const label=element('label','','Team '+String(i+1).padStart(2,'0')+' captain'),select=element('select'),blank=element('option','','Choose captain');blank.value='';select.append(blank);remaining.forEach(player=>{const option=element('option','',player.name);option.value=player.id;select.append(option);});label.append(select);root.append(label);return select;});
    const elected=loadedDiscordEvent?.captains?.map(name=>remaining.find(p=>p.name.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase()));
    if(elected?.length===2 && elected.every(Boolean) && elected[0].id!==elected[1].id){picks.forEach((select,i)=>select.value=elected[i].id);$('captain-case-status').textContent='Captains voted in Discord: '+elected.map(p=>p.name).join(' and ')+'. Review the selections, then start the captain draft.';}
    const start=element('button','','Start captain draft');start.type='button';start.onclick=()=>{
      if(busy || spinning || !isOrganiser())return;
      try{const ids=picks.map(select=>select.value),size=Number($('team-size').value);
        makeTournament(remaining,size,current,undefined,Number($('group-count').value),selectedMaps(),Number($('qualifiers-per-group').value),$('tournament-format').value);
        captainDraft=createCaptainCases(remaining,size,ids,shuffle(remaining.filter(p=>!ids.includes(p.id)).map(p=>p.id)));
        selected=captainDraft.teams.map(team=>team.players[0]);remaining=remaining.filter(player=>!ids.includes(player.id));renderCaptainCases();showDrawTeams();controls();
      }catch(error){$('captain-case-status').textContent=error.message;}
    };const actions=element('div','tournament-actions');
    if(loadedDiscordEvent){const vote=element('button','secondary','Start Discord vote');vote.type='button';vote.id='start-discord-captain-vote';vote.onclick=async()=>{
      if(busy || spinning || !isOrganiser())return;
      vote.disabled=true;start.disabled=true;
      try{await requestDiscordCaptainVote(discordEventConfig(),loadedDiscordEvent.id);$('captain-case-status').textContent='Vote requested. The bot will open it in Discord on its next check (within 30 seconds while online). Close the vote in Discord organiser controls, then refresh the event here to load the captains.';}
      catch(error){vote.disabled=false;$('captain-case-status').textContent=error.message;}
      finally{start.disabled=false;}
    };actions.append(vote);}actions.append(start);root.append(actions);
  }
  function renderCaptainCases(latestId=null){
    const root=$('captain-case-grid');root.replaceChildren();if(!captainDraft)return;
    const complete=captainDraft.turn===captainDraft.cases.length,team=captainDraft.teams[captainDraft.turn%2],captain=team.players.find(p=>p.id===team.captainId);
    $('captain-case-status').textContent=complete?'Both teams are complete. '+($('tournament-format').value==='single'?'Choose and confirm a map selection method below, then select your map and publish.':'Ready to publish.'):'Next pick: '+captain.name+' · '+team.name+'. Click a case on behalf of the captain.';
    captainDraft.cases.forEach((item,i)=>{
      const button=element('button','captain-case'+(item.opened?' case-opened':'')),art=element('img','captain-case-art');button.type='button';art.src='assets/images/csgo-chroma-2-case.png';art.alt='';art.width=256;art.height=198;art.draggable=false;art.setAttribute('aria-hidden','true');button.append(art,element('span','case-number','CASE '+String(i+1).padStart(2,'0')));
      if(item.opened && item.player.id===latestId)button.classList.add('pick-source');
      if(item.opened){button.append(element('strong','',item.player.name),element('small','',captainDraft.teams.find(team=>team.id===item.teamId).name));}else button.setAttribute('aria-label','Open case '+(i+1));
      button.onclick=async()=>{
        if(!isOrganiser() || busy || spinning || captainDraft.cases[i].opened)return;
        spinning=true;stopAutoSpin();controls();$('reset-draw').disabled=true;button.classList.add('case-opening');$('captain-case-status').textContent='Opening case '+(i+1)+' for '+captain.name+'…';
        try{await prepareSound();playTone(440,.15);if(!matchMedia('(prefers-reduced-motion: reduce)').matches)await new Promise(resolve=>setTimeout(resolve,900));
          lastPick={remaining:[...remaining],captainDraft};
          captainDraft=openCaptainCase(captainDraft,i);const player=captainDraft.cases[i].player;remaining=remaining.filter(p=>p.id!==player.id);selected.push(player);playTone(1046,.24);
          if(!remaining.length){draw=makeTournament(selected,Number($('team-size').value),current,undefined,Number($('group-count').value),selectedMaps(),Number($('qualifiers-per-group').value),$('tournament-format').value);draw.teams=structuredClone(captainDraft.teams);drawOrder=draw.teams.map(team=>team.id);configureDraw();}
          renderCaptainCases(player.id);showDrawTeams(player.id);$('captain-case-status').textContent=player.name+' joins '+team.name+'. '+$('captain-case-status').textContent;
        }catch(error){$('captain-case-status').textContent=error.message;}finally{spinning=false;$('reset-draw').disabled=false;controls();}
      };root.append(button);
    });
  }
  let liveReveal=null;
  let watchingDraw=false;
  function watchMusic(){
    const audio=$('setup-music-audio');
    return {playing:!audio.paused && !audio.muted,position:audio.currentTime,volume:audio.volume,at:Date.now()};
  }
  for(const event of ['playing','pause','seeked','volumechange'])$('setup-music-audio').addEventListener(event,()=>queueMicrotask(syncWatchScreen));
  function syncWatchScreen(){
    if(!isOrganiser() || !$('discord-live-enabled').checked)return;
    const setup=$('tab-team-setup').getAttribute('aria-selected')==='true';
    if(setup && locked && !$('setup-stage-3').hidden && !$('waiting-screen').open){watchingDraw=true;sendLiveDraw();return;}
    const published=!setup && current.teams?.length && !$('waiting-screen').open;
    const teams=published?current.teams.map(t=>({name:t.name,players:t.players.map(p=>p.name)})):[];
    let match=null;
    if(published && current.format==='single' && teams.length===2){
      const game=resolveTournament(current).matches[0];
      if(game)match={map:game.map || '',status:game.result?'Final':current.activeMatchId===game.id?'Playing now':'Upcoming',
        scores:game.result?.scores || null,order:game.ids.map(id=>current.teams.findIndex(t=>t.id===id)),winner:current.teams.findIndex(t=>t.id===game.winner),size:current.teamSize};
    }
    window.teamRevealPublisher.send('current',{phase:published?'published':'waiting',teams,spin:null,match,music:watchMusic(),title:published?current.headers?.banner || current.name:''},$('discord-live-status'));
  }
  function sendLiveDraw(finalTeams){
    if(!watchingDraw || !$('discord-live-enabled').checked)return;
    if(!finalTeams && ($('waiting-screen').open || !locked || $('tab-team-setup').getAttribute('aria-selected')!=='true' || $('setup-stage-3').hidden)){syncWatchScreen();return;}
    let teams=finalTeams?finalTeams.map(t=>({name:t.name,players:t.players.map(p=>p.name)})):
      [...$('draw-teams').children].map((card,i)=>({name:card.querySelector('input')?.value || card.querySelector('h3')?.textContent || 'Team '+(i+1),players:[...card.querySelectorAll('.draft-slot.filled')].map(slot=>slot.lastElementChild.textContent)}));
    const mapStage=!finalTeams && locked && draw?.format==='single' && !remaining.length;
    const mapNames=mapStage?(gameNightUI?.mapCandidates() || []):[];
    const map=mapStage?{method:draw.mapMethod || '',selected:drawnMap || '',bans:(draw.mapVeto || []).map(b=>typeof b==='string'?b:b.map).filter(Boolean)}:null;
    const method=$('team-creation').value,methodLabel=$('team-creation').selectedOptions[0].textContent;
    const size=Number($('team-size').value),total=remaining.length+selected.length;
    const notes=[];
    const textList=(root,selector)=>Array.from(root.querySelectorAll(selector),node=>node.textContent.trim()).filter(Boolean);
    const planned=method==='rivalry' || method==='balanced';
    if(!draw && !finalTeams && planned){
      const panel=$('roster-reveal');
      teams=Array.from(panel.querySelectorAll('.roster-reveal-team'),card=>({name:card.querySelector('h4').textContent,players:textList(card,'li')}));
      notes.push(...textList(panel,'.rivalry-pairs strong, [role="status"]'));
      for(const field of panel.querySelectorAll('.roster-rating'))notes.push(field.querySelector('legend').textContent+' · '+field.querySelector('.roster-rating-value').textContent);
    }else if(!draw && !finalTeams && method==='manual'){
      teams=manualNames.map((name,i)=>({name,players:manualAssignments.slice(i*size,(i+1)*size).map(id=>selected.find(p=>p.id===id)?.name).filter(Boolean)}));
    }else if(!mapStage && method==='captains'){
      notes.push($('captain-case-status').textContent);
    }
    if(mapStage){
      const panel=document.querySelector('.map-draw-options');
      if(panel && !panel.hidden)notes.push(...textList(panel,'h3,[role="status"],.map-vote-voters strong,.map-picker-card'));
    }
    const captainView=method==='captains' && !mapStage?{
      names:[...$('captain-choices').querySelectorAll('select')].map(select=>select.value?select.selectedOptions[0].textContent:''),
      turn:captainDraft && captainDraft.turn<captainDraft.cases.length?captainDraft.turn%2:-1,
      cases:[...$('captain-case-grid').children].map(card=>({opening:card.classList.contains('case-opening'),player:card.querySelector('strong')?.textContent || '',team:card.querySelector('small')?.textContent || ''}))
    }:null;
    const rivalryView=method==='rivalry' && !draw && !finalTeams?{
      summary:$('setup-summary').textContent,
      picks:[...$('roster-reveal').querySelectorAll('.rivalry-builder select')].map(select=>select.selectedOptions[0]?.textContent || 'Choose a player'),
      pairs:textList($('roster-reveal'),'.rivalry-pairs strong'),
      revealing:!!$('roster-reveal').querySelector('.roster-reveal-board'),
      status:$('roster-reveal').querySelector('[role="status"]')?.textContent || ''
    }:null;
    const panels={};
    if(!finalTeams){
      if(!mapStage && !draw && (method==='manual' || method==='balanced')){
        panels.setup=WatchPanel.capture($(method==='manual'?'manual-teams':'roster-reveal'));
        panels.summary=$('setup-summary').textContent;
      }
      if(mapStage){
        panels.method=WatchPanel.capture(document.querySelector('.map-method-control'));
        panels.maps=WatchPanel.capture(document.querySelector('.map-draw-options'));
      }
      if(!panels.setup && !rivalryView)panels.roster=WatchPanel.capture($('draw-teams'));
    }
    const detail={panels,method,label:methodLabel,captainView,rivalryView,total,size,notes:notes.filter(Boolean).slice(0,128).map(line=>line.slice(0,256))};
    const animateTeam=['wheel','case'].includes(method);
    const animateMap=mapStage && ['wheel','case','player-vote'].includes(map.method) && mapNames.length>0;
    const animation=mapStage?(map.method==='wheel'?'wheel':'case'):$('draw-animation').value;
    const spin=mapStage?(animateMap && liveReveal?.map && liveReveal.mode===animation && (spinning || drawnMap===liveReveal.names[liveReveal.index])?liveReveal:null):(animateTeam?liveReveal:null);
    window.teamRevealPublisher.send('current',{detail,music:watchMusic(),map,phase:finalTeams?'published':locked || !$('setup-stage-3').hidden?'drawing':'waiting',teams:locked||finalTeams?teams:[],preview:locked && !finalTeams && (mapStage?animateMap:animateTeam)?{mode:animation,names:mapStage?mapNames:remaining.map(p=>p.name)}:null,spin:locked&&!finalTeams?spin:null},$('discord-live-status'));
  }
  $('discord-live-enabled').checked=localStorage.getItem('discord-live-enabled')!=='no';
  $('discord-live-enabled').onchange=()=>{
    localStorage.setItem('discord-live-enabled',$('discord-live-enabled').checked?'yes':'no');
    watchingDraw=locked || !$('setup-stage-3').hidden;
    if($('discord-live-enabled').checked)sendLiveDraw();
    else window.teamRevealPublisher.stop('current',$('discord-live-status'));
  };
  function lock(value){lastPick=null;locked=value;if(!value){rosterPlan=null;$('roster-reveal').replaceChildren();}['team-creation','team-size','pool-input','load-pool','start-draw'].forEach(id=>{$(id).disabled=value;});$('pool-list').querySelectorAll('input').forEach(i=>{i.disabled=value;});}
  $('start-draw').onclick=async()=>{
    if(busy || !setupUI.validateRoster())return;
    const ids=[...$('pool-list').querySelectorAll('input:checked')].map(i=>i.value),size=Number($('team-size').value);
    const mode=$('team-creation').value,planned=['rivalry','balanced'].includes(mode);
    if($('tournament-format').value==='single' && (size<2 || ids.length!==size*2)){announce('Select exactly '+(size*2)+' players for one '+size+'v'+size+' match.');return;}
    if(Number($('group-count').value)===1 && Number($('qualifiers-per-group').value)===1){announce('Top 1 needs at least two groups to create a knockout stage.');return;}
    if($('team-creation').value==='captains' && ids.length!==size*2){announce('Select exactly '+(size*2)+' players for two captain-led teams.');return;}
    if(ids.length<size*2 || ids.length%size)return;
    if(planned && ($('tournament-format').value!=='single' || size<2 || ids.length!==size*2))return;
    if(size===1 && $('tournament-format').value==='groups' && Number($('group-count').value)>0){try{soloDrawGroups(ids.length,Number($('group-count').value));}catch(error){announce(error.message);return;}}
    captainDraft=null;$('captain-choices').replaceChildren();$('captain-case-grid').replaceChildren();manualAssignments=[];manualNames=[];rematchSource=null;drawnMap=null;remaining=pool.filter(p=>ids.includes(p.id));selected=[];draw=null;watchingDraw=true;liveReveal=null;lock(true);resetReveal();sendLiveDraw();
    if(planned){
      stopAutoSpin();
      rosterPlan={ratings:null,pairs:[]};
      renderRosterReveal($('roster-reveal'),mode,remaining,(rosters,ratings,pairs)=>{
        if(!locked || busy || !isOrganiser())return;
        const next=makeTournament(remaining,size,current,undefined,0,selectedMaps(),Number($('qualifiers-per-group').value),'single');
        next.teams.forEach((team,i)=>{team.players=rosters[i];});
        rosterPlan={ratings,pairs:structuredClone(pairs)};
        selected=[...remaining];remaining=[];draw=next;drawOrder=next.teams.map(team=>team.id);
        configureDraw();
        $('map-selection-method').focus();
      });
      controls();
      $('roster-reveal').scrollIntoView({block:'start'});
      return;
    }
    if(mode==='captains'){stopAutoSpin();showCaptainChoices();showDrawTeams();controls();return;}
    if(mode==='manual'){selected=[...remaining];remaining=[];manualAssignments=selected.map(()=>'');manualNames=Array.from({length:selected.length/size},(_,i)=>'Team '+String(i+1).padStart(2,'0'));renderManualTeams();controls();return;}
    showDrawTeams();paintWheel(remaining);controls();
    announce(size===1 && $('tournament-format').value==='groups' && Number($('group-count').value)>0?'Drawing Group A. Spin to select its first player.':'Drawing Team 01. Spin to select its first player.');
    if(mode==='random')await $('skip-animation').onclick();
  };
  $('undo-player-pick').onclick=()=>{
    if(!lastPick || !locked || !isOrganiser() || busy || spinning || skippingAnimation || draw?.mapMethod)return;
    stopAutoSpin();
    const player=selected.pop();
    remaining=lastPick.remaining;
    captainDraft=lastPick.captainDraft;
    lastPick=null;
    draw=null;
    drawnMap=null;
    resetReveal();
    gameNightUI?.renderDraft();
    if(captainDraft)renderCaptainCases();
    else paintWheel(remaining);
    showDrawTeams();
    controls();
    announce(player.name+' returned to the pool.');
    (captainDraft?$('captain-case-grid').querySelector('button:enabled'):$('spin'))?.focus();
  };
  $('skip-animation').onclick=async()=>{
    if($('skip-animation').disabled)return;
    stopAutoSpin();skippingAnimation=true;controls();
    try{
      while(remaining.length && isOrganiser() && !busy)await $('spin').onclick();
      if(draw?.format==='single' && !drawnMap && isOrganiser() && !busy && gameNightUI?.mapCandidates().length)await spinMap();
    }
    catch(error){announce(error.message,true);}
    finally{skippingAnimation=false;controls();}
  };
  $('spin').onclick=async()=>{
    if(draw?.format==='single' && !remaining.length){await spinMap();return;}
    if(busy || spinning || !remaining.length)return;
    spinning=true;controls();$('reset-draw').disabled=true;
    await prepareSound();$('player-reveal').classList.remove('revealed');
    $('reveal-name').textContent='Selecting a player…';$('reveal-label').textContent='DRAFT IN PROGRESS';$('reveal-avatar').textContent='?';
    const index=randomIndex(remaining.length),picked=remaining[index],names=[...remaining];
    const duration=skippingAnimation || matchMedia('(prefers-reduced-motion: reduce)').matches?0:6800;
    const target=2880+360-(index+.5)*360/names.length;
    liveReveal={mode:$('draw-animation').value,names:names.map(p=>p.name),index,started:Date.now(),duration};
    sendLiveDraw();
    let previous=-1,lastTick=0;
    try {
      if(duration)await new Promise(resolve=>{
        const start=performance.now();
        function frame(now){const fraction=Math.min(1,(now-start)/duration),angle=target*(1-Math.pow(1-fraction,4));
          const active=Math.floor(((360-angle%360)%360)/360*names.length)%names.length;
          paintWheel(names,angle,active);
          if(active!==previous && now-lastTick>65){playTone(850,0.025);lastTick=now;}previous=active;
          if(fraction<1)requestAnimationFrame(frame);else resolve();
        }requestAnimationFrame(frame);
      });
      paintWheel(names,target,index);
      lastPick={remaining:[...remaining],captainDraft:null};
      remaining.splice(index,1);selected.push(picked);const size=Number($('team-size').value),team=size>=5?(selected.length-1)%((selected.length+remaining.length)/size)+1:Math.ceil(selected.length/size);
      const destination=size===1 && $('tournament-format').value==='groups' && Number($('group-count').value)>0?'Group '+String.fromCharCode(65+(selected.length-1)%Number($('group-count').value)):'Team '+String(team).padStart(2,'0');
      $('reveal-avatar').textContent=initials(picked.name);$('reveal-name').textContent=picked.name;$('reveal-label').textContent='JOINING '+destination.toUpperCase();$('player-reveal').classList.add('revealed');
      const teamComplete=size>=5?drawTeamMembers(selected,size,selected.length+remaining.length)[team-1].length===size:selected.length%size===0;
      playTone(teamComplete?1046:784,0.24);
      announce(picked.name+' joins '+destination+'. '+(size!==1 && teamComplete?'Team complete! ':'')+remaining.length+' players remaining.');
      if(!remaining.length){
        if(size===1 && $('tournament-format').value==='groups' && Number($('group-count').value)>0){
          const count=Number($('group-count').value);
          drawOrder=soloDrawGroups(selected.length,count).flat().map(index=>'t'+(index+1));
          draw=makeTournament(selected,1,current,drawOrder,count,[],Number($('qualifiers-per-group').value));
        }else{
          draw=makeTournament(selected,size,current,undefined,Number($('group-count').value),selectedMaps(),Number($('qualifiers-per-group').value),$('tournament-format').value);
          drawOrder=draw.groups.length?draw.groups.flatMap(g=>g.teams):draw.teams.map(team=>team.id);
        }
        configureDraw();announce(draw.format==='single'?'Teams complete. Choose and confirm a map selection method before publishing.':size===1 && $('tournament-format').value==='groups' && Number($('group-count').value)>0?'Draw complete. Review your groups, then publish. Your selected qualifiers from each group advance to knockouts.':'Draw complete. Review team names and tournament format, then publish.');
      }
      showDrawTeams(picked.id);
    } finally {spinning=false;$('reset-draw').disabled=false;controls();}
  };
  async function spinMap(){
    const maps=gameNightUI?.mapCandidates() || [];
    if(busy || spinning || !draw || drawnMap || !maps.length)return;
    const names=maps.map(name=>({name})),index=randomIndex(names.length),target=2880+360-(index+.5)*360/names.length;
    spinning=true;controls();$('reset-draw').disabled=true;
    try{
      await prepareSound();$('reveal-label').textContent='MAP DRAW IN PROGRESS';$('reveal-name').textContent='Selecting a map…';
      const duration=skippingAnimation || matchMedia('(prefers-reduced-motion: reduce)').matches?0:6800;
      liveReveal={map:true,mode:$('draw-animation').value,names:maps.slice(),index,started:Date.now(),duration};sendLiveDraw();
      if(duration)await new Promise(resolve=>{const start=performance.now();let previous=-1;function frame(now){const fraction=Math.min(1,(now-start)/duration),angle=target*(1-Math.pow(1-fraction,4)),active=Math.floor(((360-angle%360)%360)/360*names.length)%names.length;paintWheel(names,angle,active,true);if(active!==previous)playTone(850);previous=active;if(fraction<1)requestAnimationFrame(frame);else resolve();}requestAnimationFrame(frame);});
      drawnMap=names[index].name;configureDraw();paintWheel(names,target,index,true);$('player-reveal').classList.add('revealed');playTone(1046,0.24);announce(drawnMap+' selected. Publish your teams and map to show the custom match on the leaderboard.');
    }finally{spinning=false;$('reset-draw').disabled=false;controls();}
  }
  function configureDraw() {
    if (!draw) return;
    try {
      const order = drawOrder;
      const next = makeTournament(selected,draw.teamSize,current,order,Number($('group-count').value),selectedMaps(),Number($('qualifiers-per-group').value),$('tournament-format').value);
      next.teams=structuredClone(draw.teams);if(draw.mapMethod)next.mapMethod=draw.mapMethod;if(draw.mapVeto)next.mapVeto=structuredClone(draw.mapVeto); draw=next;
      setMapBackdrop($('player-reveal'),draw.format==='single' ? drawnMap : undefined);
      if(draw.format==='single'){if(drawnMap)draw.matches[0].map=drawnMap;else delete draw.matches[0].map;paintWheel((gameNightUI?.mapCandidates() || []).map(name=>({name})),0,-1,true);$('reveal-label').textContent=drawnMap?'SELECTED MAP':'MAP DRAW';$('reveal-name').textContent=drawnMap || 'Spin to choose your map';$('reveal-avatar').textContent='MAP';}
      if(draw.format==='single' && mapImageUrl(drawnMap))$('reveal-name').replaceChildren(glitchLabel(drawnMap));
      $('format-preview').textContent = draw.groups.length ? draw.groups.map(g=>'Group '+g.id+': '+g.teams.length+' teams').join(' · ') + ' · Top '+draw.qualifiersPerGroup+' advance from each group.' + (draw.groups.length === 3 ? ' Byes fill the knockout bracket automatically.' : '') : (draw.format==='single'?'Single Game · Two squads of five · ':draw.format==='double'?'Double elimination · Best-of-three grand final · ':'Straight knockout · ')+draw.matches.length+' game'+(draw.matches.length === 1 ? '' : 's')+(draw.format==='single'?' · Ready for your custom game.':' · Byes advance automatically.');
      showDrawTeams();
      $('draw-fixtures').replaceChildren(element('h3','fixture-heading',draw.teamSize===1?'Fixtures · choose maps in server':'Fixture map preview'));
      const list=element('ol','map-preview');
      orderedMatches(draw.matches).forEach(match=>list.append(element('li','',match.id.toUpperCase()+' · '+(match.map || (draw.format==='single'?'Awaiting map spin':'Choose map in server')))));
      $('draw-fixtures').append(list);gameNightUI?.renderDraft();
    } catch(error) { $('format-preview').textContent = error.message; $('draw-fixtures').replaceChildren(); }
    controls();
  }
  $('group-count').onchange = $('qualifiers-per-group').onchange = ()=>{selectionCount();configureDraw();controls();};
  $('reset-draw').onclick=()=>{if(spinning || busy)return;if(selected.length && !confirm('Discard this unpublished draw?'))return;stopAutoSpin();captainDraft=null;$('captain-choices').replaceChildren();$('captain-case-grid').replaceChildren();manualAssignments=[];manualNames=[];$('manual-team-list').replaceChildren();rematchSource=null;drawnMap=null;selected=[];remaining=[];draw=null;gameNightUI?.renderDraft();lock(false);$('spin').disabled=true;$('draw-teams').replaceChildren();$('draw-fixtures').replaceChildren();$('wheel').style.transition='none';$('wheel').style.transform='none';paintWheel([]);selectionCount();controls();announce('Select your players to start a new draw.');};
  $('publish-draw').onclick=async()=>{if($('publish-draw').disabled){announce($('publish-status').textContent);return;}try{

    const pendingMap=current.format==='single' && current.customSession && !current.matches[0]?.result && !current.matches[0]?.hiddenFromTimeline?current.matches[0]?.map:null;
    const next=structuredClone(draw);next.gameProvider=$('game-provider').value;if(!rematchSource){next.serverAddress='';delete next.serverPassword;}if(loadedDiscordEvent){next.discordEventId=loadedDiscordEvent.id;if(loadedDiscordEvent.playerIds)next.verifiedRoster=structuredClone(loadedDiscordEvent.playerIds);
    const profiles={...current.leetifyProfiles,...Object.fromEntries(Object.entries(loadedDiscordEvent.steamIds||{}).map(([name,id])=>[name.normalize('NFKC').toLowerCase(),'https://leetify.com/app/profile/'+id]))};
    if(Object.keys(profiles).length)next.leetifyProfiles=profiles;
    next.name=loadedDiscordEvent.title;next.headers={...next.headers,banner:loadedDiscordEvent.title};}else if(rematchSource && current.discordEventId){next.discordEventId=current.discordEventId;next.verifiedRoster=current.verifiedRoster;}if(current.savedPlayers!==undefined)next.savedPlayers=structuredClone(current.savedPlayers);if(rematchSource && rematchSource!==JSON.stringify(current))throw Error('The saved match changed. Reload it and start the rematch again.');if(current.savedDraws)next.savedDraws=structuredClone(current.savedDraws);if(current.history)next.history=structuredClone(current.history);else delete next.history;if(rematchSource && !current.autoHistoryId && completedCup(current,resolveTournament))next.history=archiveCup(current,resolveTournament,emptyTournament,((current.headers?.banner || current.name)+' · '+(current.matches[0].map || '5v5')).slice(0,120)).history;await publish(next,'Publish new player draw and tournament groups',true);sendLiveDraw(next.teams);watchingDraw=false;stopAutoSpin();captainDraft=null;draw=null;selected=[];lock(false);$('captain-choices').replaceChildren();$('captain-case-grid').replaceChildren();manualAssignments=[];manualNames=[];rematchSource=null;gameNightUI?.renderDraft();$('draw-teams').querySelectorAll('input').forEach(input=>{input.disabled=true;});controls();setExpandedDraw(false);selectTab($('tab-leaderboard'));setupUI?.reset();setExpandedPublished(true);say('Teams published. '+(pendingMap?pendingMap+' is in Unscored. ':'')+'Your '+(current.customSession?'match is tracking Leetify. Use Fixtures to link a missing game.':current.format==='single'?'match is Upcoming. Confirm the final teams and map on the Match tab before playing.':'tournament is ready on the Leader board.'));}
    catch(error){
      announce(error.message,true);
      if(error.status===409 && draw && !busy){
        if(!confirm('Teams were not published. The saved match changed in another tab or on Discord. Load the latest match and keep this draw? Unsaved score edits will be discarded.'))return;
        if(!await reloadTournament()){alert('Could not reload the saved match. Keep this draw open and try again.');return;}
        alert('Your draw is still here. Review the latest match before publishing again.');
      }else alert(error.message);
    }
  };
  $('reset-edit-draw').onclick=()=>{
    if(busy || spinning || skippingAnimation)return;
    $('reset-draw').onclick();
    if(!locked){setExpandedDraw(false);$('setup-stage-3').scrollIntoView({block:'start'});$('team-creation').focus();}
  };
  $('start-draw').addEventListener('click',()=>{
    if(locked && !$('draw-stage').hidden)setExpandedDraw(true);
  });
  $('publish-expanded').onclick=()=>{if(!$('publish-draw').disabled)$('publish-draw').click();};
  const drawStage=$('draw-stage'),fullscreenButton=$('fullscreen-draw');
  const publishedPanel=$('panel-leaderboard'),exitPublishedButton=$('exit-published-view');
  let expandedDraw=false;
  function setExpandedPublished(active){
    document.body.classList.toggle('published-view-open',active);
    exitPublishedButton.parentElement.hidden=!active;
    if(active){
      publishedPanel.scrollTop=0;
      exitPublishedButton.focus();
      animatePublishedMatch(publishedPanel);
    }
  }
  exitPublishedButton.onclick=()=>{
    setExpandedPublished(false);
    $('tab-leaderboard').focus();
  };
  function setExpandedDraw(active) {
    expandedDraw=active;
    drawStage.classList.toggle('fullscreen-fallback',active);
    document.body.classList.toggle('draw-fullscreen-open',active);
    const publishButton=$('publish-expanded');
    const actions=drawStage.querySelector(active?'.draw-toolbar-actions':'.draw-action-bar');
    actions.append(publishButton.parentElement);
    publishButton.setAttribute('aria-describedby','publish-expanded-status');
    positionSetupMusic();
    fullscreenButton.textContent=active?'Exit expanded view':'Expand draw';
    fullscreenButton.setAttribute('aria-pressed',String(active));
    fullscreenButton.focus();
  }
  fullscreenButton.onclick=()=>setExpandedDraw(!expandedDraw);
  $('back-live-draw').onclick=()=>{
    if($('back-live-draw').disabled)return;
    $('reset-draw').click();
    if(locked)return;
    if($('setup-stage-3').hidden)return;
    if(expandedDraw)setExpandedDraw(false);
    $('setup-tab-3').focus();
    $('setup-stage-3').scrollIntoView({block:'start'});
  };
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape' || event.defaultPrevented || document.querySelector('dialog[open]'))return;
    if(expandedDraw){event.preventDefault();setExpandedDraw(false);}
    else if(document.body.classList.contains('published-view-open')){
      event.preventDefault();
      exitPublishedButton.click();
    }
  });
  window.addEventListener('beforeunload',event=>{if(busy || (selected.length && draw!==null) || (locked && remaining.length)){event.preventDefault();event.returnValue='';}});
  const tabs = Array.from(document.querySelectorAll('.page-tabs [role="tab"], .admin-tabs [role="tab"]'));
  const navTriggers=Array.from(document.querySelectorAll('.nav-trigger'));
  function closeNavigation(){
    for(const trigger of navTriggers)trigger.setAttribute('aria-expanded','false');
  }
  for(const trigger of navTriggers){
    trigger.addEventListener('click',()=>{
      const opening=trigger.getAttribute('aria-expanded')==='false';
      closeNavigation();
      trigger.setAttribute('aria-expanded',String(opening));
    });
  }
  document.addEventListener('click',event=>{
    if(!event.target.closest('.nav-section'))closeNavigation();
  });
  document.addEventListener('focusin',event=>{
    for(const trigger of navTriggers){
      if(!trigger.parentElement.contains(event.target))trigger.setAttribute('aria-expanded','false');
    }
  });
  document.addEventListener('keydown',event=>{
    const trigger=navTriggers.find(button=>button.getAttribute('aria-expanded')==='true');
    if(event.key==='Escape' && trigger){closeNavigation();trigger.focus();}
  });
  matchMedia('(max-width:960px)').addEventListener('change',closeNavigation);
  const setupMusic=createSetupMusic();
  function positionSetupMusic(){
    const stage=document.querySelector('.setup-stage:not([hidden])');
    const inDraw=expandedDraw || (stage?.id==='setup-stage-3' && $('draw-panel').classList.contains('live-draw'));
    const anchor=inDraw?fullscreenButton:stage?.querySelector(':scope > .setup-navigation > button');
    if(!anchor)return;
    setupMusic.moveControls(anchor);
  }
  function defaultTab(){return current.registrationEnabled!==false && !isOrganiser() ? $('tab-register') : $('tab-leaderboard');}
  let registrationSubmitting=false;
  $('registration-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if(registrationSubmitting || current.registrationEnabled===false)return;
    const form=event.currentTarget,input=$('registration-name'),status=$('registration-status'),button=$('registration-submit');
    input.value=input.value.trim();
    if(!form.reportValidity())return;
    registrationSubmitting=true;button.disabled=true;button.textContent='Registering…';
    status.dataset.state='pending';status.textContent='Sending your registration…';
    try{
      const response=await fetch(form.action,{method:'POST',body:new FormData(form),signal:AbortSignal.timeout(20000)});
      const result=await response.json();
      if(!response.ok || !result.success)throw Error('Registration failed');
      status.dataset.state='success';status.textContent='You’re registered! Your player name has been sent to the organiser.';
      form.reset();
    }catch{
      status.dataset.state='error';status.textContent='We couldn’t confirm your registration. Please try again, or contact the organiser on Discord if this keeps happening.';
    }finally{
      registrationSubmitting=false;button.disabled=current.registrationEnabled===false;button.textContent='Register to play';
    }
  });
  function selectTab(tab, focus = false, updateUrl = true) {
    if(!tab || tab.hidden)tab=defaultTab();
    if(tab.id!=='tab-leaderboard')setExpandedPublished(false);
    document.body.classList.toggle('viewing-match',tab.id==='tab-leaderboard');
    tabs.forEach(item => {
      const active = item === tab;
      item.setAttribute('aria-selected', String(active)); item.tabIndex = active ? 0 : -1;
      $(item.getAttribute('aria-controls')).hidden = !active;
    });
    queueMicrotask(syncWatchScreen);
    setupMusic.setActive(tab.id==='tab-team-setup' && isOrganiser());
    for(const menu of document.querySelectorAll('.page-tabs,.admin-tabs')){const items=tabs.filter(item=>item.parentElement===menu && !item.hidden);if(items.length && !items.some(item=>item.tabIndex===0))items[0].tabIndex=0;}
    if (updateUrl) history.replaceState(null,'','#'+tab.id.slice(4));
    const trigger=tab.closest('.nav-section').querySelector('.nav-trigger');
    const dropdown=trigger.getClientRects().length>0;
    const restoreFocus=dropdown && tab.parentElement.contains(document.activeElement);
    closeNavigation();
    navTriggers[0].textContent=tab.parentElement.id==='tournament-tabs'?tab.textContent:'Tournament';
    if (focus || restoreFocus) (dropdown?trigger:tab).focus();
  }
  function selectLinkedTab() {
    const hash=location.hash==='#custom'?'#stats':location.hash;
    const tab=tabs.find(item=>'#'+item.id.slice(4)===hash && !item.hidden);
    selectTab(tab || defaultTab(),false,false);
  }
  window.addEventListener('hashchange',selectLinkedTab);
  tabs.forEach(tab => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      if(event.key==='Tab' && tab.closest('.nav-section').querySelector('[aria-expanded=true]')){
        const siblings=tabs.filter(item=>!item.hidden && item.parentElement===tab.parentElement);
        const next=siblings[siblings.indexOf(tab)+(event.shiftKey?-1:1)];
        if(next){event.preventDefault();next.focus();}
        else if(event.shiftKey){event.preventDefault();tab.closest('.nav-section').querySelector('.nav-trigger').focus();}
        else{const trigger=tab.closest('.nav-section').querySelector('.nav-trigger');trigger.focus();closeNavigation();}
        return;
      }
      const visibleTabs = tabs.filter(item => !item.hidden && item.parentElement===tab.parentElement), index = visibleTabs.indexOf(tab);
      const target = event.key === 'ArrowRight' ? (index+1)%visibleTabs.length : event.key === 'ArrowLeft' ? (index+visibleTabs.length-1)%visibleTabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? visibleTabs.length-1 : null;
      if (target !== null) { event.preventDefault(); selectTab(visibleTabs[target],true); }
    });
  });
  const discordEventConfig=()=>({api:api.replace(/tournament\.json$/,'discord-events.json'),branch:repository.branch,token});
  faceitRefreshConfig=discordEventConfig;
  discordEventUI=createDiscordEventLoader({readEvents:async()=>token?(await readPublishedDiscordEvents(discordEventConfig())).data:null,clearEvents:async()=>{
    if(!isOrganiser() || !repository || locked || busy || spinning)throw Error('Connect as organiser and finish or reset the draw before clearing events.');
    busy=true;controls();try{await clearPublishedDiscordEvents(discordEventConfig());}finally{busy=false;controls();}
  },canLoad:()=>isOrganiser() && !locked && !busy && !spinning,load:event=>{
    if(locked || busy || spinning || !isOrganiser())return false;
    if(!loadedDiscordEvent)customPlayerNames=$('pool-input').value;
    loadedDiscordEvent=event;
    if(event && event.players.length>=4 && event.players.length<=2*maxSetupSize && event.players.length%2===0 &&
      (event.players.length>=12 || Number($('team-size').value)>5)){
      $('team-size').value=String(event.players.length/2);
      $('team-size').onchange();
    }
    $('pool-input').value=event?event.players.join('\n'):customPlayerNames;
    pool=[];selected=[];remaining=[];$('pool-list').replaceChildren();
    if($('pool-input').value.trim())loadPlayerPool();else selectionCount();
    controls();return true;
  },notify:say});
  featureUI=createTournamentExtras({canClear:()=>Boolean(token)&&historyAdmin,verifyClear:async()=>{
    const credential=token;
    const allowed=await checkHistoryAdmin(credential);
    if(credential!==token)return false;
    historyAdmin=allowed;
    controls();
    return allowed;
  },getData:()=>current,isOrganiser:()=>isOrganiser(),isBusy:()=>busy || spinning,isPoolLocked:()=>locked,addNames:names=>{
    if(locked || busy)return;
    $('pool-input').value=mergePlayerNames($('pool-input').value,names);
    $('load-pool').click();
  },save:publish,resetDraw:resetDrawState,notify:say,goToFixtures:()=>selectTab($('tab-fixtures'),true)});
  async function revealRandomisedMap(hero,maps,finalMap){
    const reel=element('div','match-map-reel');
    reel.setAttribute('aria-hidden','true');
    const track=element('div','match-map-track');
    const order=shuffle(maps.filter(map=>map!==finalMap));
    order.splice(randomIndex(order.length),0,finalMap);
    const leadIn=8,landing=leadIn+14;
    const start=order.indexOf(finalMap)-landing;
    for(let i=0;i<=landing+leadIn;i++){
      const map=order[((start+i)%order.length+order.length)%order.length];
      const card=element('div','match-map-tile');
      card.style.setProperty('--tile-art','url("'+mapImageUrl(map)+'")');
      card.append(element('strong','',map));
      track.append(card);
    }
    reel.append(track,element('div','match-map-pointer'));
    hero.append(reel);
    const position=index=>'translateX(calc(var(--tile-pitch) * '+(-index-.5)+'))';
    try{
      await track.animate([{transform:position(leadIn)},{transform:position(landing)}],
        {duration:2700,easing:'cubic-bezier(.12,.64,.16,1)',fill:'forwards'}).finished;
      track.children[landing].classList.add('landed');
      await reel.animate([{opacity:1},{opacity:0}],{delay:500,duration:350,fill:'forwards'}).finished;
    }finally{reel.remove();}
  }
  async function randomiseMatch(){
    if(!isOrganiser() || busy || spinning || current.format!=='single' || current.activeMatchId || current.matches[0].result)return;
    if(locked)throw Error('Finish or reset your current draft before randomising this match.');
    const next=structuredClone(current);
    const movable=next.teams.map(team=>team.players.filter(player=>player.id!==team.captainId));
    const mixed=shuffle(movable.flat());
    const split=movable[0].length;
    const originalIds=new Set(movable[0].map(player=>player.id));
    if(mixed.slice(0,split).every(player=>originalIds.has(player.id))){
      const left=randomIndex(split),right=split+randomIndex(movable[1].length);
      [mixed[left],mixed[right]]=[mixed[right],mixed[left]];
    }
    let index=0;
    next.teams.forEach(team=>{
      team.players=team.players.map(player=>player.id===team.captainId?player:mixed[index++]);
    });
    const maps=next.mapPool || MAP_POOLS[next.teamSize];
    const alternatives=maps.filter(map=>map!==next.matches[0].map);
    const finalMap=alternatives.length?alternatives[randomIndex(alternatives.length)]:maps[0];
    prepareUpcomingSingle(next);
    next.mapPool=[...maps];
    next.matches[0].map=finalMap;
    delete next.mapVeto;
    delete next.mapMethod;
    const rows=()=>document.querySelectorAll('.single-squad-players li[data-player-id]');
    const before=new Map(Array.from(rows(),row=>[row.dataset.playerId,row.getBoundingClientRect()]));
    spinning=true;
    try{
      await publish(next,'Randomise published match teams and map');
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
        for(const row of rows()){
          const from=before.get(row.dataset.playerId),to=row.getBoundingClientRect();
          if(!from || !to.width)continue;
          const dx=from.left-to.left,dy=from.top-to.top;
          row.animate([
            {transform:'translate('+dx+'px,'+dy+'px)'},
            {transform:'translate('+dx*.45+'px,'+(dy*.45-24)+'px)',offset:.45},
            {transform:'translateY(4px)',offset:.84},
            {transform:'none'}
          ],{duration:900,easing:'ease-in-out'});
        }
        const hero=document.querySelector('.match-broadcast'),heading=hero?.querySelector('h3');
        if(heading && maps.length>1){
          await revealRandomisedMap(hero,maps,finalMap);
        }
      }
      say('Teams randomised on '+finalMap+'. Confirm the match before playing.');
    }finally{spinning=false;controls();}
  }
  async function toggleSingleConfirmation(displayed){
    if(!isOrganiser() || busy || spinning || current!==displayed || current.format!=='single' || current.matches[0]?.result)return;
    if(locked)throw Error('Finish or reset the unpublished draft first.');
    if(current.activeMatchId){
      if(!confirm('Return this match to Upcoming? This stops tracking and removes its pending History entry. Saved results stay in History.'))return;
      const next=structuredClone(current);
      prepareUpcomingSingle(next);
      await publish(next,'Return unplayed match to Upcoming');
      return;
    }
    const next=confirmSingle(current,resolveTournament);
    await publish(next,'Confirm match teams and map');
    say(next.customSession?'Match confirmed. Click Match finished after playing. Automatic checks start after 70 minutes.':'Match confirmed. Save the score in Fixtures after playing.');
  }
  async function readMatchStatus(session){
    if(!isOrganiser() || current.customSession?.id!==session.id)return;
    const file=await request('GET');
    if(file.sha===fileSha)return;
    const latest=openTracking(JSON.parse(decode(file.content)));
    const active=latest.customSession;
    if(active?.id!==session.id){
      const result=latest.matches.find(m=>m.id===session.fixture)?.result;
      return result && Date.parse(result.recordedAt)>=Date.parse(session.at)
        ?'Result saved · Reload to view scores':'Match changed · Reload to update';
    }
    if(active.leetifyError)return 'Check Leetify link in Fixtures';
    if(active.finishedAt!==session.finishedAt || active.leetifyMatchId!==session.leetifyMatchId)
      return 'Tracking changed · Reload to update';
  }
  async function finishMatch(displayed){
    const session=current.customSession;
    if(!isOrganiser() || busy || spinning || current!==displayed || !session || session.finishedAt ||
      current.activeMatchId!==session.fixture || !current.matches.some(m=>m.id===session.fixture && !m.result && !m.hiddenFromTimeline))return;
    const next=structuredClone(current);
    next.customSession.finishedAt=new Date().toISOString();
    await publish(next,'Mark match finished and start result checks');
    say('Match finished. Checking Leetify every minute for 20 minutes, then every 3 minutes for 2 hours.');
  }
  function openHistoryMatch(target){
    selectTab($('tab-history'));
    featureUI.openHistoryMatch(target);
  }
  gameNightUI=createGameNightTools({readMatchStatus,finishMatch,openHistoryMatch,randomiseMatch,toggleSingleConfirmation,saveServer:async address=>{if(locked || spinning)throw Error('Finish or reset the current draw before updating the match server.');const next=structuredClone(current);const parsed=parseServerConnection(address);
    next.serverRequiresPassword=!!parsed.serverPassword || !!(parsed.serverAddress && parsed.serverAddress===current.serverAddress && (current.serverRequiresPassword||current.serverPassword));
    next.serverAddress=parsed.serverAddress;
    delete next.serverPassword;
    next.serverSyncDisabled=true;
    await publish(next,'Update published match server');},getData:()=>current,getDraft:()=>draw,isOrganiser:()=>isOrganiser(),isBusy:()=>busy || spinning,refreshDraft:configureDraw,getMaps:selectedMaps,getVoteEvent:()=>loadedDiscordEvent?.id || (rematchSource?current.discordEventId:null),startMapVote:(id,method,maps)=>requestDiscordMapVote(discordEventConfig(),id,method,maps),readMapVote:async id=>(await readPublishedDiscordEvents(discordEventConfig())).data.events.find(event=>event.id===id)?.mapVoteRequest,setMapMethod:method=>{if(!draw || busy || spinning)return;drawnMap=null;draw.mapVeto=[];if(method)draw.mapMethod=method;else delete draw.mapMethod;if(['wheel','case','player-vote'].includes(method)){$('draw-animation').value=method==='player-vote'?'case':method;$('draw-animation').onchange();}configureDraw();controls();},setMap:map=>{drawnMap=map;configureDraw();controls();},notify:say,beginRematch:()=>{
    if(!isOrganiser() || busy || spinning || current.format!=='single')return;
    if(current.teamSize>maxSetupSize){say('Rematches support up to 10 players per team.');return;}
    if((draw || remaining.length) && !confirm('Replace the unpublished draw with a rematch?'))return;
    const source=structuredClone(current);discordEventUI?.resetChoice();loadedDiscordEvent=null;resetDrawState();rematchSource=JSON.stringify(current);
    $('team-creation').value=$('draw-animation').value;$('team-size').value=String(source.teamSize);$('tournament-format').value='single';$('group-count').value='0';renderMapOptions();
    $('map-options').querySelectorAll('input').forEach(input=>{input.checked=source.mapPool.includes(input.value);});updateMapCount();
    selected=Array.from({length:source.teamSize},(_,i)=>source.teams.map(team=>structuredClone(team.players[i]))).flat();remaining=[];draw=source;delete draw.autoHistoryId;delete draw.resultRevisions;delete draw.customSession;delete draw.activeMatchId;delete draw.mapVeto;delete draw.mapMethod;draw.matches.forEach(match=>{match.result=null;delete match.hiddenFromTimeline;});drawOrder=source.teams.map(t=>t.id);drawnMap=null;lock(true);$('pool-count').textContent=(source.teamSize*2)+' players retained · Two teams of '+source.teamSize+' · Rematch';configureDraw();controls();setupUI?.showDraw();selectTab($('tab-team-setup'),true);$('draw-stage').scrollIntoView({block:'start'});announce('Same teams are ready. Spin for a new map or use map vetoes. A completed previous match is archived when you publish.');
  }});
  setupUI=createSetupStages({onRender:()=>{
    positionSetupMusic();queueMicrotask(syncWatchScreen);
    if(!$('setup-stage-3').hidden && !locked){
      watchingDraw=true;liveReveal=null;sendLiveDraw();
    }else if(watchingDraw && !locked && $('setup-stage-3').hidden){
      sendLiveDraw();watchingDraw=false;
    }
  },validateGame:()=> $('game-source').value==='discord' && !discordEventUI?.getSelectedEvent()?'Select a published Discord event to continue.':'',preparePlayers:()=>{
    loadedDiscordEvent=discordEventUI?.getSelectedEvent() || null;
    if(!loadedDiscordEvent || locked || busy){controls();return;}
    const names=loadedDiscordEvent.players;
    if(pool.length!==names.length || pool.some((player,index)=>player.name!==names[index]) || $('pool-list').querySelectorAll('input').length!==names.length){
      $('pool-input').value=names.join('\n');loadPlayerPool();
    }
    controls();
  },isBusy:()=>busy || spinning || skippingAnimation,isLocked:()=>locked,
    summary:()=>{const count=$('pool-list').querySelectorAll('input:checked').length;return (loadedDiscordEvent?.title || 'Custom game')+' · '+$('team-size').value+'v'+$('team-size').value+' · '+count+' players · '+$('tournament-format').selectedOptions[0].textContent;},
    validateOptions:()=>{if(Number($('team-size').value)!==1 && !selectedMaps().length)return 'Select at least one fixture map to continue.';if($('tournament-format').value==='groups' && (!Number($('group-count').value) || (Number($('group-count').value)===1 && Number($('qualifiers-per-group').value)===1)))return 'Choose valid groups: Top 1 requires at least two groups.';return '';},
    validatePlayers:()=>{const ids=[...$('pool-list').querySelectorAll('input:checked')].map(input=>input.value),players=pool.filter(player=>ids.includes(player.id));try{makeTournament(players,Number($('team-size').value),current,undefined,Number($('group-count').value),selectedMaps(),Number($('qualifiers-per-group').value),$('tournament-format').value);return '';}catch(error){return error.message;}},
    resetDraw:()=>$('reset-draw').onclick()
  });
  let lastViewerCheck=null, viewerChecking=false;
  function viewerStatus(message){$('viewer-update').textContent=message;}
  // An organiser can stay on the Match tab while Discord fills the address.
  // Adopt only a server-only revision, and never replace a draft or open editor.
  function awaitingServer(){
    return isOrganiser() && !localPreview && fileSha && current.format==='single' &&
      current.discordEventId && current.gameProvider!=='faceit' && !current.serverAddress &&
      !current.serverSyncDisabled && current.matches.length===1 && !current.matches[0].result &&
      !current.matches[0].hiddenFromTimeline && !busy && !spinning && !locked && !draw &&
      !$('options-dialog').open && !$('archive-dialog').open &&
      !document.querySelector('[data-server-editor]:not([hidden])');
  }
  async function checkServerUpdate(){
    viewerChecking=true;
    const before=fileSha;
    try{
      const file=await request('GET');
      if(file.sha===before || before!==fileSha || !awaitingServer())return;
      const next=validateData(JSON.parse(decode(file.content)),resolveTournament);
      if(!next.serverAddress || next.serverPassword)return;
      const withoutServer=({serverAddress,serverRequiresPassword,...other})=>JSON.stringify(other);
      if(withoutServer(next)!==withoutServer(current)){
        viewerStatus('Server details and match data changed. Reload saved data when ready.');
        return;
      }
      current=next;
      fileSha=file.sha;
      gameNightUI?.render();
      viewerStatus('Server added from Discord.');
    }catch{viewerStatus('Could not check for a server. Retrying in 30 seconds.');}
    finally{viewerChecking=false;}
  }
  async function checkViewerUpdates() {
    if(viewerChecking || document.hidden)return;
    if(awaitingServer())return checkServerUpdate();
    if(isOrganiser() || busy || spinning || locked || draw || $('options-dialog').open || $('archive-dialog').open){viewerStatus('Automatic updates paused while organising or editing. Reload saved data when ready.');return;}
    viewerChecking=true;
    try{
      const response=await fetch('tournament.json?v='+Date.now(),{cache:'no-store'});if(!response.ok)throw Error();
      const next=validateData(await response.json(),resolveTournament);
      // Do not overwrite a connection or edits begun while the request was pending.
      if(isOrganiser() || busy || spinning || locked || draw || $('options-dialog').open)return;
      const changed=JSON.stringify(next)!==JSON.stringify(current);
      if(changed){current=next;renderAll();}
      lastViewerCheck=new Date();viewerStatus((changed?'Results updated · ':'Last checked · ')+lastViewerCheck.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})+' · Checks every 30 seconds');
    }catch{viewerStatus('Could not check for updates. Retrying in 30 seconds; showing the last loaded results.');}
    finally{viewerChecking=false;}
  }
  setInterval(checkViewerUpdates,30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkViewerUpdates();});
  let watchUpdateTimer;
  function queueMethodUpdate(){
    clearTimeout(watchUpdateTimer);
    watchUpdateTimer=setTimeout(()=>{if(locked)syncWatchScreen();},40);
  }
  for(const panel of document.querySelectorAll('#roster-reveal,#manual-teams,#captain-case-grid,#captain-choices,.map-draw-options,.map-method-control')){
    new MutationObserver(queueMethodUpdate).observe(panel,{subtree:true,childList:true,characterData:true});
    panel.addEventListener('change',queueMethodUpdate);panel.addEventListener('input',queueMethodUpdate);
  }
  new MutationObserver(syncWatchScreen).observe($('waiting-screen'),{attributes:true,attributeFilter:['open']});
  window.addEventListener('focus',syncWatchScreen);
  setInterval(()=>{if(!document.hidden)syncWatchScreen();},10000);
  renderMapOptions();paintWheel([]);renderAll();
  selectLinkedTab();
  if(localPreview){
    say('Local preview.');
    return;
  }
  if(!repository)say('Read-only preview. Deploy with GitHub Actions to enable organiser connection for your repository.');
  try{
    const saved=JSON.parse(sessionStorage.getItem(sessionKey));
    if(project && repository && saved?.access_token && saved.refresh_token)void connect(saved);
  }catch{}
})();
