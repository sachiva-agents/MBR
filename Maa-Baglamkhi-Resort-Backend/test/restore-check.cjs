// Local scratch schemas only. Stream a single-schema dump, never a user-supplied SQL file.
const {getDbBaseConfig,getDatabaseName}=require("../src/config/databaseConfig");
const mysql=require("mysql2/promise");
const {spawn}=require("node:child_process");
const {pipeline}=require("node:stream/promises");
const assert=require("node:assert/strict");
async function main(){
  const cfg=getDbBaseConfig(),source=getDatabaseName(),target="mbr_restore_"+Date.now();
  assert.equal(process.env.NODE_ENV,"test");
  assert.match(source,/^mbr_booking_\d+$/);
  assert.equal(process.env.DB_NAME,source);
  assert.ok(["localhost","127.0.0.1"].includes(cfg.host));
  const db=await mysql.createConnection({...cfg,database:source});
  try {
    await db.query("CREATE DATABASE ?? CHARACTER SET utf8mb4",[target]);
    const client=(bin,args)=>spawn(bin,["--no-defaults","--host="+cfg.host,"--port="+cfg.port,"--user="+cfg.user,...args],
      {windowsHide:true,env:{...process.env,MYSQL_PWD:cfg.password},stdio:["pipe","pipe","inherit"]});
    const dump=client(process.env.MYSQLDUMP_BIN||"mysqldump",["--single-transaction","--hex-blob","--skip-triggers","--skip-add-drop-table",source]);
    const restore=client(process.env.MYSQL_BIN||"mysql",["--binary-mode",target]);
    const exited=child=>new Promise((ok,fail)=>{
      child.once("error",fail);
      child.once("close",code=>code===0?ok():fail(Error("Client exited "+code)));
    });
    restore.stdout.resume();
    await Promise.all([exited(dump),exited(restore),pipeline(dump.stdout,restore.stdin)]);
    const [tables]=await db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema=? AND table_type='BASE TABLE'",[source]);
    assert.ok(tables.length);
    const mismatch=[];
    for(const {name} of tables){
      const [checks]=await db.query("CHECKSUM TABLE ??.??, ??.?? EXTENDED",[source,name,target,name]);
      if(checks.length!==2||checks[0].Checksum==null||checks[0].Checksum!==checks[1].Checksum)mismatch.push(name);
    }
    console.log({target,tables:tables.length,mismatch});
    assert.deepEqual(mismatch,[]);
  } finally {await db.end()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
