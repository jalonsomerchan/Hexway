import test from "node:test";
import assert from "node:assert/strict";
import {track} from "./analytics.ts";

test("anonymous telemetry is bounded, origin-gated and best effort", async () => {
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  const originalFetch=globalThis.fetch;
  let calls=[];
  try {
    globalThis.window={location:{origin:"https://other.invalid"}};
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{doNotTrack:"0",globalPrivacyControl:false}});
    globalThis.fetch=async (url,init)=>{calls.push({url,init,payload:JSON.parse(init.body)});return {ok:true}};
    track("page_view");assert.equal(calls.length,0);
    window.location.origin="https://hexway.alon.one";
    navigator.globalPrivacyControl=true;track("page_view");assert.equal(calls.length,0);
    navigator.globalPrivacyControl=false;navigator.doNotTrack="1";track("page_view");assert.equal(calls.length,0);
    navigator.doNotTrack="0";track("page_view");track("page_view");
    track("game_start",{mode:"normal",level:5,private:"name"});
    track("game_end",{outcome:"loss",duration_ms:1000,score:11,private:"name"});
    track("unknown");
    assert.deepEqual(calls.map(x=>x.payload),[
      {game_slug:"hexway",event:"page_view"},
      {game_slug:"hexway",event:"game_start",mode:"normal",level:5},
      {game_slug:"hexway",event:"game_end",outcome:"loss",score:11,duration_ms:1000}]);
    for(const {init} of calls){assert.equal(init.credentials,"omit");assert.equal(init.referrerPolicy,"no-referrer")}
    globalThis.fetch=async()=>{throw Error("offline")};
    assert.doesNotThrow(()=>track("road_built"));
    await Promise.resolve();
  } finally {
    delete globalThis.window;
    if(descriptor)Object.defineProperty(globalThis,"navigator",descriptor);else delete globalThis.navigator;
    globalThis.fetch=originalFetch;
  }
});
