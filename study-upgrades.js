(function () {
  const STORE_KEY = "study-desk-upgrades-v1";
  const DAY_MS = 24 * 60 * 60 * 1000;
  const REVIEW_DAYS = 3;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      confidence: {},   // cardKey -> "Low" | "Med" | "High"
      masteredAt: {},   // cardKey -> ISO string
      sessions: {},     // YYYY-MM-DD -> { sprints: number, mastered: number }
      filter: "all",
    };
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {}
  }

  const state = loadState();
  const todayKey = () => new Date().toISOString().slice(0, 10);

  function ensureToday() {
    const k = todayKey();
    if (!state.sessions[k]) state.sessions[k] = { sprints: 0, mastered: 0 };
    return state.sessions[k];
  }

  function getCardKey(card) {
    const explicit = card.dataset.id || card.dataset.taskId || card.id;
    if (explicit) return explicit;
    const titleEl = card.querySelector("h3, h4, .card-title, .mastered-head");
    return (titleEl ? titleEl.textContent : card.textContent || "").trim().slice(0, 80);
  }

  function isDueForReview(card) {
    if (!card.classList.contains("is-done")) return false;
    const key = getCardKey(card);
    const stamp = state.masteredAt[key];
    if (!stamp) {
      state.masteredAt[key] = new Date().toISOString();
      saveState(state);
      return false;
    }
    const conf = state.confidence[key];
    const threshold = conf === "Low" ? 1 : conf === "High" ? 7 : REVIEW_DAYS;
    return (Date.now() - new Date(stamp).getTime()) >= threshold * DAY_MS;
  }

  function applyFilter() {
    const cards = Array.from(document.querySelectorAll(".study-card"));
    let dueCount = 0;

    cards.forEach((card) => {
      const done = card.classList.contains("is-done");
      const due = isDueForReview(card);
      if (due) dueCount += 1;

      let show = true;
      if (state.filter === "active") show = !done;
      else if (state.filter === "mastered") show = done;
      else if (state.filter === "due") show = due;

      card.style.display = show ? "" : "none";
    });

    const dueBtn = document.querySelector('[data-sd-filter="due"]');
    if (dueBtn) dueBtn.textContent = `Due (${dueCount})`;

    document.querySelectorAll("[data-sd-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-sd-filter") === state.filter);
    });
  }

  function updateSessionPill() {
    const pill = document.getElementById("sd-session-pill");
    if (!pill) return;
    const t = ensureToday();
    const masteredNow = document.querySelectorAll(".study-card.is-done").length;
    pill.textContent = `Today: ${t.sprints} sprint${t.sprints === 1 ? "" : "s"} · ${masteredNow} mastered`;
  }

  function openTutorWithCard(title) {
    const drawer = document.querySelector("#tutor-drawer, .tutor-drawer");
    const toggleBtn = document.querySelector(
      '#open-tutor-btn, .open-tutor-btn, [data-open-tutor], button[aria-label*="Tutor" i]'
    );
    if (toggleBtn && drawer && !drawer.classList.contains("open") && drawer.hidden !== false) {
      toggleBtn.click();
    } else if (drawer) {
      drawer.hidden = false;
      drawer.classList.add("open");
    }

    const input = document.querySelector(
      "#tutor-drawer textarea, .tutor-drawer textarea, #tutor-drawer input[type='text'], .tutor-drawer input[type='text']"
    );
    if (input) {
      input.value = `Quiz me briefly on "${title}" and give one crisp takeaway.`;
      input.focus();
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function exportMarkdown() {
    const cards = Array.from(document.querySelectorAll(".study-card"));
    const lines = [
      `# Study Desk Snapshot (${todayKey()})`,
      "",
    ];

    const active = cards.filter((c) => !c.classList.contains("is-done"));
    const mastered = cards.filter((c) => c.classList.contains("is-done"));

    lines.push(`## Mastered (${mastered.length})`, "");
    mastered.forEach((c) => {
      const key = getCardKey(c);
      const title = (c.querySelector("h3, h4, .card-title, .mastered-head")?.textContent || key).trim();
      const conf = state.confidence[key] ? ` [Confidence: ${state.confidence[key]}]` : "";
      lines.push(`- **${title}**${conf}`);
    });

    lines.push("", `## Active (${active.length})`, "");
    active.forEach((c) => {
      const key = getCardKey(c);
      const title = (c.querySelector("h3, h4, .card-title")?.textContent || key).trim();
      lines.push(`- ${title}`);
    });

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `study-desk-${todayKey()}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function mountBar() {
    if (document.getElementById("sd-upgrade-bar")) return;
    const bar = document.createElement("div");
    bar.id = "sd-upgrade-bar";
    bar.className = "sd-upgrade-bar";
    bar.innerHTML = `
      <div class="sd-filters" role="group" aria-label="Card filters">
        <button type="button" class="sd-chip is-active" data-sd-filter="all">All</button>
        <button type="button" class="sd-chip" data-sd-filter="active">Active</button>
        <button type="button" class="sd-chip" data-sd-filter="mastered">Mastered</button>
        <button type="button" class="sd-chip" data-sd-filter="due">Due (0)</button>
      </div>
      <div class="sd-meta">
        <span id="sd-session-pill" class="sd-session-pill">Today: 0 sprints · 0 mastered</span>
        <button type="button" id="sd-export-btn" class="sd-chip">Export .md</button>
      </div>
    `;

    const anchor = document.querySelector("header, .topbar, .app-header");
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(bar, anchor.nextSibling);
    } else {
      document.body.prepend(bar);
    }

    bar.querySelectorAll("[data-sd-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filter = btn.getAttribute("data-sd-filter") || "all";
        saveState(state);
        applyFilter();
      });
    });

    document.getElementById("sd-export-btn")?.addEventListener("click", exportMarkdown);
  }

  function enhanceCard(card) {
    if (card.dataset.sdEnhanced === "1") return;
    card.dataset.sdEnhanced = "1";

    const key = getCardKey(card);
    const title = (card.querySelector("h3, h4, .card-title, .mastered-head")?.textContent || key).trim();
    const isDone = card.classList.contains("is-done");

    if (isDone && !state.masteredAt[key]) {
      state.masteredAt[key] = new Date().toISOString();
      saveState(state);
    }

    const row = document.createElement("div");
    row.className = "sd-card-tools";

    const askBtn = document.createElement("button");
    askBtn.type = "button";
    askBtn.className = "sd-mini-btn";
    askBtn.textContent = "Ask Tutor";
    askBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openTutorWithCard(title);
    });
    row.appendChild(askBtn);

    if (isDone) {
      const confWrap = document.createElement("div");
      confWrap.className = "sd-conf-group";
      ["Low", "Med", "High"].forEach((lvl) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sd-conf-btn" + (state.confidence[key] === lvl ? " is-selected" : "");
        b.textContent = lvl;
        b.title = `Confidence: ${lvl}`;
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          state.confidence[key] = lvl;
          saveState(state);
          confWrap.querySelectorAll(".sd-conf-btn").forEach((el) => el.classList.remove("is-selected"));
          b.classList.add("is-selected");
          applyFilter();
        });
        confWrap.appendChild(b);
      });
      row.appendChild(confWrap);
    }

    card.appendChild(row);
  }

  function scanAndSync() {
    mountBar();
    document.querySelectorAll(".study-card").forEach(enhanceCard);
    updateSessionPill();
    applyFilter();
  }

  // Track sprint completions when sprint pill resets/stops from active
  document.addEventListener("click", (e) => {
    const target = e.target;
    if (target && target.closest && target.closest(".sprint-pill")) {
      const t = ensureToday();
      t.sprints += 1;
      saveState(state);
      updateSessionPill();
    }
  });

  // Keyboard shortcuts: Alt+T opens tutor, Esc closes it
  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.key.toLowerCase() === "t") {
      e.preventDefault();
      openTutorWithCard("my current study card");
    } else if (e.key === "Escape") {
      const drawer = document.querySelector("#tutor-drawer, .tutor-drawer");
      if (drawer) {
        drawer.classList.remove("open");
        drawer.hidden = true;
      }
    }
  });

  // Observe card list updates cleanly
  let timer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scanAndSync, 120);
  });

  window.addEventListener("DOMContentLoaded", () => {
    scanAndSync();
    observer.observe(document.body, { childList: true, subtree: true });
  });
})();
