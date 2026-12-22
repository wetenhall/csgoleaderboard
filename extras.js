/* Match night, immutable tournament archives and career records. */
function cupMode(data) { return data.teamSize>5?data.teamSize+'v'+data.teamSize:data.teamSize===1?'1v1':data.teamSize===5?'squads':data.teamSize===3?'trios':data.teamSize===4?'quads':'duos'; }
function savedPlayers(history=[],roster) {
  if(roster!==undefined)return [...roster].sort((a,b)=>a.localeCompare(b));
  const names=new Map();
  for(const entry of history)for(const team of entry.tournament.teams)for(const player of team.players || []) {
    const name=player.name.trim(),key=name.normalize('NFKC').toLocaleLowerCase('en');
    if(!names.has(key))names.set(key,name);
  }
  return [...names.values()].sort((a,b)=>a.localeCompare(b));
}
function updateSavedPlayers(data,added=[],removed=[]) {
  const key=name=>name.normalize('NFKC').toLocaleLowerCase('en');
  const exclude=new Set(removed.map(key));
  const names=mergePlayerNames('',[...savedPlayers(data.history,data.savedPlayers),...added]).split('\n').filter(name=>name && !exclude.has(key(name)));
  return {...structuredClone(data),savedPlayers:names.sort((a,b)=>a.localeCompare(b))};
}
function setTimelineHidden(data,target,hidden){
  const next=structuredClone(data);
  const {revision,entryId,sessionId,fixture}=target;
  const entry=next.history?.find(e=>e.id===entryId);
  const active=next.matches?.find(m=>m.id===fixture);
  let item;
  if(revision)item=next.savedDraws?.find(d=>d.revision===revision);
  else if(entryId)item=entry?.tournament.matches.find(m=>m.id===fixture);
  else if(target.pendingId)item=next.pendingGames?.find(p=>p.session.id===target.pendingId)?.tournament.matches.find(m=>m.id===fixture);
  else if(sessionId && next.customSession?.id===sessionId && next.customSession.fixture===fixture)item=active;
  if(!item)throw Error('This match has changed. Reload History and try again.');
  function update(record){
    if(hidden)record.hiddenFromTimeline=true;
    else delete record.hiddenFromTimeline;
  }
  update(item);
  // Automatic snapshots are regenerated from the current fixtures after score corrections.
  if(entryId && entryId===next.autoHistoryId && active)update(active);
  return next;
}
function removeCupHistory(data,id=null) {
  if(id!==null && !(data.history || []).some(entry=>entry.id===id))throw Error('This archived cup no longer exists. Reload the latest tournament.');
  const next=structuredClone(data);
  if(id===null){delete next.savedDraws;delete next.pendingGames;}
  next.history=id===null?[]:(next.history || []).filter(entry=>entry.id!==id);
  return next;
}
function mergePlayerNames(text, added) {
  const names=new Map();
  for(const value of [...text.split(/\r?\n/),...added]) {
    const name=value.trim();if(!name)continue;
    if(name.length>40)throw Error('Player names must be up to 40 characters each.');
    const key=name.normalize('NFKC').toLocaleLowerCase('en');if(!names.has(key))names.set(key,name);
  }
  const result=[...names.values()].join('\n');if(result.length>6000)throw Error('The player pool is full (maximum 6000 characters).');
  return result;
}
function cupFinal(data, resolve) {
  const state=resolve(data), first=state.matches.find(m=>m.id==='f1');
  return state.final;
}
function completedCup(data, resolve) {
  return !!cupFinal(data,resolve)?.winner && resolve(data).matches.every(m=>m.skipped || m.result);
}
function archiveCup(data, resolve, blank, title, date=new Date().toISOString(), id=crypto.randomUUID()) {
  if(!completedCup(data,resolve))throw Error('Finish all tournament fixtures before archiving.');
  if(typeof title!=='string' || !title.trim() || title.trim().length>120)throw Error('Give this cup a name of up to 120 characters.');
  const snapshot=structuredClone(data);
  for(const key of ['history','savedDraws','pendingGames','autoHistoryId','activeMatchId','customSession','resultRevisions','serverAddress','serverPassword','leetifyProfiles','importAliases','verifiedRoster','savedPlayers'])delete snapshot[key];
  const entry={id,title:title.trim(),archivedAt:date,tournament:snapshot};
  return {...blank(data),history:[...(data.history || []).filter(e=>e.id!==data.autoHistoryId),entry]};
}
function careerRecords(history, mode, resolve, totals) {
  const records=new Map();
  for(const entry of history || []) {
    const data=entry.tournament;if(entry.partial || cupMode(data)!==mode)continue;
    const state=resolve(data),champion=cupFinal(data,resolve)?.winner,stats=new Map(totals(data).map(p=>[p.id,p]));
    // Draw IDs are reused each cup: a normalized player name is the career identity.
    const seen=new Set();
    for(const team of data.teams)for(const player of [...(team.players || []),...(data.retiredPlayers||[]).filter(p=>p.teamId===team.id)]) {
      if(player.guest)continue;
      const key=player.name.trim().normalize('NFKC').toLocaleLowerCase('en');
      let row=records.get(key);if(!row){row={name:player.name.trim(),cups:0,trophies:0,games:0,wins:0,draws:0,recorded:0,kills:0,deaths:0,assists:0};records.set(key,row);}
      if(!seen.has(key)){row.cups++;row.trophies+=Number(team.id===champion);seen.add(key);}
      for(const match of state.matches)if(match.result && match.ids.includes(team.id) && !match.skipped && (!match.result.lineups || match.result.lineups[team.id]?.some(p=>p.id===player.id))){row.games++;row.wins+=Number(match.winner===team.id);row.draws+=Number(!match.winner);}
      const stat=stats.get(player.id);if(stat){row.recorded+=stat.games;for(const field of ['kills','deaths','assists'])row[field]+=stat[field];}
    }
  }
  return [...records.values()].sort((a,b)=>b.trophies-a.trophies || b.wins-a.wins || b.kills-a.kills || a.name.localeCompare(b.name));
}
function matchNight(data, resolve, ordered) {
  const state=resolve(data),pending=ordered(state.matches).filter(m=>!m.result && !m.skipped);
  const ready=pending.filter(m=>m.ids.every(Boolean));
  const active=ready.find(m=>m.id===data.activeMatchId) || null;
  return {state,active,next:ready.filter(m=>m!==active).slice(0,2),pending:pending.length};
}
function historyGroups(entries){
  const groups=new Map([[null,[]]]);
  for(const entry of entries){
    if(entry.scored)groups.get(null).push(entry);
    const key=entry.scored?entry.size:'unscored';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(entry);
  }
  return groups;
}
if(typeof module!=='undefined')module.exports={historyGroups,setTimelineHidden,cupMode,cupFinal,completedCup,archiveCup,careerRecords,matchNight,savedPlayers,updateSavedPlayers,mergePlayerNames,removeCupHistory};

function createTournamentExtras({canClear,verifyClear,getData,isOrganiser,isBusy,isPoolLocked,addNames,save,resetDraw,notify,goToFixtures}) {
  const $=id=>document.getElementById(id);
  const label=data=>data.headers?.banner || data.name;
  const modeLabel=value=>value==='1v1'?'1v1':value==='squads'?'5v5':value==='trios'?'3v3':value==='quads'?'4v4':value==='duos'?'2v2':value;
  const teamLabel=(state,id)=>teamDisplayLabel(state.teams.get(id));
  const button=(text,action)=>{const b=element('button','secondary',text);b.type='button';b.dataset.organiserAction='';b.onclick=async()=>{try{await action();}catch(e){notify(e.message);}};return b;};
  function controls() {
    document.querySelectorAll('[data-organiser-action]').forEach(b=>{b.hidden=!isOrganiser();b.disabled=isBusy();});
    $('archive-cup').disabled=isBusy() || !completedCup(getData(),resolveTournament);
    $('archive-cup').hidden=!isOrganiser();
    if(historySize==='removed' && !canClear()){historySize=null;renderHistory(getData());}
    document.querySelectorAll('[data-history-admin]').forEach(b=>{b.hidden=!canClear();b.disabled=isBusy();});
    $('clear-history').hidden=!canClear();
    $('clear-history').disabled=!canClear() || isBusy() || !(getData().history?.length || getData().savedDraws?.length || getData().pendingGames?.length);
    const frozen=isBusy() || isPoolLocked() || !isOrganiser();
    $('saved-players').hidden=!isOrganiser();
    $('saved-players').querySelectorAll('input,button').forEach(input=>{input.disabled=frozen;});
    $('save-player-names').disabled=frozen || !isOrganiser();
    $('remove-saved-players').disabled=frozen || !isOrganiser() || !$('saved-player-list').querySelector('input:checked');
    $('saved-player-names').disabled=frozen || !isOrganiser();
    $('add-saved-players').disabled=frozen || !$('saved-player-list').querySelector('input:checked');
  }
  function filterSaved() {
    const search=$('saved-player-search').value.trim().toLocaleLowerCase('en');
    $('saved-player-list').querySelectorAll('label').forEach(label=>{label.hidden=!label.textContent.toLocaleLowerCase('en').includes(search);});
    const selected=$('saved-player-list').querySelectorAll('input:checked').length;
    $('saved-player-count').textContent=selected+' selected · '+$('saved-player-list').querySelectorAll('input').length+' saved players';controls();
  }
  function renderSaved(data) {
    const list=$('saved-player-list'),selected=new Set([...list.querySelectorAll('input:checked')].map(input=>input.value));list.replaceChildren();
    const names=savedPlayers(data.history,data.savedPlayers);
    $('saved-player-empty').hidden=!!names.length;
    $('saved-player-tools').hidden=!names.length;
    names.forEach(name=>{const label=element('label'),input=element('input');input.type='checkbox';input.value=name;input.checked=selected.has(name);input.onchange=filterSaved;label.append(input,document.createTextNode(name));list.append(label);});
    filterSaved();
  }
  $('saved-player-search').oninput=filterSaved;
  $('save-player-names').onclick=async()=>{
    if(isBusy() || isPoolLocked() || !isOrganiser())return;
    try{
      const names=$('saved-player-names').value.split(/\r?\n/).map(name=>name.trim()).filter(Boolean);
      if(!names.length)throw Error('Enter at least one player name.');
      await save(updateSavedPlayers(getData(),names),'Save frequent players');
      $('saved-player-names').value='';notify('Players saved. Select them below to use in any game mode.');
    }catch(e){notify(e.message);}
  };
  $('remove-saved-players').onclick=async()=>{
    if(isBusy() || isPoolLocked() || !isOrganiser())return;
    const names=[...$('saved-player-list').querySelectorAll('input:checked')].map(input=>input.value);
    if(!names.length)return;
    try{await save(updateSavedPlayers(getData(),[],names),'Remove saved players');notify('Removed from saved players. Existing teams and results are kept.');}catch(e){notify(e.message);}
  };
  $('select-saved-players').onclick=()=>{$('saved-player-list').querySelectorAll('label:not([hidden]) input').forEach(input=>{input.checked=true;});filterSaved();};
  $('clear-saved-players').onclick=()=>{$('saved-player-list').querySelectorAll('input').forEach(input=>{input.checked=false;});filterSaved();};
  $('add-saved-players').onclick=()=>{
    if(isBusy() || isPoolLocked() || !isOrganiser())return;
    try{addNames([...$('saved-player-list').querySelectorAll('input:checked')].map(input=>input.value));}
    catch(e){$('saved-player-count').textContent=e.message;}
  };
  function renderNight(data) {
    const root=$('match-night');root.replaceChildren();
    const night=matchNight(data,resolveTournament,orderedMatches);
    root.hidden=(data.format==='single' && data.teamSize>=2) || (data.registrationEnabled!==false && !isOrganiser());
    const heading=element('div','section-heading');heading.append(element('h2','','Match night'),element('span','',night.active?'MATCH IN PROGRESS':'FIXTURE QUEUE'));root.append(heading);
    const cards=element('div','night-grid');
    function card(match,title) {
      const box=element('article','night-card'+(title==='Playing now'?' night-active':''));box.append(element('span','eyebrow',title));
      if(!match){
        const message=!data.matches.length?'Create a tournament in Team setup.':!night.pending?'All fixtures complete.':night.active?'The current match is underway.':'Waiting for results or qualification.';
        box.append(element('h3','',!data.matches.length?'No tournament yet':!night.pending?'Tournament complete':title==='Playing now'?'Ready when you are':'No ready fixtures'),element('p','rules',message));return box;
      }
      box.append(element('h3','',match.ids.map(id=>teamLabel(night.state,id)).join(' vs ')),element('p','night-map',match.id.toUpperCase()+' · '+(match.map || 'Choose map in server')));
      const roster=match.ids.map(id=>(night.state.teams.get(id).players || []).map(p=>p.name).join(', ')).join(' / ');
      box.append(element('p','rules',roster));
      box.append(button(title==='Playing now'?'Clear playing status':'Mark as playing',async()=>{
        const next=structuredClone(getData());if(title==='Playing now')delete next.activeMatchId;else next.activeMatchId=match.id;
        await save(next,title==='Playing now'?'Clear active fixture':'Mark '+match.id+' as playing');
      }));
      const view=element('button','secondary','Open fixtures');view.type='button';view.onclick=goToFixtures;box.append(view);return box;
    }
    if(night.active){$('broadcast-status').textContent='PLAYING NOW';$('broadcast-status').dataset.state='live';}
    cards.append(card(night.active,'Playing now'),...night.next.map((m,i)=>card(m,i?'Then':'Up next')));
    if(!night.next.length)cards.append(card(null,'Up next'));root.append(cards);
  }
  function historyMatch(cup,state,m,date,drawNumber){
    const result=m.result,map=m.map || result?.importSource?.map;
    const card=element('details','past-game');
    const hero=element('summary','single-match-map match-broadcast');
    setMapBackdrop(hero,map);
    const meta=element('div','match-broadcast-meta');
    const size=cup.teamSize+'v'+cup.teamSize;
    meta.append(element('span','eyebrow',size+(drawNumber?' · #'+drawNumber:'')+' · '+new Date(date).toLocaleDateString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric'})),
      element('span','match-broadcast-status',result?(m.winner!=null?'Final':'Draw'):drawNumber?'Saved draw':'Awaiting result'));
    card.dataset.date=date;
    meta.firstChild.append(' · '+new Date(date).toLocaleTimeString('en-GB',{timeZone:'Europe/London'}));
    const board=element('div','match-scoreboard');
    const breakdown=element('div','past-teams');
    breakdown.style.setProperty('--lineup-size',String(cup.teamSize));
    const refreshSides=[];
    const stats=resultPlayerStats(cup,result);
    const scored=Boolean(result?.recordedAt && Object.keys(stats).length &&
      (cup.format==='single' || result.importSource?.provider==='leetify'));

    m.ids.forEach((id,i)=>{
      const team=state.teams.get(id);
      const side=element('div','match-scoreboard-team'+(m.winner===id?' is-winner':''));
      const logo=factionLogo(i);logo.alt='';logo.title='';
      side.append(logo,element('strong','',teamDisplayName(team)));
      board.append(side);
      if(!i)board.append(element('div','match-broadcast-score',result?result.scores.join(' : '):'VS'));
      let guestIndex=0;
      const lineup=result?.lineups?.[id] || team.players;
      function playerLabel(player,index,showStats){
        const label=element('span','history-player');
        const verified=player.archiveId || (!player.guest && Object.hasOwn(cup.verifiedRoster||{},player.name)?cup.verifiedRoster[player.name]:null);
        const v=player.archiveStats || stats[player.id];
        const lookup=scored && !player.guest && v && (verified || lineup.filter(p=>{
          const other=stats[p.id];
          return other && other.kills===v.kills && other.deaths===v.deaths && other.assists===v.assists;
        }).length===1);
        const slot=verified || lookup?index:guestIndex++;
        const img=element('img','roster-portrait');
        img.alt='';img.src=rosterPortraitPath(i,slot);
        if(i===1 || slot % rosterSkins[i].length>=3)img.classList.add('roster-portrait-bust');
        label.append(img,element('span','',player.name+(player.guest?' · Guest':'')));
        if((verified || lookup) && typeof customArchive!=='undefined' && customArchive){
          void customArchive.rosterPortrait(verified,img,lookup?{label,result,map,side:i,stats:v,showStats}:{label});
        }
        return label;
      }
      if(!scored){
        const list=element('ol','draw-lineup');
        lineup.forEach((p,index)=>{
          const line=element('li');line.append(playerLabel(p,index));list.append(line);
        });
        const section=element('section');
        section.append(element('h4','',team.name),list);
        breakdown.append(section);
        return;
      }
      const table=element('table');
      table.append(element('caption','',teamLabel(state,id)));
      const head=table.createTHead().insertRow();
      for(const label of ['Player','Kills','Deaths','Assists','K/D'])head.append(element('th','',label));
      const body=table.createTBody();
      function addPlayer(player,index){
        const row=body.insertRow(),name=element('th');
        row.append(name);
        const cells=Array.from({length:4},()=>row.insertCell());
        cells.forEach(cell=>cell.textContent='—');
        name.append(playerLabel(player,index,v=>{
          const values=[v.kills,v.deaths,v.assists,v.deaths?(v.kills/v.deaths).toFixed(2):v.kills?'∞':'—'];
          cells.forEach((cell,n)=>cell.textContent=values[n]);
        }));
      }
      lineup.forEach(addPlayer);
      refreshSides.push((players,names)=>{
        const sidePlayers=players.filter(p=>p.side===i);
        if(!sidePlayers.some(p=>p.backfilled))return;
        // Guest aliases are not reliable identifiers. Rebuild this side by archive ID.
        body.replaceChildren();
        guestIndex=0;
        sidePlayers.forEach((p,j)=>addPlayer({name:names[p.id],archiveId:p.id,archiveStats:p},j));
        for(let j=sidePlayers.length;j<lineup.length;j++)addPlayer({name:'Player '+(j+1),guest:true},j);
      });
      breakdown.append(table);
    });
    hero.append(meta,element('h3','',map?map.replace(/_faceit$/i,'').replaceAll('_',' '):m.label || m.id.toUpperCase()),board,element('span','past-toggle',scored?'Player scores':'Lineups'));
    card.append(hero);
    if(drawNumber)card.append(element('p','rules','Revision '+m.id+(result?' · Leetify team score':' · No score recorded')));
    else if(!result)card.append(element('p','rules','No verified score yet.'));
    if(result?.tiebreakWinner)card.append(element('p','rules','Tiebreak winner · '+teamLabel(state,result.tiebreakWinner)));
    if(result)card.append(element('p','rules',scored?'Individual stats are shown only for verified Steam players.':'No verified Steam stats for this match.'));
    if(scored && typeof customArchive!=='undefined' && customArchive){
      const results=element('div','history-results');
      results.append(breakdown);
      card.append(results);
      card.addEventListener('toggle',()=>{
        if(card.open){
          void customArchive.matchAwards(results,result,map,m.ids.map(id=>teamDisplayName(state.teams.get(id))),
            (players,names)=>refreshSides.forEach(refresh=>refresh(players,names)));
        }
      });
    }else card.append(breakdown);
    return card;
  }
  function tournamentHistory(entry,state,games){
    const cup=entry.tournament,wrap=element('section','history-tournament');
    const heading=element('div','section-heading');
    heading.append(element('h3','',entry.title),element('span','',new Date(entry.archivedAt).toLocaleDateString('en-GB',{timeZone:'Europe/London'})+' · '+cup.teamSize+'v'+cup.teamSize+' · '+games.length+' played'));
    wrap.append(heading);
    const detail=element('div','archived-score');
    function decorate(card,m){
      if(!m.result || m.skipped)return;
      card.classList.add('history-played');
      card.tabIndex=0;card.setAttribute('role','button');
      card.setAttribute('aria-label','View '+m.id.toUpperCase()+' · '+m.ids.map(id=>teamLabel(state,id)).join(' vs ')+' · '+m.result.scores.join(' to '));
      card.onclick=()=>{
        const score=historyMatch(cup,state,m,m.result.recordedAt || entry.archivedAt);
        score.open=true;
        detail.replaceChildren(score);
        score.querySelector('summary').focus({preventScroll:true});
        score.scrollIntoView({block:'nearest'});
      };
      card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();card.click();}};
    }
    const matches=state.matches;
    function roundColumn(title,fixtures){
      const column=element('div','round'),list=element('div','match-list');
      column.append(element('h4','round-heading',title),list);
      for(const m of fixtures){
        const card=fixtureCard(m,state.teams);
        decorate(card,m);list.append(card);
      }
      return column;
    }
    const groups=[...new Set(matches.filter(m=>m.group).map(m=>m.group))];
    if(groups.length){
      const grid=element('div','history-rounds');
      for(const id of groups)grid.append(roundColumn('Group '+id,matches.filter(m=>m.group===id)));
      wrap.append(grid);
    }
    if(cup.format==='double'){
      const grid=element('div','bracket double-bracket');
      renderConnectedBracket(grid,matches,state.teams,decorate);wrap.append(grid);
    }else{
      const grid=element('div','history-rounds'),playoffs=matches.filter(m=>!m.group);
      for(const round of [...new Set(playoffs.map(m=>m.round))].sort((a,b)=>a-b)){
        grid.append(roundColumn(knockoutRoundName({round},matches),playoffs.filter(m=>m.round===round)));
      }
      wrap.append(grid);
    }
    wrap.append(detail);
    const remove=button('Delete archived cup',async()=>{
      if(!canClear() || isBusy() || !await verifyClear() || !canClear() || isBusy())return;
      if(!confirm('Delete the archived cup “'+entry.title+'” for everyone? Its results will be removed from History. Players from this cup leave the picker unless you have saved a player list. The current tournament and typed player pool are kept.'))return;
      await save(removeCupHistory(getData(),entry.id),'Delete archived cup: '+entry.title);
      notify('Archived cup deleted. Saved players updated.');
    });remove.classList.add('danger');remove.dataset.historyAdmin='';wrap.append(remove);

    return wrap;
  }
  function historyImport(data,target,record){
    const box=element('div','history-import');
    box.dataset.historyAdmin='';
    const input=element('input');
    input.type='text';input.placeholder='Paste a Leetify match URL';input.autocomplete='off';
    input.setAttribute('aria-label','Leetify match URL');
    const linked=record.leetifyMatchId;
    if(linked)input.value='https://leetify.com/app/match-details/'+linked;
    const note=element('p','rules',record.leetifyError || (linked?
      'Queued for Supabase. Reload saved data after it checks the match.':
      target.revision?'Score only · Supabase checks map, time and at least 75% of player names.':'Supabase checks the map, time and linked Steam players before importing.'));
    note.setAttribute('role','status');
    async function update(clear){
      try{
        if(!canClear() || isBusy())return;
        const id=clear?null:leetifyMatchId(input.value);
        if(id && (importedGameUsage(data,'leetify:'+id).length ||
          (data.savedDraws||[]).some(d=>d!==record && (d.result?.importSource?.matchId===id || d.leetifyMatchId===id)) ||
          data.pendingGames?.some(p=>p.session!==record && p.session.leetifyMatchId===id) ||
          (record!==data.customSession && data.customSession?.leetifyMatchId===id)))throw Error('This Leetify match is already linked to another game.');
        if(!await verifyClear())throw Error('GitHub administrator access could not be verified.');
        if(!canClear() || isBusy() || data!==getData() || !box.isConnected)return;
        const next=structuredClone(data);
        const dest=target.pendingId?next.pendingGames.find(p=>p.session.id===target.pendingId).session:target.revision?next.savedDraws.find(d=>d.revision===target.revision):next.customSession;
        delete dest.leetifyError;
        if(clear)delete dest.leetifyMatchId;
        else dest.leetifyMatchId=id;
        await save(next,clear?'Clear Leetify match link':'Queue Leetify match import');
        notify(clear?'Leetify link removed.':'Leetify match queued. Reload saved data after Supabase checks it.');
      }catch(e){note.textContent=e.message;}
    }
    const submit=button('Import from Leetify',()=>update(false));
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submit.click();}};
    box.append(input,submit);
    if(linked)box.append(button('Clear link',()=>update(true)));
    box.append(note);
    return box;
  }
  let historySize=null;
  function openHistoryMatch(target){
    historySize=null;
    renderHistory(getData(),target);
  }
  function renderHistory(data,selected) {
    const root=$('cup-history'),entries=[],tournaments=[];
    root.replaceChildren();
    const removed=[];
    function addMatch(item,target,entry){
      const hidden=item.hiddenFromTimeline===true;
      (hidden?removed:entries).push({...entry,target,scored:!!item.result,render(){
        const card=entry.render();
        if(!hidden && !item.result && (target.revision || target.pendingId || (target.sessionId && data.gameProvider!=='faceit'))){
          card.append(historyImport(data,target,target.pendingId?data.pendingGames.find(p=>p.session.id===target.pendingId).session:target.revision?item:data.customSession));
        }
        const action=button(hidden?'Restore to timeline':'Remove from timeline',async()=>{
          if(!canClear() || isBusy() || !card.isConnected)return;
          if(!await verifyClear()){notify('GitHub administrator access could not be verified. History is unchanged.');return;}
          if(!canClear() || isBusy() || !card.isConnected || getData()!==data)return;
          const title=(item.map || 'Match')+' · '+entry.size+'v'+entry.size+' · '+new Date(entry.date).toLocaleString('en-GB',{timeZone:'Europe/London'});
          const question=hidden?'Restore this match to the timeline for everyone?':'Remove this match from the timeline for everyone? You can restore it under Removed. Results, brackets and stats are kept.';
          if(!confirm(title+'\n\n'+question))return;
          await save(setTimelineHidden(data,target,!hidden),hidden?'Restore match to timeline':'Remove match from timeline');
          notify(hidden?'Match restored to the timeline.':'Match removed from the timeline. Restore it under Removed.');
        });
        action.dataset.historyAdmin='';
        action.classList.add('timeline-action');
        if(!hidden)action.classList.add('danger');
        card.append(action);
        return card;
      }});
    }
    for(const {session,tournament:cup} of data.pendingGames||[]){
      const state=resolveTournament(cup),m=state.matches.find(m=>m.id===session.fixture);
      if(m && !m.result)addMatch(m,{pendingId:session.id,fixture:m.id},{
        size:cup.teamSize,date:session.at,render:()=>historyMatch(cup,state,m,session.at)
      });
    }
    if(data.customSession){
      const state=resolveTournament(data),m=state.matches.find(m=>m.id===data.customSession.fixture);
      if(m && !m.result && m.ids.every(id=>state.teams.has(id))){
        addMatch(m,{sessionId:data.customSession.id,fixture:m.id},{size:data.teamSize,date:data.customSession.at,render:()=>historyMatch(data,state,m,data.customSession.at)});
      }
    }
    for(const entry of [...(data.history||[])].reverse()){
      const cup=entry.tournament,state=resolveTournament(cup);
      const games=orderedMatches(state.matches).filter(m=>m.result && !m.skipped).reverse();
      if(cup.format!=='single' && games.length){
        tournaments.push({date:entry.archivedAt,render:()=>tournamentHistory(entry,state,games)});
      }
      for(const m of games){
        const date=m.result.recordedAt || entry.archivedAt;
        addMatch(m,{entryId:entry.id,fixture:m.id},{size:cup.teamSize,date,render(){
          const card=historyMatch(cup,state,m,date);
          if(games.length>1)card.querySelector('.eyebrow').append(' · '+entry.title);
          if(m===games[0] && !entry.partial && cup.format!=='single'){
            const details=element('div','past-draw');
            const download=element('button','secondary','Download champion card');download.type='button';download.onclick=()=>downloadCard(cup,entry.title);details.append(download);
            card.append(details);
          }
          return card;
        }});
      }
    }
    const draws=data.savedDraws||[];
    draws.forEach((draw,i)=>{
      addMatch(draw,{revision:draw.revision},{size:draw.teams[0].players.length,date:draw.at,render(){
      const teams=draw.teams.map(t=>({...t,players:t.players.map(name=>({name}))}));
      const scores=draw.result?.scores;
      const winner=!scores || scores[0]===scores[1]?null:scores[0]>scores[1]?0:1;
      return historyMatch({teamSize:teams[0].players.length,teams},{teams:new Map(teams.entries())},
        {id:draw.revision,ids:[0,1],map:draw.map,result:draw.result,winner},draw.at,draws.length-i);
      }});
    });
    const filters=$('history-filters');
    const groups=historyGroups(entries);
    const sizes=[...groups.keys()].filter(key=>typeof key==='number').sort((a,b)=>b-a);
    if(groups.has('unscored'))sizes.push('unscored');
    if(tournaments.length)sizes.unshift('tournaments');
    if(removed.length && canClear())sizes.push('removed');
    if(!sizes.includes(historySize))historySize=null;
    filters.replaceChildren();
    for(const size of [null,...sizes]){
      const choice=element('button','secondary',size===null?'All':size==='unscored'?'Unscored ('+groups.get(size).length+')':size==='removed'?'Removed':size==='tournaments'?'Tournaments':size+'v'+size);
      choice.type='button';
      if(size==='removed')choice.dataset.historyAdmin='';
      choice.setAttribute('aria-pressed',String(size===historySize));
      choice.onclick=()=>{
        historySize=size;
        renderHistory(getData());
        controls();
        filters.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      };
      filters.append(choice);
    }
    const items=historySize==='removed'?removed:historySize==='tournaments'?tournaments:groups.get(historySize);
    items.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
    if(!items.length){root.append(element('p','rules',groups.has('unscored')?'No scores yet. Open Unscored to see pending games.':'No matches saved yet.'));return;}
    const more=element('button','secondary');
    more.type='button';
    root.append(more);
    const selectedIndex=selected?items.findIndex(({target})=>selected.revision!=null
      ?target.revision===selected.revision
      :selected.entryId!=null && target.entryId===selected.entryId && target.fixture===selected.fixture):-1;
    let index=0;
    function showMore(){
      const end=Math.min(Math.max(selectedIndex+1,index+(items[0].scored?25:15)),items.length);
      while(index<end)root.insertBefore(items[index++].render(),more);
      more.hidden=index===items.length;
      more.textContent='Show more ('+index+' of '+items.length+')';
      controls();
    }
    more.onclick=showMore;
    showMore();
    if(selectedIndex>=0){
      const card=root.children[selectedIndex];
      card.open=true;
      card.querySelector('summary').focus({preventScroll:true});
      card.scrollIntoView({block:'start'});
    }else if(selected)notify('This match is no longer in history.');
  }
  async function downloadCard(data,title=label(data)) {
    try {
      const final=cupFinal(data,resolveTournament);if(!final?.winner)throw Error('A champion card is available once the final is decided.');
      await document.fonts.ready;
      const state=resolveTournament(data),winner=state.teams.get(final.winner),canvas=document.createElement('canvas');canvas.width=1200;canvas.height=1080;const ctx=canvas.getContext('2d');
      ctx.fillStyle='#101316';ctx.fillRect(0,0,1200,1080);ctx.fillStyle='#ff9b01';ctx.fillRect(0,0,1200,14);ctx.fillRect(60,80,6,440);
      const text=(value,x,y,size,color='#f4f4f4',max=1070)=>{ctx.fillStyle=color;ctx.font='700 '+size+'px Rajdhani, sans-serif';while(ctx.measureText(value).width>max && size>14){size--;ctx.font='700 '+size+'px Rajdhani, sans-serif';}ctx.fillText(value,x,y);};
      text(data.headers?.brand || data.name,90,110,30,'#b8bcbf');text(title,90,175,45);text('TOURNAMENT CHAMPIONS',90,270,28,'#ff9b01');text(teamDisplayName(winner),90,360,74);
      text((winner.players || []).map(p=>p.name).join(' / '),90,415,28,'#b8bcbf');text('FINAL  '+final.result.scores.join(' – ')+(final.result.tiebreakWinner?'  ·  TIEBREAK WIN':''),90,505,42,'#ff9b01');
      text(final.ids.map(id=>teamLabel(state,id)).join(' vs '),90,550,24,'#b8bcbf');text(modeLabel(cupMode(data))+'  //  '+(final.map || 'COUNTER-STRIKE'),90,620,22);
      text('TOURNAMENT PODIUM',90,710,26,'#b8bcbf');
      const places=tournamentPodium(data,state);
      // Raised champion in the centre, with silver and bronze either side.
      for(const [rank,x,y,color] of [[2,60,800,'#bfcbd5'],[1,430,750,'#ff9b01'],[3,800,825,'#cf9862']]) {
        const place=places.find(p=>p.rank===rank),width=340;
        ctx.fillStyle=rank===1?'#30271b':'#1b2025';ctx.fillRect(x,y,width,1010-y);
        ctx.fillStyle=color;ctx.fillRect(x,y,width,4);
        text(rank===1?'1ST · CHAMPION':rank===2?'2ND · RUNNER-UP':place.ids.length>1?'JOINT 3RD':'3RD',x+20,y+38,23,color,width-40);
        if(!place.ids.length){text('—',x+20,y+80,26,'#f4f4f4',width-40);text(place.note,x+20,y+115,17,'#b8bcbf',width-40);continue;}
        place.ids.forEach((id,index)=>{
          const team=state.teams.get(id),record=podiumRecord(state.matches,id),line=y+80+index*58;
          text(teamDisplayName(team),x+20,line,27,'#f4f4f4',width-40);
          text(record.won+(record.won===1?' win · ':' wins · ')+record.lost+(record.lost===1?' loss':' losses')+(record.drawn?' · '+record.drawn+' draws':''),x+20,line+24,17,'#b8bcbf',width-40);
        });
      }
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not generate the card.');
      const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=(title.replace(/[^a-z0-9_-]+/gi,'-').slice(0,80) || 'tournament')+'-champions.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    }catch(e){notify(e.message);}
  }
  $('clear-history').onclick=async()=>{
    if(!canClear() || isBusy() || !(getData().history?.length || getData().savedDraws?.length || getData().pendingGames?.length))return;
    if(!await verifyClear()){notify('GitHub administrator access could not be verified. History is unchanged.');return;}
    if(!canClear() || isBusy())return;
    const count=getData().history?.length||0;
    if(!confirm('Clear all '+count+' archived cup'+(count===1?'':'s')+' and '+(getData().savedDraws?.length||0)+' saved draws and pending checks across ALL team sizes for everyone? Verified Steam stats are kept. Your saved player list is kept. The current tournament and typed player pool are kept.'))return;
    try{await save(removeCupHistory(getData()),'Clear all archived tournament history');notify('History cleared. Verified Steam stats are unchanged.');}
    catch(e){notify(e.message);}
  };
  $('champion-card').onclick=()=>downloadCard(getData());
  $('archive-cup').onclick=()=>{
    $('archive-title').value=label(getData());$('archive-status').textContent='';$('archive-dialog').showModal();$('archive-title').focus();
  };
  $('close-archive').onclick=()=>$('archive-dialog').close();
  $('archive-form').onsubmit=async event=>{
    event.preventDefault();if(!isOrganiser() || isBusy())return;
    $('confirm-archive').disabled=true;
    try{const next=archiveCup(getData(),resolveTournament,emptyTournament,$('archive-title').value);await save(next,'Archive completed cup and start a new tournament');resetDraw();$('archive-dialog').close();notify('Cup archived. Load players in Team setup for your next tournament.');}
    catch(e){$('archive-status').textContent=e.message;}finally{$('confirm-archive').disabled=false;}
  };
  return {controls,openHistoryMatch,render(data){renderSaved(data);renderNight(data);renderHistory(data);$('champion-card').hidden=!cupFinal(data,resolveTournament)?.winner;controls();}};
}
