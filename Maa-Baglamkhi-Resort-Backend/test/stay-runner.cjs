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
 await db.query("INSERT INTO roles(id,name,display_name) values(1,'admin','Admin')");
 await db.query("INSERT INTO users(name,password_hash,role_id,status) VALUES('QA','-',1,'active')");
 await db.query("INSERT INTO room_categories(name,slug) VALUES ('Standard','standard')");
 await db.query("INSERT INTO payment_methods(name,code) VALUES ('Cash','cash')");
 await db.query("INSERT INTO roles(id,name,display_name) values(2,'cleaner','Cleaner')");
 await db.query("INSERT INTO users(name,password_hash,role_id,status) VALUES('QA Cleaner','-',2,'active')");
 const env={...process.env,NODE_ENV:"test",DB_NAME:schema,DB_NAME_TEST:schema,DB_USER:options.user,DB_PASSWORD:options.password,DB_HOST:"127.0.0.1",DB_PORT:"3306",WHATSAPP_OUTBOUND_DISABLED:"1",AUTO_PRINT_ENABLED:"false"};
 const cmd="const path=require.resolve('./src/utils/atomicWrite');const write=require(path);require.cache[path].exports=(fn,opts)=>write((req,res,tx)=>fn(req,res,{...tx,afterCommit:()=>{}}),opts);require('./test/stay-check.cjs')";
 const child=spawnSync(process.execPath,["-e",cmd],{env,encoding:'utf8',timeout:55000});
 if (child.status!==0) throw child.error || Error(child.stderr.slice(-1500));
 console.log("PASS paid and unpaid stay, room transfer, duplicate protection and checkout");
 const workflow=spawnSync(process.execPath,["test/workflow-checks.cjs"],{env,encoding:"utf8",timeout:90000});
 console.log(workflow.stdout);
 if(workflow.status!==0)throw workflow.error||Error(workflow.stderr.slice(-750));
 }finally{await db.query("DROP DATABASE "+schema);await db.end()}
})().catch(e=>{console.error(e.message);process.exitCode=1})