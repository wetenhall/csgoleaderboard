const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('assert/strict')
;(async()=>{
const db=new PGlite()
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;
create table auth.users(id uuid,email text,raw_app_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz,created_at timestamptz);
create table auth.sessions(id uuid,user_id uuid,created_at timestamptz,not_after timestamptz);
create schema extensions;create schema vault;create schema cron;
create function cron.schedule(text,text,text) returns int language sql as 'select 1';
create table vault.decrypted_secrets(name text,decrypted_secret text);
create function vault.create_secret(text,text,text) returns void language sql as 'insert into vault.decrypted_secrets values ($2,$1)';
create type extensions.http_request as (method text,uri text,headers text[],content_type text,content text);
create type extensions.http_response as (status int,content text);
create function extensions.http_header(text,text) returns text language sql as 'select $1';
create table public.fixture(status int,content text);
create function extensions.http(extensions.http_request) returns extensions.http_response language sql as 'select status,content from public.fixture';`)
for(const file of fs.readdirSync('supabase/migrations').sort())await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8').replace(/^create extension .*$/gm,''))
const query=async(s,a=[])=>(await db.query(s,a)).rows
await db.exec('set role service_role')
const session=crypto.randomUUID(),found=crypto.randomUUID()
const poll=async(tick,candidate=null,key=session)=>(await query('select cs_match_poll($1,$2,$3) p',[key,tick,candidate]))[0].p
assert.deepEqual(await poll(1),{player:0,candidate:null})
assert.equal(await poll(1),null)
await poll(1,found)
assert.equal((await poll(2)).candidate,found)
assert.deepEqual(await poll(3),{player:1,candidate:null})
await poll(3,found)
assert.deepEqual(await poll(4,null,crypto.randomUUID()),{player:0,candidate:null})
assert.equal((await poll(4)).candidate,found)
assert.equal(await poll(4),null)
assert.equal((await query("select cs_install_history_key('dummy-test-value') ok"))[0].ok,true)
assert.equal((await query("select cs_install_history_key('second-test-value') ok"))[0].ok,false)
await db.exec('reset role')
const id=crypto.randomUUID(),at='2026-12-01T21:05:00Z',sid='76561198000000001'
const payload={id,finished_at:at,map_name:'de_dust2',data_source:'leetify_match',team_scores:[{team_number:2,score:3},{team_number:3,score:13}],stats:[{steam64_id:sid,initial_team_number:2,total_kills:16,total_assists:2,total_deaths:13,dpr:81.25},{steam64_id:'76561198000000002',initial_team_number:3}]}
await query("insert into cs_games values(gen_random_uuid(),$1,$2,'Dust2',array[13,3],'[]')",[id,at])
await query("insert into cs_players(steam_id,display_name,discord_id) values ($1,'New','1'),('76561198000000003','Other','2')",[sid])
await query("insert into cs_games values(gen_random_uuid(),gen_random_uuid(),now(),'Nuke',array[13,2],'[]')")
const pending=async()=>Number((await query('select count(*) n from cs_recovery.pending'))[0].n)
assert.equal(await pending(),2)
await query("insert into fixture values (429,$1)",[JSON.stringify(payload)])
await query("select cs_recovery.tick()")
assert.equal((await query("select resume_at>now() as paused from cs_recovery.throttle"))[0].paused,true)
await db.exec("update fixture set status=200;update cs_recovery.throttle set resume_at=now();update cs_recovery.pending set due=now();")
await query("select cs_recovery.tick()")

assert.equal(await pending(),0)
let rows=await query("select players from cs_games where match_id=$1",[id])
assert.equal(rows[0].players.length,1)
assert.equal(rows[0].players[0].side,1)
assert.equal(rows[0].players[0].adr,81.25)
assert(!JSON.stringify(rows).includes(sid))
await query('insert into cs_recovery.pending(player_id,match_id) select id,$1 from cs_players',[id])
await query('select cs_recovery.tick()')
assert.equal((await query("select players from cs_games where match_id=$1",[id]))[0].players.length,1)
await assert.rejects(query('select cs_recovery.apply_match($1,$2)',[id,JSON.stringify({...payload,map_name:'de_nuke'})]))
const issue=async()=>(await query('select cs_start_site_link() ticket'))[0].ticket
const link=async(site,ticket,steam='76561198000000009')=>(await query("select cs_finish_steam_link($1,$2,$3,'Example',null) ok",[site,ticket,steam]))[0].ok
const botTicket=async user=>(await query('insert into cs_logins(discord_id) values($1) returning ticket',[user]))[0].ticket
const siteTicket=await issue()
assert.equal(await link(false,siteTicket),false)
assert.equal(await link(true,siteTicket),true)
assert.equal(await link(true,siteTicket),false)
const player=async()=>(await query("select id,discord_id from cs_players where steam_id='76561198000000009'"))[0]
const before=await player()
assert.equal(before.discord_id,null)
assert.equal(await pending(),2)
assert.equal(await link(false,await botTicket('42')),true)
assert.equal(await link(true,await issue()),true)
assert.equal(await link(false,await botTicket('43')),false)
assert.equal(await link(false,await botTicket('42'),sid),false)
assert.deepEqual(await player(),{id:before.id,discord_id:'42'})
assert.equal(await pending(),2)
const expired=await issue()
await query("update cs_recovery.site_ticket set expires_at=now()-interval '1 minute'")
assert.equal(await link(true,expired),false)
await db.exec('set role anon')
await assert.rejects(issue())
await assert.rejects(link(true,siteTicket))
await assert.rejects(poll(5))
await assert.rejects(query('select cs_recovery.tick()'))
await assert.rejects(query("select cs_install_history_key('dummy-test-value')"))
await query('select cs_archive()')
console.log('PASS: registration, guest, rate limit, sides, private stats, retries, mismatch, permissions')
await db.close()
})().catch(e=>{console.error(e.message,e.where,e.position);process.exit(1)})
