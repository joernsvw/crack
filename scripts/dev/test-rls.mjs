import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
const dir = process.argv[2]
const db = new PGlite()
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema storage;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated; grant all on storage.objects to authenticated;
  create publication supabase_realtime;
`)
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(`${dir}/${f}`, 'utf8'))
console.log('Alle Migrationen laufen durch.')
const A='00000000-0000-0000-0000-00000000000a', B='00000000-0000-0000-0000-00000000000b', C='00000000-0000-0000-0000-00000000000c'
await db.exec(`insert into auth.users values ('${A}'),('${B}'),('${C}')`)
let failed=0
const as=async(uid,fn)=>{await db.exec(`reset role; set request.uid='${uid??''}'; set role ${uid?'authenticated':'anon'};`);try{return await fn()}finally{await db.exec('reset role')}}
const q=(s,p)=>db.query(s,p)
const ok=(n,c)=>{console.log((c?'ok   ':'FAIL ')+n);if(!c)failed++}
const rej=async(n,f)=>{try{await f();ok(n+' (haette scheitern muessen)',false)}catch(e){ok(n+' -> '+e.message,true)}}
const hid=(await as(A,()=>q(`select create_household('H','A') id`))).rows[0].id
const code=(await as(A,()=>q('select invite_code from households'))).rows[0].invite_code
await as(B,()=>q(`select join_household($1,'B')`,[code]))
const hC=(await as(C,()=>q(`select create_household('F','C') id`))).rows[0].id
const up=`insert into taste_profile (household_id, likes, avoids) values ($1,'{Curry}','{Pilze}') on conflict (household_id) do update set likes=excluded.likes, avoids=excluded.avoids`
await as(A,()=>q(up,[hid])); ok('B sieht das Profil von A',(await as(B,()=>q('select * from taste_profile'))).rows[0].likes[0]==='Curry')
await as(B,()=>q(`update taste_profile set diet='vegan'`)); ok('Zweiter schreibt mit',(await as(A,()=>q('select diet from taste_profile'))).rows[0].diet==='vegan')
ok('C sieht fremdes Profil nicht',(await as(C,()=>q('select * from taste_profile where household_id=$1',[hid]))).rows.length===0)
await rej('C schreibt nicht in fremdes Profil',()=>as(C,()=>q(up,[hid])))
await rej('anon liest kein Profil',()=>as(null,()=>q('select * from taste_profile')))
await as(A,()=>q(`insert into suggestion_cache (household_id,suggestions) values ($1,'[{"name":"Dal"}]')`,[hid]))
ok('Cache geteilt',(await as(B,()=>q('select suggestions from suggestion_cache'))).rows[0].suggestions[0].name==='Dal')
await as(A,()=>q(`insert into suggestion_cache (household_id,suggestions) values ($1,'[]') on conflict (household_id) do update set suggestions=excluded.suggestions`,[hid]))
ok('Cache ueberschreibbar',(await as(A,()=>q('select suggestions from suggestion_cache where household_id=$1',[hid]))).rows[0].suggestions.length===0)
await rej('Cache muss Liste sein',()=>as(A,()=>q(`update suggestion_cache set suggestions='{"a":1}'`)))
ok('C sieht fremden Cache nicht',(await as(C,()=>q('select * from suggestion_cache where household_id=$1',[hid]))).rows.length===0)
await as(A,()=>q(`insert into suggestion_feedback (household_id,name,verdict) values ($1,'Dal','dismissed')`,[hid]))
await as(B,()=>q(`insert into suggestion_feedback (household_id,name,verdict) values ($1,'Dal','saved') on conflict (household_id,name) do update set verdict=excluded.verdict`,[hid]))
ok('Feedback aenderbar',(await as(A,()=>q('select verdict from suggestion_feedback'))).rows[0].verdict==='saved')
await rej('Ungueltiges Urteil',()=>as(A,()=>q(`insert into suggestion_feedback (household_id,name,verdict) values ($1,'X','toll')`,[hid])))
await rej('C schreibt kein fremdes Feedback',()=>as(C,()=>q(`insert into suggestion_feedback (household_id,name,verdict) values ($1,'X','saved')`,[hid])))
// Anpassungen beim Bewerten
const rid='20000000-0000-0000-0000-000000000001'
await as(A,()=>q(`insert into recipes (id,household_id,title) values ($1,$2,'P')`,[rid,hid]))
await as(A,()=>q(`insert into recipe_ratings (household_id,recipe_id,stars) values ($1,$2,4)`,[hid,rid]))
await as(A,()=>q(`update recipe_ratings set modifications='[{"ingredient":"Tomaten","type":"omitted"}]' where recipe_id=$1`,[rid]))
ok('Anpassung gespeichert',(await as(B,()=>q('select modifications from recipe_ratings'))).rows[0].modifications[0].type==='omitted')
await rej('Anpassungen muessen Liste sein',()=>as(A,()=>q(`update recipe_ratings set modifications='{"a":1}'`)))
// Prospekte und Angebote
const pid='30000000-0000-0000-0000-000000000001'
await as(A,()=>q(`insert into prospects (id,household_id,store) values ($1,$2,'Lidl')`,[pid,hid]))
await as(A,()=>q(`insert into offers (household_id,prospect_id,store,name,price) values ($1,$2,'Lidl','Tomaten',1.29)`,[hid,pid]))
ok('B sieht Angebote von A',(await as(B,()=>q('select name from offers'))).rows[0]?.name==='Tomaten')
ok('C sieht fremde Prospekte nicht',(await as(C,()=>q('select * from prospects'))).rows.length===0)
ok('C sieht fremde Angebote nicht',(await as(C,()=>q('select * from offers'))).rows.length===0)
await rej('C legt kein Angebot in fremden Prospekt',()=>as(C,()=>q(`insert into offers (household_id,prospect_id,store,name,price) values ($1,$2,'Lidl','X',1)`,[hC,pid])))
await rej('anon liest keine Angebote',()=>as(null,()=>q('select * from offers')))
await rej('Kein negativer Preis',()=>as(A,()=>q(`insert into offers (household_id,prospect_id,store,name,price) values ($1,$2,'Lidl','X',-1)`,[hid,pid])))
await rej('Unbekannter Status',()=>as(A,()=>q(`update prospects set status='fertig' where id=$1`,[pid])))
await as(A,()=>q(`insert into storage.objects (bucket_id,name) values ('prospects',$1)`,[`${hid}/${pid}/teil-001.pdf`]))
ok('B sieht die PDF-Teile',(await as(B,()=>q(`select name from storage.objects where bucket_id='prospects'`))).rows.length===1)
ok('C sieht fremde PDF-Teile nicht',(await as(C,()=>q(`select name from storage.objects where bucket_id='prospects'`))).rows.length===0)
await rej('C laedt nicht in fremden Ordner',()=>as(C,()=>q(`insert into storage.objects (bucket_id,name) values ('prospects',$1)`,[`${hid}/x/teil-001.pdf`])))
await as(A,()=>q(`update prospects set status='processing' where id=$1`,[pid]))
ok('Teil fertig zaehlt hoch',(await as(B,()=>q(`select prospect_chunk_done($1,0,'2026-11-23','2026-11-28') n`,[pid]))).rows[0].n===1)
ok('Gueltigkeit des Teils gemerkt',(await as(A,()=>q('select validity from prospects where id=$1',[pid]))).rows[0].validity[0].valid_from==='2026-11-23')
ok('Derselbe Teil zaehlt nur einmal',(await as(A,()=>q(`select prospect_chunk_done($1,0,null,null) n`,[pid]))).rows[0].n===null)
ok('C zaehlt fremde Prospekte nicht hoch',(await as(C,()=>q(`select prospect_chunk_done($1,1,null,null) n`,[pid]))).rows[0].n===null)
await rej('anon darf nicht zaehlen',()=>as(null,()=>q(`select prospect_chunk_done($1,1,null,null)`,[pid])))
ok('Naechster Teil zaehlt weiter',(await as(B,()=>q(`select prospect_chunk_done($1,1,null,null) n`,[pid]))).rows[0].n===2)
ok('Fertige Teile gemerkt',(await as(A,()=>q('select chunks_finished from prospects where id=$1',[pid]))).rows[0].chunks_finished.join()==='0,1')
await rej('Gueltigkeit muss Liste sein',()=>as(A,()=>q(`update prospects set validity='{"a":1}' where id=$1`,[pid])))
await as(A,()=>q('delete from prospects where id=$1',[pid]))
ok('Loeschen nimmt die Angebote mit',(await q('select count(*)::int n from offers')).rows[0].n===0)
// Notizbilder
await as(A,()=>q(`insert into storage.objects (bucket_id,name) values ('note-images',$1)`,[`${hid}/n1/a.jpg`]))
ok('B sieht Notizbilder',(await as(B,()=>q(`select name from storage.objects where bucket_id='note-images'`))).rows.length===1)
ok('C sieht fremde Notizbilder nicht',(await as(C,()=>q(`select name from storage.objects where bucket_id='note-images'`))).rows.length===0)
await rej('C laedt nicht in fremde Notizen',()=>as(C,()=>q(`insert into storage.objects (bucket_id,name) values ('note-images',$1)`,[`${hid}/n1/b.jpg`])))
ok('C loescht keine fremden Notizbilder',(await as(C,()=>q(`delete from storage.objects where bucket_id='note-images' returning name`))).rows.length===0)
ok('B loescht Notizbilder',(await as(B,()=>q(`delete from storage.objects where bucket_id='note-images' returning name`))).rows.length===1)
// Raumplaner
const vid='40000000-0000-0000-0000-000000000001', vid2='40000000-0000-0000-0000-000000000002'
await as(A,()=>q(`insert into rooms (household_id,layout) values ($1,'{"ceiling":250}')`,[hid]))
await rej('Nur ein Raum je Haushalt',()=>as(B,()=>q(`insert into rooms (household_id,layout) values ($1,'{}')`,[hid])))
await rej('Raumdaten muessen ein Objekt sein',()=>as(A,()=>q(`update rooms set layout='[]'`)))
await as(A,()=>q(`insert into room_versions (id,household_id,name,is_base) values ($1,$2,'Aktuell',true)`,[vid,hid]))
await rej('Nur eine Basisversion',()=>as(B,()=>q(`insert into room_versions (household_id,name,is_base) values ($1,'Aktuell',true)`,[hid])))
await as(B,()=>q(`insert into room_versions (id,household_id,name) values ($1,$2,'Version 1')`,[vid2,hid]))
const ins=`insert into room_items (household_id,version_id,kind,type,name,x,y,w,d,h) values ($1,$2,'floor','bed','Bett',80,106.5,156,209,38)`
await as(A,()=>q(ins,[hid,vid])); await as(A,()=>q(ins,[hid,vid2]))
await as(B,()=>q(`update room_items set x=100 where version_id=$1`,[vid]))
ok('Zweiter verschiebt Moebel',(await as(A,()=>q('select x from room_items where version_id=$1',[vid]))).rows[0].x===100)
ok('C sieht fremden Raum nicht',(await as(C,()=>q('select * from rooms'))).rows.length===0)
ok('C sieht fremde Moebel nicht',(await as(C,()=>q('select * from room_items'))).rows.length===0)
await rej('C stellt nichts in fremde Version',()=>as(C,()=>q(ins,[hC,vid])))
await rej('C schreibt nicht in fremden Haushalt',()=>as(C,()=>q(ins,[hid,vid])))
await rej('anon liest keine Moebel',()=>as(null,()=>q('select * from room_items')))
await rej('Unbekannte Art',()=>as(A,()=>q(`update room_items set kind='luft'`)))
await rej('Keine Breite 0',()=>as(A,()=>q(`update room_items set w=0`)))
await as(A,()=>q('delete from room_versions where id=$1',[vid2]))
ok('Version loeschen nimmt ihre Moebel mit',(await q('select count(*)::int n from room_items')).rows[0].n===1)
// Kalender
const sid='50000000-0000-0000-0000-000000000001'
await as(A,()=>q(`insert into calendar_sources (id,household_id,name,url) values ($1,$2,'Privat','https://example.test/a.ics')`,[sid,hid]))
ok('A sieht den eigenen Kalender-Link',(await as(A,()=>q('select url from calendar_sources'))).rows.length===1)
ok('B sieht den Link von A nicht',(await as(B,()=>q('select url from calendar_sources'))).rows.length===0)
ok('C sieht fremde Links nicht',(await as(C,()=>q('select url from calendar_sources'))).rows.length===0)
await rej('B legt keinen Link im Namen von A an',()=>as(B,()=>q(`insert into calendar_sources (household_id,user_id,name,url) values ($1,$2,'X','https://example.test/b.ics')`,[hid,A])))
await rej('Nur https-Links',()=>as(A,()=>q(`insert into calendar_sources (household_id,name,url) values ($1,'X','http://example.test/a.ics')`,[hid])))
const ev=`insert into calendar_events (household_id,owner_id,title,start_at,end_at) values ($1,$2,'Kino','2026-12-20T19:00:00Z','2026-12-20T21:00:00Z')`
await as(A,()=>q(ev,[hid,null]))
ok('B sieht gemeinsame Termine',(await as(B,()=>q('select title from calendar_events'))).rows[0]?.title==='Kino')
await as(B,()=>q(`update calendar_events set title='Kino mit Popcorn'`)); ok('Zweiter aendert Termine',(await as(A,()=>q('select title from calendar_events'))).rows[0].title==='Kino mit Popcorn')
ok('C sieht fremde Termine nicht',(await as(C,()=>q('select * from calendar_events'))).rows.length===0)
await rej('C traegt nichts in fremden Kalender ein',()=>as(C,()=>q(ev,[hid,null])))
await rej('anon liest keine Termine',()=>as(null,()=>q('select * from calendar_events')))
await rej('Ende nicht vor Beginn',()=>as(A,()=>q(`update calendar_events set end_at='2026-12-20T18:00:00Z'`)))
const imp=`insert into calendar_events (household_id,owner_id,title,start_at,end_at,source,source_id,ext_uid) values ($1,$2,'Sport','2026-12-17T17:00:00Z','2026-12-17T18:00:00Z','import',$3,'sport@x')`
await as(A,()=>q(imp,[hid,A,sid]))
ok('B sieht importierte Termine von A',(await as(B,()=>q(`select title from calendar_events where source='import'`))).rows.length===1)
await rej('Derselbe Handy-Termin nicht doppelt',()=>as(A,()=>q(imp,[hid,A,sid])))
await rej('Import braucht Quelle und Kennung',()=>as(A,()=>q(`insert into calendar_events (household_id,title,start_at,end_at,source) values ($1,'X','2026-12-17T17:00:00Z','2026-12-17T18:00:00Z','import')`,[hid])))
await as(A,()=>q('delete from calendar_sources where id=$1',[sid]))
ok('Link entfernen nimmt nur die importierten Termine mit',(await q('select title from calendar_events')).rows.map(r=>r.title).join()==='Kino mit Popcorn')
const no=(await q(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`)).rows
ok('RLS auf allen Tabellen',no.length===0)
console.log(failed?`\n${failed} FEHLGESCHLAGEN`:'\nAlle Pruefungen bestanden'); process.exit(failed?1:0)
