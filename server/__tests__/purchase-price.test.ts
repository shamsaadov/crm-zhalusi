import { test } from "node:test";
import assert from "node:assert/strict";
import { oldestFirstForPrice } from "../purchase-price";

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
