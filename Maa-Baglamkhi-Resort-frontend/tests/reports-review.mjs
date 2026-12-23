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
    window.print=()=>{};localStorage.setItem("role","admin");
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
      "/api/accounts/hotel-billing": Array.from({length:20},(_,i)=>({
        bookingId:i+1,check_in:new Date().toLocaleDateString("sv-SE"),check_out:"",guest_name:"Test Guest "+(i+1),
        rooms:String(101+i),roomType:"Deluxe",status:"confirmed",booking_status:"Checked In",
        roomCharges:2100,folioCharges:105,updatedTotalAmount:2205,netPaid:1000,remainingAmount:1205,
        paymentMode:"Cash",paymentStatus:"Partial"
      })),
    };
    await route.fulfill({json:data[url.pathname] || []});
  });
  await page.goto(server.resolvedUrls.local[0]+"reports");
  await page.getByText("Test Guest 1",{exact:true}).first().waitFor();
  const [pop]=await Promise.all([page.waitForEvent("popup"),page.getByRole("button",{name:"Print",exact:true}).first().click()]);
  await pop.waitForLoadState("domcontentloaded");
  assert.match(await pop.locator("body").innerText(),/Test Guest 20/);
  assert.match(await pop.locator("body").innerText(),/24,100\.00/);
  await pop.pdf({path:process.env.QA_REPORT_FILE,preferCSSPageSize:true,landscape:true,format:"A4",printBackground:true});
  const [file]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Export CSV"}).first().click()]);
  const csv=await (await import("node:fs/promises")).readFile(await file.path(),"utf8");
  assert.match(csv,/Test Guest 20/);
  assert.deepEqual(errors,[]);
  console.log("PASS report print and CSV");
} finally {await browser?.close();await server.close()}
