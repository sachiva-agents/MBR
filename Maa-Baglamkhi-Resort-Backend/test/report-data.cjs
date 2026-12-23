// Only seed the scratch schema created by role-runner.
module.exports=async function seed(db,post){
  const [[{schema}]]=await db.query("SELECT DATABASE() AS `schema`");
  if(!/^mbr_booking_\d+$/.test(schema)||schema!==process.env.DB_NAME_TEST||process.env.DB_HOST!=="127.0.0.1")throw Error("Disposable database required");
  async function add(table,fields){
    const [r]=await db.query("INSERT INTO ?? SET ?",[table,fields]);
    return r.insertId;
  }
  const date="2031-08-11",created_at=date+" 12:00:00",room_number="301";
  const category_id=await add("room_categories",{name:"QA Suite",slug:"qa-suite"});
  const room_id=await add("rooms",{room_number,category_id});
  const booking_id=await add("bookings",{booking_code:"QA-301",check_in:date,check_out:"2031-08-13",status:"checked_out",adults:2,children:1,total_guests:3,total_rooms:1,subtotal:4000,tax_amount:200,total_amount:4200,advance_amount:1000,balance_amount:0,created_at});
  await add("booking_rooms",{booking_id,room_id,category_id,rate_per_night:2000,nights:2,room_charge:4000,total:4000,adults:2,children:1});
  const second=await add("rooms",{room_number:"302",category_id});
  for(const [start,end,charges] of [[1,3,[4000,2000]],[4,5,[3000]]]){
    const id=await add("bookings",{booking_code:"QA-SEP-"+start,check_in:"2031-09-0"+start,check_out:"2031-09-0"+end,
      status:"checked_out",adults:2,total_guests:2,total_rooms:charges.length,total_amount:charges.reduce((a,b)=>a+b,0),created_at:"2031-09-01 12:00:00"});
    for(const [i,total] of charges.entries())await add("booking_rooms",{booking_id:id,room_id:i?second:room_id,
      category_id,rate_per_night:total/(end-start),nights:end-start,room_charge:total,total,adults:1});
  }
  const first_name="QA Visitor";
  const guest_profile_id=await add("guest_profiles",{first_name,phone:"9999900301"});
  await add("booking_guests",{first_name,guest_profile_id,booking_id,is_primary:1});
  await add("guest_reviews",{guest_profile_id,booking_id,overall_rating:4,review_title:"QA Review",is_published:1,created_at,published_at:created_at});
  await add("hk_completed_cleaning_logs",{room_no:room_number,assignee:"QA Cleaner",completed_at:created_at,final_status:"Vacant Clean"});
  await add("maintenance_requests",{room_id,room_number,request_type:"Plumbing",description:"Tap",cost:250,created_at});
  await add("inventory",{name:"QA Tea",stock:25,unit:"kg",price:125.5,reorder_point:5,created_at});
  const order_id=await add("orders",{table_number:"Parcel",entity_type:"Takeaway",status:"completed",total_amount:105,created_at});
  await add("order_items",{order_id,name:"QA Tea",quantity:2,unit_price:50,total:100,created_at});
  await add("bills",{order_id,table_number:"Parcel",entity_type:"Takeaway",total:105,paid_amount:105,payment_status:"paid",created_at});
  await add("bills",{table_number:"T301",entity_type:"Table",total:525,paid_amount:0,payment_status:"unpaid",created_at});
  await add("restaurant_item_action_requests",{table_number:"T301",action_type:"void",reason:"QA duplicate",status:"approved",created_at});
  await add("petty_cash_entries",{entry_date:date,entry_type:"Out",category:"Supplies",description:"Soap",amount:50});
  await add("invoices",{payment_status:"paid",booking_id,invoice_no:"QA-INV-301",date,invoice_date:date,customer_name:first_name,total:4200,total_amount:4200,final_total:4200,paid_amount:4200,balance:0,created_at});
  for(const [name,amount,payment_type] of [["Cash",1000,"advance"],["UPI",3300,"balance"],["UPI",100,"refund"]]){
    await db.query("INSERT IGNORE INTO payment_methods(name,code) VALUES (?,?)",[name,name.toLowerCase()]);
    const [[m]]=await db.query("SELECT id FROM payment_methods WHERE name=?",[name]);
    await add("payments",{booking_id,amount,payment_method_id:m.id,payment_type,status:"completed",created_at,entry_date:date});
  }
  await post("accounts/income",{date,description:"QA laundry",amount:125.75,paymentMode:"Cash",department:"Hotel"});
};
