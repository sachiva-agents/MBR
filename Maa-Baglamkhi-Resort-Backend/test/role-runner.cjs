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
 await db.query(require("node:fs").readFileSync(require.resolve("../migrations/20261223_payroll_details.sql"),"utf8"));
 await db.query(require("node:fs").readFileSync(require.resolve("../migrations/20261223_assignment_task.sql"),"utf8"));
 const roles=require("../src/utils/systemRoles").SYSTEM_ROLES;
 for(const [name,label] of roles) {
   const [role]=await db.query("INSERT INTO roles(name,display_name,is_system) VALUES (?,?,1)",[name,label]);
   await db.query("INSERT INTO users(name,email,password_hash,role_id,status) VALUES(?,?,?,?,'active')",["QA "+name,name+"@resort.com","disabled",role.insertId]);
 }
 const env={...process.env,NODE_ENV:"test",QA_GRANT_MATRIX:process.argv.includes("--permissions")?"1":"0",DB_NAME:schema,DB_NAME_TEST:schema,DB_USER:options.user,DB_PASSWORD:options.password,DB_HOST:"127.0.0.1",DB_PORT:"3306",AUTO_PRINT_ENABLED:"false",WHATSAPP_OUTBOUND_DISABLED:"1",API_RATE_LIMIT_PER_MINUTE:"50000"};
 const suites=process.argv.includes("--reports") ? ["staff-access","finance-review"]
   : (process.argv.includes("--stay-browser") || process.argv.includes("--edits")) ? ["browser"]
   : process.argv.includes("--permissions") ? ["staff-access","role-gates","restricted-actions"]
   : process.argv.includes("--load") ? ["staff-access","concurrent"]
   : process.argv.includes("--browser") ? ["staff-access","browser"]
   : process.argv.includes("--workflows") ? ["staff-access","finance-review","role-gates","concurrent"]
   : ["staff-access","finance-review","role-gates","restricted-actions","concurrent"];
 for(const file of suites){
   if ((file==="concurrent" && process.argv.includes("--load")) || file==="role-gates" || file==="browser") {
     const [modules]=await db.query("SELECT module,id FROM permissions WHERE action='read' AND module IN ('dashboard','restaurant','kitchen','bookings','inventory','accounts','reports','housekeeping') ORDER BY module LIMIT 7");
     for(const grant of modules){
       const name="custom_"+grant.module;
       const [role]=await db.query("INSERT INTO roles(name,display_name,permissions_configured) VALUES(?,?,1)",[name,name]);
       await db.query("INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)",[role.insertId,grant.id]);
       await db.query("INSERT INTO users(name,email,password_hash,role_id,status) VALUES(?,?,?,?,'active')",[name,name+"@example.invalid","disabled",role.insertId]);
     }
   }
   if(file==="browser") await db.query("INSERT IGNORE INTO payment_methods(name,code) VALUES ('Cash','cash')");
   const child=file==="browser" ? spawnSync(process.execPath,[(process.argv.includes("--stay-browser") || process.argv.includes("--edits"))?"tests/stay-browser.mjs":"tests/dashboard-roles.mjs"],{cwd:"../Maa-Baglamkhi-Resort-frontend",env:{...env,QA_REVIEW_EDITS:process.argv.includes("--edits")?"1":"0",QA_WORKSPACES:"1",QA_CUSTOM_ONLY:process.argv.includes("--custom-only")?"1":"",QA_ROUTE_REVIEW:""},stdio:["ignore","inherit","pipe"],encoding:"utf8",timeout:process.argv.includes("--edits")?600000:300000}) : spawnSync(process.execPath,["test/"+file+".cjs"],{env,encoding:"utf8",timeout:300000});
   if(child.stdout)console.log(child.stdout.slice(file==="concurrent"?-3500:-1100));
   if(child.status!==0)throw child.error||Error(file+" exited "+(child.signal || child.status)+" "+child.stderr.slice(-1450));
 }
 }finally{await db.query("DROP DATABASE "+schema);await db.end()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
