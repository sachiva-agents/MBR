if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();
const db=require("../src/config/db");
// Isolated process. Exercise only the shared authentication and role gates.
// Never execute controllers, upload handlers, database bootstraps or custom guards.
const fs=require("fs"), jwt=require("jsonwebtoken");
const auth=require("../src/middleware/authMiddleware");
const role=require("../src/middleware/roleMiddleware");
const gateSource=role([]).toString();
const {app}=require("../src/app");
const done=(_req,res)=>res.status(204).end();
const skip=(_req,_res,next)=>next();
const seen=new Set();
const observed=new Map();
function observeAuth(req,res,next){
  const input={baseUrl:req.baseUrl,path:req.path,method:req.method};
  observed.set(JSON.stringify(input),input);
  return auth(req,res,next);
}
function isolate(stack){
  for(const layer of stack){
    if(seen.has(layer))continue;
    seen.add(layer);
    if(layer.handle.stack) isolate(layer.handle.stack);
    else if(layer.route){
      for(const h of layer.route.stack){
        if(h.handle!==auth && h.handle.toString()!==gateSource) h.handle=skip;
      }
      layer.route.stack.at(-1).handle=done;
    }else if(layer.handle!==auth && layer.handle.toString()!==gateSource) layer.handle=skip;
  }
}
isolate(app.router.stack);
if(process.env.QA_GRANT_MATRIX==="1"){
  for(const layer of seen){
    if(layer.handle===auth) layer.handle=observeAuth;
    for(const h of layer.route?.stack||[])if(h.handle===auth)h.handle=observeAuth;
  }
}
function probe(method,url,token){
  return new Promise((resolve,reject)=>{
    const req=Object.create(app.request);
    Object.defineProperties(req,{
      method:{value:method},url:{value:url,writable:true},
      headers:{value:{authorization:"Bearer "+token}}
    });
    const res={status(code){this.code=code;return this},json(){resolve(this.code)},end(){resolve(this.code)}};
    app.router.handle(req,res,err=>reject(err||Error(method+" "+url)));
  });
}
// checkAccess only reads grants through includes(). Split on each queried
// membership and count all unexamined bits at each leaf. This tests the
// decision logic, not billions of separate database sessions.
function proveGrantBranches(request,keys) {
  const assert=require("node:assert/strict");
  const user={role:"qa_custom",custom:true,configured:true};
  const evaluate=grants=>{
    const req={...request};
    const allow=auth.checkAccess(req,user,grants);
    return [!!allow,!!req.customGrant];
  };
  const defaults=evaluate([]);
  const singles=keys.map(k=>evaluate([k]));
  const selected=new Map();
  function explore(){
    let unknown;
    const result=evaluate({includes(key){
      if(!keys.includes(key))return false;
      if(!selected.has(key))unknown??=key;
      return selected.get(key)===true;
    }});
    if(unknown!==undefined){
      selected.set(unknown,false);
      const left=explore();
      selected.set(unknown,true);
      const right=explore();
      selected.delete(unknown);
      return left+right;
    }
    for(const bit of [0,1]){
      const predicted=defaults[bit]||singles.some((v,i)=>v[bit]&&selected.get(keys[i]));
      assert.equal(result[bit],predicted,JSON.stringify(request));
      if(!result[bit])assert(!singles.some((v,i)=>v[bit]&&!selected.has(keys[i])));
    }
    return 2n**BigInt(keys.length-selected.size);
  }
  assert.equal(explore(),2n**BigInt(keys.length));
}
// Each HTTP operation consults an OR of module/action grants. Exercise each
// seeded permission by itself, no grants, all grants, and the complement of
// every grant that could authorize that operation. Controllers remain isolated.
async function customMatrix(routes) {
  const assert=require("node:assert/strict");
  const [catalog]=await db.query("SELECT id,module,action FROM permissions ORDER BY id");
  assert(catalog.length>=30);
  const keys=catalog.map(p=>p.module+"."+p.action);
  const sessions=new Map();
  async function grant(ids) {
    const key=ids.join(",");
    if(!sessions.has(key)){
      const name="probe_"+sessions.size;
      const [role]=await db.query("INSERT INTO roles(name,display_name,is_system,permissions_configured) VALUES (?,?,0,1)",[name,name]);
      if(ids.length)await db.query("INSERT INTO role_permissions(role_id,permission_id) VALUES ?",[ids.map(i=>[role.insertId,catalog[i].id])]);
      const [u]=await db.query("INSERT INTO users(name,email,password_hash,role_id,status) VALUES(?,?,'disabled',?,'active')",[name,name+"@example.invalid",role.insertId]);
      sessions.set(key,jwt.sign({id:u.insertId,role:name,version:0},process.env.JWT_SECRET));
    }
    return sessions.get(key);
  }
  const all=keys.map((_,i)=>i),empty=await grant([]),full=await grant(all);
  const singles=[];
  for(const i of all)singles.push(await grant([i]));
  const shared=/^\/api\/(auth\/(login|me)|users\/(me(\/phone|\/avatar)?|change-password)|attendance\/(me(\/salary)?|mark-own)|notifications?(\/:id\/read|\/mark-all-read)?|settings\/resort-profile)$/;
  const aliases={employees:"users",employee:"users",hotel:"bookings",booking:"bookings",token:"restaurant",chef:"kitchen",report:"reports","reports-suite":"reports",invoice:"invoices",payment:"payments"};
  const hits=new Set();
  let checks=0;
  const matrix=["method,path,default_access,authorizing_grants"];
  for(const [method,path,anon] of routes){
    const url=path.replace(":sectionKey","units").replace(/:\w+/g,"1");
    const ask=async token=>{
      const status=await probe(method,url,token);
      assert([204,403].includes(status),method+" "+path+" "+status);
      checks++;
      return status===204;
    };
    const [base,max,...results]=await Promise.all([empty,full,...singles].map(ask));
    if(base)assert(anon===204||shared.test(path),method+" "+path+" open without permission");
    const winners=all.filter(i=>results[i]&&!base);
    assert.equal(max,base||!!winners.length,method+" "+path);
    if(base)assert(results.every(Boolean));
    const resource=path.split("/")[2];
    const mod=aliases[resource]||resource;
    const action=({GET:"read",POST:"create",DELETE:"delete"})[method]||"update";
    for(const i of winners){
      const expected=[mod+".manage",mod+"."+action];
      if(/^\/api\/accounts\/(transactions|income|expense)(\/|$)/.test(path))expected.push("accounts.transactions."+action);
      assert(expected.includes(keys[i]),keys[i]+" "+method+" "+path);
      hits.add(keys[i]);
    }
    if(!base && method!=="GET" && /^\/api\/(roles|employees|users|attendance|settings|zk|backups|payroll)(\/|$)/.test(path))assert(!max,method+" "+path);
    if(winners.length)assert.equal(await ask(await grant(all.filter(i=>!winners.includes(i)))),false);
    matrix.push([method,path,base?"yes":"no",winners.map(i=>keys[i]).join(" ")].join(","));
  }
  for(const key of ["bookings.read","accounts.read","kitchen.read","inventory.read","restaurant.read","housekeeping.read","reports.read"])assert(hits.has(key),key);
  assert(observed.size>500);
  for(const request of observed.values())proveGrantBranches(request,keys);
  console.log("Verified grant decision branches for",observed.size,"distinct authenticated request contexts");
  fs.writeFileSync("../reports/custom-grants.csv",matrix.join("\n")+"\n");
  console.log("PASS",routes.length,"routes",keys.length,"single grants",checks,"custom checks; no extra access:",keys.filter(k=>!hits.has(k)).join(" "));
}
async function main(){
  const [users]=await db.query("SELECT MIN(u.id) id,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.status='active' GROUP BY r.name ORDER BY r.name");
  const tokens=[null];
  for(const user of users){
    const [[v]]=await db.query("SELECT session_version version FROM users WHERE id=?",[user.id]);
    tokens.push(jwt.sign({...user,...v},process.env.JWT_SECRET));
  }
  const rows=[["method","path","anonymous",...users.map(u=>u.role.startsWith("custom")?"custom-"+users.indexOf(u):u.role)]];
  for(const line of fs.readFileSync("../reports/frontend-contract.md","utf8").split("\n")){
    const [method,path]=line.split(" | ");
    if(!path?.startsWith("/api/"))continue;
    const url=path.replace(":sectionKey","units").replace(/:\w+/g,"1");
    const statuses=await Promise.all(tokens.map(token=>probe(method,url,token)));
    if(statuses.some(s=>![204,401,403].includes(s)))throw Error(line);
    rows.push([method,path,...statuses]);
  }
  if(process.env.QA_BROWSER_GATES==="1"){
    // Compare browser requests against the direct middleware probes above.
    // This app has isolated handlers. No business actions are executed.
    const {chromium}=require("../../Maa-Baglamkhi-Resort-frontend/node_modules/playwright");
    const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH||undefined});
    app.get("/qa-gates",(_req,res)=>res.send("<title>Role verification</title>"));
    const server=app.listen(0,"127.0.0.1");
    await new Promise(resolve=>server.once("listening",resolve));
    try{
      const page=await browser.newPage();
      await page.goto("http://127.0.0.1:"+server.address().port+"/qa-gates");
      const paths=rows.slice(1).map(([method,path])=>[method,path.replace(":sectionKey","units").replace(/:\w+/g,"1")]);
      for(const [i,token] of tokens.entries()){
        const result=await page.evaluate(async ({paths,token})=>{
          const statuses=[];
          for(let offset=0;offset<paths.length;offset+=12){
            statuses.push(...await Promise.all(paths.slice(offset,offset+12).map(async ([method,path])=>{
              const response=await fetch(path,{method,cache:"no-store",headers:token?{Authorization:"Bearer "+token}:{}});
              await response.arrayBuffer();
              return response.status;
            })));
          }
          return statuses;
        },{paths,token});
        require("node:assert/strict").deepEqual(result,rows.slice(1).map(row=>row[i+2]));
        console.log("Browser gates",rows[0][i+2],result.length);
      }
    } finally {await browser.close();server.close();}
  }
  const assert=require("node:assert/strict");
  const {SYSTEM_ROLES}=require("../src/utils/systemRoles");
  for (const [name] of SYSTEM_ROLES) assert.ok(rows[0].includes(name),"Missing role fixture "+name);
  const allowedPublic = /^\/api\/(auth\/login|health|(?:web\/)?dining\/(?:config|availability|reservations(?:\/:code(?:\/cancel)?)?))$/;
  for (const row of rows.slice(1)){
    const [method,path,anon] = row;
    assert.equal(anon,allowedPublic.test(path)?204:401,method+" "+path);
    for (const [name] of SYSTEM_ROLES){
      const status=row[rows[0].indexOf(name)];
      if (["/api/users/me","/api/attendance/me","/api/auth/me"].includes(path)) assert.equal(status,204,name+" "+path);
      if (method!=="GET" && /^\/api\/(roles|zk|backups|settings|auth\/register)(\/|$)/.test(path)) {
        assert.equal(status,name==="admin"?204:403,name+" "+path);
      }
    }
  }
  if(process.env.QA_GRANT_MATRIX==="1") await customMatrix(rows.slice(1));
  // Check the reviewed policy before running requests against the real handlers.
  const baseline=fs.readFileSync("../reports/role-gates-isolated.csv","utf8").trim().split(/\r?\n/).map(line=>line.split(","));
  assert.equal(rows.length,baseline.length,"Route count changed. Review the permission matrix.");
  rows.forEach((row,i)=>assert.deepEqual(row.map(String),baseline[i],"Permission drift: "+row.slice(0,2).join(" ")));
  console.log("Matched permission baseline",rows.length-1,"routes",users.length,"roles");
  console.log(rows.length-1,tokens.length,"anonymous pass",rows.filter(row=>row[2]===204).map(row=>row[1]));
  process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1)});
