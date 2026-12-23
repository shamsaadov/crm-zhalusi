import { test } from "node:test";
import assert from "node:assert/strict";
import { generalPriceItems, oldestFirstForPrice, orderWriteoffPricing } from "../purchase-price";

const last = (list: Parameters<typeof oldestFirstForPrice>[0]) => (oldestFirstForPrice(list).at(-1) as any).id;
const r = (id: string, date: string, createdAt: string, supplierId: string | null = "s") => ({ id, date, createdAt, supplierId });

test("побеждает самая поздняя закупка, в каком бы порядке ни пришли", () => {
  const a = r("old", "2026-01-06", "2026-01-06T10:00:00Z");
  const b = r("new", "2026-03-31", "2026-03-31T10:00:00Z");
  assert.equal(last([b, a]), "new");
  assert.equal(last([a, b]), "new");
});

test("в один день — внесённая позже", () => {
  assert.equal(last([r("b", "2026-03-31", "2026-03-31T12:00:00Z"), r("a", "2026-03-31", "2026-03-31T09:00:00Z")]), "b");
});

test("инвентаризация не перебивает цену закупки, но годится, если закупок нет", () => {
  const inv = r("inv", "2026-12-22", "2026-12-22T09:00:00Z", null);
  assert.equal(last([inv, r("buy", "2026-03-31", "2026-03-31T09:00:00Z")]), "buy");
  assert.equal(last([inv]), "inv");
});

test("исходный список не меняется", () => {
  const list = [r("b", "2026-02-01", "2026-02-01T00:00:00Z"), r("a", "2026-01-01", "2026-01-01T00:00:00Z")];
  oldestFirstForPrice(list);
  assert.equal(list[0].id, "b");
});

const it = (fabricId: string, quantity: number, price: number, orderId: string | null = null) => ({ fabricId, quantity, price, orderId });

test("заказ списывает купленное под него по своей цене, остальное — по последней закупке", () => {
  const price = orderWriteoffPricing([it("f", 100, 200), it("f", 5, 350, "A"), it("f", 50, 210)], "A");
  assert.deepEqual(price("f", 3), [{ quantity: 3, price: 350, own: true }]);
  assert.deepEqual(price("f", 4), [
    { quantity: 2, price: 350, own: true },
    { quantity: 2, price: 210, own: false },
  ]);
  assert.deepEqual(price("f", 1), [{ quantity: 1, price: 210, own: false }]);
});

test("закупка под чужой заказ цену не меняет, даже если она последняя", () => {
  const items = [it("f", 100, 200), it("f", 5, 350, "A")];
  assert.deepEqual(orderWriteoffPricing(items, "B")("f", 2), [{ quantity: 2, price: 200, own: false }]);
  assert.deepEqual(generalPriceItems(items).map((i) => i.price), [200]);
});

test("ткань покупали только под заказ — остаток идёт другим по этой цене", () => {
  assert.deepEqual(orderWriteoffPricing([it("f", 5, 350, "A")], "B")("f", 2), [{ quantity: 2, price: 350, own: false }]);
});

test("округление прихода до сотых не считается нехваткой; без закупок — ручная цена", () => {
  assert.equal(orderWriteoffPricing([it("f", 8.12, 300, "A"), it("f", 9, 200)], "A")("f", 8.1234).length, 1);
  assert.deepEqual(orderWriteoffPricing([], "A")("f", 2, 190), [{ quantity: 2, price: 190, own: false }]);
});
