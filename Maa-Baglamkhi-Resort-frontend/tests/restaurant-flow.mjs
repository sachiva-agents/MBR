import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({configLoader:"native",server:{host:"127.0.0.1",port:5197}});
await server.listen();
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", e => {errors.push(e.message); console.error(e.message)});
  await page.addInitScript(() => {
    localStorage.setItem("role","admin");
    localStorage.setItem("name","Cached");
    localStorage.setItem("token","fixture");
    localStorage.setItem("restaurant-active-invoice","old draft");
  });
  let payments=0;
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
    if(url.pathname === "/api/restaurant/bill/pay"){payments++;board.activeTokens=[];board.bills=[{id:1,table_number:"T11",customer_name:"QA Guest",token_id:111,total:1050,payment_status:"Paid",paid_amount:1050,created_at:new Date().toISOString()}];return route.fulfill({json:{billId:1}})}
    const data = {
      "/api/settings/branding": {name:"Maa Baglamukhi Resort"},
      "/api/auth/me": {id:1, role:"admin"},
      "/api/users/me": {id:1, role:"admin", name:"Admin User"},
      "/api/restaurant/payment-board":board,
      "/api/restaurant/bills":board.bills,
    };
    await route.fulfill({json:data[url.pathname]??[]});
  });
  const visit={id:111,tokenCode:"WP-1792277261162",tableNumber:"T11",waiterName:"QA",items:[1,2].map(id=>({id,item_name:"Tea",qty:1,rate:500}))};
  const board={slices:Object.fromEntries(['tables','rooms','bookings','activeTokens','bills'].map(s=>[s,{ok:true}])),tables:[{id:1,number:"T11"}],rooms:[],bookings:[],activeTokens:[visit],bills:[]};
  const open=async path=>{await page.goto(server.resolvedUrls.local[0]+'restaurant'+path);await page.waitForTimeout(1200)};
  await open('');
  await page.getByText('Invoice',{exact:true}).last().click();
  await page.getByText("1 product",{exact:true}).waitFor();
  assert.equal(payments,0);
  assert.deepEqual(await page.evaluate(()=>[localStorage.getItem("restaurant-active-invoice"),localStorage.getItem("token")]),[null,"fixture"]);
  await page.getByPlaceholder('Customer name').fill('QA Guest');
  await page.getByPlaceholder('Phone number').fill('9876543210');
  await page.getByText('Pay Now & Save Bill',{exact:true}).click();
  await page.waitForTimeout(500);
  assert.equal(payments,1);
  await open('');
  assert.match(await page.locator('body').innerText(),/No items/);
  assert.equal(await page.getByText(/^Pay( Now)?$/i).count(),0);
  await open('/payment-bills');
  const history=await page.locator('body').innerText();
  assert.match(history,/Table T11/);
  assert.match(history,/QA Guest/);
  assert.deepEqual(errors,[]);
  console.log("Restaurant payment browser checks passed");
}finally{await browser?.close();await server.close()}