import assert from "node:assert/strict";
import test from "node:test";
import { splitByAmount } from "../src/domain/split-by-amount.ts";

test("accepts unequal shares that match the total", () => {
  assert.deepEqual(
    splitByAmount(10000, [
      { userId: "bob", shareCents: 7000 },
      { userId: "alice", shareCents: 3000 },
    ]),
    [
      { userId: "alice", shareCents: 3000 },
      { userId: "bob", shareCents: 7000 },
    ],
  );
});

test("rejects shares above or below the total", () => {
  for (const amount of [9999, 10001]) {
    assert.throws(
      () => splitByAmount(10000, [{ userId: "alice", shareCents: amount }]),
      /add up/,
    );
  }
});

test("rejects invalid participants and shares", () => {
  for (const shares of [
    [],
    [{ userId: "", shareCents: 100 }],
    [{ userId: " ", shareCents: 100 }],
    [{ userId: "alice", shareCents: -100 }],
    [{ userId: "alice", shareCents: 0.5 }],
    [{ userId: "alice", shareCents: NaN }],
    [{ userId: "alice", shareCents: Infinity }],
    [{ userId: "alice", shareCents: Number.MAX_SAFE_INTEGER + 1 }],
    [{ userId: "alice", shareCents: 50 }, { userId: "alice", shareCents: 50 }],
  ]) {
    assert.throws(() => splitByAmount(100, shares));
  }
});

test("rejects invalid totals", () => {
  for (const total of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() =>
      splitByAmount(total, [{ userId: "alice", shareCents: 100 }]),
    );
  }
});

test("accepts zero shares and returns independent objects", () => {
  const shares = [
    { userId: "bob", shareCents: 0 },
    { userId: "alice", shareCents: 100 },
  ];
  const result = splitByAmount(100, shares);
  result[0].shareCents = 0;
  assert.equal(shares[0].userId, "bob");
  assert.equal(shares[1].shareCents, 100);
});

test("handles maximum safe totals and rejects oversized sums", () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(
    splitByAmount(max, [{ userId: "alice", shareCents: max }])[0].shareCents,
    max,
  );
  assert.throws(() =>
    splitByAmount(max, [
      { userId: "alice", shareCents: max },
      { userId: "bob", shareCents: max },
    ]),
  );
});
