// Run from backend with the test environment. No HTTP requests or handler execution.
const fs = require("node:fs");
const express = require("express");
const front = "../Maa-Baglamkhi-Resort-frontend/";
const parser = require("../" + front + "node_modules/@babel/parser");
if (process.env.NODE_ENV !== "test") throw Error("Use NODE_ENV=test");
const original = express.Router.prototype.use;
express.Router.prototype.use = function (prefix, ...rest) {
  const start = this.stack.length;
  original.call(this, prefix, ...rest);
  for (const layer of this.stack.slice(start)) {
    layer.prefix = typeof prefix === "string" ? prefix : "";
  }
  return this;
};
const { app } = require("../src/app");
express.Router.prototype.use = original;
const endpoints = [];
const definitions = new Set();
function collect(stack, base = "") {
  for (const layer of stack) {
    if (layer.handle.stack) collect(layer.handle.stack, base + (layer.prefix === "/" ? "" : layer.prefix));
    if (!layer.route) continue;
    for (const path of [layer.route.path].flat()) {
      const url = (base + path).replace(/\/$/, "");
      if (!url.startsWith("/api/")) continue;
      definitions.add(layer.route);
      for (const method of Object.keys(layer.route.methods)) {
        endpoints.push({method, url, layer, callers: []});
      }
    }
  }
}
collect(app.router.stack);
const calls = [];
function visit(node, file, source) {
  if (!node || typeof node !== "object") return;
  const callee = node.callee;
  if (callee && ["API","bookingAPI","axios"].includes(callee.object?.name)) {
    const method = callee.property.name;
    if (["get","put","post","delete","patch"].includes(method)) {
      const arg = node.arguments[0];
      const url = arg.type === "TemplateLiteral" ? arg.quasis.map(q => q.value.cooked).join(":param") : arg.value;
      calls.push({source,method,url:url?.split("?")[0],file:file+":"+node.loc.start.line,expr:source.slice(arg.start,arg.end)});
    }
  }
  for (const [key,value] of Object.entries(node)) {
    if (!["loc","tokens","comments","extra"].includes(key)) visit(value,file,source);
  }
}
for (const file of fs.readdirSync(front+"src",{recursive:true})) {
  if (!/\.jsx?$/.test(file)) continue;
  const source = fs.readFileSync(front+"src/"+file,"utf8");
  visit(parser.parse(source,{sourceType:"module",plugins:["jsx"]}).program,file.replaceAll("\\","/"),source);
}

function expand({file,source,method,expr,url}) {
  const values = re => [...source.matchAll(re)].map(m => m[1].split("?")[0]);
  if (expr.includes("{action}")) return ["check-in","check-out"].map(a => url.replace(":param",a));
  if (url==="/reports-suite/:param") return values(/{ key: "([^"]+)", label:/g).map(k=>"/reports-suite/"+k);
  if (expr==="path" && file.includes("BookingFlow")) return values(/loadBookingPageData\("([^"]+)"/g);
  if (expr==="tab.endpoint") return values(/endpoint: "([^"]+)"/g);
  if (expr.startsWith("endpointMap")) return values(/"(\/inventory\/reports\/[^"]+)"/g);
  if (expr.includes("endpoint") && file.includes("Accounts.jsx")) {
    const op = {post:"create",put:"update",delete:"delete"}[method];
    return values(new RegExp(op+'ModuleEntry\\("([^"]+)"',"g")).map(p=>p+(method==="post"?"":"/:param"));
  }
  if (expr==="endpoint" && file.includes("restaurantService")) {
    const assignment = source.split("\n").slice(0,Number(file.split(":")[1])-1).join("\n").split("const endpoint =").pop();
    return [...assignment.matchAll(/["\x60](\/restaurant\/[^"\x60]+)["\x60]/g)].map(m=>m[1].replace(/\$\{billId\}/,":param"));
  }
  if (url==="/inventory/chef-issues:param") return ["/inventory/chef-issues"];
  return url ? [url] : [];
}
function resolve(stack, method, url) {
  for (const layer of stack) {
    if (!layer.route && !layer.handle.stack) continue;
    if (!layer.match(url)) continue;
    if (layer.route?.methods[method]) return layer;
    if (layer.handle.stack) {
      const child = resolve(layer.handle.stack,method,url.slice(layer.path.length)||"/");
      if (child) return child;
    }
  }
}
const sample = url => url.replace(/:[\w]+/g,"123");
const failures = [];
const checked = new Set();
for (const e of endpoints) {
  if (resolve(app.router.stack,e.method,sample(e.url)) !== e.layer)
    failures.push("Shadowed "+e.method+" "+e.url);
}
for (const c of calls) {
  const urls = expand(c);
  if (!urls.length) failures.push("Unresolved "+c.file+" "+c.expr);
  for (const url of urls) {
    const path = "/api"+url;
    const layer = resolve(app.router.stack,c.method,sample(path));
    const route = endpoints.find(e=>e.layer===layer && e.method===c.method && sample(e.url)===sample(path))
      || endpoints.find(e=>e.layer===layer && e.method===c.method);
    if (!route) failures.push(c.method+" "+path+" "+c.file);
    else route.callers.push(c.file+" "+url);
    checked.add(c.method+" "+path);
  }
}
const used = new Set(endpoints.filter(e=>e.callers.length).map(e=>e.layer.route));
const summary = {definitions:definitions.size,mounted:endpoints.length,unique:new Set(endpoints.map(e=>e.method+e.url)).size,calls:calls.length,templates:checked.size,used:used.size,failures};
console.log(summary);
const rows = endpoints.map(e=>[e.method.toUpperCase(),e.url,e.callers.length?"Matched":used.has(e.layer.route)?"Alias":"No direct caller",e.callers.join(", ")]);
fs.writeFileSync("../reports/frontend-contract.md", "# Express route and frontend request inventory\n\nRoute matching only. No application handlers executed. Dynamic paths use representative IDs. A source reference does not guarantee a reachable UI action.\n\nMethod | Route | Coverage | Frontend references\n---|---|---|---\n"+rows.map(r=>r.join(" | ").trimEnd()).join("\n")+"\n");
if (fs.existsSync("../reports/write-observations.tmp")){
const outcomes = new Map();
for(const line of fs.readFileSync("../reports/write-observations.tmp","utf8").trim().split(/\r?\n/)){
  const [verb,path,status]=line.split(" ");
  const key=verb+" "+path;
  if(!outcomes.has(key))outcomes.set(key,new Set());
  outcomes.get(key).add(status);
}
function category(e){
  const url=e.url;
  if(url.endsWith("/health"))return "Service health";
  if(/\/roles\/.*permissions|\/roles\/permissions/.test(url))return "Permissions administration";
  if(/\/salary\/me/.test(url))return "Personal payroll";
  if(/\/(chef|room-service|roomservice)\//.test(url))return "Kitchen and room service";
  if(/\/reports?\/|\/pdf$|\/payment-history|\/dashboard/.test(url))return "Reporting and export";
  if(/\/inventory\//.test(url))return "Inventory operations";
  if(e.method==="delete")return "Administrative removal";
  if(e.method!=="get")return "Alternate write or workflow action";
  if(url.includes(":"))return "Individual record lookup";
  return "Collection or summary";
}
const uncovered=[],writes=[];
for(const route of definitions){
  const group=endpoints.filter(e=>e.layer.route===route);
  const e=group[0];
  const verb=e.method.toUpperCase();
  const paths=group.map(e=>e.url);
  if(!used.has(route))uncovered.push([category(e),verb,paths.join(", ")]);
  if(verb==="GET")continue;
  const passed=paths.filter(path=>[...(outcomes.get(verb+" "+path)||[])].some(s=>/^2/.test(s)));
  writes.push([verb,paths.join(", "),passed.join(", ")||"Outstanding"]);
}
function report(name,head,cols,rows){
  fs.writeFileSync("../reports/"+name+".md","# "+head+"\n\n"+cols+"\n---|---|---\n"+rows.map(row=>row.join(" | ")).join("\n")+"\n");
}
report("frontend-gaps","No direct caller identified by source scan\n\nGrouped by purpose, including aliases. Review before adding UI controls. Absence of a caller does not establish obsolescence.","Purpose | Method | Paths",uncovered.sort());
report("write-coverage","Write coverage by handler\n\nObserved 2xx responses in isolated runs. Printer dispatch, backup clients and device I/O were simulated. A success status alone does not assert persisted values.","Method | Paths | Successful paths",writes);
console.log("write handlers",writes.length,"outstanding",writes.filter(r=>r[2]==="Outstanding").length);
}
process.exit(failures.length ? 1 : 0);
