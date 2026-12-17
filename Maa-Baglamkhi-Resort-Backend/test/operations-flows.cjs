if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();

const assert=require("node:assert/strict");
const db=require("../src/config/db");
const request=require("supertest")(require("../src/app").app);
async function main(){
  await require("../src/models/RoomServiceModel").ensureSchema();
  const [[admin]]=await db.query("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token=require("jsonwebtoken").sign(admin,process.env.JWT_SECRET);
  async function call(method,url,body={}){
    const r=await request[method]("/api/"+url).set("Authorization","Bearer "+token).send(body);
    assert.ok(r.status>=200&&r.status<300,url+" "+JSON.stringify(r.body).slice(0,180));
    return r.body;
  }

  const tag="qa"+Date.now(),date="2031-08-11";
  const post=(url,b)=>call("post",url,b),put=(url,b)=>call("put",url,b),del=url=>call("delete",url);
  const get=url=>call("get",url,undefined);
  let errors=0;
  async function group(name,fn){
    try{await fn(); console.log("PASS",name)}catch(e){console.log("FAIL",name,e.message.slice(0,180));errors++}
  }
  const one=async(sql,args=[])=>(await db.query(sql,args))[0][0];
  await group("payment settings",async()=>{
    const p="accounts/payment-settings";
    const {id}=await post(p,{paymentMode:tag});
    await put(p+"/"+id,{paymentMode:tag+"x"});
    await del(p+"/"+id);
  });
  const tableNumber=String(Date.now()).slice(-8);
  const item={name:tag,qty:2,rate:50,price:50,quantity:2};
  await group("kitchen",async()=>{
    for (const module of ["chef","kitchen"]){
      const [r]=await db.query("INSERT INTO kitchen_orders(table_number,entity_type,items,status,waiter_name) VALUES (?,'Table',?,'Pending',?)",[tableNumber,JSON.stringify([item]),tag]);
      const path=module+"/orders/"+r.insertId;
      if(module==="chef")await put(path+"/status",{status:"Preparing"});
      await put(path+"/save",{items:[item]});
      await put(path+"/cancel",{reason:tag});
      await del(path);
    }
  });
  await group("chef notifications",async()=>{
    const p="chef/notifications";
    const n=await post(p,{title:tag,message:tag,type:"info"});
    const id=n.id??n.notification?.id;
    assert.ok(id);
    await post(p+"/"+id+"/read");
    await post(p+"/mark-all-read");
    await del(p+"/"+id);
  });
  await group("tokens",async()=>{
    const [r]=await db.query("INSERT INTO tokens(token_code,table_number,status) VALUES (?,?,'active')",[tag+"t",tableNumber]);
    await post("token/item",{...item,tokenId:r.insertId});
    const {id}=await one("SELECT id FROM token_items WHERE token_id=?",[r.insertId]);
    await put("token/item",{id,rate:50,qty:3});
    await del("token/item/"+id);
    await post("waiter/release-lock",{tableNumber,tokenId:r.insertId});
    await put("token/close/"+tableNumber);
  });
  await group("menu",async()=>{
    const p="restaurant/menu";
    const {id}=await post(p,item);
    await put(p+"/"+id,{...item,price:55});
    await group("orders",async()=>{
      const add=async()=>{
        await post("restaurant/order/add",{tableNumber,itemId:id,item});
        return (await one("SELECT id FROM orders WHERE table_number=? AND status='pending' ORDER BY id DESC",[tableNumber])).id;
      };
      const order=await add();
      await put("restaurant/order/"+order,{tableNumber,status:"pending"});
      await put("restaurant/order/"+tableNumber+"/pay");
      await del("restaurant/order/"+await add());
    });
    await group("recipes",async()=>{
      const [inventory]=await db.query("INSERT INTO inventory_items(name) VALUES (?)",[tag+"recipes"]);
      await db.query("INSERT INTO inventory_stock(inventory_item_id,quantity) VALUES (?,2),(?,8)",[inventory.insertId,inventory.insertId]);
      const p="menu-recipes/";
      const ingredient={menuItemId:id,inventoryItemId:inventory.insertId,quantity:1,unit:"kg"};
      await post(p+"menu/"+id,{ingredients:[ingredient]});
      const row=await one("SELECT id FROM menu_item_ingredients WHERE menu_item_id=?",[id]);
      await put(p+"recipes/"+row.id,{...ingredient,quantity:2});
      for(const action of ["preview","apply"])await post(p+action+"-consumption",{menuItemId:id,orderQuantity:2});
      assert.equal(Number((await one("SELECT SUM(quantity) n FROM inventory_stock WHERE inventory_item_id=?",[inventory.insertId])).n),6);
      await del(p+"recipes/"+row.id);
    });
    await del(p+"/"+id);
  });
  await group("payment",()=>post("payment",{table:"T"+tableNumber,total:100,method:"Cash",idempotencyKey:tag}));
  await group("holiday",async()=>{
    await post("attendance/mark-holiday",{date,name:tag,reason:tag});
    await del("attendance/holidays/"+date);
  });
  await group("salary",async()=>{
    const {id}=await one("SELECT id FROM users WHERE role_id IN (SELECT id FROM roles WHERE name='staff') LIMIT 1");
    await post("salary/"+id,{salary:31000});
    await post("salary/"+id+"/recalculate",{month:"2031-08"});
  });
  assert.equal(errors,0);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});
