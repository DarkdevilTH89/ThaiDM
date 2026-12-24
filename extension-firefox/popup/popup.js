/**
 * ไทยDM for Firefox — toolbar popup.
 */
(() => {
  "use strict";
  const { send } = globalThis.ThaiDM;
  const $ = (id) => document.getElementById(id);

  const statusDot = $("status-dot");
  const statusTitle = $("status-title");
  const statusSub = $("status-sub");
  const captureToggle = $("capture-toggle");
  const grabBtn = $("grab-tab-btn");
  const feedback = $("feedback");
  const permWarning = $("perm-warning");

  $("version").textContent = `v${browser.runtime.getManifest().version}`;

  function setFeedback(text, kind = "") {
    feedback.textContent = text;
    feedback.className = kind ? `feedback ${kind}` : "feedback";
  }

  async function refreshStatus() {
    statusDot.classList.remove("online");
    statusTitle.classList.remove("online");
    statusTitle.textContent = "Checking connection…";

    const res = await send("CHECK_HEALTH");
    const address = `127.0.0.1:${res?.port ?? 17890}`;
    if (res?.online) {
      statusDot.classList.add("online");
      statusTitle.classList.add("online");
      statusTitle.textContent = "Connected to ไทยDM";
      statusSub.textContent = res.info?.version ? `v${res.info.version} · ${address}` : address;
    } else {
      statusTitle.textContent = "ไทยDM isn't running";
      statusSub.textContent = `Open the app · ${address}`;
    }
  }

  async function refreshPermissions() {
    const granted = await browser.permissions.contains({ origins: ["<all_urls>"] });
    permWarning.hidden = granted;
  }

  // permissions.request must run directly from the click handler (user gesture).
  $("perm-btn").addEventListener("click", async () => {
    const granted = await browser.permissions.request({ origins: ["<all_urls>"] });
    permWarning.hidden = granted;
    if (granted) setFeedback("Permission granted.", "ok");
  });

  captureToggle.addEventListener("change", async () => {
    await send("SAVE_SETTINGS", { settings: { captureEnabled: captureToggle.checked } });
    setFeedback(captureToggle.checked ? "Download capture is on." : "Download capture is paused.", "ok");
  });

  $("refresh-btn").addEventListener("click", () => {
    setFeedback("");
    refreshStatus();
  });

  $("options-btn").addEventListener("click", () => {
    browser.runtime.openOptionsPage();
    window.close();
  });

  grabBtn.addEventListener("click", async () => {
    grabBtn.disabled = true;
    setFeedback("Sending to ไทยDM…");
    try {
      const res = await send("GRAB_TAB");
      setFeedback(res?.message || (res?.ok ? "Sent to ไทยDM." : "Couldn't reach ไทยDM."), res?.ok ? "ok" : "err");
    } finally {
      grabBtn.disabled = false;
    }
  });

  (async () => {
    const settings = await send("GET_SETTINGS");
    captureToggle.checked = settings?.captureEnabled !== false;
    refreshPermissions();
    refreshStatus();
  })();
})();
