import assert from "node:assert/strict";

export async function reviewEdits(page,base){
  const button=(name,scope=page)=>scope.getByRole("button",{name,exact:true}).filter({visible:true}).first();
  const field=name=>page.locator('[name="'+name+'"]:visible').first();
  async function save(label,method){
    const [r]=await Promise.all([
      page.waitForResponse(r=>r.request().method()===method && /\/api\/(inventory-masters|accounts)\//.test(r.url())),
      button(label).click()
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
  for(const [route,action,placeholder,create,edit] of [
    ["inventory/units","Add Unit","e.g. Kilogram","Add unit","Save changes"],
    ["inventory/categories","Add Category","e.g. Starters","Add category","Save"],
    ["accounts","Add Income","","Save Income","Update Entry"],
    ["accounts","Add Expense","","Save Expense","Update Entry"]
  ]){
    try{
      const value=action.replace("Add ","")+" QA";
      const input=()=>placeholder?page.getByPlaceholder(placeholder,{exact:true}):field("description");
      await page.goto(base+"/"+route,{waitUntil:"networkidle"});
      await button(action).click();
      await input().fill(value);
      if(action==="Add Unit")await page.getByPlaceholder("e.g. kg",{exact:true}).fill("qa");
      if(!placeholder)await field("amount").fill("525.75");
      await save(create,"POST");
      await page.reload({waitUntil:"networkidle"});
      if(!placeholder)await expand();
      const row=page.locator("tr:visible").filter({hasText:value}).first();
      await button("Edit",row).click();
      await page.waitForFunction(value=>[...document.querySelectorAll("input,textarea")].some(e=>e.value===value),value);
      assert.equal(await input().inputValue(),value);
      await input().fill(value+" revised");
      if(!placeholder)await field("amount").fill("625.75");
      await save(edit,"PUT");
      await page.reload({waitUntil:"networkidle"});
      if(!placeholder)await expand();
      const updated=page.locator("tr:visible").filter({hasText:value+" revised"}).first();
      await updated.waitFor();
      if(!placeholder)assert.match(await updated.innerText(),/625\.75/);
      console.log("PASS create, reload, edit and reopen",action);
    }catch(e){
      console.log(action,e.message.slice(0,240), (await page.locator("body").innerText()).slice(-190));
      failures.push(action);
    }
  }
  assert.deepEqual(failures,[]);
}
