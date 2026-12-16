import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import {handleApi} from "../controllers/api.js";
import {createTwofaClient, checkPasswordWithLock} from "../controllers/twofa.js";

function fakeDb() {
 const rows=new Map();
 const user={id:7,username:"test-admin",display_name:"Test account",password_hash:bcrypt.hashSync("synthetic-demo-pass",4)};
 async function execute(sql,p) {
   if(sql.includes("FROM users")) return [[...(p[0]===user.username?[user]:[])]];
   if(sql.startsWith("INSERT IGNORE")) { if(!rows.has(p[0])) rows.set(p[0],{failures:0,window_until:0,blocked_until:0}); return [[]]; }
   if(sql.includes("FOR UPDATE")) return [[rows.get(p[0])]];
   if(sql.startsWith("DELETE")) {rows.delete(p[0]);return [[]];}
   if(sql.startsWith("UPDATE")) {rows.set(p[3],{failures:p[0],window_until:p[1],blocked_until:p[2]});return [[]];}
   throw Error("Unexpected SQL");
 }
 return {execute,async getConnection(){return {execute,async beginTransaction(){},async commit(){},async rollback(){},release(){}};}};
}
test("five failures block correct password for 300 seconds",async()=>{
 const db=fakeDb();let now=500000;
 for(let i=1;i<=5;i++) assert.equal((await checkPasswordWithLock(db,"test",async()=>false,()=>now)).retryAfter,i===5?300:0);
 let verified=0;
 const tryGood=()=>checkPasswordWithLock(db,"test",async()=>{verified++;return true},()=>now);
 now+=299000;assert.deepEqual(await tryGood(),{ok:false,retryAfter:1});assert.equal(verified,0);
 now+=1000;assert.deepEqual(await tryGood(),{ok:true});assert.equal(verified,1);
});
test("hub client uses site-scoped signature and fails closed", async()=>{
 const secret="synthetic-key-for-automated-tests-only";
 const hub=createTwofaClient({base:"https://example.test/twofa/v1",secret,transport:async(url,o)=>{
  assert.equal(o.headers["X-Twofa-Site"],"botinfo");
  const canonical=[o.headers["X-Twofa-Timestamp"],o.headers["X-Twofa-Nonce"],"POST",url.pathname,o.body].join(".");
  assert.equal(o.headers["X-Twofa-Signature"],crypto.createHmac("sha256",secret).update(canonical).digest("hex"));
  assert.equal(o.redirect,"error");
  return {status:503};
 }});
 assert.deepEqual(await hub("POST","/challenge",{user_id:"7"}),{ok:false,error:"max_unavailable"});
});
test("real API: only correct MAX code activates the session; old API token disabled", async t=>{
 process.env.AUTH_SECRET="synthetic-session-key-for-tests-only";
 let used=false, disabled=false;
 const calls=[];
 const hub=async(method,path,body)=>{
  calls.push([method,path,body.user_id]);
  if(disabled) return {ok:false,error:"max_unavailable"};
  if(path==="/challenge") return {ok:true,challenge_id:"ab".repeat(16)};
  if(used||body.code!=="123456") return {ok:false,error:"invalid_code",attempts_left:4};
  used=true;return {ok:true};
 };
 const db=fakeDb();
 const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,"http://127.0.0.1"),{db,twofa:hub,adminToken:"legacy-synthetic"}).catch(()=>{res.statusCode=500;res.end();}));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve)); t.after(()=>server.close());
 const request=(path,body,headers={})=>fetch("http://127.0.0.1:"+server.address().port+path,{method:body?"POST":"GET",headers:{...headers,"content-type":"application/json","x-forwarded-proto":"https"},body:body?JSON.stringify(body):undefined});
 const creds={username:"test-admin",password:"synthetic-demo-pass"};
 assert.equal((await request("/api/unknown",null,{authorization:"Bearer legacy-synthetic"})).status,401);
 const login=await request("/api/auth/login",creds);
 assert.deepEqual(await login.json(),{ok:true,pending:true,retry_after:60});
 const cookie=login.headers.getSetCookie()[0].split(";")[0];
 assert.match(cookie,/^botinfo_2fa=/);
 assert.match(login.headers.getSetCookie()[0],/HttpOnly; SameSite=Strict; Secure/);
 assert.equal((await request("/api/unknown",null,{cookie})).status,401);
 assert.equal((await (await request("/api/auth/me",null,{cookie})).json()).pending,true);
 assert.equal((await request("/api/auth/verify",{code:"123456"})).status,401);
 assert.equal((await request("/api/auth/verify",{code:"234567"},{cookie})).status,403);
 const verified=await request("/api/auth/verify",{code:"123456"},{cookie});assert.equal(verified.status,200);
 const sc=verified.headers.getSetCookie().find(s=>s.startsWith("session=")).split(";")[0];
 assert.equal((await (await request("/api/auth/me",null,{cookie:sc})).json()).user.id,7);
 assert.equal((await request("/api/auth/verify",{code:"123456"},{cookie})).status,403);
 disabled=true;
 const noMax=await request("/api/auth/login",creds);assert.equal(noMax.status,200);assert.equal((await noMax.json()).deliveryError,true);assert.ok(!noMax.headers.getSetCookie().some(x=>x.startsWith("session=")));
 assert.ok(calls.every(x=>x[2]==="7"));
});

test("new named account: setup is single-use, MAX enrollment precedes access and only verified login disables old admin",async t=>{
 process.env.AUTH_SECRET="synthetic-session-key-for-tests-only";
 const token="ef".repeat(32), setupHash=crypto.createHash("sha256").update(token).digest("hex");
 const source=fakeDb();
 const user={id:9,username:"named-user",display_name:"Test account",password_hash:"",requires_max:1,disabled_at:null,setup_hash:setupHash};
 let linked=false, disabled=false, enrollmentStarted=false;
 async function execute(q,p) {
   if(q.includes("WHERE username"))return [[...(p[0]===user.username?[user]:[])]];
   if(q.includes("WHERE setup_hash"))return [[...(p[0]===user.setup_hash?[user]:[])]];
   if(q.includes("SET password_hash")){user.password_hash=p[0];user.setup_hash=null;return [{}];}
   if(q.includes("SET disabled_at")){disabled=true;return [{}];}
   return source.execute(q,p);
 }
 const db={execute,async getConnection(){return {...await source.getConnection(),execute};}};
 const hub=async(method,path,body)=>{
  if(path==="/link/start"){enrollmentStarted=true;return {ok:true,link_url:"https://max.ru/example_bot?start=tw_SAMPLE"};}
  if(path.startsWith("/link/status"))return {ok:true,linked};
  if(path==="/challenge")return linked?{ok:true,challenge_id:"ab".repeat(16)}:{ok:false,error:"not_linked"};
  if(path==="/verify")return body.code==="123456"?{ok:true}:{ok:false,error:"invalid_code"};
  throw Error("Unexpected hub request");
 };
 const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,"http://127.0.0.1"),{db,enrollmentHub:hub}).catch(()=>{res.statusCode=500;res.end();}));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve)); t.after(()=>server.close());
 const request=(path,body,cookie)=>fetch("http://127.0.0.1:"+server.address().port+path,{method:body?"POST":"GET",headers:{...(cookie?{cookie}:{}),"content-type":"application/json","x-forwarded-proto":"https"},body:body?JSON.stringify(body):undefined});
 const password="Synthetic-Auth-Password-429!";
 assert.equal((await request("/api/auth/setup",{token,password:"weak"})).status,400);
 assert.equal((await request("/api/auth/setup",{token,password})).status,200);
 assert.equal((await request("/api/auth/setup",{token,password})).status,403);
 assert.equal(enrollmentStarted,false);
 const login=await request("/api/auth/login",{username:user.username,password});
 assert.equal((await login.json()).enrollUrl,"https://max.ru/example_bot?start=tw_SAMPLE");
 const enrollment=login.headers.getSetCookie().find(s=>s.startsWith("botinfo_2fa=")).split(";")[0];
 assert.equal((await request("/api/unknown",null,enrollment)).status,401);
 assert.equal((await request("/api/auth/verify",{code:"123456"},enrollment)).status,401);
 assert.equal((await request("/api/auth/enroll",{},enrollment)).status,403);
 assert.equal(disabled,false);
 linked=true;
 const ready=await request("/api/auth/enroll",{},enrollment);
 assert.deepEqual(await ready.json(),{ok:true,pending:true,retry_after:60});
 const challenge=ready.headers.getSetCookie().find(s=>s.startsWith("botinfo_2fa=")).split(";")[0];
 assert.equal((await request("/api/auth/verify",{code:"654321"},challenge)).status,403);
 assert.equal(disabled,false);
 const ok=await request("/api/auth/verify",{code:"123456"},challenge);
 assert.equal(ok.status,200);assert.equal(disabled,true);
 const cookie=ok.headers.getSetCookie().find(s=>s.startsWith("session=")).split(";")[0];
 assert.equal((await (await request("/api/auth/me",null,cookie)).json()).user.id,9);
});

test("remember browser only after code and password, and invalidate after a new MAX binding",async t=>{
 process.env.AUTH_SECRET="synthetic-session-key-for-tests-only";
 let linkedAt=1712345123, challenges=0;
 const creds={username:"test-admin",password:"synthetic-demo-pass"};
 const hub=async(method,path,body)=>{
  if(path==="/challenge"){challenges++;return {ok:true,challenge_id:"ab".repeat(16)};}
  if(path==="/verify")return body.code==="123456"?{ok:true}:{ok:false,error:"invalid_code"};
  if(path.startsWith("/link/status"))return {ok:true,linked:true,linked_at:linkedAt};
  throw Error("Unexpected hub request");
 };
 const ctx={db:fakeDb(),twofa:hub};
 const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,"http://127.0.0.1"),ctx).catch(()=>{res.statusCode=500;res.end();}));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve)); t.after(()=>server.close());
 const request=(path,body,cookie)=>fetch("http://127.0.0.1:"+server.address().port+path,{method:body?"POST":"GET",headers:{...(cookie?{cookie}:{}),"content-type":"application/json","x-forwarded-proto":"https"},body:body?JSON.stringify(body):undefined});
 const begin=await request("/api/auth/login",creds);
 const pending=begin.headers.getSetCookie().find(s=>s.startsWith("botinfo_2fa=")).split(";")[0];
 const incorrect=await request("/api/auth/verify",{code:"999999",remember:true},pending);
 assert.equal(incorrect.status,403);
 assert.ok(!incorrect.headers.getSetCookie().some(s=>s.startsWith("__Host-")));
 const verify=await request("/api/auth/verify",{code:"123456",remember:true},pending);
 const cookie=verify.headers.getSetCookie().find(s=>s.startsWith("__Host-botinfo_max_browser="));
 assert.match(cookie,/Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax/);
 const remembered=cookie.split(";")[0];
 assert.equal((await request("/api/unknown",null,remembered)).status,401);
 assert.equal((await request("/api/auth/login",{...creds,password:"wrong-password"},remembered)).status,401);
 const login=await request("/api/auth/login",creds,remembered);
 assert.equal((await login.json()).user.id,7);
 assert.equal(challenges,1);
 linkedAt++;
 const after=await request("/api/auth/login",creds,remembered);
 assert.deepEqual(await after.json(),{ok:true,pending:true,retry_after:60});
 assert.equal(challenges,2);
});

test("MAX cooldown keeps the code step on reload and does not request another code early", async t=>{
 process.env.AUTH_SECRET="synthetic-throttle-key";
 let requests=0;
 const creds={username:"test-admin",password:"synthetic-demo-pass"};
 const hub=async(method,path)=>{
   assert.equal(path,"/challenge");requests++;
   return {ok:false,error:"rate_limited",retry_after:41};
 };
 const ctx={db:fakeDb(),twofa:hub};
 const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,"http://127.0.0.1"),ctx).catch(()=>{res.statusCode=500;res.end();}));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve)); t.after(()=>server.close());
 const request=(path,body,cookie)=>fetch("http://127.0.0.1:"+server.address().port+path,{method:body?"POST":"GET",headers:{...(cookie?{cookie}:{}),"content-type":"application/json","x-forwarded-proto":"https"},body:body?JSON.stringify(body):undefined});
 const begin=await request("/api/auth/login",creds);
 assert.equal(begin.status,200);
 assert.deepEqual(await begin.json(),{ok:true,pending:true,retry_after:41,noCode:true});
 const cook=begin.headers.getSetCookie().find(s=>s.startsWith("botinfo_2fa=")).split(";")[0];
 const restored=await (await request("/api/auth/me",null,cook)).json();
 assert.equal(restored.user,null);assert.equal(restored.pending,true);assert.ok(restored.retry_after>0);assert.equal(restored.noCode,true);
 const early=await (await request("/api/auth/resend",{},cook)).json();
 assert.equal(early.pending,true);assert.equal(early.noCode,true);assert.ok(early.retry_after>0);
 const twice=await (await request("/api/auth/login",creds,cook)).json();
 assert.equal(twice.pending,true);assert.equal(requests,1);
 assert.equal((await request("/api/unknown",null,cook)).status,401);
 assert.equal((await request("/api/auth/verify",{code:"123456"},cook)).status,400);
});

test("only the proxy-observed final address is trusted, and direct clients cannot override their socket",async()=>{
 const {observedClientIp}=await import("../controllers/api.js");
 const get=(socket,chain)=>observedClientIp({socket:{remoteAddress:socket},headers:{"x-forwarded-for":chain}});
 assert.equal(get("127.0.0.1","198.51.100.1, 203.0.113.17"),"203.0.113.17");
 assert.equal(get("::ffff:127.0.0.1","2001:db8::8"),"2001:db8::8");
 assert.equal(get("198.51.100.2","203.0.113.17"),"198.51.100.2");
 assert.equal(get("127.0.0.1","not-an-ip"),"");
});
