const {createHmac,timingSafeEqual} = require("node:crypto");
const {getJwtSecret} = require("../config/security");
const auth = require("../middleware/authMiddleware");

function signature(path,expires) {
  return createHmac("sha256",getJwtSecret()).update("upload\n"+path+"\n"+expires).digest("hex");
}

function signedUpload(path,seconds=1800) {
  if (!path || !path.startsWith("/uploads/")) return path;
  const expires=Math.floor(Date.now()/1000)+seconds;
  return encodeURI(path)+"?expires="+expires+"&sig="+signature(path,expires);
}

function protectUploads(req,res,next) {
  let path;
  try { path=decodeURIComponent(req.path); } catch { return res.sendStatus(400); }
  if (!["GET","HEAD"].includes(req.method) || /[\\:\0]|(?:^|\/)\.\.?(?:\/|$)/.test(path)) return res.sendStatus(400);
  if (/^\/(?:image|avatar)-[\w.-]+\.(?:png|jpe?g|webp|gif)$/i.test(path)) return next();
  res.set("Cache-Control","private, no-store");
  res.set("X-Content-Type-Options","nosniff");
  const {expires,sig}=req.query;
  if (typeof sig==="string" && /^[a-f0-9]{64}$/.test(sig) && typeof expires==="string" &&
      Number(expires)>Date.now()/1000 &&
      timingSafeEqual(Buffer.from(sig),Buffer.from(signature("/uploads"+path,expires)))) return next();
  return auth(req,res,()=>{
    const roles=/^\/invoices\//i.test(path) ? ["admin","manager","reception","accounts"] : ["admin","manager","reception"];
    if (!roles.includes(req.user.role) || req.user.configured && req.user.role!=="admin") return res.sendStatus(403);
    next();
  });
}
module.exports={signedUpload,protectUploads};
