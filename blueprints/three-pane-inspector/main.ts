import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, layout, showBanner, clearBanner }) => {
  const status = document.getElementById("host-status");
  const count = document.getElementById("status-count");
  const hint = document.getElementById("status-hint");
  const workspace = document.getElementById("workspace-slot");
  const inspector = document.getElementById("inspector-slot");

  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();

  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");

  if (workspace) workspace.textContent = draft || "Select an item to start editing.";
  if (inspector) inspector.textContent = "No selection.";
  if (count) count.textContent = "0 items";

  if (!host) {
    showBanner("Running outside Ponpoko: Host services are unavailable.");
    if (hint) hint.textContent = "Offline";
    return;
  }

  await host.ready();
  if (status) {
    status.dataset.state = "success";
    status.textContent = "Ready";
  }
  if (hint) {
    hint.textContent = layout.isInspectorCollapsed() ? "Connected (inspector hidden)" : "Connected";
  }
});
