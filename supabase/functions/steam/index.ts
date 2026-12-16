import { createClient } from "npm:@supabase/supabase-js@2"
const origin = Deno.env.get("SUPABASE_URL")!
const db = createClient(origin, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
const endpoint = "https://steamcommunity.com/openid/login"
const ns = "http://specs.openid.net/auth/2.0"
const select = ns + "/identifier_select"
Deno.serve(async req => {
  const fail = () => new Response("Steam verification failed or expired. Request a new private link using /cssteam. Each account can only be linked once.", {status:400})
  try {
    const q = new URL(req.url).searchParams
    const ticket = q.get("ticket")
    if (!ticket || !/^[a-f0-9-]{36}$/.test(ticket)) return fail()
    const callback = origin + "/functions/v1/steam?ticket=" + ticket
    const pending = () => db.from("cs_logins")
    if (!q.has("openid.mode")) {
      const {data} = await pending().select("ticket").eq("ticket",ticket).gt("expires_at",new Date().toISOString()).single()
      if (!data) return fail()
      const params = new URLSearchParams({"openid.ns":ns,"openid.mode":"checkid_setup",
        "openid.return_to":callback,"openid.realm":origin+"/","openid.identity":select,"openid.claimed_id":select})
      return Response.redirect(endpoint+"?"+params)
    }
    const field = (k:string) => q.get("openid."+k)
    const id = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/.exec(field("claimed_id") || "")?.[1]
    const signed = field("signed")?.split(",") || []
    if (!id || field("ns")!==ns || field("mode")!=="id_res" || field("identity")!==field("claimed_id") ||
        field("op_endpoint")!==endpoint || field("return_to")!==callback ||
        !["op_endpoint","return_to","response_nonce","claimed_id","identity"].every(k=>signed.includes(k)) ||
        [...q.keys()].some(k=>q.getAll(k).length!==1)) return fail()
    q.delete("ticket")
    q.set("openid.mode","check_authentication")
    const auth = await fetch(endpoint,{method:"POST",body:q,redirect:"error"})
    if (!auth.ok || !/^is_valid:true\r?$/m.test(await auth.text())) return fail()
    const key=Deno.env.get("STEAM_WEB_API_KEY")
    let name=""
    if(key){
      const profile=await fetch("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?"+new URLSearchParams({key,steamids:id}))
      const player=(await profile.json()).response.players[0]
      if(player.steamid!==id)return fail()
      name=player.personaname.trim()
    }else{
      const profile=await fetch("https://steamcommunity.com/profiles/"+id+"/?xml=1",{redirect:"error"})
      const xml=await profile.text()
      if(!profile.ok || !xml.includes("<steamID64>"+id+"</steamID64>"))return fail()
      name=/<steamID>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/steamID>/.exec(xml)?.[1]?.trim()||""
    }
    if (!name || name.length>40 || /[\r\n]/.test(name)) return fail()
    const {data} = await pending().delete().eq("ticket",ticket).gt("expires_at",new Date().toISOString()).select("discord_id").single()
    if (!data) return fail()
    const {error} = await db.from("cs_players").insert({discord_id:data.discord_id,steam_id:id,display_name:name})
    if (error) return fail()
    return new Response("Steam linked. Return to Discord and press Register again.",{headers:{"Cache-Control":"no-store"}})
  } catch { return fail() }
})
