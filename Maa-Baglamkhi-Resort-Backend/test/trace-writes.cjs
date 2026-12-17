// Preload in isolated integration runs to record route outcomes without request data.
if(process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST)||process.env.DB_NAME!==process.env.DB_NAME_TEST)throw Error("Disposable DB required");
const express=require("express");
const fs=require("fs");
const handle=express.application.handle;
express.application.handle=function(req,res,...args){
  if(["POST","PATCH","PUT","DELETE"].includes(req.method)){
    // Exercise sibling mounts before Express selects a router. No controller is stubbed.
    if(process.env.QA_ALIASES==="1"){
      const aliases={"hotel":"booking","booking":"hotel","web/dining":"dining","room-service":"roomservice",
        "invoices":"invoice","notifications":"notification","employees":"employee"};
      req.url=req.url.replace(/^\/api\/(hotel|booking|web\/dining|room-service|invoices|notifications|employees)(?=\/|\?|$)/,
        (_,mount)=>"/api/"+aliases[mount]);
    }
    if(process.env.QA_BLOCK_ALIAS==="1")req.url=req.url.replace("/room-blocks","/room-block");
    const url=req.url.split("?")[0];
    res.once("finish",()=>{
      if(!req.route)return;
      const routes=fs.readFileSync("../reports/frontend-contract.md","utf8").split("\n");
      const path=routes.filter(line=>line.startsWith(req.method+" | ")).map(line=>line.split(" | ")[1])
        .find(p=>p.endsWith(req.route.path.replace(/\/$/,"")) && new RegExp("^"+p.replace(/:\w+/g,"[^/]+")+"/?$","i").test(url));
      if(path) fs.appendFileSync(process.env.QA_TRACE_FILE || "../reports/write-observations.tmp",[req.method,path,res.statusCode].join(" ")+"\n");
    });
  }
  return handle.call(this,req,res,...args);
};