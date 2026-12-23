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
  let booking;
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
    if(url.pathname === "/api/banquet"){
      if(route.request().method()==="POST"){
        booking = route.request().postDataJSON();
        return route.fulfill({json:{id:101}});
      }
      return route.fulfill({json:{halls:[{id:1,name:"QA Hall",capacity:200,ratePerHour:1000,status:"available"}], bookings:booking?[{...booking,id:101,status:"confirmed"}]:[]}});
    }
    const data = {
      "/api/settings/branding": {name:"Maa Baglamukhi Resort"},
      "/api/auth/me": {id:1, role:"admin"},
      "/api/users/me": {id:1, role:"admin", name:"Admin User"},
    };
    await route.fulfill({json:data[url.pathname]??[]});
  });
  const open=async()=>{await page.goto(server.resolvedUrls.local[0]+'banquet');await page.waitForTimeout(1000)};
  await open();
  await page.getByText("Add New",{exact:true}).last().click();
  await page.locator('select').filter({has:page.locator('option:text-is("Select hall")')}).selectOption("1");
  await page.getByPlaceholder("Enter guest name").fill("Banquet Guest");
  await page.getByPlaceholder("Enter mobile number").fill("9876543210");
  await page.locator('input[type=date]:visible').last().fill("2027-12-21");
  await page.getByPlaceholder("Kitna payment mila hai").fill("10000");
  await page.locator('select').filter({has:page.locator('option:text-is("Cash")')}).last().selectOption("Cash");
  await page.getByText("Save Reservation",{exact:true}).last().click();
  await page.waitForTimeout(600);
  assert.equal(booking.advance,10000);
  assert.equal(booking.date,"2027-12-21");
  assert.ok(booking.grandTotal>10000);
  await open();
  await page.getByText("Banquet Guest",{exact:true}).filter({visible:true}).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log("Reservation save and reload passed");
}finally{await browser?.close();await server.close()}