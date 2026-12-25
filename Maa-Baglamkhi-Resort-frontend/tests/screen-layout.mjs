import {chromium} from "playwright";
import {createServer} from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
const routes=[...fs.readFileSync("src/App.jsx","utf8").matchAll(/path="(\/[^"]+)"/g)].map(m=>m[1])
  .filter(path=>!path.includes("dashboard") && !path.includes(":"))
  .filter(path=>!["/hotel/*","/inventory/procurement"].includes(path));
for(const match of fs.readFileSync("src/pages/Hotel.jsx","utf8").matchAll(/<Route path="([a-z-]+)"/g))
  routes.push("/hotel/"+match[1]);
for (const view of ["payment","payment-bills","room-items","add-menu-item","notifications","live-board","token/887","menu/887","edit-token/887","pay-now/887","token-items/887"])
  routes.push("/restaurant/"+view);
routes.push("/invoice/1","/dashboard","/accounts?view=modules");
const server=await createServer({configLoader:"native",server:{host:"127.0.0.1",port:5198}});
await server.listen();
const errors=[];
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
  const page=await browser.newPage();
  const user={role:"admin",name:"QA",id:1};
  await page.addInitScript(user=>{
    localStorage.clear();
    if(["/login","/register","/404"].includes(location.pathname))return;
    const role=location.pathname==="/chef/inventory"?"chef":location.pathname==="/waiter-delivery"?"waiter":user.role;
    Object.assign(localStorage,{role,name:user.name,token:"fixture"});
  },user);
  const base=server.resolvedUrls.local[0];
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(["/login","/register"].includes(current) && ["/api/auth/me","/api/users/me"].includes(url.pathname))return route.fulfill({status:401,json:{}});
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:["/api/auth/me","/api/users/me"].includes(url.pathname)?{...user,role:current==="/chef/inventory"?"chef":current==="/waiter-delivery"?"waiter":user.role}:[]});
    return url.origin===new URL(base).origin ? route.continue():route.abort();
  });
  let current;
  page.on("pageerror",err=>errors.push([current,err.message.slice(0,100)]));
  const skipped=[];
  let checked=0;
  for(const path of routes){
    if(process.env.LAYOUT_FILTER && !new RegExp(process.env.LAYOUT_FILTER).test(path))continue;
    current=path;
    const root=["/login","/register","/404"].includes(path)?"#root > *":".resort-content";
    await page.goto(new URL(path,base).href,{waitUntil:"domcontentloaded"});
    await page.locator(root).first().waitFor({timeout:5000}).catch(()=>{});
    await page.waitForTimeout(350);
    if(new URL(page.url()).pathname!==new URL(path,base).pathname || !(await page.locator(root).count())){skipped.push(path);continue}
    checked++;
    for(const width of [320,390,768,1024,1440]){
      await page.setViewportSize({width,height:820});
      await page.waitForTimeout(190);
      if(path==="/hotel/guest"){
        const picker=page.locator(".booking-picker select");
        const buttons=page.locator(".booking-view-buttons button:visible");
        const compact=await picker.isVisible();
        assert.equal(await buttons.count(),compact?0:7);
        assert.equal(await picker.locator("option").count(),7);
        if(width<=768) assert.ok(compact);
        if(width===1440) assert.ok(!compact);
        if(compact) assert.ok((await picker.boundingBox()).height>=44);
        else assert.ok(await buttons.evaluateAll(items=>items.every(el=>el.scrollWidth<=el.clientWidth+1)));
      }
      if(process.env.QA_SCREEN_DIR){
        const dir=process.env.QA_SCREEN_DIR;
        fs.mkdirSync(dir,{recursive:true});
        const name=path.slice(1).replace(/[^a-z0-9_-]/gi,"_");
        await page.screenshot({path:dir+"/"+name+"-"+width+".jpg",quality:70,animations:"disabled"});
        if(width===1440){
          const controls=await page.locator(root).first().evaluate(el=>({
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
        if(!el)return document.documentElement.scrollWidth;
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
