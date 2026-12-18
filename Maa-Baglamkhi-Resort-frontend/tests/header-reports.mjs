import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
  let resort = {name:"QA Resort", address:"Test Road",district:"Test District",phone:"9000000000",email:"desk@example.com",website:"example.com",gstin:"23ABCDE1234F1Z9",stateCode:"23"};
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
    if (url.pathname === "/api/settings/branding") return route.fulfill({json:{name:resort.name}});
    if (url.pathname === "/api/settings/resort-profile") {
      if (route.request().method() === "PUT") resort = route.request().postDataJSON();
      return route.fulfill({json:resort});
    }
    const json = {
      "/api/employees": [{employee_id:11,username:"Roster Test",employee_code:"E011"}],
      "/api/employees/11": {employee_id:11,username:"Roster Test",employee_code:"E011"},
      "/api/auth/me": {id:1, role:"admin"},
      "/api/users/me": {id:1, role:"admin", name:"Database Name"},
      "/api/accounts/payment-history": Array.from({length:14}, (_,i)=>({
        id:i+1, reference:"PAY-"+(i+1), payment_mode:"UPI", status:"completed",
        payment_type:i===13?"refund":"payment",amount:i===0?6300:1000,
        created_at:"2026-12-18T10:00:00Z", date:"2026-12-18",
      })),
      "/api/accounts/hotel-billing": [400,2095].map((paid,i)=>({
        id:i+1, guest_name:i?"Paid Guest":"Partial Guest", check_in:"2026-01-01",
        roomCharges:1050,folioCharges:1045,updatedTotalAmount:2095,netPaid:paid,
        remainingAmount:2095-paid,paymentStatus:i?"Paid":"Partial"
      })),
      "/api/invoice/42": {invoiceNo:"QA/42",items:Array.from({length:52},(_,i)=>({name:"Item "+i,quantity:1,price:10,amount:10})),subtotal:520},
      "/api/notifications": [{id:7,title:"Room ready",is_read:0}],
      "/api/reports-suite/mis": {columns:["Guest","Amount"], rows:[{Guest:'Das, "R"', Amount:1695}]}
    }[url.pathname] || [];
    await route.fulfill({json});
  });
  await page.goto(server.resolvedUrls.local[0]+"reports/suite",{waitUntil:"domcontentloaded"});
  await page.getByText('Das, "R"', {exact:true}).first().waitFor();
  for (const width of [320,390,640,768,1024,1440]) {
    await page.setViewportSize({width,height:800});
    await page.waitForTimeout(400);
    const bell = page.locator("header").getByRole("button",{name:/notifications/i});
    assert.equal(await bell.count(),1);
    await bell.click();
    await page.getByText("Room ready").first().waitFor();
    const panel = page.getByRole("region",{name:"Notifications"});
    const bounds = await panel.boundingBox();
    assert(bounds.x>=0 && bounds.x+bounds.width<=width && bounds.y+bounds.height<=800);
    await page.keyboard.press("Escape");
    await panel.waitFor({state:"hidden"});
    const dimensions = await page.evaluate(() => {
      const main=document.querySelector(".resort-content");
      const header=document.querySelector("header");
      return [main.scrollWidth-main.clientWidth,header.scrollWidth-header.clientWidth,
        main.firstElementChild.getBoundingClientRect().top-header.getBoundingClientRect().bottom];
    });
    console.log(width,dimensions);
    if (!(dimensions[0]<=1 && dimensions[1]<=1 && dimensions[2]>=0)) errors.push(dimensions);
  }
  await page.locator("header").getByText("Database Name").first().waitFor();
  const [file] = await Promise.all([page.waitForEvent("download"),page.getByText("Download CSV").first().click()]);
  assert((await readFile(await file.path(),"utf8")).includes('"Das, ""R""","1695"'));
  await page.goto(server.resolvedUrls.local[0]+"reports",{waitUntil:"domcontentloaded"});
  for (const [name,balance] of [["Partial Guest","1,695.00"],["Paid Guest","0.00"]]) {
    const row=page.locator("tr").filter({hasText:name}).first();
    await row.waitFor();
    assert.equal(await row.locator("td").nth(10).innerText(),"Rs. "+balance);
  }
  await page.setViewportSize({width:360,height:800});
  await page.goto(server.resolvedUrls.local[0]+"resort-details",{waitUntil:"domcontentloaded"});
  await page.getByLabel("Resort name").fill("Updated Resort");
  await page.getByRole("button",{name:"Save changes"}).click();
  await page.getByText(/Resort details saved/).waitFor();
  await page.locator("header").getByText("Updated Resort",{exact:true}).waitFor();
  await page.reload();
  await page.locator('input[name="name"]').waitFor();
  assert.equal(await page.getByLabel("Resort name").inputValue(),"Updated Resort");
  await page.goto(server.resolvedUrls.local[0]+"invoice/42",{waitUntil:"domcontentloaded"});
  page.on("dialog", d=>{console.log(d.message());d.dismiss()});
  page.on("console",m=>{if(m.text().includes("PDF download failed"))console.log(m.text().slice(0,250))});
  await page.locator(".invoice-a4-sheet").getByText("Updated Resort",{exact:true}).waitFor();
  assert((await page.locator(".invoice-a4-sheet").innerText()).includes(resort.gstin));
  const [pdf] = await Promise.all([page.waitForEvent("download",{timeout:16000}),page.getByText("Download PDF").first().click()]);
  assert.equal(pdf.suggestedFilename(),"Tax_Invoice_QA_42.pdf");
  const content = (await readFile(await pdf.path())).toString("latin1");
  assert(content.startsWith("%PDF-") && content.split("/Type /Page\n").length >= 3);
  console.log("Mobile PDF passed");
  for (const route of ["employees","resort-details","invoice/42","reports","assignments","inventory","housekeeping","accounts","banquet","hotel/guest","hotel/all-bookings","restaurant/payment","dashboard","profile","kitchen"]) {
    await page.goto(server.resolvedUrls.local[0]+route,{waitUntil:"domcontentloaded"});
    await page.locator(".resort-content").waitFor();
    await page.getByText("Loading page...", {exact:true}).waitFor({state:"hidden"});
    await page.waitForTimeout(500);
    for(const width of [360,768,1280]){
      await page.setViewportSize({width,height:800});
      await page.waitForTimeout(400);
      const extra=await page.locator(".resort-content").evaluate(el=>el.scrollWidth-el.clientWidth);
      if(extra>1) errors.push({route,width,extra});
    }
    if (route === "accounts") {
      const card = label => page.getByText(label,{exact:true}).locator("..");
      assert.match(await card("Payment Entries").innerText(), /\b14\b/);
      assert.match(await card("Combined Payment Amount").innerText(), /17,300/);
      await page.getByRole("button",{name:/Payment History 14/i}).click();
      await page.getByText("PAY-14",{exact:true}).first().waitFor();
      console.log("Payment History and summary agree");
    }
    if (route === "employees") {
      const button = name => page.getByRole("button",{name, exact:true});
      await page.locator(".resort-content input[type=search]").fill("E011");
      await button("View").click();
      await button("Close employee details").click();
      await button("New Employee").click();
      await button("Close new employee").click();
      await button("Edit").click();
      await page.getByText("Edit Employee",{exact:true}).waitFor();
    }
    assert.equal(new URL(page.url()).pathname,"/"+route);
    console.log(route);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}
