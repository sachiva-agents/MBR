if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();
const db=require("../src/config/db");
require("../src/services/PrintUtils").checkPrinterStatus=async()=>({online:false,simulated:true});
const app=require("../src/app").app;
const request=require("supertest")(app);
const fs=require("fs");
async function main(){
  const [[admin]]=await db.query("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token=require("jsonwebtoken").sign(admin,process.env.JWT_SECRET);
  const ready=await request.get("/api/health?ready=1");
  if(ready.status!==200 || ready.body.status!=="ready") throw Error("DB readiness failed");
  const results=[];
  const count = async status => (await db.query("SELECT COUNT(*) AS n FROM print_queue WHERE status=?",[status]))[0][0].n;

  const tag = "QA"+Date.now();
  const fixtures = {};
  async function fixture(path,sql,args=[tag]){
    const [result]=await db.query(sql,args);
    fixtures[path]=result.insertId;
  }
  await fixture("/api/inventory/:id","INSERT INTO inventory(name) VALUES (?)");
  await fixture("/api/inventory-masters/:sectionKey/:id","INSERT INTO inventory_units(name,abbreviation) VALUES (?,?)",[tag,tag.slice(-8)]);
  await fixture("/api/housekeeping/inspections/:id","INSERT INTO hk_inspections(inspector_name) VALUES (?)");
  await fixture("/api/accounts/transactions/:id","INSERT INTO transactions(transaction_no,transaction_date,description) VALUES (?,CURDATE(),'Read fixture')");
  await fixture("/api/zk/machines/:id/pulls","INSERT INTO zk_attendance_machines(name,ip,machine_ip,status) VALUES (?,'192.0.2.1','192.0.2.1','inactive')");
  await db.query("INSERT INTO room_orders(roomNumber,status) VALUES (?,'pending')",[tag]);

  for(const line of fs.readFileSync("../reports/frontend-contract.md","utf8").split("\n")){
    if(!line.startsWith("GET | ")) continue;
    const path=line.split(" | ")[1];
    const url=path.replace(":roomNumber",tag).replace(":sectionKey","units").replace(":id",fixtures[path]||1).replace(/:\w+/g,"1");
    const params = path.endsWith("/guest-profile") ? {bookingId:1} :
      path.endsWith("/waiter-queue") ? {waiterName:"QA"} :
      path.endsWith("/reports/data") ? {type:"room"} : {};
    const r=await request.get(url).query(params).set("Authorization","Bearer "+token).timeout(6000);
    if(r.status!==200) console.log("FAILED",path,r.body.message,r.body.error);
    if (path==="/api/print/queue") {
      for (const status of ["queued","processing","completed","failed"]) {
        if (Number(r.body.counts[status])!==Number(await count(status))) throw Error("Incorrect print queue count");
      }
    }
    results.push([path,r.status]);
  }
  console.log(results.reduce((a,[,s])=>({...a,[s]:(a[s]||0)+1}),{}));
  fs.writeFileSync("../reports/api-reads.json",JSON.stringify(Object.fromEntries(results),null,2)+"\n");
  process.exit(results.some(([,s])=>s!==200)?1:0);
}
main().catch(e=>{console.error(e.message);process.exit(1)});
