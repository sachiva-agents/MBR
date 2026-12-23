// Local API exercise. No template data is copied by role-runner.
const assert=require("node:assert/strict");
const jwt=require("jsonwebtoken");
const {randomUUID}=require("node:crypto");
if(process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) ||
   process.env.DB_NAME!==process.env.DB_NAME_TEST || process.env.DB_HOST!=="127.0.0.1")
  throw Error("Use test/role-runner.cjs");
process.env.JWT_SECRET=randomUUID();
const db=require("../src/config/db");
const app=require("../src/app").app;
const q=async(sql,args)=>(await db.query(sql,args))[0];
const paths={
  accounts:"accounts/summary",admin:"reports/summary",manager:"restaurant/tables",
  chef:"kitchen/orders",kitchen:"kitchen/orders?dashboard=today",waiter:"waiter/orders/ready",
  housekeeping:"housekeeping",cleaner:"assignments",staff:"assignments",reception:"hotel/rooms",
  custom_accounts:"accounts/summary",custom_bookings:"hotel/rooms",custom_dashboard:"dashboard/charts",
  custom_housekeeping:"housekeeping",custom_inventory:"inventory/items",custom_kitchen:"kitchen/orders",
  custom_restaurant:"restaurant/tables",custom_reports:"reports/summary"
};
async function main(){
  const server=app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port+"/api/";
  async function call(user,path,body,expected=body?201:200){
    const response=await fetch(url+path,{method:body?"POST":"GET",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+user.token,"Content-Type":"application/json"},body:JSON.stringify(body)});
    const data=await response.json();
    assert.equal(response.status,expected,user.role+" "+path+" "+response.status+" "+data.message);
    return data;
  }
  const roles=await q("SELECT id,name FROM roles WHERE is_system=1 ORDER BY id");
  assert.equal(roles.length,10);
  const seconds=Number(process.env.QA_LOAD_SECONDS||0);
  const count=Number(process.env.QA_LOAD_USERS||50);
  assert(Number.isInteger(seconds)&&seconds>=0&&seconds<=180);
  assert(Number.isInteger(count)&&count>=50&&count<=100);
  const users=[];
  for(let i=0;i<count;i++){
    const r=roles[i%10];
    const result=await q("INSERT INTO users(name,email,password_hash,role_id,status) VALUES(?,?,'disabled',?,'active')",["Load "+i,i+"@example.invalid",r.id]);
    const [u]=await q("SELECT id,session_version version FROM users WHERE id=?",[result.insertId]);
    u.role=r.name;
    users.push({...u,token:jwt.sign(u,process.env.JWT_SECRET)});
  }
  const admin=users.find(u=>u.role==="admin");
  const inventory=await Promise.all(Array.from({length:10},(_,i)=>
    call(admin,i%2?"inventory/purchase-orders":"inventory/items")));
  assert.ok(inventory.every(Array.isArray));
  console.log("PASS ten simultaneous inventory requests");
  const custom=await q("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name LIKE 'custom%' AND u.status='active'");
  assert.equal(custom.length,8);
  for(const u of custom){
    u.token=jwt.sign(u,process.env.JWT_SECRET);
    await call(u,"auth/me");
    if(paths[u.role]) await call(u,paths[u.role]);
    else await call(u,"accounts/summary",undefined,403);
  }
  console.log("PASS custom roles",custom.length);
  for(const size of seconds?[count]:[5,20,50]){
    const byPath={},sql=new Map();
    const query=db.query;
    db.query=async function(statement,...args){
      const t=performance.now();
      try{return await query.call(this,statement,...args)}
      finally{
        const key=String(statement).trim().replace(/\s+/g," ").slice(0,48);
        const sample=sql.get(key)||{n:0,ms:0};
        sample.n++;sample.ms+=performance.now()-t;sql.set(key,sample);
      }
    };
    const times=[],start=performance.now();
    const results=await Promise.allSettled(users.slice(0,size).map(async u=>{
      for(let n=0;seconds?performance.now()-start<seconds*1000:n<12;n++){
        const t=performance.now();
        const path=n%3?paths[u.role]:"auth/me";
        const data=await call(u,path);
        (byPath[path]??=[]).push(performance.now()-t);
        if(!(n%3))assert.equal(data.role,u.role);
        times.push(performance.now()-t);
      }
    }));
    db.query=query;
    await require("../src/middleware/auditLogger").waitForPendingAuditLogs();
    if(size>=50){
      for(const [key,values] of Object.entries(byPath)){
        values.sort((a,b)=>a-b);
        console.log("p95",key,values.length,Math.round(values[Math.ceil(values.length*.95)-1]));
      }
      for(const [key,v] of [...sql].sort((a,b)=>b[1].ms-a[1].ms).slice(0,8))console.log("SQL",key,v.n,Math.round(v.ms));
    }
    const failures=results.filter(x=>x.status==="rejected");
    if(failures.length) throw Error([...new Set(failures.map(x=>x.reason.message))].join("; "));
    times.sort((a,b)=>a-b);
    const pct=p=>Math.round(times[Math.ceil(times.length*p)-1]);
    console.log("PASS",size,"users",times.length,"requests",Math.round(times.length*1000/(performance.now()-start)),"req/s",pct(.5),pct(.95),pct(.99),"ms p50/p95/p99");
  }
  const accounts=users.filter(u=>u.role==="accounts").slice(0,5);
  const date="2034-07-10";
  const summary=async()=>Number((await call(accounts[0],"accounts/summary?from="+date+"&to="+date)).net);
  const before=await summary();
  const writeStart=performance.now();
  const writes=[];
  for(let batch=0;batch<20;batch++){
    writes.push(...await Promise.all(accounts.map((u,i)=>call(u,"accounts/income",{date,description:"Concurrent receipt "+batch+"-"+i,amount:100.25,paymentMode:"Cash",department:"Hotel"}))));
  }
  console.log("Income batches ms",Math.round(performance.now()-writeStart));
  assert.equal(new Set(writes.map(x=>x.transaction_no)).size,100);
  assert.equal(new Set(writes.map(x=>x.id)).size,100);
  assert.equal(Math.round(((await summary())-before)*100),1002500);
  const rows=await q("SELECT transaction_id,COUNT(*) n,SUM(IF(entry_type='debit',amount,-amount)) delta FROM transaction_entries WHERE transaction_id IN (?) GROUP BY transaction_id",[writes.map(x=>x.id)]);
  assert.equal(rows.length,100);
  assert.ok(rows.every(r=>r.n===2 && Number(r.delta)===0));
  console.log("PASS 20 batches of five simultaneous income entries, balanced and net +10025");
  server.close();
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message,e.stack.split("\n").slice(1,3));process.exit(1)});
