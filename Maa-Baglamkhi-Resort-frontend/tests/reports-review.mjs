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
    const today=new Date().toLocaleDateString("sv-SE");
    const entry={id:99,date:today,check_in:today,guest_name:"Archive Guest",bookingId:99,rooms:"101",status:"Confirmed",amount:1050,grandTotal:1050,total:1050};
    const data = {
      "/api/hotel/booking-history":[entry],
      "/api/hotel/all-bookings":[entry],
      "/api/hotel/payment-history/99":[{...entry,guest_name:"Payment Guest",created_at:today}],
      "/api/banquet":{bookings:[entry],halls:[]},
      "/api/accounts/restaurant-billing":[entry],
      "/api/housekeeping":[{...entry,roomNo:"101"}],
      "/api/accounts/transactions":[{...entry,type:"Expense",description:"Laundry"}],
      "/api/attendance/report":{rows:[{...entry,name:"QA Team",status:"present"}]},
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
  const fs=await import("node:fs/promises");
  for(const [type,label] of [["banquet","Banquet"],["restaurant","Restaurant"],["housekeeping","Housekeeping"],["accounts","Accounts"],["expense","Expense"],["all-bills","All Bills"],["attendance","Attendance"]]){
    await page.locator(".resort-content button").filter({has:page.getByText(label,{exact:true})}).first().click();
    await page.waitForTimeout(400);
    const [exported]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Export CSV"}).first().click()]);
    assert.ok(exported.suggestedFilename().startsWith("report-"+type+"-"),type);
    const data=await fs.readFile(await exported.path(),"utf8");
    assert.ok(data.trim().split("\n").length>1,type);
    await exported.delete();
    const [print]=await Promise.all([page.waitForEvent("popup"),page.getByRole("button",{name:"Print",exact:true}).first().click()]);
    await print.waitForLoadState("domcontentloaded");
    assert.ok(await print.locator("tbody tr").count()>0,type);
    await print.close();
    console.log("PASS print and CSV",type);
  }
  for(const [route,text] of [["booking-history","Archive Guest"],["payment-history","Payment Guest"]]){
    await page.goto(server.resolvedUrls.local[0]+"hotel/"+route);
    await page.getByText(text,{exact:true}).first().waitFor();
    if(route==="payment-history"){
      await page.getByRole("button",{name:"Refresh",exact:true}).first().click();
      await page.getByText(text,{exact:true}).first().waitFor();
    }
    console.log("PASS",route);
  }
  const reports=[...(await fs.readFile("src/pages/reports/ReportsSuite.jsx","utf8")).matchAll(/\{ key: "([^"]+)", label: "([^"]+)"/g)];
  assert.ok(reports.length>=30);
  await page.route("**/api/reports-suite/**",route=>{
    const key=new URL(route.request().url()).pathname.split("/").pop();
    return route.fulfill({json:{columns:["Description","Amount","Note"],summary:{Total:1230.75},rows:[
      {Description:key+" sample, one",Amount:1250.75},
      {Description:"=Test",Amount:-20}
    ]}});
  });
  const button=name=>page.getByRole("button",{name,exact:true}).first();
  await page.goto(server.resolvedUrls.local[0]+"reports/suite");
  for(const [,key,label] of reports){
    await button(label).click();
    await page.getByText(key+" sample, one",{exact:true}).first().waitFor();
    const [download]=await Promise.all([page.waitForEvent("download"),button("Download CSV").click()]);
    const csv=await fs.readFile(await download.path(),"utf8");
    assert.ok(download.suggestedFilename().startsWith(key+"_"));
    assert.ok(csv.includes('"'+key+' sample, one"')&&csv.includes("'=Test")&&csv.includes('"-20"'),key);
    assert.ok(csv.includes('"Total","1230.75",""'));
    await download.delete();
  }
  await page.getByPlaceholder(/^Search .* rows/).fill("sample");
  await button("Search").click();
  await page.getByRole("button",{name:/Print \/ Save PDF/}).click();
  const root=page.locator("#reports-print-root");
  await root.locator(".rp-header").waitFor({state:"attached"});
  assert.match(await root.textContent(),/sample, one/);
  assert.doesNotMatch(await root.textContent(),/=Test/);
  await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
  await page.getByRole("button",{name:/Print All .* Reports/}).click();
  await root.locator(".rp-header").waitFor({state:"attached"});
  assert.equal((await root.textContent()).split("sample, one").length-1,reports.length);
  await page.emulateMedia({media:"print"});
  const pdf=await page.pdf({path:process.env.QA_SUITE_FILE,format:"A4",preferCSSPageSize:true,printBackground:true});
  assert.equal(pdf.subarray(0,5).toString(),"%PDF-");
  assert.deepEqual(errors,[]);
  console.log("PASS suite CSV, filtered print and combined PDF",reports.length);
} finally {await browser?.close();await server.close()}
