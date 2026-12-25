import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({configLoader:"native",server:{host:"127.0.0.1",port:5206,strictPort:false}});
await server.listen();
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
  const page = await browser.newPage({viewport:{width:1440,height:820}});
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
  const cases=[
    ["accounts","Add Income"],["accounts","Add Expense"],["attendance","Add Manual Entry"],
    ["employees","New Employee"],["inventory/categories","Add Category"],
    ["inventory/chef-issues","New Issue"],["inventory/items","Add Item"],["inventory/menu-items","Add Menu Item"],
    ["inventory/purchases","New Purchase"],["inventory/stock-categories","Add Category"],
    ["inventory/units","Add Unit"],["inventory/vendors","Add Vendor"],["payroll","Create Payment"],
    ["profile","Update Password"],["restaurant","Add Table"],["restaurant/room-items","Add Room"],["user","Add New User"],
    ...["assignments","backup-settings","hotel/guest","settings","restaurant/add-menu-item","zk-attendance","payment-desk","resort-details"].map(path=>[path])
  ];
  const fs=await import("node:fs/promises");
  const base=server.resolvedUrls.local[0];
  const dir=process.env.QA_FORMS_DIR;
  if(dir)await fs.mkdir(dir,{recursive:true});
  for(const [path,name] of cases){
    try{
      await page.setViewportSize({width:1440,height:820});
      await page.goto(base+path,{waitUntil:"domcontentloaded"});
      await page.locator(".resort-content").waitFor();
      if(name){
        const action=page.getByRole("button",{name,exact:true}).first();
        await action.waitFor({timeout:4000});
        await action.click({timeout:3000});
      }
      await page.waitForTimeout(500);
      if(dir)await page.screenshot({path:dir+"/"+path.replaceAll("/","_")+"-"+(name||"form")+"-1440.jpg",quality:70,animations:"disabled"});
      const n=await page.locator("input:visible,select:visible,textarea:visible").count();
      assert.ok(n>=2,"No form inputs visible");
      for(const width of [320,390,768,1024]){
        await page.setViewportSize({width,height:820});
        await page.waitForTimeout(250);
        const clipped=await page.evaluate(()=>Array.from(document.querySelectorAll("input,select,textarea"))
          .filter(el=>{
            const box=el.getBoundingClientRect();
            return box.width>5 && box.height>5 && el.closest("main,form,[role=dialog],.fixed") &&
              (box.left < -2 || box.right > innerWidth+2) && getComputedStyle(el).visibility!=="hidden";
          }).map(el=>el.name||el.placeholder||el.type));
        if(clipped.length)errors.push([path,name,width,clipped.slice(0,3)]);
      }
      console.log("PASS",path,name||"",n);
    }catch(e){errors.push([path,name,e.message.slice(0,90)]);}
  }
  console.log("Errors",JSON.stringify(errors));
  assert.deepEqual(errors,[]);
} finally{await browser?.close();await server.close()}
