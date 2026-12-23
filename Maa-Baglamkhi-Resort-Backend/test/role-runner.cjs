const mysql=require("mysql2/promise"),{spawnSync}=require("node:child_process");
(async()=>{
 const source=process.env.QA_SCHEMA;
 if(!/^[a-zA-Z0-9_]+$/.test(source||"")) throw Error("Set QA_SCHEMA to the local template");
 const options={host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""};
 const db=await mysql.createConnection(options);
 const schema="mbr_booking_"+Date.now();
 await db.query("CREATE DATABASE "+schema);
 try{
 await db.query("USE "+schema);
 const [tables]=await db.query("SELECT table_name n FROM information_schema.tables WHERE table_schema=? AND table_type='BASE TABLE'",[source]);
 for(const {n} of tables) if(/^[a-zA-Z0-9_]+$/.test(n))await db.query("CREATE TABLE `"+n+"` LIKE "+source+".`"+n+"`");
 const roles=require("../src/utils/systemRoles").SYSTEM_ROLES;
 for(const [name,label] of roles) {
   const [role]=await db.query("INSERT INTO roles(name,display_name,is_system) VALUES (?,?,1)",[name,label]);
   await db.query("INSERT INTO users(name,email,password_hash,role_id,status) VALUES(?,?,?,?,'active')",["QA "+name,name+"@resort.com","disabled",role.insertId]);
 }
 const env={...process.env,NODE_ENV:"test",DB_NAME:schema,DB_NAME_TEST:schema,DB_USER:options.user,DB_PASSWORD:options.password,DB_HOST:"127.0.0.1",DB_PORT:"3306",WHATSAPP_OUTBOUND_DISABLED:"1",API_RATE_LIMIT_PER_MINUTE:"50000"};
 for (const file of ["staff-access","finance-review","role-gates","restricted-actions"]){
   if (file==="role-gates") {
     const [modules]=await db.query("SELECT module,id FROM permissions WHERE action='read' AND module IN ('dashboard','restaurant','kitchen','bookings','inventory','accounts','reports','housekeeping') ORDER BY module LIMIT 7");
     for(const grant of modules){
       const name="custom_"+grant.module;
       const [role]=await db.query("INSERT INTO roles(name,display_name,permissions_configured) VALUES(?,?,1)",[name,name]);
       await db.query("INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)",[role.insertId,grant.id]);
       await db.query("INSERT INTO users(name,email,password_hash,role_id,status) VALUES(?,?,?,?,'active')",[name,name+"@example.invalid","disabled",role.insertId]);
     }
   }
   const child=spawnSync(process.execPath,["test/"+file+".cjs"],{env,encoding:"utf8",timeout:300000});
   console.log(child.stdout?.slice(-1100));
   if(child.status!==0)throw child.error||Error(child.stderr.slice(-850));
 }
 }finally{await db.query("DROP DATABASE "+schema);await db.end()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
