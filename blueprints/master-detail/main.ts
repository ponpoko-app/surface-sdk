import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, layout, showBanner, clearBanner }) => {
  const status = document.getElementById("host-status");
  const master = document.getElementById("master-slot");
  const detail = document.getElementById("detail-slot");

  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();

  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");

  if (master) master.textContent = "No records yet.";
  if (detail) detail.textContent = draft || "Select a record to edit it.";

  if (!host) {
    showBanner("Running outside Ponpoko: Host services are unavailable.");
    return;
  }

  await host.ready();
  if (status) {
    status.dataset.state = "success";
    status.textContent = layout.isSidebarCollapsed() ? "Ready (list hidden)" : "Ready";
  }
});
