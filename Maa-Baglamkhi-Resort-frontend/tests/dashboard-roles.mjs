// Run from the frontend root with NODE_ENV=test and DB_NAME_TEST=mbr_booking_<digits>.
// Use a disposable MySQL fixture with one active user per role. Requires Playwright Chromium.
import assert from 'node:assert/strict';
import { getRoleHome } from '../src/utils/roleHome.js';
import { build } from 'vite';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/../Maa-Baglamkhi-Resort-Backend/package.json');
if (process.env.NODE_ENV !== 'test' || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST)) throw Error('scratch only');
process.env.JWT_SECRET = crypto.randomUUID();
process.env.WHATSAPP_OUTBOUND_DISABLED = '1';
const db = require('./src/config/db'),
  {
    server
  } = require('./src/app'),
  jwt = require('jsonwebtoken');
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
process.env.VITE_API_BASE_URL = '/api';
process.env.VITE_BACKEND_ORIGIN = base;
const bundle = await build({
  configLoader: 'native',
  logLevel: 'error',
  build: {
    write: false
  }
});
const browser = await chromium.launch();
try {
  const [active] = await db.query("SELECT DISTINCT r.name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.status='active'");
  const roles = active.map(row=>row.name).filter(role=>!process.env.QA_CUSTOM_ONLY || role.startsWith('custom'));
  assert(roles.length);
  for (const role of roles) {
    let [rows] = await db.query('select u.id,u.session_version version,r.name role from users u join roles r on r.id=u.role_id where u.status=\'active\' and r.name=? order by u.id desc', [role]);
    const user = rows.find(x => x.version === 0) || rows[0];
    assert(user, 'Missing test user for ' + role);
    const token = jwt.sign(user, process.env.JWT_SECRET, {
      expiresIn: '5m'
    });
    const p = await browser.newPage({
      viewport: {
        width: 1440,
        height: 960
      }
    });
    const problems = [];
    await p.addInitScript(({
      token,
      role
    }) => {
      localStorage.setItem('token', token);
      localStorage.setItem('role', role);
      localStorage.setItem('name', 'QA');
    }, {
      token,
      role
    });
    await p.route('**/*', async r => {
      const u = new URL(r.request().url()),
        path = u.pathname;
      if (u.origin !== base) {
        if (path.includes('/api/')) problems.push('external ' + path);
        return r.abort();
      }
      if (path.startsWith('/api/') || path.startsWith('/socket.io')) return r.continue();
      const file = bundle.output.find(x => x.fileName === (path.startsWith('/assets/') ? path.slice(1) : 'index.html'));
      if (!file) return r.abort();
      await r.fulfill({
        body: file.code || file.source,
        contentType: path.endsWith('.js') ? 'application/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html'
      });
    });
    p.on('pageerror', e => problems.push(e.message.slice(0, 100)));
    p.on('response', r => {
      if (r.status() >= 400) problems.push(r.status() + ' ' + new URL(r.url()).pathname);
    });
    const url = getRoleHome(role);
    await p.goto(base + url, {
      waitUntil: 'networkidle'
    });
    if(url==='/profile') await p.waitForSelector('body:not(:empty)');
    else await p.waitForFunction(() => document.body.innerText.includes('Maa Baglamukhi Resort'), null, {
      timeout: 6000
    });
    if (await p.getByRole('button', {
      name: 'Refresh',
      exact: true
    }).count()) await p.getByRole('button', {
      name: 'Refresh',
      exact: true
    }).first().click({
      timeout: 2000
    });
    await p.waitForTimeout(350);
    assert.equal(new URL(p.url()).pathname, url);
    assert.equal(await p.locator('[role=alert]').count(), 0, role + ' dashboard warning');
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= 1440));
    await p.setViewportSize({
      width: 390,
      height: 844
    });
    await p.waitForTimeout(250);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
    if (role === 'waiter') {
      const calls = [];
      p.on('request', r => calls.push(new URL(r.url()).pathname));
      await p.goto(base + '/restaurant', {
        waitUntil: 'networkidle'
      });
      assert.equal(calls.filter(x => x === '/api/restaurant/payment-board').length, 1);
      assert(!calls.some(x => x.startsWith('/api/token/table/') || x.startsWith('/api/token/items/')));
    }
    if (process.env.QA_WORKSPACES === '1' && url !== '/profile') {
      const routes = {
        admin: ['/employees','/payroll','/settings','/backup-settings','/zk-attendance','/inventory','/inventory/items'],
        manager: ['/banquet','/attendance'],
        reception: ['/payment-desk','/hotel/guest','/hotel/booking-history','/hotel/guest'],
        accounts: ['/accounts','/accounts/bank-reconciliation'],
        housekeeping: ['/housekeeping','/housekeeping/notifications'],
        chef: ['/kitchen','/chef/inventory'],
        kitchen: ['/kitchen'],
        waiter: ['/my-attendance'],
        cleaner: ['/my-attendance','/profile'],
        staff: ['/my-attendance','/profile']
      };
      await p.setViewportSize({width:1440,height:960});
      for (const path of routes[role]) {
        await p.goto(base+path,{waitUntil:'networkidle'});
        if (path === '/payment-desk') {
          await p.getByPlaceholder('e.g. 42 or booking id').fill('PW'+Date.now());
          await p.getByRole('spinbutton').first().fill('12.50');
          await p.locator('select').filter({hasText:'Select method'}).selectOption({label:'Cash'});
          await p.getByRole('button',{name:'Capture Payment'}).click();
          await p.getByText('Payment captured.',{exact:true}).waitFor({timeout:5000});
        }
        if (path === '/payroll') {
          const name = 'qaeditor'+Date.now();
          const api = base+'/api/roles';
          const headers = {Authorization:'Bearer '+token};
          const created = await p.request.post(api,{headers,data:{name, display_name:name}});
          assert.equal(created.status(),201);
          const {role:probe} = await created.json();
          try {
            await p.reload({waitUntil:'networkidle'});
            await p.getByRole('button',{name:'Roles & Permissions'}).click({timeout:6000});
            const edit = p.getByRole('row').filter({hasText:name}).getByRole('button',{name:/Permissions/});
            await edit.click({timeout:6000});
            const dialog = p.getByRole('dialog');
            await dialog.getByRole('checkbox').first().check({timeout:5000});
            await dialog.getByRole('button',{name:'Save permissions'}).click();
            await dialog.waitFor({state:'detached',timeout:5000});
            const url = api+'/'+probe.id+'/permissions';
            const current = await (await p.request.get(url,{headers})).json();
            assert.equal(current.permissionIds.length,1);
            const stale = await p.request.put(url,{headers,data:{permissionIds:[],expectedPermissionIds:[]}});
            assert.equal(stale.status(),409);
            await edit.click({timeout:6000});
            assert.ok(await dialog.getByRole('checkbox').first().isChecked({timeout:5000}));
            await dialog.getByRole('button',{name:'Cancel'}).click();
            console.log('Verified permission save, reopen and stale edit');
          } finally {
            assert.ok((await p.request.delete(api+'/'+probe.id,{headers})).ok());
          }
        }
        const actual = new URL(p.url()).pathname;
        if(actual!==path) problems.push(path+' redirected to '+actual);
        if(!await p.locator('body').innerText()) problems.push(path+' empty');
        console.log(role,path,problems.join(', '));
      }
    }
    if (role !== 'admin') {
      for (const restricted of ['/settings','/payroll']) {
        await p.goto(base + restricted, {waitUntil:'networkidle'});
        assert.equal(new URL(p.url()).pathname, url, role+' redirect from '+restricted);
      }
      assert.equal(await p.getByRole('button',{name:'Roles & Permissions'}).count(),0);
      const denied = await p.evaluate(async token => {
        const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
        return Promise.all(['/api/roles/0/permissions','/api/salary/0/recalculate','/api/attendance/mark'].map(async (path,i) =>
          (await fetch(path,{method:i?'POST':'PUT',headers,body:'{}'})).status));
      },token);
      assert.deepEqual(denied,[403,403,403],role+' restricted writes');
      for (const path of ['/api/roles/0/permissions','/api/salary/0/recalculate','/api/attendance/mark']) {
        const index=problems.indexOf('403 '+path);
        if(index>=0) problems.splice(index,1);
      }
      console.log('DENIED',role,'settings, payroll, role changes, salary recalculation, attendance administration');
    }
    assert.deepEqual(problems, [], role + ' failed requests or browser errors');
    console.log('PASS', role);
    await p.close();
  }
} finally {
  await browser.close();
  server.close();
  await db.end();
}
