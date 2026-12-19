import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { performance } from "node:perf_hooks";
import { createTriageServer } from "../server.mjs";

const server = createTriageServer();
let url;
before(async () => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/triage`;
});
after(async () => {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

async function post(body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { code: response.status, data: await response.json() };
}

const manual = { code: 200, data: { status: "manual_review", topic: null, draft: null } };

for (const [label, body] of [
  ["empty", '{"text":""}'], ["spaces", '{"text":"  "}'],
  ["missing", "{}"], ["number", '{"text":123}'], ["null text", '{"text":null}'],
  ["array text", '{"text":[]}'], ["null body", "null"], ["broken JSON", "{"], ["empty body", ""],
]) {
  test(`invalid input: ${label}`, async () => {
    assert.deepEqual(await post(body), { code: 400, data: { status: "invalid_input" } });
  });
}

for (const [text, topic] of [["Где доставка?", "delivery"], ["Какая цена?", "pricing"], ["Здравствуйте!", "other"]]) {
  test(`ready: ${topic}`, async () => {
    const result = await post(JSON.stringify({ text }));
    assert.deepEqual(result, {
      code: 200,
      data: { status: "ready", topic, draft: "Спасибо за обращение. Уточним детали заявки." },
    });
  });
}

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`manual review: ${marker}`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text: marker })), manual);
  });
}

test("timeout returns manual review before the mock finishes", async () => {
  const start = performance.now();
  assert.deepEqual(await post(JSON.stringify({ text: "[timeout]" })), manual);
  // Allow for HTTP and CI scheduling overhead, but not the mock's 1200 ms delay.
  assert.ok(performance.now() - start < 1000);
});

test("a valid request still works after a timeout", async () => {
  await post(JSON.stringify({ text: "[timeout]" }));
  const result = await post(JSON.stringify({ text: "Доставка" }));
  assert.equal(result.data.status, "ready");
});
