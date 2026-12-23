// Integration checks for a freshly initialized, disposable local MySQL database.
// Requires NODE_ENV=test and DB_NAME_TEST=mbr_booking_<digits>. Creates fixtures.
const assert=require('node:assert/strict');
if(process.env.NODE_ENV!=='test'||!/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST))throw Error('Dedicated test database required');
process.env.WHATSAPP_OUTBOUND_DISABLED='1';
process.env.JWT_SECRET=require('node:crypto').randomUUID();
const db=require('../src/config/db'),app=require('../src/app').app,request=require('supertest')(app);

const jwt=require('jsonwebtoken');
const stamp=Date.now();
const q=async(sql,args)=>(await db.query(sql,args))[0];
let passed=0;
async function call(token,verb,path,body,expect=200){
 const r=await request[verb]('/api/'+path).set('Authorization','Bearer '+token).send(body);
 assert.equal(r.status,expect,path+' '+r.status+' '+r.body.message+' '+r.body.error);passed++;return r.body;
}
async function session(email){
 const [u]=await q('select u.id,u.session_version version,r.name role from users u join roles r on r.id=u.role_id where email=?',[email]);
 return {...u,token:jwt.sign(u,process.env.JWT_SECRET)};
}
(async()=>{
await require('../src/models/PermissionsModel').seed();
const admin=(await session('admin@resort.com')).token;
const people={};
for(const name of ['staff','cleaner','chef','accountant','housekeeping','waiter','kitchen','manager','receptionist']){
 const email=name+stamp+'@example.test';
 await call(admin,'post','employees',{name:name==='cleaner'||name==='staff'?'Same Name':name,email,role:name,base_salary:30000,password:"Test-"+stamp},201);
 const user=await session(email);people[name]=user;
 const me=await call(user.token,'get','auth/me');
 assert.equal(me.role,({accountant:'accounts',receptionist:'reception'})[name]||name);
 await call(user.token,'get','attendance/me');
 await call(user.token,'get','attendance/me/salary');
}
await call(admin,'post','employees',{name:"Unknown",role:"missing_role_"+stamp},400);
const {staff,cleaner,chef,waiter,kitchen,housekeeping,accountant}=people;
const login=await request.post('/api/auth/login').send({email:'staff'+stamp+'@example.test',password:'Test-'+stamp});
assert.equal(login.status,200);
await call(login.body.token,'get','auth/me');
const marked=await call(staff.token,'post','attendance/mark-own',{status:'present',date:'2026-06-01'});
const salary=await call(staff.token,'get','attendance/me/salary?month=2026-06');
assert.equal(salary.employee.employeeId,marked.employeeId);
assert.equal(salary.summary.totalAmountEarned,1000);
const [peer]=await q("SELECT id FROM employees WHERE user_id=?",[cleaner.id]);
const personal=await call(staff.token,"get","attendance/me/salary?month=2026-06&employeeId="+peer.id+"&userId="+cleaner.id);
assert.equal(personal.employee.employeeId,marked.employeeId);
const peerMark=await call(cleaner.token,"post","attendance/mark-own",{date:"2026-06-02",status:"present",employeeId:marked.employeeId,actAsUserId:staff.id});
assert.equal(peerMark.employeeId,peer.id);
const order=await q("INSERT INTO kitchen_orders(table_number,items,status,token_status) VALUES (?,'[]','Saved','Closed')",[String(stamp)]);
const history=await call(chef.token,'get','kitchen/orders?dashboard=today');
assert(history.some(o=>o.id===order.insertId));
assert(!(await call(chef.token,'get','kitchen/orders')).some(o=>o.id===order.insertId));
for(const person of [chef,kitchen,waiter])await call(person.token,'get','kitchen/orders?dashboard=today');
await call(accountant.token,'get','accounts/summary');
await call(staff.token,'get','accounts/summary',null,403);
await call(cleaner.token,'get','housekeeping',null,403);
await call(housekeeping.token,'get','housekeeping');
await call(housekeeping.token,'get','hotel/room-blocks');
await call(housekeeping.token,'put','hotel/room-blocks/1',{status:'Cancelled'},403);
await call(cleaner.token,'get','hotel/room-blocks',null,403);
const {manager,receptionist}=people;
const note=await call(receptionist.token,'post','housekeeping/message',{roomNo:'123',message:'Fresh towels'});
assert.ok(note.id);
await call(housekeeping.token,'put','housekeeping/notifications/'+note.id+'/complete');
const ticket=await q("INSERT INTO kitchen_orders(table_number,entity_type,items,status,waiter_name) VALUES ('123','Table','[]','Pending','waiter')");
const path='kitchen/orders/'+ticket.insertId;
await call(waiter.token,'put',path,{status:'Ready'},403);
await call(kitchen.token,'put',path,{status:'Preparing'});
await call(chef.token,'put',path,{status:'Ready'});
const pickup='/api/waiter/orders/'+ticket.insertId+'/pickup';
const races=await Promise.all(Array.from({length:10},()=>request.patch(pickup).set('Authorization','Bearer '+waiter.token)));
assert.deepEqual(races.map(r=>r.status).sort(),[200,...Array(9).fill(409)]);
await call(waiter.token,'patch','waiter/orders/'+ticket.insertId+'/served');
assert.equal((await q("SELECT status FROM kitchen_orders WHERE id=?",[ticket.insertId]))[0].status,'Served');
console.log('PASS reception to housekeeping, kitchen to chef to waiter, one pickup out of ten');
// Duplicate names must not give access to another waiter's active visit.
await q("INSERT INTO users(name,email,role_id,password_hash,status) SELECT name,'other@example.invalid',role_id,'disabled','active' FROM users WHERE id=?",[waiter.id]);
const other=await session("other@example.invalid");
await q("INSERT INTO tokens(token_code,table_number,waiter_id,waiter_name,status) VALUES ('ownership-qa','123',?,'waiter','active')",[waiter.id]);
const owned=await q("INSERT INTO kitchen_orders(table_number,entity_type,items,status,waiter_name) VALUES ('123','Table','[]','Ready','waiter')");
const oid=owned.insertId;
for(const url of ['chef','chef/orders','waiter/orders/ready','kitchen/orders','kitchen/orders?dashboard=today']){
  for(const u of [waiter,other]){
    const list=await call(u.token,'get',url);
    assert.equal(list.some(x=>Number(x.id)===oid),u===waiter,url);
  }
}
for(const u of [waiter,other]){
  const board=await call(u.token,'get','waiter/live-board');
  assert.equal(board.find(x=>Number(x.id)===oid).isOwnedByCurrentWaiter,u===waiter);
}
await call(other.token,'patch','waiter/orders/'+oid+'/pickup',{},409);
await call(waiter.token,'patch','waiter/orders/'+oid+'/pickup');
for(const body of [{orderId:oid},{tableNumber:'123'},{tokenId:oid}]){
  await call(other.token,'post','waiter/release-lock',body);
  assert.ok((await q('SELECT picked_up_at FROM kitchen_orders WHERE id=?',[oid]))[0].picked_up_at);
}
await call(other.token,'patch','waiter/orders/'+oid+'/served',{},404);
await call(waiter.token,'patch','waiter/orders/'+oid+'/served');
const inbox=await call(admin,'post','notifications',{user_id:cleaner.id,user_role:'staff',title:'Private task',message:'Room 123'});
const visible=async u=>(await call(u.token,'get','notifications')).some(n=>Number(n.id)===inbox.id);
assert.equal(await visible(cleaner),true);
assert.equal(await visible(staff),false);
await call(chef.token,'delete','chef/notifications/'+inbox.id,null,404);
await call(chef.token,'post','chef/notifications',{user_role:'all',title:'Test'},403);
const ownAlert=await call(admin,'post','notifications',{user_id:chef.id,title:'Private chef alert'});
await call(chef.token,'delete','chef/notifications/'+ownAlert.id);
assert.equal((await q('SELECT id FROM notifications WHERE id=?',[ownAlert.id])).length,0);
await call(staff.token,'post','notifications/'+inbox.id+'/read');
await call(staff.token,'post','notifications/mark-all-read');
const readFlag=async()=>Number((await q('SELECT is_read FROM notifications WHERE id=?',[inbox.id]))[0].is_read);
assert.equal(await readFlag(),0);
await call(cleaner.token,'post','notifications/'+inbox.id+'/read');
assert.equal(await readFlag(),1);
console.log("PASS duplicate-name ownership, waiter locks, service, private inbox");
const task=await call(manager.token,'post','assignments',{task:'cleaning',staffName:'Same Name',assignedToId:cleaner.id,roomNumber:'123'});
assert.equal((await call(cleaner.token,'get','assignments')).length,1);
assert.equal((await call(staff.token,'get','assignments')).length,0);
assert.equal((await call(cleaner.token,'get','assignments/stats')).total,1);
assert.equal((await call(staff.token,'get','assignments/stats')).total,0);
await call(staff.token,'patch','assignments/'+task.id+'/status',{status:'Completed'},403);
await call(cleaner.token,'patch','assignments/'+task.id+'/status',{status:'In Progress'});
await call(cleaner.token,'patch','assignments/'+task.id+'/status',{status:'Completed'});
const role=await q("INSERT INTO roles (name,display_name) VALUES (?,?)",['custom'+stamp,'QA']);
const [perm]=await q("SELECT id FROM permissions WHERE module='accounts' AND action='read'");
const [emp]=await q('SELECT id FROM employees WHERE user_id=?',[staff.id]);
await call(admin,'put','employees/'+emp.id,{role:'custom'+stamp});
await call(login.body.token,'get','auth/me',null,401);
await call(staff.token,'get','auth/me',null,401);
const custom=(await session('staff'+stamp+'@example.test')).token;
for(const grants of [[perm.id],[]]){
 await call(admin,'put','roles/'+role.insertId+'/permissions',{permissionIds:grants});
 await call(custom,'get','accounts/summary',null,grants.length?200:403);
}
const [cleanEmp]=await q('select id from employees where user_id=?',[cleaner.id]);
await call(admin,'delete','employees/'+cleanEmp.id);
await call(cleaner.token,'get','auth/me',null,401);
console.log('passed',passed);
})().then(()=>process.exit(0)).catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,4));process.exit(1)})
