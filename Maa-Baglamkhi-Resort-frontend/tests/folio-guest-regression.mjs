// Run from the frontend root with node tests/folio-guest-regression.mjs.
// Mount the real Hotel routes in Chromium with deterministic booking and ledger responses.
import { build } from 'vite';
import { chromium } from 'playwright';
const id = process.cwd().replaceAll('\\', '/') + '/qa.jsx';
const bundle = await build({
  configLoader: 'native',
  logLevel: 'error',
  plugins: [{
    name: 'qa',
    resolveId(x) {
      if (x === id) return id;
    },
    load(x) {
      if (x === id) return `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import Hotel from './src/pages/Hotel';
import API from './src/api';
const discount = location.search.includes('discount');
const booking = {
  bookingId: 6,
  guest_name: 'QA Guest',
  check_in: '2026-12-16',
  check_out: '2026-12-17',
  paidAmount: 6100,
  totalAmount: 15750,
  rooms: [{
    total: 15000,
    tariff: 15000,
    gst: 5,
    roomNumber: 101
  }]
};
API.get = async path => ({
  data: path.includes('all-bookings') ? [{
    ...booking,
    rooms: '101'
  }] : path.includes('full-booking') ? booking : path.includes('totals') ? {
    charges: 24000,
    discounts: discount ? 400 : 0,
    tax: 750,
    payments: 6100,
    netAmount: discount ? 18250 : 18650
  } : path.includes('folio') ? ['Extra Charge', 'Room Charge', 'Discount'].slice(0, discount ? 3 : 2).map((entry_type, i) => ({
    id: i,
    entry_date: '2026-12-16',
    entry_type,
    description: 'QA' + i,
    amount: [8000, 1000, 400][i]
  })) : path.includes('invoice') ? {
    id: 6
  } : []
});
function App() {
  window.go = useNavigate();
  return <Routes><Route path="/hotel/*" element={<Hotel />} /></Routes>;
}
createRoot(document.body).render(<MemoryRouter initialEntries={['/hotel/guest']}><App /></MemoryRouter>);
`;
    }
  }],
  build: {
    write: false,
    rollupOptions: {
      input: id
    }
  }
});
const browser = await chromium.launch();
try {
  for (const discounted of [false, true]) {
    const p = await browser.newPage();
    p.setDefaultTimeout(2500);
    p.on('pageerror', e => console.log(e.message));
    await p.route('**/*', r => r.fulfill({
      contentType: 'text/html',
      body: '<body></body>'
    }));
    await p.goto('http://localhost/' + (discounted ? '?discount' : ''));
    await p.addScriptTag({
      type: 'module',
      content: bundle.output.find(x => x.isEntry).code
    });
    await p.locator('h2', {
      hasText: 'New Booking'
    }).first().waitFor();
    for (const route of ['booking-history', 'guest', 'booking-history']) {
      await p.evaluate(x => window.go('/hotel/' + x), route);
      await p.locator('h2', {
        hasText: route === 'guest' ? 'New Booking' : 'All Bookings'
      }).first().waitFor();
      console.log(route, 'passed');
    }
    const total = discounted ? '24,350' : '24,750';
    const balance = discounted ? '18,250' : '18,650';
    await p.getByTitle('Guest folio', {
      exact: true
    }).click();
    await p.getByText('Total Charges (incl. GST, after discount)', {
      exact: true
    }).nth(1).waitFor();
    const summary = await p.locator('body').innerText();
    if (summary.split(total).length < 3 || summary.split(balance).length < 3) throw Error(summary);
    await p.keyboard.press('Escape');
    await p.getByTitle('View details', {
      exact: true
    }).click({
      force: true
    });
    await p.getByText('Generate Invoice', {
      exact: true
    }).first().waitFor();
    const details = await p.locator('body').innerText();
    for (const amount of [total, balance, discounted ? '8,600' : '9,000']) if (!details.includes(amount + '.00')) throw Error(details);
    await p.getByText('Generate Invoice', {
      exact: true
    }).first().click({
      force: true
    });
    await p.getByText('Balance', {
      exact: true
    }).last().waitFor();
    const invoice = (await p.locator('body').innerText()).split('Payment Summary').at(-1);
    if (!invoice.includes(total + '.00') || !invoice.includes('Balance' + balance + '.00') || discounted && !invoice.includes('-' + String.fromCharCode(8377) + '400.00')) throw Error(invoice);
    console.log('Verified', total, balance);
    await p.close();
  }
} finally {
  await browser.close();
}
