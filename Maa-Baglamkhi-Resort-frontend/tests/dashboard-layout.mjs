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
  });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
    const data = {
      "/api/settings/branding": {name:"Maa Baglamukhi Resort"},
      "/api/auth/me": {id:1, role:"admin"},
      "/api/users/me": {id:1, role:"admin", name:"Admin User"},
      "/api/dashboard/charts": {
        monthlyRevenue: ["Jul","Aug","Sep","Oct","Nov","Dec"].map((name,i)=>({name,Online:String(1000+i*300),Offline:2000})),
        foodSales: ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((name,i)=>({name,value:1000+i*50})),
        roomOccupancy: [{name:"Occupied",value:0},{name:"Available",value:5},{name:"Cleaning",value:0},{name:"Maintenance",value:0}],
      },
      "/api/housekeeping": Array.from({length:5},(_,i)=>({id:i+1,roomNumber:String(101+i),categoryName:"AC Room",status:"Available"})),
    };
    await route.fulfill({json:data[url.pathname] || []});
  });

  await page.goto(server.resolvedUrls.local[0]+"dashboard");
  await page.locator(".desk-metrics").waitFor();
  for (const width of [1600,1366,1536,1280,1024,768,390,320]) {
    await page.setViewportSize({width,height:840});
    if (width === 1536) await page.locator('.desktop-scale-sidebar [aria-label="Open sidebar"]').evaluate(el=>el.click());
    await page.waitForTimeout(480);
    const sizes = await page.evaluate(()=>{
      const grid=document.querySelector(".desk-metrics");
      return [grid.clientWidth,Array.from(grid.children).filter(el=>el.offsetTop===grid.firstElementChild.offsetTop).length,
        ...[".resort-content",".desk-layout",".desk-metrics", ".desk-day",".desk-panels",".desk-charts","#dashboard-footer"].map(selector=>{
          const el=document.querySelector(selector);
          return el.scrollWidth-el.clientWidth;
        })];
    });
    if (width >= 768) {
      const sidebar = await page.locator(".desktop-scale-sidebar").evaluate(el => {
        const list = el.querySelector(".sidebar-scroll");
        const bounds = list.getBoundingClientRect();
        const visible = Array.from(list.querySelectorAll(".sidebar-nav-button")).filter(button => {
          const rect = button.getBoundingClientRect();
          return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
        });
        return {width:el.offsetWidth, count:visible.length, overflow:list.scrollWidth-list.clientWidth};
      });
      assert.equal(sidebar.width, [1600,1366].includes(width) ? 68 : 224);
      assert.equal(sidebar.overflow,0);
      assert(sidebar.count >= 13);
    }
    console.log(width,sizes);
    assert.equal(await page.locator(".desk-metrics button").count(),7);
    assert.equal(await page.locator("header").getByRole("button",{name:/notifications/i}).count(),1);
    if(sizes.slice(2).some(n=>n>1)) errors.push({width,sizes});
    if (width === 390 || width === 1536) {
      const day = page.locator(".desk-day").nth(1);
      await day.click();
      assert.equal(await day.getAttribute("aria-expanded"), "true");
      const category = page.locator(".desk-expanded button").filter({hasText:/AC ROOM/i}).first();
      await category.click();
      assert.equal(await category.getAttribute("aria-expanded"),"true");
      await page.locator(".desk-expanded").getByText(/101/).first().waitFor();
      await page.locator(".desk-day").first().click();
    }
    await page.locator("#dashboard-footer").scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    assert.equal(await page.locator(".desk-charts svg.recharts-surface").count(),2);
    if (process.env.DASHBOARD_PREVIEW_DIR) await page.screenshot({path:process.env.DASHBOARD_PREVIEW_DIR+"/desk-"+width+".jpg"});
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}
