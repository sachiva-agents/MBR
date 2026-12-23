import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { ROLE_HOME } from "../src/utils/roleHome.js";

const server = await createServer({configLoader:"native",server:{host:"127.0.0.1",port:5198}});
await server.listen();
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
  const errors = [];
  for (const [role,path] of Object.entries(ROLE_HOME)) {
    if(role==="admin") continue;
    const page=await browser.newPage();
    page.setDefaultTimeout(4500);
    page.on("pageerror",e=>errors.push([role,e.message]));
    await page.addInitScript(role=>{
      localStorage.setItem("role",role);
      localStorage.setItem("name","QA");
      localStorage.setItem("token","fixture");
    },role);
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if (!url.pathname.startsWith("/api/")) return url.hostname==="127.0.0.1"?route.continue():route.abort();
      const user={id:1,role,name:"QA"};
      const data={
        "/api/settings/branding":{name:"Maa Baglamukhi Resort"},
        "/api/auth/me":user,"/api/users/me":user,
        "/api/chef/orders":[{id:101,status:"pending",table_number:"A1",items:[{name:"Masala dosa",quantity:2}]}],
        "/api/dashboard/metrics":{totalRooms:25,occupiedRooms:14,totalRevenueGenerated:2124567},
        "/api/hotel/all-bookings":[{bookingId:1,guestName:"Test Guest",rooms:"101",checkIn:"2026-12-21",checkOut:"2026-12-23",status:"confirmed"}],
        "/api/housekeeping":[{id:1,roomNo:"101",roomNumber:"101",status:"Clean",assignee:"QA"}]
      };
      return route.fulfill({json:data[url.pathname]||[]});
    });
    try {
      await page.goto(server.resolvedUrls.local[0]+path.slice(1),{waitUntil:"domcontentloaded"});
      await page.locator(".role-hero h1").waitFor();
      if(role==="chef") await page.getByText("Start Preparing",{exact:true}).waitFor();
      if(role==="manager") await page.getByText("21 Dec 2026",{exact:true}).first().waitFor();
      for(const width of [1440,1024,768,390,320]){
        if(width===1024) await page.locator('.desktop-scale-sidebar [aria-label="Open sidebar"]').click();
        await page.setViewportSize({width,height:850});
        await page.waitForTimeout(340);
        await page.locator("#dashboard-footer").scrollIntoViewIfNeeded();
        const overflow=await page.evaluate(()=>Array.from(document.querySelectorAll(".resort-content,.role-dashboard,.role-dashboard > *,.role-stat,.role-actions a,.role-insight")).filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className.slice(0,35)));
        if(overflow.length)errors.push([role,width,overflow]);
        if(process.env.DASHBOARD_PREVIEW_DIR && [1440,320].includes(width)) await page.screenshot({path:process.env.DASHBOARD_PREVIEW_DIR+"/"+role+width+".jpg"});
      }
      await page.locator(".role-hero").getByRole("button",{name:"Refresh",exact:true}).click();
      console.log(role,await page.locator(".role-stat").count());
    } catch(e){errors.push([role,page.url(),e.message.slice(0,140)]);}
    finally {await page.close();}
  }
  assert.deepEqual(errors,[]);
} finally {await browser?.close();await server.close();}
