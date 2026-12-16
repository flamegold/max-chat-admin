import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {handleApi} from "../controllers/api.js";
test("members API paginates authenticated results and searches beyond the first 300", async (t) => {
 const people=Array.from({length:330},(_,i)=>({user_id:String(1000+i),first_name:"Участник",last_name:String(i).padStart(3,"0"),username:"member"+i}));
 const db={async execute(sql){
  if(sql==="SELECT chat_id FROM tracked_chats") return [[{chat_id:"1"}]];
  if(sql.includes("SELECT cs.chat_id, cs.members_json")) return [[{chat_id:"1",members_json:{members:people}}]];
  throw Error("Unexpected SQL");
 }};
 const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,"http://127.0.0.1"),{db,adminToken:"synthetic-test"}).catch((err)=>{res.statusCode=500;res.end(err.message);}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());
 const root="http://127.0.0.1:"+server.address().port+"/api/members-all";
 assert.equal((await fetch(root)).status,401);
 const get=async(q)=>{const r=await fetch(root+q,{headers:{authorization:"Bearer synthetic-test"}});assert.equal(r.status,200);return r.json();};
 const p1=await get("?limit=25&page=1"),p2=await get("?limit=25&page=2"),pLast=await get("?limit=25&page=999");
 assert.equal(p1.total,330);assert.equal(p1.totalPages,14);assert.equal(p1.users.length,25);
 assert.equal(p2.page,2);assert.equal(p2.users[0].userId,"1025");assert.equal(pLast.page,14);assert.equal(pLast.users.length,5);
 assert.equal(new Set([...p1.users,...p2.users].map(u=>u.userId)).size,50);
 const search=await get("?limit=25&page=1&query=%40member329");
 assert.equal(search.total,1);assert.equal(search.users[0].userId,"1329");assert.equal(search.users[0].chats[0].chatId,"1");
 assert.equal((await get("?limit=200")).users.length,200);
 assert.equal((await get("?limit=25&page=-2&query=missing")).total,0);
});
