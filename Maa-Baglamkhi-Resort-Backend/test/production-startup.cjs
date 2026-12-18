const assert=require("node:assert/strict");
const mysql=require("mysql2/promise");
const {getDbBaseConfig}=require("../src/config/databaseConfig");
async function main(){
 assert.equal(process.env.NODE_ENV,"test");
 const cfg=getDbBaseConfig();
 assert(["localhost","127.0.0.1"].includes(cfg.host));
 const target="mbr_startup_"+Date.now();
 const conn=await mysql.createConnection(cfg);
 await conn.query("CREATE DATABASE ?? CHARACTER SET utf8mb4",[target]);
 try{
 Object.assign(process.env,{DB_NAME:target,DB_NAME_TEST:target,NODE_ENV:"production",JWT_SECRET:require("crypto").randomBytes(48).toString("hex"),WHATSAPP_OUTBOUND_DISABLED:"1",BOOTSTRAP_ADMIN_EMAIL:"",BOOTSTRAP_ADMIN_PASSWORD:"",TRUST_LOCAL_PROXY:"1"});
 const {initializeDatabase,app}=require("../src/app");
 assert.equal(app.get("trust proxy"),"loopback");
 await assert.rejects(initializeDatabase(),/BOOTSTRAP_ADMIN_EMAIL/);
 console.log("PASS missing first admin refused");
 process.env.BOOTSTRAP_ADMIN_EMAIL="qa@example.invalid";
 process.env.BOOTSTRAP_ADMIN_PASSWORD=require("crypto").randomUUID();
 await initializeDatabase();
 delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
 await initializeDatabase();
 const [rows]=await conn.query("SELECT r.name FROM ??.users u JOIN ??.roles r ON u.role_id=r.id",[target,target]);
 assert.deepEqual(rows.map(x=>x.name),["admin"]);
 console.log("PASS one administrator after restart");
 }finally{
 if(/^mbr_startup_\d+$/.test(target))await conn.query("DROP DATABASE ??",[target]);
 await conn.end();
 }
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.code||e.message);process.exit(1)});