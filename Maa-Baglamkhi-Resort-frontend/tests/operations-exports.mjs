import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({configLoader:"native",server:{host:"127.0.0.1",port:5214,strictPort:false}});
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
      "/api/settings/resort-profile":{name:"QA Resort",gstin:"23ABCDE1234F1Z1",address:"QA Lane",phone:"0000000000"},
      "/api/settings/branding": {name:"Maa Baglamukhi Resort"},
      "/api/auth/me": {id:1, role:"admin"},
      "/api/users/me": {id:1, role:"admin", name:"Admin User"},
    };
    await route.fulfill({json:data[url.pathname] || []});
  });
  const fs=await import("node:fs/promises");
  const base=server.resolvedUrls.local[0];
  const today=new Date().toLocaleDateString("sv-SE");
  const row={id:7,staff_name:"QA Staff",assigned_to_name:"QA Staff",room_number:"Q101",task:"Laundry",roomNo:"Q101",room_no:"Q101",found_room:"Q101",item_name:"Soap",total_cost:105,score:100,created_at:today,status:"Pending",guest_name:"QA Guest",bookingId:7,check_in:today,check_out:today};
  await page.route("**/api/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(/^\/api\/(assignments$|housekeeping\/|hotel\/all-bookings)/.test(path))return route.fulfill({json:[row]});
    return route.fallback();
  });
  async function download(button,expected){
    const [d]=await Promise.all([page.waitForEvent("download"),button.click()]);
    const csv=await fs.readFile(await d.path(),"utf8");
    assert.ok(csv.includes(expected),d.suggestedFilename()+" "+csv.slice(0,120));
    assert.ok(csv.startsWith("\uFEFF") && csv.endsWith("\r\n"));
    console.log("PASS",d.suggestedFilename());
    await d.delete();
  }
  for(const [url,expected] of [["assignments","QA Staff"],["hotel/all-bookings","QA Guest"]]){
    await page.goto(base+url,{waitUntil:"networkidle"});
    await download(page.getByRole("button",{name:/^Export/}).first(),expected);
  }
  await page.evaluate(async()=>{
    const {printKOT}=await import("/src/utils/printKOT.js");
    printKOT({autoPrint:false,table:"T901",waiter:"QA Staff",items:[{name:"Tea",qty:2}]});
  });
  assert.match(await page.locator("#kot-print-overlay").textContent(),/Tea/);
  await page.evaluate(async()=>{
    const {printBanquetInvoice}=await import("/src/utils/printBanquetInvoice.js");
    await printBanquetInvoice({id:7,customerName:"QA Event",hallCharge:5000,mealCharge:2000,gstPercent:5,grandTotal:7350,advance:1000,balanceDue:6350});
    document.getElementById("banquet-invoice-print-iframe").contentWindow.print=()=>{};
  });
  const invoice=await page.frameLocator("#banquet-invoice-print-iframe").locator("body").innerText();
  for(const value of [/QA EVENT/,/7,?350/,/6,?350/])assert.match(invoice,value);
  console.log("PASS KOT and banquet print previews");
  await page.reload({waitUntil:"networkidle"});
  await page.route("**/qa-exports.jsx",route=>route.fulfill({contentType:"application/javascript",body:`
    import React from "/node_modules/.vite/deps/react.js";
    import ReactDOM from "/node_modules/.vite/deps/react-dom_client.js";
    const node=document.body.appendChild(document.createElement("div"));
    node.id="modal-review";
    const root=ReactDOM.createRoot(node);
    window.review=async name=>{
      const {default:Component}=await import("/src/components/Housekeeping/"+name+"Modal.jsx");
      root.render(React.createElement(Component,{rooms:[{id:7,roomNo:"Q101"}],housekeepers:["QA Staff"],onClose:()=>{}}));
    };`}));
  await page.evaluate(()=>import("/qa-exports.jsx"));
  for(const [name,tab] of [["AmenitiesConsumption"],["CheckoutReport"],["InspectionChecklist","Inspection History"],["LostFound"],["RoomCosting","Cost History"],["ShiftRoster"]]){
    console.log("Review",name);
    await page.evaluate(name=>window.review(name),name);
    const modal=page.locator("#modal-review");
    if(tab)await modal.getByRole("button",{name:tab}).click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(300);
    await download(modal.getByRole("button",{name:/Export|CSV/}).first(),name==="ShiftRoster"?"QA Staff":"Q101");
  }
  assert.deepEqual(errors,[]);
}finally{await browser?.close();await server.close()}
