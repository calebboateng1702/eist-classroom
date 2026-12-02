import assert from "node:assert/strict";
import test from "node:test";
import { canManagePresentationOffering } from "./presentation-access";

test("global presentation managers can manage any active offering", () => {
  assert.equal(canManagePresentationOffering(["presentations.manage"], false), true);
});

test("assigned managers need a staff assignment for the selected offering", () => {
  const permissions = ["presentations.manage.assigned"];

  assert.equal(canManagePresentationOffering(permissions, true), true);
  assert.equal(canManagePresentationOffering(permissions, false), false);
});

test("view-only and student permissions cannot manage presentations", () => {
  assert.equal(
    canManagePresentationOffering(["presentations.view.assigned"], true),
    false,
  );
  assert.equal(
    canManagePresentationOffering(["presentations.submit.own"], true),
    false,
  );
});
