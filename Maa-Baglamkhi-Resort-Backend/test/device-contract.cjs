if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();

const fs=require("fs"), path=require("path"),assert=require("node:assert/strict");
const cp=require("child_process"), {PassThrough}=require("stream");
const original=cp.spawn;
const contents="-- fixture\n".repeat(50000);
let restored="";
cp.spawn=(_cmd,args,opts)=>{
  assert.ok(args.includes(process.env.DB_NAME_TEST));
  const proc=new (require("events").EventEmitter)();
  proc.stderr=new PassThrough();
  if(opts.stdio[0]==="ignore"){
    proc.stdout=new PassThrough();
    setImmediate(()=>{proc.stdout.end(contents);proc.emit("close",0)});
  }else{
    proc.stdin=new PassThrough();
    proc.stdin.on("data",chunk=>{restored+=chunk});
    proc.stdin.on("end",()=>proc.emit("close",0));
  }
  return proc;
};
require("../src/controller/backupController");
cp.spawn=original;
const {zk}=require("../src/services/zkProtocol");
for(const k of ["testConnection","verifyTime","setDeviceTime"])zk[k]=async()=>({success:true});
zk.getDeviceUsers=async()=>[];
require("../src/services/zkSyncService").syncMachine=async()=>({processed:0});
const db=require("../src/config/db");
const request=require("supertest")(require("../src/app").app);
async function main(){
  const [[admin]]=await db.query("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token=require("jsonwebtoken").sign(admin,process.env.JWT_SECRET);
  async function call(method,url,body={}){
    const r=await request[method]("/api/"+url).set("Authorization","Bearer "+token).send(body);
    assert.ok(r.status>=200&&r.status<300,url+" "+JSON.stringify(r.body).slice(0,180));
    return r.body;
  }
  const destDir=fs.mkdtempSync(path.join(require("os").tmpdir(),"mbr-test-"));
  const prev=await require("../src/controller/backupController").readSettings();
  try{
    await call("put","backups/settings",{enabled:false,destDir});
    const {file}=await call("post","backups/run");
    assert.equal(fs.statSync(path.join(destDir,file)).size,contents.length);
    const {safetyFile}=await call("post","backups/restore",{file});
    assert.equal(fs.statSync(path.join(destDir,safetyFile)).size,contents.length);
    assert.ok(restored===contents);
    console.log("PASS simulated dump and restore");
  }finally{
    await db.query("UPDATE backup_settings SET dest_dir=?, enabled=? WHERE id=1",[prev.destDir,prev.enabled]);
  }
  const machine={machinePassword:"72934185",ip:"192.0.2.22",name:"QA-"+Date.now(),status:"inactive"};
  const {machine:{id}}=await call("post","zk/machines",machine);
  const base="zk/machines/"+id;
  await call("put",base,{...machine,name:machine.name+"b"});
  for(const cmd of ["test-connection","verify-time","set-time","device-users","sync"])await call("post",base+"/"+cmd);
  const [[employee]]=await db.query("SELECT id FROM employees LIMIT 1");
  await call("post","zk/badge-map",{deviceUserId:machine.name,employeeId:employee.id});
  await call("delete","zk/badge-map/"+machine.name);
  await call("delete",base);
  console.log("PASS simulated ZK");
  const print=await call("post","print/test");
  assert.ok(print.success && print.fileName);
  console.log("PASS PDF test print with simulated dispatch");
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
