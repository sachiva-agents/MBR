const mysql=require('mysql2/promise'),assert=require("node:assert/strict"),fs=require('node:fs'),path=require('node:path');
(async()=>{
const schema="qa_backup_"+require("node:crypto").randomBytes(7).toString("hex");
const setup=await mysql.createConnection({host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""});
await setup.query("CREATE DATABASE "+schema);
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),"mbrdrill-"));
Object.assign(process.env,{DB_NAME:schema,DB_NAME_TEST:schema,DB_HOST:'127.0.0.1',DB_PORT:'3306',DB_USER:process.env.QA_USER||'root',DB_PASSWORD:process.env.QA_PASSWORD||'',BACKUP_DIR:dir,BACKUP_MIRROR_DIR:path.join(dir,'mirror'),BACKUP_KEEP_FILES:'2',NODE_ENV:'test'});
let db;
try {
db=require("../src/config/db");const b=require("../src/controller/backupController");
assert.equal((await db.query("SELECT DATABASE() d"))[0][0].d,schema);
await db.query("CREATE TABLE fixture (n INT)");
await db.query("INSERT INTO fixture VALUES (42)");
assert.equal((await b.readSettings()).enabled,true);
await b.runBackup();await b.runBackup();const backup=await b.runBackup();
assert.ok(backup.sizeBytes>0);
assert.equal(fs.readdirSync(dir).filter(x=>x.endsWith('.sql')).length,2);
assert.ok(fs.existsSync(path.join(dir,'mirror',backup.file)));
// Restore only from the copy retrieved from the mirror.
const local=path.join(dir,backup.file);
const remote=path.join(dir,"mirror",backup.file);
fs.unlinkSync(local);
fs.copyFileSync(remote,local);
await db.query("UPDATE fixture SET n=33");
await b.restore({body:{file:backup.file}},{json:console.log,status(n){console.log(n);return this}});
assert.equal((await db.query("SELECT n FROM fixture"))[0][0].n,42);
console.log('PASS backup, mirror, retention and restore');
}finally{await db?.end();await setup.query('DROP DATABASE '+schema);await setup.end();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})