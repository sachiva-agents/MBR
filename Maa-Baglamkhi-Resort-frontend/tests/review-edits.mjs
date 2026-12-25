import assert from "node:assert/strict";

export async function reviewEdits(page,base,profile){
  const button=(name,scope=page)=>scope.getByRole("button",{name,exact:true}).filter({visible:true}).first();
  const field=name=>page.locator('[name="'+name+'"]:visible').first();
  async function save(label,method,last=false){
    const [r]=await Promise.all([
      page.waitForResponse(r=>r.request().method()===method && /\/api\/(inventory-masters|zk|payment|assignments|backups|settings|employees|attendance|payroll|accounts|housekeeping|inventory|users|restaurant\/tables|restaurant\/menu)(?:\/|$|\?)/.test(r.url())),
      (last?page.getByRole("button",{name:label,exact:true}).filter({visible:true}).last():button(label)).click()
    ]);
    assert.ok(r.ok(),r.url()+" "+r.status()+" "+(await r.text()).slice(0,110));
    await page.waitForLoadState("networkidle");
  }
  async function expand(){
    await button("View Items").waitFor();
    const groups=page.getByRole("button",{name:"View Items",exact:true}).filter({visible:true});
    for(let i=await groups.count();i>0;i--)await groups.first().click();
  }
  const failures=[];
  const reload=()=>page.reload({waitUntil:"networkidle"});
  async function check(name,fn){
    try{await fn();console.log("PASS",name);}
    catch(error){console.log(name,error.message.slice(0,280),(await page.locator("body").innerText()).slice(-220));failures.push(name);}
  }
  async function settingsChecks(){
    await check("restaurant menu creation",async()=>{
      await page.goto(base+"/restaurant/add-menu-item",{waitUntil:"networkidle"});
      await page.getByPlaceholder("Item Name",{exact:true}).fill("QA Pepper Soup");
      await page.getByPlaceholder("Price",{exact:true}).fill("110");
      await save("Add","POST");
      await page.goto(base+"/inventory/menu-items",{waitUntil:"networkidle"});
      await page.getByText("QA Pepper Soup",{exact:true}).first().waitFor();
    });
    await check("payment desk",async()=>{
      await page.goto(base+"/payment-desk",{waitUntil:"networkidle"});
      await page.getByPlaceholder("e.g. 42 or booking id").fill("887");
      await page.locator('input[type="number"]:visible').first().fill("415.75");
      const cash=page.locator("select option").filter({hasText:/Cash/i}).first();
      await cash.locator("..").selectOption(await cash.getAttribute("value"));
      await save("Capture Payment","POST");
      await reload();
      await button("History").click();
      await page.locator("tr:visible").filter({hasText:"415.75"}).filter({hasText:/Cash/i}).first().waitFor();
    });
    await check("resort details",async()=>{
      await page.goto(base+"/resort-details",{waitUntil:"networkidle"});
      const fields={name:"QA Resort",address:"QA road",district:"Agar Malwa 465445",phone:"9999900311",
        email:"qa@example.invalid",website:"www.example.invalid",gstin:"23ABCDE1234F1Z1"};
      for(const [key,value] of Object.entries(fields))await field(key).fill(value);
      await save("Save changes","PUT");
      await reload();
      for(const [key,value] of Object.entries(fields))assert.equal(await field(key).inputValue(),value,key);
    });
    await check("pay settings",async()=>{
      await page.goto(base+"/settings",{waitUntil:"networkidle"});
      const half=page.locator("label").filter({hasText:/Half day/i}).locator("input");
      await half.fill("55");
      await save("Save settings","PUT");
      await reload();
      assert.equal(await half.inputValue(),"55");
    });
    await check("backup schedule settings",async()=>{
      await page.goto(base+"/backup-settings",{waitUntil:"networkidle"});
      const enabled=page.getByRole("checkbox",{name:/Scheduler enabled/i});
      await enabled.uncheck();
      await save("Save settings","PUT");
      await reload();
      assert.equal(await enabled.isChecked(),false);
    });
    await check("attendance machine registration and edit",async()=>{
      // Documentation address, no connection, time sync or device-user requests.
      await page.goto(base+"/zk-attendance",{waitUntil:"networkidle"});
      await button("Register machine").click();
      const name=page.getByPlaceholder("Front desk",{exact:true});
      await name.fill("QA Attendance");
      await page.getByPlaceholder("192.168.1.50",{exact:true}).fill("192.0.2.19");
      await page.getByPlaceholder("Device password",{exact:true}).fill("79583124");
      await save("Register machine","POST",true);
      await reload();
      await button("Edit").click();
      assert.equal(await name.inputValue(),"QA Attendance");
      await name.fill("QA Lobby");
      await save("Save changes","PUT");
      await reload();
      await page.getByText("QA Lobby",{exact:true}).first().waitFor();
    });
    await check("profile phone",async()=>{
      await page.goto(base+"/profile",{waitUntil:"networkidle"});
      const phone=page.getByPlaceholder("9876543210");
      await phone.fill("9999900312");
      await save("Save Number","PUT");
      await reload();
      assert.equal(await phone.inputValue(),"9999900312");
    });
    await check("profile password",async()=>{
      await page.goto(base+"/profile",{waitUntil:"networkidle"});
      await page.getByPlaceholder("Enter current password").fill(profile.current);
      await page.getByPlaceholder("Enter new password",{exact:true}).fill(profile.next);
      await page.getByPlaceholder("Re-enter new password",{exact:true}).fill(profile.next);
      await save("Update Password","POST");
      await profile.verify();
    });
  }
  if(process.env.QA_SETTINGS_ONLY){
    await settingsChecks();
    assert.deepEqual(failures,[]);
    return;
  }
  await check("restaurant table",async()=>{
    await page.goto(base+"/restaurant",{waitUntil:"networkidle"});
    await button("Add Table").click();
    for(const [hint,value] of [["Enter Table No","887"],["Floor","2"],["Section","North"],["Seat Count","6"]]){
      await page.getByPlaceholder(hint,{exact:true}).fill(value);
    }
    await save("Add","POST");
    await reload();
    await page.getByText(/887/).first().waitFor();
  });
  await check("restaurant room",async()=>{
    await page.goto(base+"/restaurant/room-items",{waitUntil:"networkidle"});
    await save("Add Room","POST");
    // Vacant rooms contribute to the property count but have no service card.
    await reload();
    await page.getByText("Total rooms in the property",{exact:true}).locator("..").filter({hasText:/1/}).waitFor();
  });
  await check("staff user",async()=>{
    const email="staff-qa@example.invalid";
    await page.goto(base+"/user",{waitUntil:"networkidle"});
    await button("Add New User").click();
    await field("name").fill("QA Staff");
    await field("email").fill(email);
    await field("password").fill(crypto.randomUUID()+"Aa1!");
    await field("role").selectOption("staff");
    await save("Create User","POST");
    async function edit(){
      await reload();
      await page.getByPlaceholder("Search users by name, email or role...").fill(email);
      await button("Edit",page.locator("tr:visible").filter({hasText:email})).click();
      assert.equal(await field("email").inputValue(),email);
    }
    await edit();
    await field("name").fill("Revised Staff");
    await save("Update User","PUT");
    await edit();
    assert.equal(await field("name").inputValue(),"Revised Staff");
  });
  const labelled=text=>page.locator("label:visible").filter({hasText:text}).locator("..").locator("input,select").first();
  const staffName="QA Reception";
  async function chooseStaff(select){
    const option=select.locator("option").filter({hasText:staffName}).first();
    await option.waitFor({state:"attached"});
    await select.selectOption(await option.getAttribute("value"));
  }
  await check("employee",async()=>{
    await page.goto(base+"/employees",{waitUntil:"networkidle"});
    await button("New Employee").click();
    await labelled(/^Name/).fill(staffName);
    await labelled(/^Email/).fill("reception-qa@example.invalid");
    await labelled(/^Role/).selectOption("staff");
    await labelled(/^Base salary/).fill("15000");
    await labelled(/^Login password/).fill(crypto.randomUUID()+"Aa1!");
    await save("Create Employee","POST");
    async function edit(){
      await reload();
      await button("Edit",page.locator("tr:visible").filter({hasText:staffName})).click();
      await button("Save Changes").waitFor();
    }
    await edit();
    assert.equal(await labelled(/^Role/).inputValue(),"staff");
    await labelled(/^Base salary/).fill("15500");
    await labelled(/^Phone/).fill("9999900112");
    await save("Save Changes","PATCH");
    await edit();
    assert.equal(Number(await labelled(/^Base salary/).inputValue()),15500);
    assert.equal(await labelled(/^Phone/).inputValue(),"9999900112");
  });
  await check("manual attendance",async()=>{
    await page.goto(base+"/attendance",{waitUntil:"networkidle"});
    await button("Add Manual Entry").click();
    await chooseStaff(page.locator("#employeeId"));
    await page.locator("#checkIn").fill("09:00");
    await page.locator("#checkOut").fill("17:30");
    await save("Submit","POST");
    await reload();
    await page.locator("tr:visible").filter({hasText:staffName}).filter({hasText:/09:00|9:00/}).first().waitFor();
  });
  await check("salary payment",async()=>{
    await page.goto(base+"/payroll",{waitUntil:"networkidle"});
    await chooseStaff(labelled(/^Employee$/));
    assert.equal(Number(await labelled(/^Basic Salary/).inputValue()),15500);
    await labelled(/^Allowances/).fill("500");
    await labelled(/^Deductions/).fill("125");
    await save("Create Payment","POST");
    await reload();
    await page.locator("tr:visible").filter({hasText:staffName}).filter({hasText:/15,?875/}).first().waitFor();
  });
  await check("assignment edit",async()=>{
    await page.goto(base+"/assignments",{waitUntil:"networkidle"});
    await page.getByText("Select Staff",{exact:true}).first().click();
    await page.getByRole("option",{name:/QA Reception/}).click();
    await page.getByText("Select Room",{exact:true}).first().click();
    await page.getByRole("option",{name:/889/}).click();
    await field("due_time").fill("16:00");
    const task=page.getByPlaceholder("Task",{exact:true});
    await task.fill("QA towels");
    await save("Assign Task","POST");
    await reload();
    await button("Edit",page.locator("tr:visible").filter({hasText:"QA towels"})).click();
    assert.equal(await task.inputValue(),"QA towels");
    assert.equal(await field("due_time").inputValue(),"16:00");
    await field("due_time").fill("17:15");
    await task.fill("QA extra towels");
    await save("Update Task","PUT");
    await reload();
    await page.locator("tr:visible").filter({hasText:"QA extra towels"}).filter({hasText:"17:15"}).filter({hasText:staffName}).first().waitFor();
  });
  if(process.env.QA_OPERATIONS_ONLY){await settingsChecks();assert.deepEqual(failures,[]);return;}
  for(const [route,action,placeholder,create,edit] of [
    ["inventory/units","Add Unit","e.g. Kilogram","Add unit","Save changes"],
    ["inventory/categories","Add Category","e.g. Starters","Add category","Save"],
    ["inventory/vendors","Add Vendor","e.g. Sharma Traders","Add vendor","Save changes"],
    ["inventory/stock-categories","Add Category","e.g. Vegetables, Dairy, Spices","Add category","Save"],
    ["inventory/purchases","New Purchase","e.g. PO-001","Create order","Save changes"],
    ["inventory/items","Add Item","e.g. Onion","Add item","Save changes"],
    ["inventory/menu-items","Add Menu Item","e.g. Butter Chicken","Add item","Save changes"],
    ["accounts","Add Income","","Save Income","Update Entry"],
    ["accounts","Add Expense","","Save Expense","Update Entry"]
  ]){
    try{
      const value=action.replace("Add ","")+" QA";
      const input=()=>placeholder?page.getByPlaceholder(placeholder,{exact:true}):field("description");
      await page.goto(base+"/"+route,{waitUntil:"networkidle"});
      await button(action).click();
      await input().fill(value);
      if(action==="New Purchase"){
        await page.locator('input[type="date"]:visible').last().fill("2031-08-14");
        await labelled(/^Vendor \*/).selectOption("Vendor QA revised");
        await page.getByPlaceholder("e.g. Rice").fill("QA Rice");
        await page.getByPlaceholder("0",{exact:true}).fill("12");
        await page.getByPlaceholder("kg / pcs / ltr").fill("kg");
        const rate=page.getByPlaceholder("0.00",{exact:true});
        await rate.fill("-1");
        await button(create).click();
        await page.getByText(/Enter a non-negative rate/).waitFor();
        await rate.fill("75");
      }
      if(action==="Add Item")await page.getByPlaceholder("0",{exact:true}).first().fill("10");
      if(action==="Add Menu Item")await page.getByPlaceholder("0",{exact:true}).first().fill("125");
      if(action==="Add Unit")await page.getByPlaceholder("e.g. kg",{exact:true}).fill("qa");
      if(!placeholder)await field("amount").fill("525.75");
      await save(create,"POST");
      await page.reload({waitUntil:"networkidle"});
      if(!placeholder)await expand();
      const row=page.locator("tr:visible").filter({hasText:value}).first();
      await button(route==="inventory/stock-categories"?"Edit category":"Edit",row).click();
      await page.waitForFunction(value=>[...document.querySelectorAll("input,textarea")].some(e=>e.value===value),value);
      assert.equal(await input().inputValue(),value);
      if(action==="New Purchase"){
        assert.equal(await page.getByPlaceholder("e.g. Rice").inputValue(),"QA Rice");
        const date=page.locator('input[type="date"]:visible').last();
        assert.equal(await date.inputValue(),"2031-08-14");
        await date.fill("");
      }
      await input().fill(value+" revised");
      if(!placeholder)await field("amount").fill("625.75");
      await save(edit,"PUT");
      await page.reload({waitUntil:"networkidle"});
      if(!placeholder)await expand();
      const updated=page.locator("tr:visible").filter({hasText:value+" revised"}).first();
      await updated.waitFor();
      if(action==="New Purchase"){
        assert.match(await updated.innerText(),/QA Rice.*900\.00/s);
        await button("Edit",updated).click();
        await page.waitForFunction(v=>Array.from(document.querySelectorAll("input")).some(i=>i.value===v),value+" revised");
        assert.equal(await page.locator('input[type="date"]:visible').last().inputValue(),"");
      }
      if(!placeholder)assert.match(await updated.innerText(),/625\.75/);
      console.log("PASS create, reload, edit and reopen",route,action);
    }catch(e){
      console.log(action,e.message.slice(0,240), (await page.locator("body").innerText()).slice(-190));
      failures.push(action);
    }
  }
  await check("chef issue and partial return",async()=>{
    await page.goto(base+"/inventory/chef-issues",{waitUntil:"networkidle"});
    await button("New Issue").click();
    const option=page.locator("form select option").filter({hasText:"Item QA revised"}).first();
    await option.waitFor({state:"attached"});
    await option.locator("..").selectOption(await option.getAttribute("value"));
    await page.getByPlaceholder("e.g. Ramesh Kumar").fill("QA Chef");
    await page.getByPlaceholder("e.g. 2",{exact:true}).fill("3");
    await page.getByPlaceholder("kg / ltr / pcs").fill("kg");
    await page.getByPlaceholder("e.g. Lunch prep / Banquet / Daily cooking").fill("QA lunch");
    await save("Issue Item","POST");
    await reload();
    await button("Return",page.locator("tr:visible").filter({hasText:"QA Chef"})).click();
    await page.getByPlaceholder("e.g. 2",{exact:true}).filter({visible:true}).last().fill("1");
    await save("Confirm Return","PUT");
    await page.goto(base+"/inventory/items",{waitUntil:"networkidle"});
    await button("Edit",page.locator("tr:visible").filter({hasText:"Item QA revised"})).click();
    assert.equal(Number(await page.locator('input[placeholder="0"]:disabled').inputValue()),8);
  });
  const today = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  for(const [create,update,fields,amount] of [
    ["Add Petty Cash","Update Petty Cash",{entryDate:today,category:"Travel",description:"QA Taxi",amount:525},"amount"],
    ["Save GST Record","Update GST Record",{filingPeriod:"Dec-2026",taxableAmount:10500,gstCollected:525,gstPaid:100},"gstPaid"],
    ["Add Vendor Payment","Update Vendor Payment",{vendorName:"QA Supplies",paymentDate:today,amount:525},"amount"],
    ["Create PO","Update PO",{poNumber:"QA-001",vendorName:"QA Supplies",orderDate:today,totalAmount:525},"totalAmount"],
    ["Add Payroll","Update Payroll",{staffName:"QA Employee",payrollMonth:"Dec-2026",notes:"QA shift",status:"Draft",attendanceDays:23,baseSalary:18000,allowance:525},"allowance"],
    ["Add Profit Entry","Update Profit Entry",{entryDate:today,incomeAmount:5000,expenseAmount:525},"expenseAmount"]
  ]){
    try{
      async function open(){
        await page.goto(base+"/accounts?view=modules",{waitUntil:"networkidle"});
        await button(create).click();
        await field(amount).waitFor();
      }
      async function reopen(values){
        await open();
        const rows=page.locator("tr:visible");
        await button("Edit",create==="Add Payroll"?rows.filter({hasText:fields.staffName}):rows).click();
        await button(update).waitFor();
        for(const [key,value] of Object.entries(values)){
          const actual=await field(key).inputValue();
          assert.equal(typeof value==="number"?Number(actual):actual,value,key+" reopened as "+actual);
        }
      }
      await open();
      for(const [key,value] of Object.entries(fields))if(key!=="status")await field(key).fill(String(value));
      async function rejectNegative(label,method){
        const writes=[];
        const track=req=>{if(req.method()===method && req.url().includes("/api/accounts/"))writes.push(req.url());};
        page.on("request",track);
        try{
          await field(amount).fill("-1");
          await page.getByRole("button",{name:label,exact:true}).filter({visible:true}).last().click();
          await page.locator('[name="'+amount+'"][aria-invalid="true"]:visible').waitFor();
          assert.deepEqual(writes,[]);
        }finally{page.off("request",track);}
      }
      await rejectNegative(create,"POST");
      await field(amount).fill(String(fields[amount]));
      await save(create,"POST",true);
      await reopen(fields);
      await rejectNegative(update,"PUT");
      await field(amount).fill("625.75");
      if(create==="Add Payroll"){
        Object.assign(fields,{attendanceDays:24,notes:"QA revised",payrollMonth:"Nov-2026"});
        for(const k of ["attendanceDays","notes","payrollMonth"])await field(k).fill(String(fields[k]));
      }
      await save(update,"PUT");
      await reopen({...fields,[amount]:625.75});
      console.log("PASS create, reload, edit and reopen",create);
    }catch(e){
      console.log(create,e.message.slice(0,260),(await page.locator("body").innerText()).slice(-180));
      failures.push(create);
    }
  }
  await settingsChecks();
  assert.deepEqual(failures,[]);
}
