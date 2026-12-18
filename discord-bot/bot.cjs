const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {Client,GatewayIntentBits,Events,PermissionFlagsBits,SlashCommandBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,EmbedBuilder,escapeMarkdown,MessageFlags}=require('discord.js');
const {steamId,lastGame,steamRegistrationName}=require('./player-profile.cjs');
const cloud=require('./custom-games.cjs').createCloud();
const {register,publishEvent,teamAnnouncements}=require('./core.cjs');
const {renderTeamAnnouncementImages:renderTeamImages}=require('./team-image.cjs');
const {syncFaceitGames}=require('./faceit.cjs');
const {syncResultCards}=require('./results.cjs');
const {createOperations}=require('./operations.cjs');
const {createCaseRoll}=require('./case-roll.cjs');
const handleCaseRoll=createCaseRoll();
const {createCounter,counterCommand}=require('./counter.cjs');
for(const key of ['DISCORD_TOKEN','DISCORD_GUILD_ID','GITHUB_TOKEN','GITHUB_REPOSITORY','GITHUB_BRANCH','SITE_URL'])if(!process.env[key])throw Error('Missing '+key);
if(!/^[\w.-]+\/[\w.-]+$/.test(process.env.GITHUB_REPOSITORY))throw Error('Invalid repository.');
if(new URL(process.env.SITE_URL).protocol!=='https:')throw Error('SITE_URL must use HTTPS.');
const file=path.resolve(process.env.DATA_FILE || './data/events.json');
let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{events:[]};
function save(){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2));fs.renameSync(file+'.tmp',file);}
function admin(i){return i.memberPermissions?.has(PermissionFlagsBits.Administrator) || (process.env.DISCORD_ADMIN_ROLE_ID && i.member.roles.cache.has(process.env.DISCORD_ADMIN_ROLE_ID));}
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildVoiceStates]});
const counter=createCounter({client,data,save,admin});
const liveDraw=process.env.DISCORD_LIVE_DRAW==='1'?require('./live-draw.cjs').createLiveDraw({
  siteOrigin:new URL(process.env.SITE_URL).origin,
  eventById:id=>data.events.find(e=>e.id===id && e.publishedAt && !e.cancelledAt && !e.discordDeletedAt),
  applicationId:()=>client.application?.id
}):null;
async function alertVoiceMembers(guild,message,announcement){
  const connected=[...guild.voiceStates.cache.values()].filter(state=>state.channelId);
  const ids=[];
  for(const state of connected){
    const user=state.member?.user || client.users.cache.get(state.id) || await client.users.fetch(state.id);
    if(!user.bot)ids.push(user.id);
  }
  // Keep each alert within Discord's message length and explicit mention limits.
  for(let start=0;start<ids.length;start+=75){
    const users=ids.slice(start,start+75);
    await message.reply({content:announcement+'\n'+users.map(id=>'<@'+id+'>').join(' '),
      allowedMentions:{parse:[],users,repliedUser:false}});
  }
}
function card(event){
  if(event.cancelledAt)return {embeds:[new EmbedBuilder().setTitle(event.title).setColor(0xed4245).setDescription('Event cancelled by an organiser. Registration and voting are closed.')],components:[],allowedMentions:{parse:[]}};
  const rows=[new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('register:'+event.id).setLabel(cloud?'Join with Steam':'Register me to play').setStyle(ButtonStyle.Primary).setDisabled(!!event.publishedAt),
    ...(cloud && !event.publishedAt?[new ButtonBuilder().setCustomId('guest:'+event.id).setLabel('Join as guest').setStyle(ButtonStyle.Secondary)]:[]),
    new ButtonBuilder().setCustomId(event.publishedAt?'ops:withdrawrequest:'+event.id:'withdraw:'+event.id).setLabel(event.publishedAt?'Request withdrawal':'Withdraw').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('publish:'+event.id).setLabel('Publish game').setStyle(ButtonStyle.Success).setDisabled(!!event.publishedAt || event.players.length!==event.capacity))];
  if(event.publishedAt)rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ops:wait:'+event.id).setLabel(cloud?'Wait with Steam':'Join waiting list').setStyle(ButtonStyle.Secondary),...(cloud?[new ButtonBuilder().setCustomId('ops:waitguest:'+event.id).setLabel('Wait as guest').setStyle(ButtonStyle.Secondary)]:[]),new ButtonBuilder().setCustomId('ops:leavewait:'+event.id).setLabel('Leave waiting list').setStyle(ButtonStyle.Secondary)));
  if(event.publishedAt && event.waitingList?.length)rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ops:publishwait:'+event.id).setLabel('Publish waiting player').setStyle(ButtonStyle.Success)));
  if(event.publishedAt)rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('View tournament').setStyle(ButtonStyle.Link).setURL(process.env.SITE_URL)));
  return {embeds:[new EmbedBuilder().setTitle(event.title).setColor(0xffaa1d).setDescription(event.players.length?event.players.map((p,i)=>(i+1)+'. '+escapeMarkdown(p.name)).join('\n'):'No players registered yet.').setFooter({text:event.players.length+'/'+event.capacity+' players · '+(event.waitingList?.length||0)+' waiting · '+(event.publishedAt?'Published · roster locked':cloud?'Steam tracks public stats. Guests share a roster name only.':'Submit your gaming name to register. Names become public when published.')})],components:rows,allowedMentions:{parse:[]}};
}
async function update(event){const channel=await client.channels.fetch(event.channelId);const message=await channel.messages.fetch(event.messageId);await message.edit(card(event));}
client.once(Events.ClientReady,async()=>{
  const command=new SlashCommandBuilder().setName('csgame').setDescription('Create a tournament registration event').setDMPermission(false).addStringOption(o=>o.setName('title').setDescription('Event title').setRequired(true).setMaxLength(100)).addIntegerOption(o=>o.setName('players').setDescription('Required players').setRequired(true).setMinValue(2).setMaxValue(64));
  const link=cloud?new SlashCommandBuilder().setName('cssteam').setDescription('Verify your Steam account privately').setDMPermission(false):new SlashCommandBuilder().setName('cssteam').setDescription('Save a Steam profile for match lookup and public leaderboard rosters').setDMPermission(false)
    .addStringOption(o=>o.setName('profile').setDescription('Steam profile URL or SteamID64 to share with the leaderboard').setRequired(true));
  const latest=new SlashCommandBuilder().setName('cslastgame').setDescription('Post your latest Leetify CS2 match in this channel').setDMPermission(false);
  for(const cmd of [link,latest])await client.application.commands.create(cmd,process.env.DISCORD_GUILD_ID);
  await client.application.commands.create(command,process.env.DISCORD_GUILD_ID);
  await client.application.commands.create(new SlashCommandBuilder().setName('csroll').setDescription('Open a case to pick a random non-bot server member').setDMPermission(false),process.env.DISCORD_GUILD_ID);
  await client.application.commands.create(new SlashCommandBuilder().setName('csrollchannel').setDescription('Open a case to pick a random member from your voice channel').setDMPermission(false),process.env.DISCORD_GUILD_ID);
  if(liveDraw)await client.application.commands.create(new SlashCommandBuilder().setName('cswatch').setDescription('Start a watch party for live team creation').setDMPermission(false),process.env.DISCORD_GUILD_ID);
  await client.application.commands.create(counterCommand(),process.env.DISCORD_GUILD_ID);
  void counter.resume();
  const commands=await client.application.commands.fetch({guildId:process.env.DISCORD_GUILD_ID});
  for(const old of commands.values())if(['event','event-admin','organiser','playgame','playpublish','playorganiser','csorganiser'].includes(old.name))await client.application.commands.delete(old.id,process.env.DISCORD_GUILD_ID);
  await client.application.commands.create(new SlashCommandBuilder().setName('cspublish').setDescription('Open your private event publishing panel').setDMPermission(false),process.env.DISCORD_GUILD_ID);
  await client.application.commands.create(new SlashCommandBuilder().setName('csadmin').setDescription('Private game-night controls, substitutes, imports and voice channels').setDMPermission(false),process.env.DISCORD_GUILD_ID);
  for(const event of data.events){if(event.discordDeletedAt)continue;try{await update(event);}catch{console.error('Could not refresh an existing event card. Check channel permissions.');}}
  console.log('Registration bot ready.');
  void syncTeams();setInterval(()=>void syncTeams(),30000);
  let faceitSyncing=false;const refreshFaceit=async()=>{if(faceitSyncing)return;faceitSyncing=true;try{await refreshFaceitImports();}catch(error){console.error('FACEIT game sync failed. Will retry in five minutes.');}finally{faceitSyncing=false;}};void refreshFaceit();setInterval(()=>void refreshFaceit(),300000);
});
let faceitImportPending=null;
function refreshFaceitImports(){
  if(!faceitImportPending)faceitImportPending=syncFaceitGames().finally(()=>{faceitImportPending=null;});
  return faceitImportPending;
}
let queue=Promise.resolve();
let syncingTeams=false;
const serial=operation=>{const next=queue.then(operation);queue=next.catch(()=>{});return next;};
const operations=createOperations({cloud,client,data,save,admin,update,serial,refreshImports:refreshFaceitImports});
async function syncTeams(){
  if(syncingTeams)return;syncingTeams=true;
  const operation=queue.then(async()=>{
    await operations.syncCaptainRequests();
    const url='https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY+'/contents/tournament.json?ref='+encodeURIComponent(process.env.GITHUB_BRANCH);
    const response=await fetch(url,{headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Team sync read failed.');
    const file=await response.json(),tournament=JSON.parse(Buffer.from(file.content,'base64').toString('utf8'));
    const event=data.events.find(event=>event.id===tournament.discordEventId && event.publishedAt && !event.cancelledAt);
    if(!event || !tournament.teams?.length)return;
    const roster=teamAnnouncements(tournament,escapeMarkdown),signature='team-image-v3:'+JSON.stringify([roster,tournament.serverAddress||'',tournament.headers?.banner,tournament.name,tournament.format,tournament.teamSize,tournament.teams.map(team=>[team.id,team.name,team.captainId,team.players?.map(player=>[player.id,player.name])]),tournament.format==='single' && [tournament.matches?.[0]?.sources,tournament.matches?.[0]?.map,tournament.matches?.[0]?.result?.scores,tournament.activeMatchId]]);
    const map=tournament.format==='single'?tournament.matches?.[0]?.map:null;
    const descriptions=['Teams ready · '+tournament.teamSize+'v'+tournament.teamSize+(map?' · '+escapeMarkdown(map):'')];
    const channel=await client.channels.fetch(event.channelId),registration=await channel.messages.fetch(event.messageId);
    await syncResultCards({tournament,event,channel,registration,save});
    await operations.sync(tournament,event);
    if(event.teamSignature===signature)return;
    const images=await renderTeamImages(tournament);
    event.teamMessageIds ||= [];
    for(let i=0;i<descriptions.length;i++){
      const payload={embeds:[new EmbedBuilder().setTitle((event.title+' · Teams').slice(0,256)).setColor(0xf5a623).setDescription(descriptions[i]).setURL(process.env.SITE_URL)],allowedMentions:{parse:[],repliedUser:false}};
      payload.attachments=[];
      const actions=new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('View game').setStyle(ButtonStyle.Link).setURL(process.env.SITE_URL));
      if(tournament.serverAddress){const link=new URL('connect.html',process.env.SITE_URL.endsWith('/')?process.env.SITE_URL:process.env.SITE_URL+'/');link.searchParams.set('event',event.id);link.searchParams.set('autoconnect','1');actions.addComponents(new ButtonBuilder().setLabel('Connect to match').setStyle(ButtonStyle.Link).setURL(link.href));}
      payload.components=[actions,new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ops:sort:'+event.id).setLabel('Sort VC').setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId('ops:cleanup:'+event.id).setLabel('Clean up voice channels').setStyle(ButtonStyle.Secondary))];
      if(i===0 && images.length){
        payload.files=images;payload.embeds[0].setImage('attachment://'+images[0].name);
        for(const image of images.slice(1))payload.embeds.push(new EmbedBuilder().setImage('attachment://'+image.name));
      }
      let message=null;
      if(event.teamMessageIds[i])try{message=await channel.messages.fetch(event.teamMessageIds[i]);}catch(error){if(error.code!==10008)throw error;}
      if(message)await message.edit(payload);
      else {message=await registration.reply(payload);event.teamMessageIds[i]=message.id;save();}
    }
    for(const id of event.teamMessageIds.slice(descriptions.length))try{await channel.messages.delete(id);}catch(error){if(error.code!==10008)throw error;}
    event.teamMessageIds=event.teamMessageIds.slice(0,descriptions.length);event.teamSignature=signature;save();
  });
  queue=operation.catch(()=>{});
  try{await operation;}catch{console.error('Could not sync published teams to Discord. Will retry automatically.');}finally{syncingTeams=false;}
}
client.on(Events.InteractionCreate,async i=>{
  console.log('Discord interaction:',i.commandName || i.customId?.split(':')[0],'age ms:',Date.now()-i.createdTimestamp);
  if(i.guildId!==process.env.DISCORD_GUILD_ID)return;
  try{
    if(i.isChatInputCommand() && i.commandName==='cssteam'){
      await i.deferReply({flags:MessageFlags.Ephemeral});
      if(cloud){
        const p=await cloud.profile(i.user.id);
        return i.editReply(p?'Steam verified. Choose Join with Steam on the event to track stats, or Join as guest to skip tracking.':await cloud.login(i.user.id));
      }
      const id=await steamId(i.options.getString('profile',true));
      data.steamProfiles??={};
      data.steamProfiles[i.user.id]=id;
      save();
      return i.editReply('Saved. Your Steam ID will accompany your gaming name on published event rosters.');
    }
    if(i.isChatInputCommand() && i.commandName==='cslastgame'){
      const id=cloud?(await cloud.profile(i.user.id))?.steam_id:data.steamProfiles?.[i.user.id];
      if(!id)return i.reply({content:'Link your Steam profile first with /cssteam.',flags:MessageFlags.Ephemeral});
      await i.deferReply();
      const result=await lastGame(id,'leetify');
      const payload=typeof result==='string'?{content:result}:result;
      return i.editReply({...payload,allowedMentions:{parse:[]}});
    }
    const startParty=i.isChatInputCommand() && i.commandName==='cswatch';
    if(startParty || (i.isButton() && i.customId==='join-live-draw')){
      if(!liveDraw)return i.reply({content:'Live team creation is offline.',flags:MessageFlags.Ephemeral});
      if(startParty && !admin(i))return i.reply({content:'Only event organisers can start a watch party.',flags:MessageFlags.Ephemeral});
      const response=await i.launchActivity({withResponse:true});
      const instance=response.resource?.activityInstance?.instanceId || response.interaction.activityInstanceId;
      if(instance)liveDraw.attach(instance);
      if(startParty){
        const invitation=await i.channel.send({content:'**Team creation watch party**',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('join-live-draw').setLabel('Join watch party').setStyle(ButtonStyle.Primary))],allowedMentions:{parse:[]}});
        await alertVoiceMembers(i.guild,invitation,'The team creation watch party is open. Click **Join watch party** above.');
      }
      return;
    }
    if(await counter.handle(i))return;
    if(await handleCaseRoll(i))return;
    if(await operations.handle(i))return;
    if(i.isChatInputCommand() && i.commandName==='cspublish'){
      if(!admin(i))return i.reply({content:'Only event organisers can open this panel.',flags:MessageFlags.Ephemeral});
      const events=data.events.filter(e=>!e.publishedAt && !e.cancelledAt).slice(-25).reverse();
      if(!events.length)return i.reply({content:'No unpublished events. Create one with /csgame.',flags:MessageFlags.Ephemeral});
      const menu=new StringSelectMenuBuilder().setCustomId('admin-select').setPlaceholder('Select an event to publish').addOptions(events.map(e=>({label:e.title,value:e.id,description:e.players.length+'/'+e.capacity+' players registered'})));
      return i.reply({content:'Select an event. This panel is visible only to you. Showing the latest 25 unpublished events.',components:[new ActionRowBuilder().addComponents(menu)],flags:MessageFlags.Ephemeral});
    }
    if(i.isStringSelectMenu() && i.customId==='admin-select'){
      if(!admin(i))throw Error('Only event organisers can publish.');
      const event=data.events.find(e=>e.id===i.values[0]);if(!event || event.cancelledAt)throw Error('Event unavailable or cancelled.');
      return i.update({content:escapeMarkdown(event.title)+' · '+event.players.length+'/'+event.capacity+' players. Publishing locks registrations and makes gaming names public.',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('publish:'+event.id).setLabel('Publish to site').setStyle(ButtonStyle.Success).setDisabled(!!event.publishedAt || event.players.length!==event.capacity))]});
    }
    if(i.isChatInputCommand() && i.commandName==='csgame'){
      if(!admin(i))return i.reply({content:'Only event organisers can create events.',flags:MessageFlags.Ephemeral});
      await i.deferReply({flags:MessageFlags.Ephemeral});
      const event={id:randomUUID(),title:i.options.getString('title').trim(),capacity:i.options.getInteger('players'),players:[],channelId:i.channelId};
      if(!event.title)throw Error('Enter an event title.');
      const message=await i.channel.send(card(event));event.messageId=message.id;data.events.push(event);save();
      try{await alertVoiceMembers(i.guild,message,'Game registration is open. Sign up on the event above.');}
      catch{ return i.editReply('Event created. The voice alert could not be completed.'); }
      return i.editReply('Event created.');
    }
    if(!i.isButton() && !i.isModalSubmit())return;
    const [action,id]=i.customId.split(':'),event=data.events.find(e=>e.id===id);if(!event || event.cancelledAt)throw Error('Event unavailable or cancelled.');
    if((action==='guest' && cloud) || (action==='register' && !cloud && !data.steamProfiles?.[i.user.id])){
      if(event.publishedAt)throw Error('Registration is closed.');
      const input=new TextInputBuilder().setCustomId('name').setLabel('Gaming name · Submit registers you to play').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(40).setValue((event.players.find(p=>p.userId===i.user.id)?.name || i.member.displayName).slice(0,40));
      return i.showModal(new ModalBuilder().setCustomId('submit:'+id).setTitle(cloud?'Join as guest · No stats':'Register me to play').addComponents(new ActionRowBuilder().addComponents(input)));
    }
    if(!['register','submit','withdraw','publish'].includes(action))return;
    if(action==='publish' && !admin(i))throw Error('Only event organisers can publish.');
    await i.deferReply({flags:MessageFlags.Ephemeral});
    const operation=queue.then(async()=>{
      if(event.cancelledAt)throw Error('This event has been cancelled.');
      if(action==='submit'||action==='register'){if(event.offer && !event.offer.acceptedAt && Date.now()-Date.parse(event.offer.createdAt)>600000){delete event.offer;save();}if(event.offer && !event.offer.outId && event.players.length>=event.capacity-1)throw Error('The last place is reserved for an offered substitute. Join the waiting list.');const guest=cloud && action==='submit';
        const verified=cloud && !guest && await cloud.profile(i.user.id);
        if(cloud && !guest && !verified)return i.editReply(await cloud.login(i.user.id));
        const linked=cloud?null:data.steamProfiles?.[i.user.id];
        const name=verified?verified.display_name:linked?await steamRegistrationName(linked):i.fields.getTextInputValue('name');
        register(event,i.user.id,name);
        const member=event.players.find(p=>p.userId===i.user.id);
        member.nameSteamId=linked;
        if(cloud)member.publicId=guest?null:verified.id;}
      if(action==='withdraw'){if(event.publishedAt)throw Error('Registration is closed.');event.players=event.players.filter(p=>p.userId!==i.user.id);if(event.waitingList?.length && !event.offer)await operations.offer(event);}
      if(action==='publish'){
        if(event.publishedAt)throw Error('Already published.');
        const snapshot=structuredClone(event);
        await Promise.all(snapshot.players.map(async p=>{
          if(cloud){
            if(p.publicId===null)return;
            const profile=await cloud.profile(p.userId);
            if(!profile){p.publicId=null;return;}
            p.name=profile.display_name;
            p.publicId=profile.id;
            return;
          }
          const linked=data.steamProfiles?.[p.userId];
          if(linked && linked!==p.nameSteamId){p.name=await steamRegistrationName(linked);p.nameSteamId=linked;}
        }));
        if(snapshot.captainVote?.roster===JSON.stringify(event.players.map(p=>[p.userId,p.name])))snapshot.captainVote.roster=JSON.stringify(snapshot.players.map(p=>[p.userId,p.name]));
        event.publishedAt=await publishEvent(snapshot,{steamProfiles:cloud?undefined:data.steamProfiles,repository:process.env.GITHUB_REPOSITORY,token:process.env.GITHUB_TOKEN,branch:process.env.GITHUB_BRANCH});
        event.players=snapshot.players;event.captainVote=snapshot.captainVote;
      }
      save();
      try{await update(event);}catch{throw Error('Your change was saved, but the event card could not update. Check bot channel permissions.');}
      await i.editReply(action==='publish'?'Roster published to GitHub. It will appear after deployment; use Refresh events on the site.':action==='withdraw'?'Registration removed.':cloud && action==='submit'?'Registered as a guest. No individual stats will be saved for this event.':'You are registered.');
    });queue=operation.catch(()=>{});await operation;
  }catch(error){console.error('Discord action failed:',error?.name,error?.code || error?.cause?.code || 'unknown');const content=error.message || 'Action failed. Try again.';if(i.deferred || i.replied)await i.editReply({content}).catch(()=>{});else await i.reply({content,flags:MessageFlags.Ephemeral}).catch(()=>{});}
});
client.on(Events.Error,error=>console.error('Discord connection error:',error?.name,error?.code || error?.cause?.code || 'unknown'));
client.on(Events.ShardDisconnect,(event,id)=>console.error('Discord shard disconnected:',id,'code:',event.code));
client.on(Events.ShardReady,id=>console.log('Discord gateway connected:',id));
if(cloud){
  const refresh=()=>cloud.refreshNames().catch(()=>console.error('Could not refresh Steam names. Will retry.'));
  client.once(Events.ClientReady,refresh);
  setInterval(refresh,30*60*1000);
}
if(cloud && process.env.LEETIFY_API_KEY && process.env.LEETIFY_CUSTOM_SOURCE){
  cloud.startBackfill();
  const lookup=require('./discord-lookup.cjs').discordLookup(client,data);
  let syncing=false;
  setInterval(async()=>{
    if(syncing)return;
    syncing=true;
    try{await cloud.sync({...operations,lookup});}
    catch(error){console.error('Custom game sync failed. Will retry.',error.name,error.status||'');}
    finally{syncing=false;}
  },60000);
}
client.login(process.env.DISCORD_TOKEN);
