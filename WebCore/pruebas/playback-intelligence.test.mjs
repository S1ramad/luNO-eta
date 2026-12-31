import test from "node:test";
import assert from "node:assert/strict";
import { FrameTelemetry } from "../src/frame-telemetry.js";
import { videoTiming } from "../src/video-timing.js";
import { streamMetadata } from "../src/streams.js";
import { AUDIO_PREFS, SUBTITLE_PREFS, readTrackPrefs, saveTrackPref, chooseAudio, chooseSubtitle } from "../src/track-preferences.js";
import { dictionaries, setLanguage, t, translateLabel, localGenre } from "../src/i18n.js";

test("presentation telemetry distinguishes decoder drops, cadence gaps and long tasks", () => {
  const d = new FrameTelemetry(24000/1001);
  for (let i=0;i<4;i++) d.frame({mediaTime:i*1001/24000,presentationTime:i*1001/24,presentedFrames:i+1});
  d.frame({mediaTime:5*1001/24000,presentationTime:5*1001/24,presentedFrames:6});
  d.task(49); d.task(80);
  const s=d.snapshot({totalVideoFrames:6,droppedVideoFrames:0});
  assert.equal(s.skipped,1); assert.equal(s.late,1); assert.equal(s.longTasks,1);
  assert.equal(s.dropped,0); assert.equal(s.total,6); assert.ok(s.maxGap>80);
  assert.ok(s.renderedFps>0); d.reset(); assert.equal(d.snapshot().skipped,0);
});
test("23.976 fps B-frame fragments maintain decode continuity and signed composition offsets", () => {
  const duration=90000*1001/24000, order=[0,3,1,2,6,4,5,7];
  const frames=order.map(i=>({tick:Math.round(i*1001/24),a:i,z:i+1,key:i===0}));
  const x=videoTiming(frames,90,duration);
  let dts=x.base;
  for(let i=0;i<x.samples.length;i++) {
    const s=x.samples[i]; assert.ok(s.long===3753||s.long===3754);
    assert.ok(Math.abs(dts+s.shift-order[i]*duration)<1);
    dts+=s.long;
  }
  const y=videoTiming([8,9,10].map(i=>({tick:Math.round(i*1001/24)})),90,duration);
  assert.equal(dts,y.base); assert.ok(x.samples.some(s=>s.shift<0));
});
test("Torrentio metadata is normalized, sized and deduplicated", () => {
  const x=streamMetadata({name:"[TB+] Torrentio\n4K",title:"Movie 2160p DV HDR10+ REMUX HEVC Atmos TrueHD 7.1 🇲🇽 🇺🇸\n💾 78.42 GB",behaviorHints:{videoSize:78420000000,filename:"Movie.mkv"}});
  assert.equal(x.provider,"Torrentio"); assert.equal(x.cache,"TB+");
  for(const tag of ["4K","DV","HDR10+","REMUX","HEVC","Atmos","TrueHD","7.1"]) assert.ok(x.tags.includes(tag),tag);
  assert.deepEqual(x.languages,["ES-LAT","EN"]); assert.equal(x.sizeLabel,"78.4 GB"); assert.ok(x.heavy);
  const y=streamMetadata({name:"[RD+] Torrentio",description:"1080p Dual Audio English Castellano DDP 5.1 💾 850 MB"});
  assert.equal(y.sizeLabel,"850 MB"); assert.ok(y.languages.includes("MULTI")); assert.ok(y.languages.includes("ES"));
  assert.equal(streamMetadata({}).sizeLabel,null);
});
test("independent preferences migrate, isolate profiles and select every combination", () => {
  const map=new Map([["audio","ingles"],["subtitulosApagados","1"]]);
  const storage={get:k=>map.get(k)??null,set:(k,v)=>v===null?map.delete(k):map.set(k,v)};
  assert.deepEqual(readTrackPrefs(storage,"a"),{audioPref:"en",subtitlePref:"off"});
  saveTrackPref(storage,"a","subtitlePref","en");
  assert.equal(readTrackPrefs(storage,"a").subtitlePref,"en"); assert.equal(readTrackPrefs(storage,"b").subtitlePref,"off");
  const tracks=[{id:1,code:"en"},{id:2,code:"es-419"},{id:3,code:"es-ES"},{id:4,code:"en",name:"Commentary"},{id:5,code:"ja"}];
  for(const a of AUDIO_PREFS) for(const s of SUBTITLE_PREFS) {
    const id=chooseAudio(tracks,a,"ja"), audio=tracks.find(t=>t.id===id);
    const sub=chooseSubtitle(tracks,s,a,audio,"ja");
    if(s==="off"||s==="auto") assert.equal(sub,null,a+" "+s);
    else assert.equal(sub,({en:1,"es-419":2,"es-ES":3})[s],a+" "+s);
  }
  assert.equal(chooseSubtitle([{id:9,code:"en"}],"auto","es-419",{code:"en"},"ja"),null);
  assert.equal(chooseSubtitle([{id:9,code:"es-419"}],"auto","es-419",{code:"en"},"ja"),9);
  assert.equal(chooseAudio([{id:1,code:"en",mute:true},{id:2,code:"es"}],"en","en"),2);
});
test("language dictionaries have identical keys and usable translations", () => {
  assert.deepEqual(Object.keys(dictionaries.es).sort(),Object.keys(dictionaries.en).sort());
  const params = x => [...x.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  for(const [k,v] of Object.entries(dictionaries.en)) { assert.ok(v.trim(),k); assert.deepEqual(params(v),params(k),k); }
  setLanguage("en"); assert.equal(t("Inicio"),"Home"); assert.equal(translateLabel("Temporada 2"),"Season 2"); assert.equal(localGenre("Action"),"Action"); setLanguage("es"); assert.equal(t("Inicio"),"Inicio");
});
