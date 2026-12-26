import test from "node:test";
import assert from "node:assert/strict";
import { preserveScroll, replaceHtmlPreservingScroll } from "../ui/index.mjs";

function makeScrollable({ top = 0, left = 0, scrollHeight = 800, clientHeight = 200, parent = null } = {}) {
  let inner = "";
  const node = {
    nodeType: 1,
    isConnected: true,
    scrollTop: top,
    scrollLeft: left,
    scrollHeight,
    clientHeight,
    scrollWidth: 300,
    clientWidth: 300,
    parentElement: parent,
    matches: (sel) => sel.includes(".pp-pane-body"),
  };
  Object.defineProperty(node, "innerHTML", {
    get() {
      return inner;
    },
    set(value) {
      inner = value;
      node.scrollTop = 0;
      if (parent) parent.scrollTop = 0;
    },
  });
  return node;
}

test("preserveScroll restores scrollTop on container and scrollable ancestors", () => {
  const pane = makeScrollable({ top: 340 });
  const list = makeScrollable({ top: 120, parent: pane });
  const result = preserveScroll(list, () => {
    list.scrollTop = 0;
    pane.scrollTop = 0;
    return "ok";
  });
  assert.equal(result, "ok");
  assert.equal(list.scrollTop, 120);
  assert.equal(pane.scrollTop, 340);
});

test("replaceHtmlPreservingScroll keeps scroll position across innerHTML replacement", () => {
  const pane = makeScrollable({ top: 275 });
  const list = makeScrollable({ top: 90, parent: pane });
  replaceHtmlPreservingScroll(list, "<button>Active</button>");
  assert.equal(list.innerHTML, "<button>Active</button>");
  assert.equal(list.scrollTop, 90);
  assert.equal(pane.scrollTop, 275);
});
