import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, layout, showBanner, clearBanner }) => {
  const status = document.getElementById("host-status");
  const rows = document.getElementById("kpi-rows");
  const count = document.getElementById("status-count");
  const hint = document.getElementById("status-hint");
  const drawer = document.getElementById("drawer-slot");

  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();

  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");

  if (rows) rows.textContent = "0";
  if (count) count.textContent = "0 rows";
  if (drawer) drawer.textContent = "Select a row to inspect it.";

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
  if (hint) hint.textContent = "Connected";

  layout.toggleDrawer(false);
});
