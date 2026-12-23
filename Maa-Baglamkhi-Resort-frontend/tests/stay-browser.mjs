// Run from the frontend root with NODE_ENV=test and DB_NAME_TEST=mbr_booking_<digits>.
// Use a disposable MySQL fixture with one active user per role. Requires Playwright Chromium.
import assert from 'node:assert/strict';

import { build } from 'vite';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/../Maa-Baglamkhi-Resort-Backend/package.json');
if (process.env.DB_NAME!==process.env.DB_NAME_TEST || process.env.NODE_ENV !== 'test' || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST)) throw Error('scratch only');
process.env.JWT_SECRET = crypto.randomUUID();
process.env.WHATSAPP_OUTBOUND_DISABLED = '1';
const db = require('./src/config/db'),
  {
    server
  } = require('./src/app'),
  jwt = require('jsonwebtoken');
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
process.env.VITE_API_BASE_URL = '/api';
process.env.VITE_BACKEND_ORIGIN = base;
const bundle = await build({
  configLoader: 'native',
  logLevel: 'error',
  build: {
    write: false
  }
});
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
try {
  const role='admin';
    let [rows] = await db.query('select u.id,u.session_version version,r.name role from users u join roles r on r.id=u.role_id where u.status=\'active\' and r.name=? order by u.id desc', [role]);
    const user = rows.find(x => x.version === 0) || rows[0];
    assert(user, 'Missing test user for ' + role);
    const token = jwt.sign(user, process.env.JWT_SECRET, {
      expiresIn: process.env.QA_REVIEW_EDITS==='1' ? '10m' : '5m'
    });
    const p = await browser.newPage({
      viewport: {
        width: 1440,
        height: 960
      }
    });
    const problems = [];
    await p.addInitScript(({
      token,
      role
    }) => {
      localStorage.setItem('token', token);
      localStorage.setItem('role', role);
      localStorage.setItem('name', 'QA');
    }, {
      token,
      role
    });
    await p.route('**/*', async r => {
      const u = new URL(r.request().url()),
        path = u.pathname;
      if (u.origin !== base) {
        if (path.includes('/api/')) problems.push('external ' + path);
        return r.abort();
      }
      if (path.startsWith('/api/') || path.startsWith('/socket.io')) return r.continue();
      const file = bundle.output.find(x => x.fileName === (path.startsWith('/assets/') ? path.slice(1) : 'index.html'));
      if (!file) return r.abort();
      await r.fulfill({
        body: file.code || file.source,
        contentType: path.endsWith('.js') ? 'application/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html'
      });
    });
    p.setDefaultTimeout(6000);
    p.on("dialog",d=>d.accept(d.message()==="Enter new room number" ? "889" : undefined));
    p.on("pageerror",e=>problems.push(e.message));
    const submit = async (click, suffix) => {
      const [response] = await Promise.all([
        p.waitForResponse(r=>r.url().endsWith(suffix) && ["POST","PUT"].includes(r.request().method())),
        click()
      ]);
      assert.ok(response.ok(),suffix+" "+response.status());
    };
    if(process.env.QA_REVIEW_EDITS==="1"){
      await db.query("INSERT IGNORE INTO payment_methods(name,code) VALUES (?,?)",["Cash","cash"]);
      const bcrypt=require("bcryptjs");
      const current=crypto.randomUUID()+"Aa1!", next=crypto.randomUUID()+"Aa1!";
      await db.query("UPDATE users SET password_hash=? WHERE id=?",[await bcrypt.hash(current,10),user.id]);
      await (await import("./review-edits.mjs")).reviewEdits(p,base,{current,next,async verify(){
        const [[row]]=await db.query("SELECT password_hash FROM users WHERE id=?",[user.id]);
        assert.ok(await bcrypt.compare(next,row.password_hash));
      }});
      assert.deepEqual(problems,[]);
    } else {
    await p.goto(base+'/hotel/all-bookings',{waitUntil:'networkidle'});
    const api=async(method,url,data)=>{
      const r=await p.evaluate(async({method,url,data,token})=>{
        const response=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:method==="GET"?undefined:JSON.stringify(data||{})});
        return {status:response.status,body:await response.json()};
      },{method,url,data,token});
      assert.ok(r.status<300,url+' '+r.status+' '+(r.body?.message||''));
      return r.body;
    };
    const stamp=Date.now().toString().slice(-9),roomNumber='Q'+stamp, guestName='StayQA'+stamp;
    const setup=await api('GET','/api/hotel/rooms/setup');
    await api('POST','/api/hotel/rooms',{roomNumber,categoryId:setup[0].id});
    const day=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10);
    await p.reload({waitUntil:"networkidle"});
    await p.getByRole("button",{name:"New Booking",exact:true}).click();
    const field=name=>p.locator('[name="'+name+'"]').first();
    for(const [key,value] of Object.entries({firstName:guestName,lastName:"Test",guestEmail:stamp+"@example.invalid",mobile:"9"+stamp,idNumber:"QA"+stamp,checkIn:day(0),checkOut:day(1),guestCapacity:"1",address:"QA Residence"})){
      await field(key).fill(value);
    }
    await field("idProofType").selectOption({index:1});
    await field("roomCategory").selectOption(String(setup[0].id));
    await p.getByRole("button",{name:"+ Add",exact:true}).first().click();
    const tariff=p.locator('tr').filter({has:p.locator("select option",{hasText:"Select category"})}).first();
    await tariff.locator("select").first().selectOption(String(setup[0].id));
    await tariff.locator("select").nth(1).selectOption(roomNumber);
    await tariff.locator("input").first().fill("1000");
    await tariff.locator("input").nth(1).fill("5");
    await field("amount").fill("400");
    await field("paymentMode").selectOption("Cash");
    await field("paymentStatus").selectOption("Partial");
    const initialPayment=p.waitForResponse(r=>r.url().includes('/hotel/advance/') && r.request().method()==='POST');
    const created=p.waitForResponse(r=>r.url().endsWith("/hotel/guest")&&r.request().method()==="POST");
    await p.getByRole("button",{name:"Save Booking",exact:true}).first().click();
    const {bookingId:id}=await (await created).json();
    assert(id);
    await p.waitForLoadState("networkidle");
    assert((await initialPayment).ok());
    const button=(name,root=p)=>root.getByRole('button',{name,exact:true}).first();
    const row=p.locator('tr').filter({hasText:guestName}).first();
    async function open(){
      await p.goto(base+'/hotel/all-bookings',{waitUntil:'networkidle'});
      await p.getByPlaceholder(/Search by booking no/).fill(guestName);
      await row.waitFor();
      console.log('Booking',id,await row.locator('button').allTextContents());
    }
    const details=()=>api('GET','/api/hotel/booking/'+id);
    await open();
    await button('Edit',row).click();
    await field("address").fill("QA Revised Residence");
    await field("guestEmail").fill("revised@example.invalid");
    await submit(()=>button("Save Booking").click(),"/full-booking/"+id);
    await open();
    await button('Edit',row).click();
    await field("address").waitFor();
    assert.equal(await field("address").inputValue(),"QA Revised Residence");
    assert.equal(await field("guestEmail").inputValue(),"revised@example.invalid");
    console.log("PASS guest changes persisted");
    await open();
    await submit(()=>button('Check-In',row).click(),'/check-in/'+id);
    assert.equal((await details()).booking_status,'checked_in');
    require('./src/services/KitchenPrintService').KitchenPrintService.autoPrintKOT=async()=>({skipped:true,error:'Browser QA printer stub'});
    const name='MealQA'+stamp;
    await api('POST','/api/restaurant/menu',{name,qty:1,rate:1000,price:1000,quantity:1});
    await p.goto(base+'/restaurant/room-items',{waitUntil:'networkidle'});
    await p.getByPlaceholder("Search room no. or guest name").fill(roomNumber);
    await button("Open Menu").click();
    await p.getByPlaceholder("Search item or category").fill(name);
    await button("Add Item").click();
    await button("Submit").click();
    await p.waitForURL('**/restaurant/edit-token/'+roomNumber);
    await p.goto(base+'/restaurant/payment',{waitUntil:'networkidle'});
    const invoice=p.locator('tr:visible').filter({hasText:roomNumber});
    console.log('POS',await invoice.count(),(await p.locator('tr:visible').count()));
    await invoice.getByRole('button').first().click();
    await p.getByPlaceholder("Enter discount amount").fill("5");
    await p.locator('select').filter({hasText:'Charge To Room'}).first().selectOption('Charge To Room');
    await p.locator('select').filter({hasText:'Select occupied room'}).first().selectOption(roomNumber);
    const posted=p.waitForResponse(r=>r.url().endsWith('/charge-to-room'));
    await button("Post To Room Folio").click();
    const response=await posted;
    if(!response.ok())throw Error((await response.json()).message);
    assert.equal(Number((await details()).balance_amount),1695);
    const folio=await api('GET','/api/hotel/folio/'+id);
    assert.deepEqual(folio.filter(line=>line.category==='Restaurant').map(line=>Number(line.amount)),[1045]);
    await open();
    await button('Folio',row).click();
    await p.getByText(/Restaurant/).last().waitFor();
    assert.match(await p.locator('body').innerText(), /1,?045/);
    await p.getByText(/1,?695/).first().waitFor();
    assert.match(await p.locator('body').innerText(),/1,?695/);
    await open();
    await button('Check-Out',row).click();
    await button('Collect Payment Now').click();
    await button('Collect').waitFor();
    assert.equal(Number(await p.locator('input[type="number"]:visible').first().inputValue()),1695);
    await submit(()=>button('Collect').click(),'/advance/'+id);
    assert.equal(Number((await details()).balance_amount),0);
    await open();
    await submit(()=>button('Check-Out',row).click(),'/check-out/'+id);
    assert.equal((await details()).booking_status,'checked_out');
    assert.deepEqual(problems,[]);
    console.log('PASS paid checkout',id);
    }
} finally {
 await browser.close(); server.close(); await db.end();
}
process.exit(0);
