const mysql=require("mysql2/promise");
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const schema="qa_install_"+require("node:crypto").randomBytes(8).toString("hex");
(async()=>{
 const conn=await mysql.createConnection({host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||"",multipleStatements:true});
 try {
   await conn.query("CREATE DATABASE "+schema+" CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
   try {
     await conn.changeUser({database:schema,user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""});
     const sql=fs.readFileSync(path.join(__dirname,"../schema-v4.sql"),"utf8");
     assert.doesNotMatch(sql,/^\s*(USE\s|DROP DATABASE|CREATE DATABASE)/im);
     await conn.query(sql);
     for(const name of ["restaurant_tables","tokens","token_items","bills","payments","payment_methods","restaurant_split_bills","orders","order_items","menu_items","menu_categories"]) {
       await conn.query(require("../src/utils/tableDefinition")(name));
     }
     const dbPath=require.resolve("../src/config/db");
     require.cache[dbPath]={exports:conn,loaded:true};
     await require("../src/models/RestaurantModel").ensureSchema();
     await require("../src/models/kitchen").ensureSchema();
     await require("../src/models/AccountsModel").ensureSchema();
     console.log("PASS empty schema and canonical table bootstrap");
   } finally {await conn.query("DROP DATABASE "+schema)}
 } finally {await conn.end()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
