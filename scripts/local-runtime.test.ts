import { test } from "node:test";
import assert from "node:assert/strict";
import { runtimeModel, ollamaUrl } from "../src/lib/localRuntime";
import { analysisExpired } from "../src/lib/analysisError";
import { conflictReview, startingTab } from "../src/components/WorkspaceTabs";

test("local AI is the default and hosted access requires an explicit selection", () => {
  assert.equal(runtimeModel(), "qwen3-vl:2b-instruct");
  assert.equal(runtimeModel("ollama", "  small  "), "small");
  assert.equal(runtimeModel("cursor"), undefined);
  assert.throws(() => runtimeModel("ollama", "model:cloud"));
});

test("the model endpoint cannot be redirected by a port setting", () => {
  assert.equal(ollamaUrl(), "http://127.0.0.1:11434/api/chat");
  for (const value of ["0", "99999", "123@host", "80/path", "example.org"]) {
    assert.throws(() => ollamaUrl(value));
  }
});

test("consultants land on the map while the client starts on the story", () => {
  assert.equal(startingTab(null, false, true), "map");
  assert.equal(startingTab(null, false, false), "diagnosis");
  assert.equal(startingTab("sources", false, false), "sources");
  assert.equal(startingTab(null, true, true), "simple");
  assert.equal(startingTab("history", true, true), "simple");
  assert.equal(startingTab("sources", true, true), "simple");
});


test("refreshing during a slow diagnosis does not mark a live job interrupted", () => {
  const started = new Date(0);
  assert.equal(analysisExpired(started, 38_000), false);
  assert.equal(analysisExpired(started, 240_000), false);
  assert.equal(analysisExpired(started, 13 * 60_000), true);
  assert.equal(analysisExpired(null), true);
});

test("a draft with fewer conflicts links back to the prior evidence", () => {
  const prior = {
    number: 2, href: "/clients/demo?version=2", current: false, preview: false,
    lines: [], status: "approved", createdAt: "", triggeredBy: "", triggerTitle: null,
    stats: { steps: 8, problems: 4, contradictions: 3, manual: 2 },
  };
  assert.equal(conflictReview([prior], 3, 0)?.href, "/clients/demo?version=2&tab=conflicts");
  assert.equal(conflictReview([prior], 3, 3), null);
  assert.equal(conflictReview([], 1, 0), null);
});

test("replaced conflicts with the same count still trigger prior-version review", () => {
  const prior = {
    number: 2, href: "/clients/demo?version=2", current: false, preview: false,
    lines: [], status: "approved", createdAt: "", triggeredBy: "", triggerTitle: null,
    stats: { steps: 8, problems: 4, contradictions: 2, manual: 2, conflictTopics: ["Quote turnaround", "Discount approval"] },
  };
  const replaced = conflictReview([prior], 3, 2, ["Quote turnaround", "Delivery schedule"], ["c2"]);
  assert.ok(replaced);
  assert.equal(replaced.replaced, true);
  assert.deepEqual(replaced.droppedTopics, ["Discount approval"]);
  assert.equal(replaced.href, "/clients/demo?version=2&tab=conflicts");
  assert.equal(conflictReview([prior], 3, 2, ["quote turnaround", "discount approval"], []), null);
});
