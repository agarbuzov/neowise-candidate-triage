import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];

// Exercise the page's actual script with minimal DOM and fetch doubles.
function setup(fetch) {
  const elements = Object.fromEntries(
    ["form", "button", "#message", "#status", "#result", "#topic", "#draft"].map(key => [key, {
      value: "", textContent: "", hidden: key === "#result", disabled: false,
      listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; },
    }])
  );
  elements.form.querySelector = selector => elements[selector];
  runInNewContext(script, {
    document: { querySelector: selector => elements[selector] }, fetch, AbortSignal,
  });
  return {
    elements,
    async submit(text) {
      elements["#message"].value = text;
      await elements.form.listeners.submit({ preventDefault() {} });
    },
  };
}

const ready = { status: "ready", topic: "delivery", draft: "Ваш черновик" };
const reply = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });

for (const [label, fail] of [
  ["manual review", async () => reply({ status: "manual_review", topic: null, draft: null })],
  ["network error", async () => { throw new Error("offline"); }],
  ["invalid response", async () => reply({ status: "ready", topic: "invalid", draft: "old" })],
  ["invalid JSON", async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError(); } })],
]) {
  test(`page clears old draft on ${label}`, async () => {
    let calls = 0;
    const { elements: e, submit } = setup(async () => ++calls === 1 ? reply(ready) : fail());
    await submit("Доставка");
    assert.equal(e["#topic"].textContent, "Доставка");
    assert.equal(e["#draft"].textContent, "Ваш черновик");
    assert.equal(e["#result"].hidden, false);
    await submit("Новая заявка");
    assert.match(e["#status"].textContent, /Разберите заявку вручную/);
    assert.equal(e["#draft"].textContent, "");
    assert.equal(e["#topic"].textContent, "");
    assert.equal(e["#result"].hidden, true);
    assert.equal(e.button.disabled, false);
    assert.equal(e["#message"].disabled, false);
  });
}

test("page rejects empty input without calling the API", async () => {
  let calls = 0;
  const { elements: e, submit } = setup(async () => { calls++; return reply(ready); });
  await submit("  ");
  assert.equal(calls, 0);
  assert.match(e["#status"].textContent, /Введите текст/);
  assert.equal(e["#result"].hidden, true);
});
