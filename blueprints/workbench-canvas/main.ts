import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, layout, showBanner, clearBanner }) => {
  const status = document.getElementById("host-status");
  const stage = document.getElementById("stage-slot");
  const props = document.getElementById("props-slot");
  const drawer = document.getElementById("drawer-slot");

  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();

  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");

  if (stage) stage.textContent = draft || "Nothing on the canvas yet.";
  if (props) props.textContent = "No selection.";
  if (drawer) drawer.textContent = "No layers.";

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
