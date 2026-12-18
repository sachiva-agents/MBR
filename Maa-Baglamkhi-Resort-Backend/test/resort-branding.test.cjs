const assert = require("node:assert/strict");
const test = require("node:test");
const profiles = require("../src/models/ResortProfilesModel");
const { ThermalPrintService, buildPaymentReceipt, buildKOTReceipt } = require("../src/services/ThermalPrintService");
const { RestaurantPrintService } = require("../src/services/RestaurantPrintService");
const { KitchenPrintService } = require("../src/services/KitchenPrintService");
const { printQueue } = require("../src/services/PrintQueue");

test("restaurant and kitchen use the current resort name", async t => {
  let name = "Orchid Court";
  t.mock.method(profiles, "displayName", async () => name);
  const printed = [];
  t.mock.method(ThermalPrintService, "printReceipt", async (_, data) => {
    printed.push(buildPaymentReceipt(data));
    return { success: true };
  });
  t.mock.method(ThermalPrintService, "printKOT", async data => {
    printed.push(buildKOTReceipt(data));
    return { success: true };
  });
  t.mock.method(printQueue, "enqueue", async (_, data) => printed.push(data.hotelName));
  await RestaurantPrintService.autoPrintRestaurantBill({ total: 25 });
  await RestaurantPrintService.printBill({ total: 25 });
  assert.equal(printed[0], name);
  assert.ok(printed[1].includes(name));
  name = "Valley Inn";
  await KitchenPrintService.printKOT({ hotelName: "Stale", items: [] });
  assert.ok(printed[2].includes(name));
  assert.ok(!printed[2].includes("Stale"));
});
