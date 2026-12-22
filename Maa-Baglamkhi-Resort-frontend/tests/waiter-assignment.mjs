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
  const visit={id:111,tokenCode:"QA-111",tableNumber:"11",waiterName:"Unassigned",items:[{id:1,item_name:"Tea",qty:1,rate:50}]};
  const board={slices:Object.fromEntries(["tables","activeTokens","rooms","bookings","bills"].map(k=>[k,{ok:true}])),tables:[{id:1,number:"11"}],activeTokens:[],rooms:[],bookings:[],bills:[]};
  let role="admin",payload;
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(!url.pathname.startsWith("/api/")) return url.hostname==="127.0.0.1"?route.continue():route.abort();
    const user={id:2,name:"Bob",role};
    if(url.pathname==="/api/token/table-order") payload=route.request().postDataJSON();
    if(url.pathname==="/api/token/111/assign"){
      const id=route.request().postDataJSON().waiterId;
      visit.waiterId=Number(id||2);
      visit.waiterName=id?"Alice":"Bob";
    }
    const data={
      "/api/auth/me":user,"/api/users/me":user,
      "/api/restaurant/payment-board":board,
      "/api/token/waiters":[{id:1,name:"Alice"},{id:2,name:"Bob"}],
      "/api/restaurant/menu":[{id:1,name:"Tea",price:50,rate:50,category:"Drinks",is_available:1}],
    };
    return route.fulfill({json:data[url.pathname]??[]});
  });
  const open=async()=>page.goto(server.resolvedUrls.local[0]+"restaurant");
  await open();
  await page.getByText("+ Booking",{exact:true}).click();
  await page.getByText("Menu Card",{exact:true}).click();
  await page.getByLabel("Assign waiter").selectOption("1");
  await page.getByLabel("Increase quantity").first().click();
  await page.getByText("Add",{exact:true}).last().click();
  await page.getByText("Submit",{exact:true}).click();
  await page.waitForTimeout(400);
  assert.equal(payload.waiterId,"1");
  board.activeTokens=[visit];
  role="waiter";
  await page.addInitScript(()=>localStorage.setItem("role","waiter"));
  await open();
  await page.getByText("Accept table").click();
  await page.getByText(/items .* Bob/).waitFor();
  role="manager";
  await page.addInitScript(()=>localStorage.setItem("role","manager"));
  await open();
  await page.getByLabel("Reassign waiter").selectOption("1");
  await page.getByText(/items .* Alice/).waitFor();
  assert.deepEqual(errors,[]);
  console.log("Waiter assignment browser checks passed");
}finally{await browser?.close();await server.close()}