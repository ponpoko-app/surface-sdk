import { mountSurface } from "@ponpoko-app/surface-sdk";

void mountSurface(async ({ host, storage, showBanner, clearBanner, signal }) => {
  const status = document.getElementById("host-status");
  if (status) {
    status.dataset.state = "idle";
    status.textContent = "";
  }
  clearBanner();
  const draft = await storage.get("draft");
  if (draft === null) await storage.set("draft", "");
  if (!host) {
    showBanner("Running outside Ponpoko: Host services are unavailable.");
    return;
  }
  const { identity } = await host.call("host.platform", "protocol.info", {}, { signal });
  if (status) {
    status.dataset.state = "success";
    status.textContent = `Connected to ${identity}`;
  }
});
