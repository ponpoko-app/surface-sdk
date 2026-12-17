import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, layout, showBanner, clearBanner }) => {
  const status = document.getElementById("host-status");
  const stage = document.getElementById("stage-slot");
  const history = document.getElementById("history-slot");

  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();

  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");

  if (stage) stage.textContent = draft || "Paste or type your input.";
  if (history) history.textContent = "No history yet.";

  if (!host) {
    showBanner("Running outside Ponpoko: Host services are unavailable.");
    return;
  }

  await host.ready();
  if (status) {
    status.dataset.state = "success";
    status.textContent = "Ready";
  }

  layout.toggleDrawer(false);
});
