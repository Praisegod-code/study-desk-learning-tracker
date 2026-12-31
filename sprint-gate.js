const FOCUS_SEC = 25 * 60;
const BREAK_SEC = 5 * 60;
export function createSprintAndGate(opts) {
    const sprints = new Map();
    const cardRefs = new Map();
    let ticker = null;
    const listeners = new Set();
    function getSprint(cardId) {
        let s = sprints.get(cardId);
        if (!s) {
            s = { mode: "focus", remainingSec: FOCUS_SEC, totalSec: FOCUS_SEC, running: false };
            sprints.set(cardId, s);
        }
        return s;
    }
    function formatClock(sec) {
        const m = Math.floor(sec / 60);
        const r = sec % 60;
        return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    }
    function paintCard(cardId) {
        const s = getSprint(cardId);
        const ref = cardRefs.get(cardId);
        if (!ref || !ref.cardEl.isConnected)
            return;
        const elapsedPct = Math.min(100, Math.max(0, ((s.totalSec - s.remainingSec) / s.totalSec) * 100));
        ref.cardEl.classList.toggle("is-focusing", s.running);
        ref.cardEl.style.setProperty("--sprint-pct", `${elapsedPct.toFixed(1)}%`);
        ref.labelEl.textContent = `${s.running ? "⏸" : "▶"} ${s.mode === "focus" ? "25m" : "5m"} ${formatClock(s.remainingSec)}`;
    }
    function notifyStructureChange() {
        listeners.forEach((fn) => fn());
    }
    function ensureTicker() {
        if (ticker !== null)
            return;
        ticker = window.setInterval(() => {
            let anyRunning = false;
            let modeSwitched = false;
            sprints.forEach((s, cardId) => {
                if (!s.running)
                    return;
                anyRunning = true;
                if (s.remainingSec > 1) {
                    s.remainingSec -= 1;
                    paintCard(cardId);
                }
                else {
                    s.remainingSec = 0;
                    s.mode = s.mode === "focus" ? "break" : "focus";
                    s.totalSec = s.mode === "focus" ? FOCUS_SEC : BREAK_SEC;
                    s.remainingSec = s.totalSec;
                    s.running = false;
                    modeSwitched = true;
                    paintCard(cardId);
                }
            });
            if (modeSwitched)
                notifyStructureChange();
            if (!anyRunning && ticker !== null) {
                clearInterval(ticker);
                ticker = null;
            }
        }, 1000);
    }
    function toggleSprint(cardId) {
        const s = getSprint(cardId);
        s.running = !s.running;
        if (s.running)
            ensureTicker();
        paintCard(cardId);
        notifyStructureChange();
    }
    function resetSprint(cardId) {
        const s = getSprint(cardId);
        s.running = false;
        s.mode = "focus";
        s.totalSec = FOCUS_SEC;
        s.remainingSec = FOCUS_SEC;
        paintCard(cardId);
        notifyStructureChange();
    }
    function renderSprintPill(cardId, cardEl) {
        const s = getSprint(cardId);
        const elapsedPct = Math.min(100, Math.max(0, ((s.totalSec - s.remainingSec) / s.totalSec) * 100));
        cardEl.classList.toggle("is-focusing", s.running);
        cardEl.style.setProperty("--sprint-pct", `${elapsedPct.toFixed(1)}%`);
        const wrap = document.createElement("span");
        wrap.className = "sprint-pill";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sprint-reset";
        btn.textContent = `${s.running ? "⏸" : "▶"} ${s.mode === "focus" ? "25m" : "5m"} ${formatClock(s.remainingSec)}`;
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleSprint(cardId);
        });
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "sprint-reset";
        resetBtn.title = "Reset sprint";
        resetBtn.textContent = "↺";
        resetBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            resetSprint(cardId);
        });
        cardRefs.set(cardId, { cardEl, labelEl: btn });
        wrap.append(btn, resetBtn);
        return wrap;
    }
    async function openRecallGate(card, hostEl, existingProof = "") {
        hostEl.querySelector(".recall-gate")?.remove();
        const box = document.createElement("div");
        box.className = "recall-gate";
        box.innerHTML = `
      <strong>Recall Gate - answer to unlock XP</strong>
      <div class="recall-gate-list">Loading 3 quick questions...</div>
      <textarea class="recall-gate-input" placeholder="Write your answers or proof in 2-3 crisp lines...">${existingProof}</textarea>
      <div class="recall-gate-actions">
        <button type="button" class="btn-primary recall-unlock-btn">Unlock & Master</button>
        <button type="button" class="btn-ghost recall-cancel-btn">Cancel</button>
      </div>
    `;
        hostEl.appendChild(box);
        const listEl = box.querySelector(".recall-gate-list");
        const areaEl = box.querySelector(".recall-gate-input");
        const unlockBtn = box.querySelector(".recall-unlock-btn");
        const cancelBtn = box.querySelector(".recall-cancel-btn");
        try {
            const res = await fetch("/api/tutor-chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "recall_quiz", cardContext: card }),
            });
            const data = await res.json();
            const qs = Array.isArray(data?.questions) && data.questions.length
                ? data.questions
                : [
                    `Explain "${card.title}" in one plain sentence.`,
                    "What is one edge case or trap?",
                    "How would you verify it works?",
                ];
            listEl.innerHTML = `<ol>${qs.map((q) => `<li>${q}</li>`).join("")}</ol>`;
        }
        catch {
            listEl.innerHTML = `<ol><li>Summarize "${card.title}" in one sentence.</li><li>Name one catch.</li></ol>`;
        }
        cancelBtn.addEventListener("click", () => box.remove());
        unlockBtn.addEventListener("click", async () => {
            const proof = areaEl.value.trim();
            if (proof.length < 12) {
                areaEl.focus();
                areaEl.placeholder = "Add at least a short explanation to unlock XP.";
                return;
            }
            unlockBtn.disabled = true;
            await opts.onCommitProofAndMaster(card.id, proof);
            box.remove();
        });
    }
    return {
        renderSprintPill,
        openRecallGate,
        onChange: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
    };
}
