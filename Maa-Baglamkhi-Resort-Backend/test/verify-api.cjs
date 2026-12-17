// Run from the backend directory against an initialized, disposable local fixture.
const fs = require("node:fs");
const {spawnSync} = require("node:child_process");
const assert = require("node:assert/strict");
const env = process.env;
assert.equal(env.NODE_ENV,"test");
assert.match(env.DB_NAME_TEST || "", /^mbr_booking_\d+$/);
assert.equal(env.DB_NAME,env.DB_NAME_TEST);
env.WHATSAPP_OUTBOUND_DISABLED="1";
env.JWT_SECRET=require("node:crypto").randomUUID();
const dir="../reports/";
const observations=dir+"write-observations.tmp";
const scratch=dir+"write-observations."+process.pid+".tmp";
env.QA_TRACE_FILE=scratch;
fs.writeFileSync(scratch,"",{flag:"wx"});
function run(file, {aliases=false,blocks=false,server=false,trace=true}={}) {
  const args=trace?["-r","./test/trace-writes.cjs"]:[];
  if(server) {
    args.push("-e", "const {server}=require('./src/app');server.listen(0,'127.0.0.1',()=>{process.env.TEST_BASE_URL='http://127.0.0.1:'+server.address().port;const child=require('node:child_process').spawn(process.execPath,['test/" +file+".test.js'],{stdio:'inherit'});child.on('exit',code=>{server.close();process.exit(code??1)})})");
  } else args.push("test/"+file+".cjs");
  const result=spawnSync(process.execPath,args,{stdio:"inherit",env:{...env,QA_ALIASES:aliases?"1":"0",QA_BLOCK_ALIAS:blocks?"1":"0"}});
  assert.equal(result.status,0,file+" failed");
  console.log("Verified",file,aliases?"alternate mounts":"",blocks?"short block path":"");
}
run("frontend-contract",{trace:false});
for (const aliases of [false,true]) {
  for(const file of ["lifecycle","write-probe","scenarios"])run(file,{aliases,server:true});
  for(const file of ["staff-access","additional-flows","extended-flows","workflow-checks"])run(file,{aliases});
  run("extended-flows",{aliases,blocks:true});
}
for(const file of ["parallel-writes","operations-flows","device-contract","backend-calculations","delivery-flow","accounts-rollback"])run(file);
run("api-reads",{trace:false});
run("role-gates",{trace:false});
const entries=[...new Set(fs.readFileSync(scratch,"utf8").trim().split(/\r?\n/))].sort();
const coverage=new Set(entries.filter(x=>/ 2\d\d$/.test(x)).map(x=>x.slice(0,-4)));
const paths=fs.readFileSync(dir+"frontend-contract.md","utf8").split("\n").filter(x=>/^(POST|PUT|DELETE|PATCH) \| /.test(x)).map(x=>x.split(" | ").slice(0,2).join(" "));
assert.deepEqual(paths.filter(path=>!coverage.has(path)),[]);
assert.ok(paths.length);
assert.deepEqual(entries.filter(row=>/ 5\d\d$/.test(row)),[]);
fs.writeFileSync(observations,entries.join("\n")+"\n");
fs.unlinkSync(scratch);
run("frontend-contract",{trace:false});
console.log("Verified every write path",paths.length);
