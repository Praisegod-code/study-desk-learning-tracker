(function () {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }

  let deferredPrompt = null;

  function ensureInstallButton() {
    let btn = document.getElementById("pwa-install-btn");
    if (btn) return btn;

    btn = document.createElement("button");
    btn.id = "pwa-install-btn";
    btn.type = "button";
    btn.className = "btn-primary";
    btn.textContent = "Install App";
    btn.hidden = true;

    const host = document.querySelector("header, .topbar, .app-header") || document.body;
    host.appendChild(btn);

    btn.addEventListener("click", async () => {
      if (typeof navigator.install === "function" && !deferredPrompt) {
        try {
          await navigator.install();
          btn.hidden = true;
        } catch { /* user canceled */ }
        return;
      }
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (outcome === "accepted") btn.hidden = true;
    });

    return btn;
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    const btn = ensureInstallButton();
    btn.hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    const btn = document.getElementById("pwa-install-btn");
    if (btn) btn.hidden = true;
  });
})();
