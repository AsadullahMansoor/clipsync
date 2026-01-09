import test from "node:test";
import assert from "node:assert/strict";
import { Library } from "../src/store.ts";
test("history ignores blank, duplicate and oversized clipboard text", () => {
  const l = new Library(":memory:");
  assert.equal(l.enabled, false);
  l.enabled = true;
  assert.equal(l.enabled, true);
  for (const text of ["", "  ", "a".repeat(50001)])
    assert.equal(l.capture(text), false);
  assert.ok(l.capture("don't run --"));
  assert.equal(l.capture("don't run --"), false);
  assert.equal(l.list().length, 1);
});
test("editing moves a clip between workspaces and preserves the original text", () => {
  const l = new Library(":memory:");
  l.capture("  foo");
  const [clip] = l.list();
  l.save({ ...clip, space: "Dev", kind: "Code", pinned: 1 });
  assert.deepEqual(
    { ...l.list()[0], updated: 0 },
    { ...clip, space: "Dev", kind: "Code", pinned: 1, updated: 0 },
  );
  assert.throws(() => l.save({ ...clip, body: "" }));
  l.remove(clip.id);
  assert.deepEqual(l.list(), []);
});
test("pinned items survive the Inbox limit", () => {
  const l = new Library(":memory:");
  l.capture("keep");
  l.save({ ...l.list()[0], pinned: 1 });
  for (let i = 0; i < 310; i++) l.capture(String(i));
  assert.equal(l.list().length, 301);
  assert.ok(l.list().some((c) => c.body === "keep"));
});
