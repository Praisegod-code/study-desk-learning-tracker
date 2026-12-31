(function () {
  const STORE_KEY = "study-desk-upgrades-v2";
  const DAY_MS = 24 * 60 * 60 * 1000;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      confidence: {},     // cardKey -> "Low" | "Med" | "High"
      needsRevision: {},  // cardKey -> boolean
      masteredAt: {},     // cardKey -> ISO string
      pins: {},           // cardKey -> string[]
      sessions: {},       // YYYY-MM-DD -> { sprints: number, mastered: number }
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

  function getCardTitle(card) {
    const key = getCardKey(card);
    return (card.querySelector("h3, h4, .card-title, .mastered-head")?.textContent || key).trim();
  }

  function getCardProofOrNotes(card) {
    const key = getCardKey(card);
    const domProof = (
      card.querySelector(".proof-text, .proof-excerpt, [data-proof], blockquote")?.textContent || ""
    ).trim();
    const savedPins = Array.isArray(state.pins[key]) ? state.pins[key] : [];
    return { domProof, savedPins };
  }

  function getProofTimestamp(card) {
    const key = getCardKey(card);
    const attrStamp =
      card.dataset.proofUpdatedAt ||
      card.getAttribute("data-proof-updated-at") ||
      card.querySelector("[data-proof-updated-at]")?.getAttribute("data-proof-updated-at");
    if (attrStamp && !Number.isNaN(Date.parse(attrStamp))) return attrStamp;
    return state.masteredAt[key] || null;
  }

  function isDueForReview(card) {
    const key = getCardKey(card);
    if (state.needsRevision[key]) return true;
    if (!card.classList.contains("is-done")) return false;

    const stamp = getProofTimestamp(card);
    if (!stamp) {
      state.masteredAt[key] = new Date().toISOString();
      saveState(state);
      return false;
    }
    const conf = state.confidence[key];
    const threshold = conf === "Low" ? 1 : conf === "High" ? 7 : 3;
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
    t.mastered = Math.max(t.mastered, masteredNow);
    pill.textContent = `Today: ${t.sprints} sprint${t.sprints === 1 ? "" : "s"} · ${masteredNow} mastered`;
  }

  function buildSnapshotPayload() {
    const cards = Array.from(document.querySelectorAll(".study-card"));
    const items = cards.map((card) => {
      const key = getCardKey(card);
      const { domProof, savedPins } = getCardProofOrNotes(card);
      return {
        key,
        title: getCardTitle(card),
        status: card.classList.contains("is-done") ? "mastered" : "active",
        confidence: state.confidence[key] || null,
        needsRevision: Boolean(state.needsRevision[key]),
        proofUpdatedAt: getProofTimestamp(card),
        proof: domProof,
        pins: savedPins,
      };
    });
    return {
      exportedAt: new Date().toISOString(),
      sessions: state.sessions,
      cards: items,
    };
  }

  function formatMarkdownSnapshot(payload) {
    const lines = [`# Study Desk Snapshot (${todayKey()})`, ""];
    const mastered = payload.cards.filter((c) => c.status === "mastered");
    const active = payload.cards.filter((c) => c.status !== "mastered");

    lines.push(`## Mastered (${mastered.length})`, "");
    mastered.forEach((c) => {
      const tags = [
        c.confidence ? `Confidence: ${c.confidence}` : null,
        c.needsRevision ? "Needs revision" : null,
      ].filter(Boolean);
      lines.push(`- **${c.title}**${tags.length ? ` (${tags.join(" · ")})` : ""}`);
      if (c.proof) lines.push(`  - Proof: ${c.proof}`);
      c.pins.forEach((p) => lines.push(`  - Pin: ${p}`));
    });

    lines.push("", `## Active (${active.length})`, "");
    active.forEach((c) => {
      lines.push(`- ${c.title}${c.needsRevision ? " *(Needs revision)*" : ""}`);
      c.pins.forEach((p) => lines.push(`  - Pin: ${p}`));
    });

    return lines.join("\n");
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function getTutorDrawer() {
    return document.querySelector("#tutor-drawer, .tutor-drawer");
  }

  function ensurePinReplyButton() {
    const drawer = getTutorDrawer();
    if (!drawer || drawer.querySelector(".sd-pin-reply-btn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sd-mini-btn sd-pin-reply-btn";
    btn.textContent = "Pin Last Reply";
    btn.addEventListener("click", () => {
      const replies = drawer.querySelectorAll(".tutor-msg.assistant, .chat-msg.assistant, .message.assistant");
      const last = replies[replies.length - 1]?.textContent?.trim();
      if (!last) return;
      const key = window.__studyDeskCardContext?.key || "general";
      state.pins[key] = state.pins[key] || [];
      state.pins[key].push(last.slice(0, 280));
      saveState(state);
      btn.textContent = "Pinned!";
      setTimeout(() => { btn.textContent = "Pin Last Reply"; }, 1400);
    });

    const header = drawer.querySelector("header, .tutor-header") || drawer;
    header.appendChild(btn);
  }

  function openTutorWithCard(card) {
    const key = typeof card === "string" ? card : getCardKey(card);
    const title = typeof card === "string" ? card : getCardTitle(card);
    const meta = typeof card === "string" ? "" : (card.querySelector(".meta, .subtitle")?.textContent || "").trim();
    const { domProof, savedPins } = typeof card === "string" ? { domProof: "", savedPins: [] } : getCardProofOrNotes(card);

    const context = { key, title, meta, proof: domProof, pins: savedPins };
    window.__studyDeskCardContext = context;
    window.dispatchEvent(new CustomEvent("study-desk:ask-tutor", { detail: context }));

    const drawer = getTutorDrawer();
    const toggleBtn = document.querySelector(
      '#open-tutor-btn, .open-tutor-btn, [data-open-tutor], button[aria-label*="Tutor" i]'
    );
    if (toggleBtn && drawer && !drawer.classList.contains("open") && drawer.hidden !== false) {
      toggleBtn.click();
    } else if (drawer) {
      drawer.hidden = false;
      drawer.classList.add("open");
    }

    ensurePinReplyButton();

    const input = document.querySelector(
      "#tutor-drawer textarea, .tutor-drawer textarea, #tutor-drawer input[type='text'], .tutor-drawer input[type='text']"
    );
    if (input) {
      const pinHint = savedPins.length ? ` Known pins: ${savedPins.slice(-2).join("; ")}.` : "";
      input.value = `Quiz me briefly on "${title}"${meta ? ` (${meta})` : ""}, then give one crisp takeaway.${pinHint}`;
      input.focus();
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function toggleHistoryPopover() {
    let pop = document.getElementById("sd-history-popover");
    if (pop) {
      pop.remove();
      return;
    }
    const entries = Object.entries(state.sessions)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 7);

    pop = document.createElement("div");
    pop.id = "sd-history-popover";
    pop.className = "sd-history-popover";
    pop.innerHTML = `
      <strong>Last 7 Days</strong>
      <ul>
        ${
          entries.length
            ? entries.map(([d, v]) => `<li><span>${d}</span><span>${v.sprints || 0} sprints · ${v.mastered || 0} mastered</span></li>`).join("")
            : "<li><span>No completed sessions logged yet.</span></li>"
        }
      </ul>
    `;
    document.getElementById("sd-upgrade-bar")?.appendChild(pop);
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
      <div class="sd-mobile-jump" aria-label="Column jump">
        <button type="button" class="sd-chip" data-sd-jump="active">Jump Active</button>
        <button type="button" class="sd-chip" data-sd-jump="mastered">Jump Mastered</button>
      </div>
      <div class="sd-meta">
        <button type="button" id="sd-session-pill" class="sd-session-pill" title="View 7-day history">Today: 0 sprints · 0 mastered</button>
        <button type="button" id="sd-copy-md-btn" class="sd-chip">Copy MD</button>
        <button type="button" id="sd-export-md-btn" class="sd-chip">Export .md</button>
        <button type="button" id="sd-export-json-btn" class="sd-chip">Export .json</button>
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

    bar.querySelectorAll("[data-sd-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-sd-jump");
        const el =
          target === "mastered"
            ? document.querySelector(".column.is-done, .lane.done, .study-card.is-done")
            : document.querySelector(".column:not(.is-done), .study-card:not(.is-done)");
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    document.getElementById("sd-session-pill")?.addEventListener("click", toggleHistoryPopover);

    document.getElementById("sd-copy-md-btn")?.addEventListener("click", async (e) => {
      const md = formatMarkdownSnapshot(buildSnapshotPayload());
      try {
        await navigator.clipboard.writeText(md);
        e.currentTarget.textContent = "Copied!";
        setTimeout(() => { e.currentTarget.textContent = "Copy MD"; }, 1200);
      } catch {}
    });

    document.getElementById("sd-export-md-btn")?.addEventListener("click", () => {
      const md = formatMarkdownSnapshot(buildSnapshotPayload());
      downloadFile(`study-desk-${todayKey()}.md`, md, "text/markdown;charset=utf-8");
    });

    document.getElementById("sd-export-json-btn")?.addEventListener("click", () => {
      const json = JSON.stringify(buildSnapshotPayload(), null, 2);
      downloadFile(`study-desk-${todayKey()}.json`, json, "application/json;charset=utf-8");
    });
  }

  function enhanceCard(card) {
    if (card.dataset.sdEnhanced === "1") return;
    card.dataset.sdEnhanced = "1";

    const key = getCardKey(card);
    const isDone = card.classList.contains("is-done");

    if (isDone && !state.masteredAt[key]) {
      state.masteredAt[key] = new Date().toISOString();
      saveState(state);
    }

    const row = document.createElement("div");
    row.className = "sd-card-tools";

    const leftGroup = document.createElement("div");
    leftGroup.className = "sd-card-left";

    const askBtn = document.createElement("button");
    askBtn.type = "button";
    askBtn.className = "sd-mini-btn";
    askBtn.textContent = "Ask Tutor";
    askBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openTutorWithCard(card);
    });
    leftGroup.appendChild(askBtn);

    const revBtn = document.createElement("button");
    revBtn.type = "button";
    revBtn.className = "sd-rev-btn" + (state.needsRevision[key] ? " is-active" : "");
    revBtn.textContent = state.needsRevision[key] ? "Needs revision" : "Flag revision";
    revBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.needsRevision[key] = !state.needsRevision[key];
      saveState(state);
      revBtn.classList.toggle("is-active", Boolean(state.needsRevision[key]));
      revBtn.textContent = state.needsRevision[key] ? "Needs revision" : "Flag revision";
      applyFilter();
    });
    leftGroup.appendChild(revBtn);

    row.appendChild(leftGroup);

    if (isDone) {
      const confWrap = document.createElement("div");
      confWrap.className = "sd-conf-group";
      ["Low", "Med", "High"].forEach((lvl) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sd-conf-btn" + (state.confidence[key] === lvl ? " is-selected" : "");
        b.textContent = lvl;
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
    ensurePinReplyButton();
    document.querySelectorAll(".study-card").forEach(enhanceCard);
    updateSessionPill();
    applyFilter();
  }

  // Track completed sprints only after a card enters focusing state and later exits
  let activeSprintCard = null;
  let lastSprintLogAt = 0;
  setInterval(() => {
    const focusing = document.querySelector(".study-card.is-focusing");
    if (focusing) {
      activeSprintCard = focusing;
      return;
    }
    if (activeSprintCard && Date.now() - lastSprintLogAt > 5000) {
      activeSprintCard = null;
      lastSprintLogAt = Date.now();
      const t = ensureToday();
      t.sprints += 1;
      saveState(state);
      updateSessionPill();
    }
  }, 1000);

  // Shortcuts: Alt+T (tutor), Alt+R (Recall Gate), Alt+S (sprint), Esc (close drawer)
  document.addEventListener("keydown", (e) => {
    if (!e.altKey) {
      if (e.key === "Escape") {
        const drawer = getTutorDrawer();
        if (drawer) {
          drawer.classList.remove("open");
          drawer.hidden = true;
        }
        document.getElementById("sd-history-popover")?.remove();
      }
      return;
    }
    const key = e.key.toLowerCase();
    if (key === "t") {
      e.preventDefault();
      const firstCard = document.querySelector(".study-card");
      openTutorWithCard(firstCard || "my current study card");
    } else if (key === "r") {
      e.preventDefault();
      const gateBtn = document.querySelector(".study-card:not(.is-done) .recall-unlock-btn, .study-card:not(.is-done) .btn-primary");
      gateBtn?.click();
    } else if (key === "s") {
      e.preventDefault();
      const pill = document.querySelector(".study-card:not(.is-done) .sprint-pill, .sprint-pill");
      pill?.click();
    }
  });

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
