import { test } from "node:test";
import assert from "node:assert/strict";
import { componentQty, fabricQtyM2, netAreaM2, workshopCost } from "../../shared/materials";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("рулонная ткань: припуски по умолчанию 6 и 20 см", () => {
  close(fabricQtyM2(50, 130, "roll"), (56 * 150) / 10000);
});

test("зебра: двойная высота плюс припуск", () => {
  close(fabricQtyM2(50, 130, "zebra"), (56 * 280) / 10000);
});

test("припуски из системы, ноль — без припуска", () => {
  close(fabricQtyM2(50, 130, "roll", { fabricWidthAllowanceCm: "0", fabricHeightAllowanceCm: "0" }), netAreaM2(50, 130));
  close(fabricQtyM2(50, 130, "roll", { fabricWidthAllowanceCm: "4", fabricHeightAllowanceCm: null }), (54 * 150) / 10000);
});

test("пустые размеры — нет расхода", () => {
  assert.equal(fabricQtyM2(0, 130, "zebra"), 0);
});

test("работа цеха: по умолчанию 150, из системы — своё", () => {
  assert.equal(workshopCost(null), 150);
  assert.equal(workshopCost({ workshopCost: "200.00" }), 200);
  assert.equal(workshopCost({ workshopCost: "0" }), 0);
});

test("комплектующие: метры по ширине/высоте, штуки как есть", () => {
  close(componentQty(50, 130, "пм", { quantity: "2", sizeSource: "height", sizeMultiplier: "1" }), 2.6);
  close(componentQty(50, 130, "М", { quantity: "1", sizeSource: null, sizeMultiplier: "1.5" }), 0.75);
  assert.equal(componentQty(50, 130, "шт", { quantity: "3", sizeSource: "width" }), 3);
});
