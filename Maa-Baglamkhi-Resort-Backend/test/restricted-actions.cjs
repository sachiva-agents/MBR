const assert = require("node:assert/strict");
const fs = require("node:fs");
const jwt = require("jsonwebtoken");
if (process.env.NODE_ENV !== "test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) ||
    process.env.DB_NAME !== process.env.DB_NAME_TEST || process.env.DB_HOST !== "127.0.0.1")
  throw Error("Use the isolated role runner");
process.env.JWT_SECRET = require("node:crypto").randomUUID();
process.env.WHATSAPP_OUTBOUND_DISABLED = "1";
process.env.AUTO_PRINT_ENABLED = "false";
const db = require("../src/config/db");
const request = require("supertest")(require("../src/app").app);

async function main() {
  const [header,...rows] = fs.readFileSync("../reports/role-gates-isolated.csv","utf8").trim().split(/\r?\n/).map(line=>line.split(","));
  const [users] = await db.query("SELECT MIN(u.id) id,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.status='active' AND r.name NOT REGEXP '^probe_[0-9]+$' GROUP BY r.name ORDER BY r.name");
  assert.equal(users.length,header.length-3);
  let reads=0,writes=0;
  const violations=[];
  for(const [index,user] of users.entries()) {
    const label=user.role.startsWith("custom") ? "custom-"+index : user.role;
    assert.equal(header[index+3],label);
    const [[version]]=await db.query("SELECT session_version version FROM users WHERE id=?",[user.id]);
    const token=jwt.sign({...user,...version},process.env.JWT_SECRET,{expiresIn:"10m"});
    const check = async row => {
      const [method,path]=row;

      if(method!=="GET" && user.role!=="admin" && /^\/api\/(roles|employees|payroll|zk|backups|settings)(\/|$)/.test(path))
        assert.equal(row[index+3],"403",label+" "+method+" "+path);
      if(row[index+3]!=="403")return;
      const url=path.replace(":sectionKey","units").replace(/:\w+/g,"1");
      const response=await request[method.toLowerCase()](url).set("Authorization","Bearer "+token).send({});
      if(response.status!==403) violations.push([label,method,path,response.status]);
      if(method==="GET") reads++; else writes++;
    };
    for(let start=0;start<rows.length;start+=6) await Promise.all(rows.slice(start,start+6).map(check));
  }
  await require("../src/middleware/auditLogger").waitForPendingAuditLogs();
  console.log("Denied reads",reads,"denied writes",writes,"unexpected results",violations.length);
  assert.ok(reads>0 && writes>0);
  assert.equal(violations.length,0,JSON.stringify(violations.slice(0,8)));
}
main().then(()=>process.exit(0)).catch(err=>{console.error(err.stack || err);process.exit(1)});
