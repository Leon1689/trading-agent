import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { handle } from './worker/receipt.ts';
const base='https://example.invalid';
const phone='https://leon1689.github.io';
function database(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./drizzle/0000_colossal_loners.sql',import.meta.url),'utf8'));
  return {
    db,prepare:(sql)=>({bind:(...args)=>()=> {
      const s=db.prepare(sql);
      if(sql.startsWith('SELECT')) return {results:s.all(...args)};
      return {meta:s.run(...args)};
    }}),
    batch:async(items)=>{
      db.exec('BEGIN');
      try{
        const out=items.map(q=>q());
        db.exec('COMMIT');
        return out;
      } catch(err){
        db.exec('ROLLBACK'); throw err;
      }
    },
  };
}
test('one-use opaque mailboxes retain no plaintext or collection handle',async()=>{
 const db=database();
 const token=randomBytes(32).toString('hex');
 const hash=createHash('sha256').update(token).digest('hex');
 const box=randomBytes(4188).toString('base64url');
 const body=['r1',hash,Date.now()+90000,box].join('.');
 const call=(path,b,origin)=>handle(new Request(base+path,{method:'POST',headers:origin?{origin}:{},body:b}),db);
 const get=t=>call('/v1/take','r1.'+t);
 try{
   assert.equal((await call('/v1/drop', body, 'https://wrong.invalid')).status,403);
   assert.equal((await call('/v1/drop', body.replace(/\.\d{13}\./,'.'+(Date.now()+400000)+'.'), phone)).status,400);
   assert.equal((await call('/v1/drop', body, phone)).status,201);
   assert.equal((await call('/v1/drop', body, phone)).status,409);
   assert.equal((await get(hash)).status,404);
   assert.equal((await call('/v1/take','r1.'+token,phone)).status,403);
   const pair=await Promise.all([get(token),get(token)]);
   assert.deepEqual(pair.map(r=>r.status).sort(),[200,404]);
   assert.equal(await pair.find(r=>r.ok).text(),box);
   assert.equal((await call('/v1/drop', body, phone)).status,409);
   const row=db.db.prepare('select * from receipts').get();
   assert.equal(row.slot,hash);assert.equal(row.box,null);
   assert.equal(JSON.stringify(row).includes(token),false);
   db.db.exec('update receipts set expires=0');
   assert.equal((await get(token)).status,404);
   assert.equal(db.db.prepare('select count(*) n from receipts').get().n,0);
 }finally{db.db.close();}
});
