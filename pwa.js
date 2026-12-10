/*
 * PWAの追加案内と自動更新。案内や駐車位置の表示中は再読み込みしない。
 * iOSの追加はSafariの共有メニューを使う。対応端末だけ追加ボタンを表示する。
 */
(() => {
  const help = document.querySelector("#pwa-install-help");
  const title = document.querySelector("#pwa-title");
  const instructions = document.querySelector("#pwa-install-instructions");
  const androidInstructions = document.querySelector("#pwa-android-instructions");
  const installButton = document.querySelector("#pwa-install-button");
  const installStatus = document.querySelector("#pwa-install-status");
  const offlineStatus = document.querySelector("#pwa-offline-status");
  const updatePanel = document.querySelector("#pwa-update-panel");
  const updateStatus = document.querySelector("#pwa-update-status");
  const updateButton = document.querySelector("#pwa-update-button");
  const displayMode = window.matchMedia("(display-mode: standalone)");
  let installPrompt = null;
  let registration = null;
  let reloadRequested = false;
  let reloadPending = false;
  let reloadDone = false;
  let checking = false;
  let lastCheck = 0;
  const CHECK_INTERVAL = 5 * 60 * 1000;
  const safeToReload = () => document.visibilityState !== "hidden" && document.querySelector("#facility-screen")?.hidden === false && !document.querySelector("#driving-dialog")?.open;
  function reloadIfSafe() {
    if (!reloadPending || reloadDone || !safeToReload()) return;
    reloadDone = true;
    window.location.reload();
  }
  function applyWaitingIfSafe() {
    if (!registration?.waiting || !safeToReload() || reloadRequested || reloadDone) return false;
    reloadRequested = true;
    registration.waiting.postMessage({ type: "ACTIVATE_UPDATE" });
    render();
    return true;
  }
  // 配信されたHTMLと同梱JS/CSSの内容で版を判定。Service Workerの手動VERSION更新に依存しない。
  async function deployedFingerprint() {
    if (!window.crypto?.subtle || !window.fetch || !window.TextEncoder || !window.URL) return null;
    const root = new window.URL("./", window.location.href);
    const read = async url => {
      // 一意の確認用クエリーで現在のService Workerのシェルキャッシュを迂回する。
      const fresh = new window.URL(url);
      fresh.searchParams.set("__parking_update", String(Date.now()));
      const response = await window.fetch(fresh, { cache: "no-store" });
      if (!response.ok) throw new Error("Update asset unavailable");
      return response.text();
    };
    const html = await read(new window.URL("index.html", root));
    const urls = [...new Set([...html.matchAll(/(?:src|href)=["\'](\.\/[^"\']+\.(?:js|css|webmanifest)(?:\?[^"\']*)?)["\']/gi)].map(m => new window.URL(m[1], root).href))].sort();
    if (!urls.length) return null;
    const parts = await Promise.all(urls.map(async url => [url, await read(url)]));
    const bytes = new window.TextEncoder().encode(JSON.stringify([html, parts]));
    const hash = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  async function checkForUpdate(force = false) {
    if (!registration || checking || reloadDone || reloadRequested || navigator.onLine === false || document.visibilityState === "hidden") return;
    if (applyWaitingIfSafe()) return;
    if (reloadPending || registration.waiting || registration.installing) return;
    const now = Date.now();
    if (!force && now - lastCheck < CHECK_INTERVAL) return;
    lastCheck = now;
    checking = true;
    try {
      await registration.update();
      if (applyWaitingIfSafe() || registration.waiting || registration.installing) return;
      const fingerprint = await deployedFingerprint();
      const active = registration.active?.scriptURL;
      if (fingerprint && active && new window.URL(active).searchParams.get("build") !== fingerprint) {
        registration = await navigator.serviceWorker.register(`./service-worker.js?build=${fingerprint}`, {scope:"./", updateViaCache:"none"});
        watchRegistration();
        applyWaitingIfSafe();
      }
    } catch { /* 通信エラーでは利用中の版を保持する。次回確認で再試行。 */ }
    finally { checking = false; render(); }
  }
  const watchedRegistrations = new WeakSet();
  const watchedWorkers = new WeakSet();
  function watchInstalling(worker) {
    if (!worker || watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    worker.addEventListener("statechange", () => {
      if (worker.state === "redundant" && !registration.active) registrationState = "unavailable";
      if (worker.state === "installed") applyWaitingIfSafe();
      render();
    });
  }
  function watchRegistration() {
    if (!registration) return;
    if (!watchedRegistrations.has(registration)) {
      watchedRegistrations.add(registration);
      registration.addEventListener("updatefound", () => watchInstalling(registration.installing));
    }
    watchInstalling(registration.installing);
  }
  let registrationState = "pending";
  const english = () => document.documentElement.lang === "en";
  const label = (ja, en) => english() ? en : ja;

  function render() {
    const standalone = displayMode.matches || navigator.standalone === true;
    title.textContent = standalone
      ? label("ホーム画面から起動しています", "Opened from the Home Screen")
      : label("ホーム画面に追加して使う", "Add to your Home Screen");
    instructions.textContent = label(
      "iPhone・iPad：Safariでこのページを開き、共有メニューから「ホーム画面に追加」を選びます。「Webアプリとして開く」が表示された場合はオンにして追加してください。",
      "iPhone / iPad: Open this page in Safari, use Share and choose Add to Home Screen. Turn on Open as Web App if shown, then add it.",
    );
    androidInstructions.textContent = label(
      "Android：Chromeのメニューから「アプリをインストール」または「ホーム画面に追加」を選びます。",
      "Android: Choose Install app or Add to Home screen in the Chrome menu.",
    );
    instructions.hidden = standalone;
    androidInstructions.hidden = standalone;
    installButton.textContent = label("アプリを追加", "Install app");
    installButton.hidden = standalone || !installPrompt;
    installStatus.textContent = registrationState === "ready"
      ? label("基本画面を保存しました。通信できないときも、この端末で開けます。", "The basic screens are saved and can open offline on this device.")
      : registrationState === "unavailable"
        ? label("この環境では基本画面の保存を利用できません。通信できる状態で使用してください。", "Offline storage is unavailable here. Use the app with an internet connection.")
        : label("基本画面の保存を準備しています。初回は通信できる状態で開いてください。", "Preparing offline storage. Open the app online the first time.");
    offlineStatus.hidden = navigator.onLine !== false;
    offlineStatus.textContent = label(
      "オフラインです。現在の空き状況は確認できません。保存済みの情報や音声は引き続き利用できます。",
      "You are offline. Current availability cannot be checked. Saved information and audio remain available.",
    );
    updatePanel.hidden = false;
    updateStatus.textContent = navigator.onLine === false
      ? label("オフラインです。保存済みの版を使用しています。", "Offline. Using the saved version.")
      : reloadRequested || reloadPending || registration?.waiting
        ? label("新しいバージョンは施設選択画面で自動適用します。", "The new version will apply automatically on the facility screen.")
        : label("最新版を自動確認しています。", "Updates are checked automatically.");
    updateButton.textContent = checking
      ? label("確認しています…", "Checking…")
      : label("更新を確認", "Check for updates");
    updateButton.disabled = checking || reloadRequested || reloadPending || !safeToReload() || navigator.onLine === false;
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    render();
  });
  installButton.addEventListener("click", async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    render();
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      // 拒否・取り消し・ブラウザー差異では、共有メニューの手順を残す。
    }
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    help.open = false;
    render();
  });
  displayMode.addEventListener?.("change", render);
  window.addEventListener("online", () => { render(); void checkForUpdate(true); });
  window.addEventListener("offline", render);
  window.addEventListener("parking:languagechange", render);

  updateButton.addEventListener("click", () => {
    if (safeToReload()) void checkForUpdate(true);
  });

  function resume() {
    render();
    reloadIfSafe();
    if (!reloadDone) {
      applyWaitingIfSafe();
      void checkForUpdate(Date.now() - lastCheck >= 60000);
    }
  }

  async function register() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) {
      registrationState = "unavailable";
      render();
      return;
    }
    // 別タブで更新されても、案内中の画面では再読み込みを延期する。
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      const wasControlled = hadController;
      hadController = true;
      if (!wasControlled && !reloadRequested) return;
      reloadRequested = false;
      reloadPending = true;
      reloadIfSafe();
      render();
    });
    try {
      registration = await navigator.serviceWorker.getRegistration?.("./");
      if (!registration) registration = await navigator.serviceWorker.register("./service-worker.js", {
        scope: "./", updateViaCache: "none",
      });
      watchRegistration();
      render();
      applyWaitingIfSafe();
      await navigator.serviceWorker.ready;
      registrationState = "ready";
      render();
      void checkForUpdate(true);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") resume();
      });
      window.addEventListener("pageshow", resume);
      window.addEventListener("parking:screenchange", () => {
        render();
        reloadIfSafe();
        if (!reloadDone) applyWaitingIfSafe();
      });
      window.setInterval?.(() => { void checkForUpdate(); }, CHECK_INTERVAL);
    } catch {
      registrationState = "unavailable";
      render();
    }
  }

  render();
  register();
})();
