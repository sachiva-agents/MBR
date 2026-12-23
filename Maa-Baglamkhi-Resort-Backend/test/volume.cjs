const mysql=require("mysql2/promise");
const assert=require("node:assert/strict");
const schema="qa_volume_"+require("node:crypto").randomBytes(8).toString("hex");
const template=process.env.QA_SCHEMA;
assert.match(template||"",/^[a-z0-9_]+$/i);
const options={host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""};
Object.assign(process.env,{NODE_ENV:"test",DB_HOST:options.host,DB_PORT:"3306",DB_USER:options.user,DB_PASSWORD:options.password,DB_NAME:schema,DB_NAME_TEST:schema});
const db=require("../src/config/db");
const income=require("../src/utils/income");
const date=i=>new Date(Date.UTC(2031,0,1+i)).toISOString().slice(0,10);
async function simulate(){
  const admin=await mysql.createConnection(options);
  try{
    await admin.query("CREATE DATABASE "+schema);
    try {
      const [[identity]]=await db.query("SELECT DATABASE() db");
      assert.equal(identity.db,schema);
      for(const t of ["payments","bookings","payment_methods","transactions","transaction_entries","chart_of_accounts","bills","banquet_bookings"])
        await db.query("CREATE TABLE ?? LIKE ??.??",[t,template,t]);
      await db.query("INSERT INTO payment_methods(id,name,code) VALUES (1,'Cash','cash'),(2,'UPI','upi')");
      const daily=Array(90).fill(0);
      let bookings=0,receipts=0,cancelled=0;
      for(let day=0;day<90;day++){
        const stays=[],payments=[],sales=[];
        for(let j=0;j<40;j++){
          const id=++bookings,fee=1050+105*(j%12),food=105+21*(j%8);
          const cancel=id%10===0;
          const pay=(type,amount,when,bill=null,retry=false)=>{
            const row=[bill?null:id,bill,amount,id%2+1,type,"idem:qa:"+id+":"+type,"completed",date(when)+" 13:10:00"];
            payments.push(row);
            if(retry) payments.push(row);
            daily[when]+=type==="refund"?-amount:amount;
          };
          const end=Math.min(89,day+1);
          stays.push([id,"LOAD-"+id,cancel?"cancelled":"checked_out",date(day),date(day+1),fee,400]);
          pay("advance",400,day,null,id%9===0);
          if(cancel){cancelled++;pay("refund",400,end);continue}
          pay("balance",fee-400,end);
          sales.push([id,"T"+j,food,food,"paid",date(day)+" 19:00:00"]);
          pay("payment",food,day,id);
        }
        await db.query("INSERT INTO bookings(id,booking_code,status,check_in,check_out,total_amount,advance_amount) VALUES ?",[stays]);
        await db.query("INSERT INTO bills(id,table_number,total,paid_amount,payment_status,created_at) VALUES ?",[sales]);
        await db.query("INSERT INTO payments(booking_id,bill_id,amount,payment_method_id,payment_type,reference_no,status,created_at) VALUES ?",[payments]);
        receipts+=payments.length;
      }
      const sum=xs=>xs.reduce((a,b)=>a+b,0);
      const expected=sum(daily);
      console.log({bookings,cancelled,restaurant:bookings-cancelled,receipts,expected});
      for(const [name,fn] of Object.entries({
        summary:async()=>assert.equal((await income.summary(date(0),date(89))).net,expected),
        dashboard:async()=>assert.equal((await income.dashboard()).lifetime,expected),
        dates:async()=>{for(const day of [0,1,30,31,58,59,89])assert.equal((await income.summary(date(day),date(day))).net,daily[day])}
      })){
        const start=performance.now();
        await fn();
        console.log("PASS",name,Math.round(performance.now()-start),"ms");
      }
    } finally {await db.end();await admin.query("DROP DATABASE "+schema)}
  } finally {await admin.end()}
}
simulate().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1});
