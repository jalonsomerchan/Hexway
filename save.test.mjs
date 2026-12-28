import test from "node:test";
import assert from "node:assert/strict";
import { sortSaves, newSaveId, formatSaveDate } from "./save.ts";

test("saved slots order by last meaningful play and never overwrite legacy dates",()=>{
  const legacy={id:Date.UTC(2026,11,1),version:1}, first={id:200,lastPlayedAt:Date.UTC(2026,11,20)}, played={id:100,lastPlayedAt:Date.UTC(2026,11,27)};
  const rows=[legacy,first,played];
  assert.deepEqual(sortSaves(rows),[played,first,legacy]);
  assert.deepEqual(rows,[legacy,first,played]);
  assert.equal(legacy.lastPlayedAt,undefined);
  assert.equal(formatSaveDate(undefined),"");
  assert.equal(formatSaveDate(Infinity),"");
  assert.ok(formatSaveDate(played.lastPlayedAt));
});

test("creating multiple slots at the same or earlier clock time gives distinct IDs",()=>{
  const ids=[newSaveId(100),newSaveId(100),newSaveId(99),newSaveId(105)];
  assert.equal(new Set(ids).size,ids.length);
  assert.deepEqual(ids,[100,101,102,105]);
});
