import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, layout, showBanner, clearBanner }) => {
  const status = document.getElementById("host-status");
  const documentSlot = document.getElementById("document-slot");

  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();

  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");

  if (documentSlot) documentSlot.textContent = draft || "Start typing to create a document.";

  if (!host) {
    showBanner("Running outside Ponpoko: Host services are unavailable.");
    return;
  }

  await host.ready();
  if (status) {
    status.dataset.state = "success";
    status.textContent = layout.isSidebarCollapsed() ? "Ready (navigation hidden)" : "Ready";
  }
});
