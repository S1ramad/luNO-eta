import test from "node:test";
import assert from "node:assert/strict";
import { runBrightScript } from "./runtime.mjs";

const sources = ["catalogs", "watched_bitfield", "stremio_sync", "pistas"];
function run(lines) {
  return runBrightScript(["sub Main()", ...lines, 'print "TEST:ok"', "end sub"].join("\n"), sources);
}
test("official watched fixture, specials, anchor shifts and malformed input", () => {
  assert.deepEqual(run([
    'ids = [] : for i = 1 to 12 : season = "1" : if i = 1 then season = "0"',
    'ids.push("tt123:" + season + ":" + i.toStr()) : end for',
    'f = watchedParse("tt123:1:11:11:eJxrZQUAAREAiw==", ids)',
    'expected = [1,0,1,0,0,0,0,1,1,0,1,0]',
    'for i = 0 to 11 : if watchedGet(f, ids[i]) <> (expected[i] = 1) then throw "Fixture mismatch"',
    'end for',
    'watchedSet(f, ids[10], false) : watchedSet(f, ids[9], true)',
    'g = watchedParse(watchedSerialize(f), ids) : if watchedGet(g, ids[10]) or not watchedGet(g, ids[9]) then throw "Toggle"',
    'grown = ["before"] : grown.append(ids) : g = watchedParse("tt123:1:11:11:eJxrZQUAAREAiw==", grown)',
    'if not watchedGet(g, ids[0]) or watchedGet(g, "before") then throw "Shift"',
    'bad = false : try : watchedParse("missing:1:1:AAAA", ids) : catch e : bad = true : end try',
    'if not bad then throw "Unknown anchor accepted"',
    'ordered = stOrderedIds([{id:"s2",season:2,episode:1},{id:"special",season:0,episode:1},{id:"unknown"},{id:"late",seriesInfo:{season:1,episode:1},released:"2020-02-01"},{id:"early",season:1,episode:1,released:"2020-01-01"},{id:"next",season:1,episode:2}])',
    'if junta(ordered, ",") <> "unknown,special,early,late,next,s2" then throw "Order"'
  ]), ["ok"]);
});
test("lossless reconciliation keeps unknown fields and protects watched anchors", () => {
  assert.deepEqual(run([
    't = {id:"tt1",tipo:"movie",nombre:"Movie",poster:""}',
    'old = {_id:"tt1",type:"movie",extra:{secret:42},state:{timeOffset:12,unknown:"keep"}}',
    'op = {kind:"play",titulo:t,video:"tt1",fecha:"2026-01-01T00:00:00Z",dura:100,posicion:12.345,elapsed:8,delta:2,fin:false}',
    'item = stApply(old, op, [])',
    'if item.extra.secret <> 42 or item.state.unknown <> "keep" or item.state.timeOffset <> 12345 or old.state.timeOffset <> 12 then throw "Lossy merge"',
    'op = {kind:"mark",titulo:t,video:"tt1",on:true,fecha:"2026-01-01T00:00:00Z"} : item = stApply(item, op, [])',
    'if item.state.flaggedWatched <> 1 or item.state.timeOffset <> 0 then throw "Mark"',
    'op.on = false : item = stApply(item, op, []) : if item.state.flaggedWatched <> 0 then throw "Unmark"',
    't = {id:"s",tipo:"series",nombre:"Series",poster:""} : op = {kind:"mark",titulo:t,video:"s:1:1",on:true,fecha:"now"}',
    'item = stApply(invalid, op, ["s:1:1","s:1:2"]) : op.on = false : item = stApply(item, op, ["s:1:1","s:1:2"])',
    'if watchedGet(watchedParse(item.state.watched, ["s:1:1","s:1:2"]), "s:1:1") then throw "Unmark series"'
  ]), ["ok"]);
});
test("platform catalogs include mixed types, correct providers and explicit empty shelves", () => {
  assert.deepEqual(run([
    'p = [{base:"https://a",manifest:{name:"Catalog",types:["Todo","mix"],resources:["catalog"],catalogs:[{id:"mix.pmp.popular",type:"Todo",name:"Paramount+ · Popular - Todo"},{id:"mix.vix.new",type:"mix",name:"ViX · Nuevo - Todo"},{id:"nfx.top",type:"all",name:"Netflix · Top"},{id:"search",type:"movie",extra:[{name:"search",isRequired:true}]}]}}]',
    'index = stCatalogIndex(p) : counts = {} : for each shelf in index.estantes : counts[shelf.nombre] = shelf.listas.count() : end for',
    'if counts["Paramount+"] <> 1 or counts["ViX"] <> 1 or counts["Netflix"] <> 1 or counts["Apple TV+"] <> 0 then throw "Platforms"',
    'if index.home.count() <> 3 then throw "Required search"',
    'man = {types:["series"],idPrefixes:["tt"],resources:[{name:"stream",types:["movie"],idPrefixes:["imdb:"]}]}',
    'if not stSupports(man, "stream", "movie", "imdb:1") or stSupports(man, "stream", "series", "tt1") then throw "Resource filter"'
  ]), ["ok"]);
});
test("audio metadata, hardware scoring and independent language choices", () => {
  assert.deepEqual(run([
    'a = stStreamMeta({name:"[TB+] Torrentio",title:"2160p Dolby Vision HEVC TrueHD Atmos Latino English 28.5 GB"}, 0)',
    'if a.cache <> "TB+" or not a.pesado or a.peso <> "28.5 GB" or a.idiomas.count() < 2 then throw "Metadata"',
    'b = stStreamMeta({name:"1080p AAC English 900 MB"}, 0)',
    'caps = {truehd:false,dts:false,eac3:false,dv:false,hevc:false}',
    'if stStreamScore({info:a}, caps, "original") >= stStreamScore({info:b}, caps, "original") then throw "Hardware"',
    'tracks = [{id:"en",codigo:"en",nombre:"English"},{id:"lat",codigo:"es-419",nombre:"Spanish Latin"},{id:"es",codigo:"es-ES",nombre:"Castellano"}]',
    'if mejorIdioma(tracks,"ingles") <> "en" or mejorIdioma(tracks,"latino") <> "lat" or mejorIdioma(tracks,"espana") <> "es" then throw "Preferences"',
    'if mejorAudio(tracks,"ingles","ja") <> "en" or mejorAudio(tracks,"original","es") = invalid then throw "Audio"'
  ]), ["ok"]);
});
test("watched badges use the complete episode order and preserve unknown anchors", () => {
  assert.deepEqual(run([
    't = {id:"tt123",tipo:"series",episodios:[]}',
    'for i = 1 to 12 : season = 1 : if i = 1 then season = 0',
    't.episodios.push({id:"tt123:" + season.toStr() + ":" + i.toStr(),temporada:season,numero:i,sale:""}) : end for',
    'marks = {tt123:{watched:"tt123:1:11:11:eJxrZQUAAREAiw=="}} : result = stMarkMap(t,marks)',
    'if result["tt123:0:1"] <> true or result["tt123:1:2"] <> false then throw "Badges"',
    'marks.tt123.watched = "unknown:1:eJw=" : result = stMarkMap(t,marks) : if result.count() <> 0 then throw "Unknown anchor"'
  ]), ["ok"]);
});
test("Spanish and English dictionaries contain identical keys", () => {
  const out = runBrightScript(`sub Main()
    es = rokuDictionary("es") : en = rokuDictionary("en")
    if es.count() <> en.count() then throw "Dictionary size"
    for each k in es : if not en.doesExist(k) then throw "Missing translation"
    end for
    print "TEST:ok"
  end sub`, ["i18n"]);
  assert.deepEqual(out, ["ok"]);
});
