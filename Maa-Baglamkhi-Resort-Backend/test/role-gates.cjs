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
  fs.writeFileSync("../reports/role-gates-isolated.csv",rows.map(row=>row.join(",")).join("\n")+"\n");
  console.log(rows.length-1,tokens.length,"anonymous pass",rows.filter(row=>row[2]===204).map(row=>row[1]));
  process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1)});
