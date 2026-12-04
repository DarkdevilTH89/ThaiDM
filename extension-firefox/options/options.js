/**
 * ไทยDM for Firefox — options page. Saves automatically on change.
 */
(() => {
  "use strict";
  const { DEFAULT_SETTINGS, getSettings, saveSettings, send } = globalThis.ThaiDM;
  const $ = (id) => document.getElementById(id);

  const CHECKBOXES = ["captureEnabled", "skipPrivate", "showPill", "notify"];
  const NUMBERS = ["bridgePort", "minSizeKB", "largeFileMB"];
  const saveState = $("save-state");
  let saveTimer = null;

  function render(s) {
    CHECKBOXES.forEach((k) => ($(k).checked = Boolean(s[k])));
    NUMBERS.forEach((k) => ($(k).value = s[k]));
    $("captureExtensions").value = s.captureExtensions.join(" ");
    $("excludedHosts").value = s.excludedHosts.join("\n");
    $("autoStart").value = s.autoStart;
  }

  function collect() {
    const out = {};
    CHECKBOXES.forEach((k) => (out[k] = $(k).checked));
    NUMBERS.forEach((k) => (out[k] = $(k).value));
    out.captureExtensions = $("captureExtensions").value;
    out.excludedHosts = $("excludedHosts").value;
    out.autoStart = $("autoStart").value;
    return out;
  }

  function flash(text) {
    saveState.textContent = text;
    clearTimeout(flash.t);
    flash.t = setTimeout(() => (saveState.textContent = ""), 1600);
  }

  async function save({ rerender = false } = {}) {
    const next = await saveSettings(collect());
    if (rerender) render(next);
    flash("Saved ✓");
  }

  // Toggles & selects save immediately; typed fields save shortly after typing stops
  // and are normalised when the field loses focus.
  document.querySelectorAll("input[type=checkbox], select").forEach((el) => el.addEventListener("change", () => save()));
  document.querySelectorAll("input[type=number], textarea").forEach((el) => {
    el.addEventListener("input", () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => save(), 500);
    });
    el.addEventListener("change", () => save({ rerender: true }));
  });

  $("test-btn").addEventListener("click", async () => {
    await save({ rerender: true });
    const out = $("test-result");
    out.className = "test-result";
    out.textContent = "Testing…";
    const res = await send("CHECK_HEALTH");
    if (res?.online) {
      out.className = "test-result ok";
      out.textContent = `Connected to ไทยDM${res.info?.version ? ` v${res.info.version}` : ""} on port ${res.port}.`;
    } else {
      out.className = "test-result err";
      out.textContent = `No reply on 127.0.0.1:${res?.port ?? $("bridgePort").value}. Is ไทยDM running, with the same port?`;
    }
  });

  $("reset-btn").addEventListener("click", async () => {
    render(await saveSettings({ ...DEFAULT_SETTINGS }));
    flash("Defaults restored");
  });

  async function refreshPermissions() {
    $("perm-warning").hidden = await browser.permissions.contains({ origins: ["<all_urls>"] });
  }
  $("perm-btn").addEventListener("click", async () => {
    await browser.permissions.request({ origins: ["<all_urls>"] });
    refreshPermissions();
  });
  browser.permissions.onAdded?.addListener(refreshPermissions);
  browser.permissions.onRemoved?.addListener(refreshPermissions);

  (async () => {
    render(await getSettings());
    refreshPermissions();
  })();
})();
