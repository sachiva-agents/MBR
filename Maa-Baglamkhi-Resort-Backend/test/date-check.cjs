const mysql=require("mysql2/promise");
const crypto=require("node:crypto");
const {spawnSync}=require("node:child_process");
const schema="qa_dates_"+crypto.randomBytes(8).toString("hex");
const template=process.env.QA_SCHEMA;
if(!/^[a-zA-Z0-9_]+$/.test(template||"")) throw Error("Set QA_SCHEMA to a local template");
(async()=>{
  const config={host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""};
  const conn=await mysql.createConnection(config);
  try {
    await conn.query("CREATE DATABASE "+schema);
    try {
      await conn.query("USE "+schema);
      const [tables]=await conn.query("SELECT TABLE_NAME n FROM information_schema.tables WHERE table_schema=? AND table_type='BASE TABLE'",[template]);
      for(const {n} of tables) if(/^[a-z0-9_]+$/i.test(n)) await conn.query("CREATE TABLE ?? LIKE ??.??",[n,template,n]);
      await conn.query("INSERT INTO roles(id,name,display_name) VALUES(1,'admin','Admin')");
      await conn.query("INSERT INTO users(id,name,email,password_hash,role_id,status) VALUES(1,'QA','qa@example.invalid','disabled',1,'active')");
      const run=spawnSync(process.execPath,[require.resolve("jest/bin/jest"),"--runInBand","--watchman=false","--testMatch=**/{bill-date-filter,month-boundary}.test.js"],{stdio:"inherit",env:{...process.env,
        NODE_ENV:"test",DB_HOST:config.host,DB_PORT:"3306",DB_USER:config.user,DB_PASSWORD:config.password,
        DB_NAME_TEST:schema,DB_NAME:schema,JWT_SECRET:crypto.randomBytes(40).toString("hex")},timeout:90000});
      if(run.status!==0) throw run.error||Error("Date tests failed");
    } finally {await conn.query("DROP DATABASE "+schema)}
  } finally {await conn.end()}
})().catch(err=>{console.error(err.message);process.exitCode=1});
