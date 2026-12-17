import test from "node:test";
import assert from "node:assert/strict";
import { cardReportPrice, creditReportPrice, priceChanged } from "./price.ts";

test("card price comes from the settings: net, or net + VAT with the total", () => {
  assert.deepEqual(cardReportPrice({ netPence: 350, vatOn: true, vatPct: 20 }), { reportPrice: "£3.50 + VAT (£4.20)", reportPricePence: 420 });
  assert.deepEqual(cardReportPrice({ netPence: 500, vatOn: false, vatPct: 20 }), { reportPrice: "£5.00", reportPricePence: 500 });
});

test("credit price has no pence; zero reads as free", () => {
  assert.deepEqual(creditReportPrice(520), { reportPrice: "£5.20 of credit", reportPricePence: null });
  assert.equal(creditReportPrice(0).reportPrice, "Free");
});

test("priceChanged: only when an expectation was sent and it differs", () => {
  assert.equal(priceChanged(undefined, null), false);
  assert.equal(priceChanged(420, { reportPrice: "x", reportPricePence: 420 }), false);
  assert.equal(priceChanged(420, { reportPrice: "x", reportPricePence: 350 }), true);
  assert.equal(priceChanged(420, { reportPrice: "x", reportPricePence: null }), true);
  assert.equal(priceChanged(420, null), true);
});
