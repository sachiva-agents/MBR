import {chromium} from "playwright";
import {createServer} from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
const routes=[...fs.readFileSync("src/App.jsx","utf8").matchAll(/path="(\/[^"]+)"/g)].map(m=>m[1])
  .filter(path=>!path.includes("dashboard") && !path.includes(":") && !["/login","/register","/404","/chef/inventory","/waiter-delivery"].includes(path))
  .filter(path=>!["/hotel/*","/inventory/procurement"].includes(path));
for(const match of fs.readFileSync("src/pages/Hotel.jsx","utf8").matchAll(/<Route path="([a-z-]+)"/g))
  routes.push("/hotel/"+match[1]);
for (const view of ["payment","payment-bills","room-items","add-menu-item","notifications","live-board"])
  routes.push("/restaurant/"+view);
const server=await createServer({configLoader:"native",server:{host:"127.0.0.1",port:5198}});
await server.listen();
const errors=[];
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
  const page=await browser.newPage();
  const user={role:"admin",name:"QA",id:1};
  await page.addInitScript(user=>{Object.assign(localStorage,{role:user.role,name:user.name,token:"fixture"})},user);
  const base=server.resolvedUrls.local[0];
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:["/api/auth/me","/api/users/me"].includes(url.pathname)?user:[]});
    return url.origin===new URL(base).origin ? route.continue():route.abort();
  });
  let current;
  page.on("pageerror",err=>errors.push([current,err.message.slice(0,100)]));
  const skipped=[];
  let checked=0;
  for(const path of routes){
    if(process.env.LAYOUT_FILTER && !new RegExp(process.env.LAYOUT_FILTER).test(path))continue;
    current=path;
    await page.goto(new URL(path,base).href,{waitUntil:"domcontentloaded"});
    await page.locator(".resort-content").first().waitFor({timeout:5000}).catch(()=>{});
    await page.waitForTimeout(350);
    if(new URL(page.url()).pathname!==path || !(await page.locator(".resort-content").count())){skipped.push(path);continue}
    checked++;
    for(const width of [390,768,1440]){
      await page.setViewportSize({width,height:820});
      await page.waitForTimeout(190);
      if(process.env.QA_SCREEN_DIR){
        const dir=process.env.QA_SCREEN_DIR;
        fs.mkdirSync(dir,{recursive:true});
        const name=path.slice(1).replaceAll("/","_");
        await page.screenshot({path:dir+"/"+name+"-"+width+".jpg",quality:70,animations:"disabled"});
        if(width===1440){
          const controls=await page.locator(".resort-content").first().evaluate(el=>({
            forms:el.querySelectorAll("form").length,
            inputs:el.querySelectorAll("input,select,textarea").length,
            buttons:[...new Set([...el.querySelectorAll("button")].map(b=>b.innerText.trim()||b.title).filter(Boolean))]
          }));
          fs.writeFileSync(dir+"/"+name+".json",JSON.stringify(controls));
        }
      }
      const overflow=await page.evaluate(()=>["html",".resort-content"].filter(s=>{const e=document.querySelector(s);return e && e.scrollWidth>e.clientWidth+2}));
      if(overflow.length) errors.push([path,width,overflow,await page.evaluate(()=>{
        const el=document.querySelector(".resort-content");
        const edge=el.getBoundingClientRect().right;
        return [el.clientWidth,el.scrollWidth,...Array.from(el.querySelectorAll("*")).filter(e=>e.getBoundingClientRect().right>edge+2).slice(0,4).map(e=>String(e.className).slice(0,80))].join("|");
      })]);
    }
  }
  console.log("Routes checked",checked,"redirected or inaccessible",skipped);
  console.log(errors);
  assert(checked>0);
  assert.deepEqual(skipped,[]);
  assert.equal(errors.length,0);
}finally{await browser?.close();await server.close()}
