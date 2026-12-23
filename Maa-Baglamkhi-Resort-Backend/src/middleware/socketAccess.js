const authenticate = require("./authMiddleware");
const jwt = require("jsonwebtoken");

function channels(user) {
  const allowed = (module,roles) => user.role==="admin" || (user.configured
    ? user.permissions.some(p=>p===module+".manage" || p===module+".read")
    : roles.includes(user.role));
  const rooms=[];
  if (allowed("housekeeping",["manager","housekeeping","cleaner","reception"])) rooms.push("housekeeping");
  if (allowed("restaurant",["manager","reception","waiter"]) || allowed("kitchen",["manager","kitchen","chef"])) rooms.push("restaurant");
  return rooms;
}
function install(io) {
  io.use(async (socket,next)=>{
    const token=socket.handshake.auth?.token;
    if(typeof token!=="string") return next(new Error("Sign in required"));
    const verify=async()=>{
      const request={headers:{authorization:"Bearer "+token},method:"GET",baseUrl:"/api/users",path:"/me"};
      await authenticate(request,{status(){return this},json(){}},()=>{});
      return request.sessionChecked ? channels(request.user) : [];
    };
    const rooms=await verify();
    if(!rooms.length) return next(new Error("Access denied"));
    socket.data={rooms,verify,expires:jwt.decode(token).exp};
    next();
  });
  io.on("connection",socket=>{
    const {rooms,verify,expires}=socket.data;
    socket.join(rooms);
    const interval=setInterval(async()=>{
      const current=await verify();
      if(rooms.some(room=>!current.includes(room))) socket.disconnect(true);
    },60000);
    const expiry=expires && setTimeout(()=>socket.disconnect(true),Math.min(2147483647,Math.max(0,expires*1000-Date.now())));
    socket.once("disconnect",()=>{clearInterval(interval);clearTimeout(expiry)});
  });
  return {emit(event,payload){
    io.to(event.startsWith("housekeeping-")?"housekeeping":"restaurant").emit(event,payload);
  }};
}
module.exports={install,channels};
