const MAX_REPLY_CHARS = 700;
export function initTutorDrawer(host) {
    const fab = document.getElementById("tutor-fab");
    const fabLabel = document.getElementById("tutor-fab-label");
    const drawer = document.getElementById("tutor-drawer");
    const closeBtn = document.getElementById("tutor-close-btn");
    const scopeBtn = document.getElementById("tutor-scope-btn");
    const clearBtn = document.getElementById("tutor-clear-btn");
    const scopeBadge = document.getElementById("tutor-scope-badge");
    const contextTitle = document.getElementById("tutor-context-title");
    const pinsBar = document.getElementById("tutor-pins-bar");
    const messagesEl = document.getElementById("tutor-messages");
    const statusEl = document.getElementById("tutor-status");
    const voiceBtn = document.getElementById("tutor-voice-btn");
    const pinBtn = document.getElementById("tutor-pin-btn");
    const toProofBtn = document.getElementById("tutor-to-proof-btn");
    const form = document.getElementById("tutor-form");
    const input = document.getElementById("tutor-input");
    const sendBtn = document.getElementById("tutor-send-btn");
    let forceGeneral = false;
    let voiceMode = false;
    let busy = false;
    let activeRec = null;
    function threadKey() {
        const uid = host.getUserId() || "anon";
        const card = forceGeneral ? null : host.getActiveCardContext();
        return `study_desk_tutor_${uid}_${card ? `card_${card.id}` : "general"}`;
    }
    function loadThread() {
        try {
            const raw = localStorage.getItem(threadKey());
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.slice(-24) : [];
        }
        catch {
            return [];
        }
    }
    function saveThread(msgs) {
        try {
            localStorage.setItem(threadKey(), JSON.stringify(msgs.slice(-24)));
        }
        catch { /* ignore */ }
    }
    function renderDrawer() {
        const card = forceGeneral ? null : host.getActiveCardContext();
        const hasCard = Boolean(card);
        scopeBadge.textContent = hasCard ? "Card" : "General";
        contextTitle.textContent = hasCard ? card.title : "Open Study Chat";
        scopeBtn.textContent = hasCard ? "General" : "Card";
        scopeBtn.disabled = !forceGeneral && !host.getActiveCardContext();
        fabLabel.textContent = hasCard ? "Ask Tutor" : "Chat";
        const pins = card?.pins || [];
        pinsBar.hidden = pins.length === 0;
        pinsBar.innerHTML = "";
        pins.slice(0, 5).forEach((p) => {
            const chip = document.createElement("span");
            chip.className = "tutor-pin-chip";
            chip.textContent = `📌 ${p}`;
            pinsBar.appendChild(chip);
        });
        const msgs = loadThread();
        messagesEl.innerHTML = "";
        if (!msgs.length) {
            const empty = document.createElement("div");
            empty.className = "tutor-msg assistant";
            empty.textContent = hasCard
                ? `Explain "${card.title}" in one line—I'll spot what's solid, 1 gap, and 1 next question.`
                : "Random study chat is on. Toss out an idea, comparison, or question.";
            messagesEl.appendChild(empty);
        }
        else {
            msgs.forEach((m) => {
                const bubble = document.createElement("div");
                bubble.className = `tutor-msg ${m.role}`;
                bubble.textContent = m.content.slice(0, MAX_REPLY_CHARS);
                messagesEl.appendChild(bubble);
            });
        }
        messagesEl.scrollTop = messagesEl.scrollHeight;
        toProofBtn.disabled = !host.getActiveCardContext() || msgs.filter((m) => m.role === "user").length === 0;
    }
    function setOpen(open) {
        drawer.hidden = !open;
        fab.setAttribute("aria-expanded", String(open));
        if (open) {
            renderDrawer();
            input.focus();
        }
        else if (activeRec) {
            activeRec.stop();
            activeRec = null;
        }
    }
    fab.addEventListener("click", () => setOpen(Boolean(drawer.hidden)));
    closeBtn.addEventListener("click", () => setOpen(false));
    scopeBtn.addEventListener("click", () => {
        forceGeneral = !forceGeneral;
        statusEl.textContent = "";
        renderDrawer();
    });
    clearBtn.addEventListener("click", () => {
        localStorage.removeItem(threadKey());
        statusEl.textContent = "Thread cleared.";
        renderDrawer();
    });
    voiceBtn.addEventListener("click", () => {
        voiceMode = !voiceMode;
        voiceBtn.textContent = voiceMode ? "Mode: Voice" : "Mode: Text";
        if (!voiceMode)
            return;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Ctor) {
            voiceMode = false;
            voiceBtn.textContent = "Mode: Text";
            statusEl.textContent = "Voice unavailable here—staying in Text.";
            return;
        }
        const rec = new Ctor();
        rec.lang = "en-US";
        rec.interimResults = false;
        rec.onresult = (e) => {
            input.value = (e.results[0]?.[0]?.transcript || "").trim();
            input.focus();
        };
        rec.onerror = () => { statusEl.textContent = "Mic blocked—type instead."; };
        rec.onend = () => { activeRec = null; };
        activeRec = rec;
        statusEl.textContent = "Listening...";
        rec.start();
    });
    pinBtn.addEventListener("click", async () => {
        const card = host.getActiveCardContext();
        if (!card) {
            statusEl.textContent = "Focus or open a card to pin notes.";
            return;
        }
        const msgs = loadThread();
        const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant");
        if (!lastAssistant) {
            statusEl.textContent = "Nothing to pin yet.";
            return;
        }
        const note = lastAssistant.content.slice(0, 90).trim();
        await host.onPinCardNote(card.id, note);
        statusEl.textContent = "Pinned to card.";
        renderDrawer();
    });
    toProofBtn.addEventListener("click", async () => {
        const card = host.getActiveCardContext();
        if (!card || busy)
            return;
        const msgs = loadThread();
        const userOnly = msgs.filter((m) => m.role === "user").map((m) => m.content).join(" ").trim();
        if (!userOnly)
            return;
        busy = true;
        statusEl.textContent = "Distilling your explanation...";
        try {
            const res = await fetch("/api/tutor-chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "summarize_proof", cardContext: card, messages: msgs.slice(-8) }),
            });
            const data = await res.json();
            const draft = String(data?.reply || userOnly).slice(0, 650).trim();
            setOpen(false);
            host.onExportToProof(card.id, draft);
        }
        catch {
            setOpen(false);
            host.onExportToProof(card.id, userOnly.slice(0, 650));
        }
        finally {
            busy = false;
            statusEl.textContent = "";
        }
    });
    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text || busy)
            return;
        const card = forceGeneral ? null : host.getActiveCardContext();
        const msgs = [...loadThread(), { role: "user", content: text }];
        saveThread(msgs);
        input.value = "";
        busy = true;
        sendBtn.disabled = true;
        statusEl.textContent = "Thinking...";
        renderDrawer();
        try {
            const res = await fetch("/api/tutor-chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "chat", cardContext: card, messages: msgs.slice(-8) }),
            });
            if (res.status === 429) {
                statusEl.textContent = "Rate limit hit—try again in a moment.";
                return;
            }
            const data = await res.json();
            const reply = String(data?.reply || "Couldn't generate a reply.").slice(0, MAX_REPLY_CHARS).trim();
            saveThread([...msgs, { role: "assistant", content: reply }]);
            statusEl.textContent = data?.fallback ? "Offline/fallback mode." : "";
        }
        catch {
            statusEl.textContent = "Connection error—your message is saved.";
        }
        finally {
            busy = false;
            sendBtn.disabled = false;
            renderDrawer();
        }
    });
    return {
        refresh: () => {
            forceGeneral = false;
            if (!drawer.hidden)
                renderDrawer();
        },
        close: () => setOpen(false),
    };
}
