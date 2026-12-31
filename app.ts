import { initTutorDrawer, type TutorCardContext } from "./tutor-drawer.js";
import { createSprintAndGate } from "./sprint-gate.js";
const SUPABASE_URL = "https://ddywvrihumxgoduxgblg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_bT5pMkNctrn6PruZese1Fw_WNUxqjZj";



const STORAGE_BUCKET = "study-attachments";
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXTS = new Set([
  "pdf", "doc", "docx", "ppt", "pptx", "mp3", "mp4", "png", "jpg", "jpeg", "webp",
]);

type ProofMode = "writing" | "dictation" | "audio";

interface Task {
  id: string;
  user_id: string;
  title: string;
  completed: boolean;
  source_url?: string | null;
  attachment_name?: string | null;
  attachment_path?: string | null;
  attachment_kind?: string | null;
  attachment_size?: number | null;
  proof_mode: ProofMode | null;
  proof_text: string | null;
  proof_updated_at: string | null;
  pins?: string[] | null;
}

interface AuthUser {
  id: string;
  email?: string;
  user_metadata?: { display_name?: string; full_name?: string };
}

interface SpeechEventLike {
  results: {
    length: number;
    [index: number]: { length: number; [index: number]: { transcript: string } };
  };
}

interface SpeechRecognizerLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognizerLike;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabaseClient = (window as any).supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Auth elements
const authScreen = document.getElementById("auth-screen") as HTMLElement;
const appWorkspace = document.getElementById("app-workspace") as HTMLElement;
const googleSignInBtn = document.getElementById("google-signin-btn") as HTMLButtonElement;
const tabSignIn = document.getElementById("tab-signin") as HTMLButtonElement;
const tabSignUp = document.getElementById("tab-signup") as HTMLButtonElement;
const authForm = document.getElementById("auth-form") as HTMLFormElement;
const authName = document.getElementById("auth-name") as HTMLInputElement;
const authEmail = document.getElementById("auth-email") as HTMLInputElement;
const authPassword = document.getElementById("auth-password") as HTMLInputElement;
const authStatus = document.getElementById("auth-status") as HTMLParagraphElement;
const authSubmitBtn = document.getElementById("auth-submit-btn") as HTMLButtonElement;
const signOutBtn = document.getElementById("signout-btn") as HTMLButtonElement;

// Workspace elements
const profileAvatar = document.getElementById("profile-avatar") as HTMLDivElement;
const profileName = document.getElementById("profile-name") as HTMLSpanElement;
const streakCount = document.getElementById("streak-count") as HTMLSpanElement;
const xpCount = document.getElementById("xp-count") as HTMLSpanElement;
const receiptBtn = document.getElementById("receipt-btn") as HTMLButtonElement;

const form = document.getElementById("task-form") as HTMLFormElement;
const taskInput = document.getElementById("task-input") as HTMLInputElement;
const toggleLinkBtn = document.getElementById("toggle-link-btn") as HTMLButtonElement;
const linkDrawer = document.getElementById("link-drawer") as HTMLDivElement;
const sourceUrlInput = document.getElementById("source-url-input") as HTMLInputElement;
const attachmentInput = document.getElementById("attachment-input") as HTMLInputElement;
const fileChipRow = document.getElementById("file-chip-row") as HTMLDivElement;
const fileChipLabel = document.getElementById("file-chip-label") as HTMLSpanElement;
const clearFileBtn = document.getElementById("clear-file-btn") as HTMLButtonElement;

const statRatio = document.getElementById("stat-ratio") as HTMLSpanElement;
const progressLabel = document.getElementById("progress-label") as HTMLSpanElement;
const progressFill = document.getElementById("progress-fill") as HTMLDivElement;
const sparkLayer = document.getElementById("spark-layer") as HTMLDivElement;
const activeListEl = document.getElementById("active-list") as HTMLDivElement;
const doneListEl = document.getElementById("done-list") as HTMLDivElement;
const activeCountEl = document.getElementById("active-count") as HTMLSpanElement;
const doneCountEl = document.getElementById("done-count") as HTMLSpanElement;

// Proof Modal elements
const proofModal = document.getElementById("proof-modal") as HTMLDivElement;
const proofTaskTitle = document.getElementById("proof-task-title") as HTMLHeadingElement;
const proofSourceLink = document.getElementById("proof-source-link") as HTMLAnchorElement;
const closeProofBtn = document.getElementById("close-proof-btn") as HTMLButtonElement;
const modeTabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".mode-tab"));
const writingPanel = document.getElementById("writing-panel") as HTMLDivElement;
const writingInput = document.getElementById("writing-input") as HTMLTextAreaElement;
const dictationPanel = document.getElementById("dictation-panel") as HTMLDivElement;
const toggleDictationBtn = document.getElementById("toggle-dictation-btn") as HTMLButtonElement;
const dictationStatus = document.getElementById("dictation-status") as HTMLSpanElement;
const dictationInput = document.getElementById("dictation-input") as HTMLTextAreaElement;
const audioPanel = document.getElementById("audio-panel") as HTMLDivElement;
const recordAudioBtn = document.getElementById("record-audio-btn") as HTMLButtonElement;
const stopAudioBtn = document.getElementById("stop-audio-btn") as HTMLButtonElement;
const audioTimer = document.getElementById("audio-timer") as HTMLSpanElement;
const discardAudioBtn = document.getElementById("discard-audio-btn") as HTMLButtonElement;
const audioStatus = document.getElementById("audio-status") as HTMLSpanElement;
const audioPlayback = document.getElementById("audio-playback") as HTMLAudioElement;
const proofHint = document.getElementById("proof-hint") as HTMLParagraphElement;
const saveProofBtn = document.getElementById("save-proof-btn") as HTMLButtonElement;

// Receipt Modal elements
const receiptModal = document.getElementById("receipt-modal") as HTMLDivElement;
const receiptText = document.getElementById("receipt-text") as HTMLPreElement;
const closeReceiptBtn = document.getElementById("close-receipt-btn") as HTMLButtonElement;
const copyReceiptBtn = document.getElementById("copy-receipt-btn") as HTMLButtonElement;

let isSignUpMode = false;
let currentUser: AuthUser | null = null;
let tasks: Task[] = [];
let pendingFile: File | null = null;
let modalTaskId: string | null = null;
let activeTutorCardId: string | null = null;
let sprintGate: ReturnType<typeof createSprintAndGate> | null = null;
let tutorApi: { refresh: () => void; close: () => void } | null = null;
let currentMode: ProofMode = "writing";
let lastMasteredId: string | null = null;
const expandedProofIds = new Set<string>();

let recognizer: SpeechRecognizerLike | null = null;
let isRecognizing = false;
let audioRecorder: MediaRecorder | null = null;
let audioStream: MediaStream | null = null;
let audioChunks: BlobPart[] = [];
let timerHandle: number | null = null;
let recordSeconds = 0;
const sessionAudioUrls = new Map<string, string>();

function normalizeTitle(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function getFileExt(name: string): string {
  const parts = name.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() || "" : "";
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Link";
  }
}

function formatTimer(sec: number): string {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function isRusty(task: Task): boolean {
  if (!task.completed || !task.proof_updated_at) return false;
  const days = (Date.now() - new Date(task.proof_updated_at).getTime()) / (1000 * 60 * 60 * 24);
  return days >= 3;
}

function computeStreakDays(list: Task[]): number {
  const days = new Set(
    list
      .filter((t) => t.completed && t.proof_updated_at)
      .map((t) => new Date(t.proof_updated_at as string).toISOString().slice(0, 10))
  );
  let streak = 0;
  const cursor = new Date();
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function fireSparks(pct: number): void {
  const origin = Math.min(Math.max(pct, 5), 98);
  for (let i = 0; i < 10; i++) {
    const spark = document.createElement("span");
    spark.className = "spark";
    spark.style.left = `${origin}%`;
    const angle = (Math.PI * 2 * i) / 10;
    const dist = 18 + Math.random() * 24;
    spark.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
    spark.style.setProperty("--ty", `${Math.sin(angle) * dist}px`);
    spark.style.background = i % 2 === 0 ? "#c8ff00" : "#8b5cf6";
    sparkLayer.appendChild(spark);
    setTimeout(() => spark.remove(), 650);
  }
}

async function openAttachment(path: string): Promise<void> {
  const { data, error } = await supabaseClient.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(path, 120);
  if (error || !data?.signedUrl) return;
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

// Auth
googleSignInBtn.addEventListener("click", async () => {
  authStatus.textContent = "Redirecting to Google...";
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.origin },
  });
  if (error) authStatus.textContent = error.message;
});

function setAuthMode(signUp: boolean): void {
  isSignUpMode = signUp;
  tabSignIn.classList.toggle("active", !signUp);
  tabSignUp.classList.toggle("active", signUp);
  authName.hidden = !signUp;
  authName.required = signUp;
  authSubmitBtn.textContent = signUp ? "Create profile" : "Sign in";
  authStatus.textContent = "";
}

tabSignIn.addEventListener("click", () => setAuthMode(false));
tabSignUp.addEventListener("click", () => setAuthMode(true));

authForm.addEventListener("submit", async (e: Event) => {
  e.preventDefault();
  authStatus.textContent = isSignUpMode ? "Creating profile..." : "Signing in...";
  const email = authEmail.value.trim();
  const password = authPassword.value;

  if (isSignUpMode) {
    const displayName = authName.value.trim() || email.split("@")[0];
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName } },
    });
    if (error) { authStatus.textContent = error.message; return; }
    if (data.session?.user) await enterWorkspace(data.session.user);
    else authStatus.textContent = "Account created — confirm email or sign in.";
  } else {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) { authStatus.textContent = error.message; return; }
    await enterWorkspace(data.user);
  }
});

signOutBtn.addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  tutorApi?.close();
  activeTutorCardId = null;
  currentUser = null;
  tasks = [];
  authScreen.hidden = false;
  appWorkspace.hidden = true;
});

async function enterWorkspace(user: AuthUser): Promise<void> {
  if (currentUser?.id === user.id && !appWorkspace.hidden) return;
  currentUser = user;
  const name =
    user.user_metadata?.display_name ||
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "Learner";
  profileName.textContent = name;
  profileAvatar.textContent = name.charAt(0).toUpperCase();
  authScreen.hidden = true;
  appWorkspace.hidden = false;

  if (!tutorApi) {
    sprintGate = createSprintAndGate({
      onCommitProofAndMaster: async (cardId, proofText) => {
        const target = tasks.find((t) => t.id === cardId);
        if (!target) return;
        target.proof_text = proofText;
        target.proof_mode = target.proof_mode ?? ("feynman" as ProofMode);
        target.proof_updated_at = new Date().toISOString();
        target.completed = true;
        lastMasteredId = target.id;
        await (window as unknown as { saveTasks?: () => Promise<void> | void }).saveTasks?.();
        render();
      },
    });
    sprintGate.onChange(() => render());
    tutorApi = initTutorDrawer({
      getUserId: () => currentUser?.id ?? null,
      getActiveCardContext: (): TutorCardContext | null => {
        const card =
          tasks.find((t) => t.id === modalTaskId) ||
          tasks.find((t) => t.id === activeTutorCardId) ||
          null;
        if (!card) return null;
        return {
          id: card.id,
          title: card.title,
          status: card.completed ? "mastered" : "active",
          sourceUrl: card.source_url,
          attachmentMeta: card.attachment_name,
          pins: card.pins ?? [],
        };
      },
      onPinCardNote: async (cardId: string, note: string) => {
        const target = tasks.find((t) => t.id === cardId);
        if (!target) return;
        const nextPins = [...(target.pins ?? []), note].slice(-5);
        const { error } = await supabaseClient
          .from("study_tasks")
          .update({ pins: nextPins })
          .eq("id", cardId);
        if (!error) {
          target.pins = nextPins;
          render();
        }
      },
      onExportToProof: (cardId: string, summary: string) => {
        openProofModal(cardId);
        setMode("writing");
        writingInput.value = summary;
        updateProofValidationUI();
      },
    });
  } else {
    tutorApi.refresh();
  }

  await fetchTasks();
}

async function fetchTasks(): Promise<void> {
  if (!currentUser) return;
  const { data, error } = await supabaseClient
    .from("study_tasks")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) { console.error("Error loading tasks:", error); return; }
  tasks = (data || []) as Task[];
  render();
}

async function addTask(title: string, sourceUrl: string | null, file: File | null): Promise<void> {
  if (!currentUser) return;
  let attachmentPath: string | null = null;
  let attachmentKind: string | null = null;

  if (file) {
    const ext = getFileExt(file.name);
    const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const objectPath = `${currentUser.id}/${safeName}`;
    const { error: uploadErr } = await supabaseClient.storage
      .from(STORAGE_BUCKET)
      .upload(objectPath, file, { upsert: false });
    if (uploadErr) { console.error("Upload failed:", uploadErr); return; }
    attachmentPath = objectPath;
    attachmentKind = ext.toUpperCase() || "FILE";
  }

  const payload: Record<string, unknown> = {
    user_id: currentUser.id,
    title,
    completed: false,
    source_url: sourceUrl,
    attachment_name: file ? file.name : null,
    attachment_path: attachmentPath,
    attachment_kind: attachmentKind,
    attachment_size: file ? file.size : null,
  };

  const { data, error } = await supabaseClient
    .from("study_tasks")
    .insert(payload)
    .select("*")
    .single();
  if (error) { console.error("Error adding task:", error); return; }
  tasks.unshift(data as Task);
  render();
}

async function reopenTask(id: string): Promise<void> {
  const target = tasks.find((t) => t.id === id);
  if (!target) return;
  const { error } = await supabaseClient
    .from("study_tasks")
    .update({ completed: false })
    .eq("id", id);
  if (error) return;
  target.completed = false;
  render();
}

async function deleteTask(id: string): Promise<void> {
  const target = tasks.find((t) => t.id === id);
  if (target?.attachment_path) {
    await supabaseClient.storage.from(STORAGE_BUCKET).remove([target.attachment_path]);
  }
  const { error } = await supabaseClient.from("study_tasks").delete().eq("id", id);
  if (error) return;
  tasks = tasks.filter((t) => t.id !== id);
  if (activeTutorCardId === id) activeTutorCardId = null;
  expandedProofIds.delete(id);
  sessionAudioUrls.delete(id);
  render();
}

function render(): void {
  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  statRatio.textContent = `${done} / ${total} mastered`;
  progressLabel.textContent = `${pct}%`;
  xpCount.textContent = `${done * 25} XP`;
  streakCount.textContent = `${computeStreakDays(tasks)}d`;
  progressFill.style.width = `${pct}%`;
  progressFill.classList.toggle("is-complete", total > 0 && pct === 100);

  const active = tasks.filter((t) => !t.completed);
  const mastered = tasks.filter((t) => t.completed);
  activeCountEl.textContent = String(active.length);
  doneCountEl.textContent = String(mastered.length);

  activeListEl.innerHTML = "";
  if (active.length === 0) {
    activeListEl.innerHTML = '<p class="col-empty">Queue clear. Drop a topic above to start.</p>';
  } else {
    active.forEach((t) => activeListEl.appendChild(createActiveCard(t)));
  }

  doneListEl.innerHTML = "";
  if (mastered.length === 0) {
    doneListEl.innerHTML = '<p class="col-empty">Zero mastered yet. Prove your first card.</p>';
  } else {
    mastered.forEach((t) => doneListEl.appendChild(createMasteredCard(t)));
  }
  lastMasteredId = null;
}

function appendSourceOrFilePill(container: HTMLElement, task: Task): void {
  if (task.attachment_path && task.attachment_kind) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "source-pill";
    btn.textContent = `${task.attachment_kind} ↗`;
    btn.title = task.attachment_name || "Open attachment";
    btn.addEventListener("click", () => openAttachment(task.attachment_path as string));
    container.appendChild(btn);
  } else if (task.source_url) {
    const link = document.createElement("a");
    link.className = "source-pill";
    link.href = task.source_url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${extractDomain(task.source_url)} ↗`;
    container.appendChild(link);
  }
}

function createActiveCard(task: Task): HTMLElement {
  const card = document.createElement("article");
  card.className = "study-card";
  card.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    activeTutorCardId = task.id;
    tutorApi?.refresh();
  });

  if (task.proof_mode || task.source_url || task.attachment_kind) {
    const top = document.createElement("div");
    top.className = "card-top";
    if (task.proof_mode) {
      const pb = document.createElement("span");
      pb.className = "badge badge-proof";
      pb.textContent = task.proof_mode;
      top.appendChild(pb);
    }
    appendSourceOrFilePill(top, task);
    card.appendChild(top);
  }

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = normalizeTitle(task.title);
  card.appendChild(title);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const group = document.createElement("div");
  group.className = "action-group";

  const proveBtn = document.createElement("button");
  proveBtn.type = "button";
  proveBtn.className = "card-btn prove-btn";
  proveBtn.textContent = "Prove & complete";
  if (sprintGate) {
    card.prepend(sprintGate.renderSprintPill(task.id, card));
  }
  proveBtn.addEventListener("click", () => {
    if (sprintGate && (!task.proof_text || !task.proof_text.trim())) {
      void sprintGate.openRecallGate(
        {
          id: task.id,
          title: task.title,
          sourceUrl: task.source_url,
          attachmentMeta: task.attachment_kind || null,
          pins: [],
        },
        card,
        task.proof_text || ""
      );
      return;
    }
    openProofModal(task.id);
  });
  group.appendChild(proveBtn);

  const del = document.createElement("button");
  del.type = "button";
  del.className = "card-btn delete-btn";
  del.textContent = "Delete";
  del.addEventListener("click", () => deleteTask(task.id));

  actions.append(group, del);
  card.appendChild(actions);
  return card;
}

function createMasteredCard(task: Task): HTMLElement {
  const card = document.createElement("article");
  card.className = `study-card is-done${task.id === lastMasteredId ? " just-mastered" : ""}`;

  const head = document.createElement("div");
  head.className = "mastered-head";

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = normalizeTitle(task.title);
  head.appendChild(title);

  const pills = document.createElement("div");
  pills.className = "mastered-pills";
  if (isRusty(task)) {
    const rb = document.createElement("span");
    rb.className = "badge badge-rusty";
    rb.textContent = "Due review";
    pills.appendChild(rb);
  }
  if (task.proof_mode) {
    const pb = document.createElement("span");
    pb.className = "badge badge-proof";
    pb.textContent = task.proof_mode;
    pills.appendChild(pb);
  }
  appendSourceOrFilePill(pills, task);
  head.appendChild(pills);
  card.appendChild(head);

  const isExpanded = expandedProofIds.has(task.id);
  const strip = document.createElement("button");
  strip.type = "button";
  strip.className = "proof-strip";
  const labelText = task.proof_text || "Proof saved";
  strip.textContent = `${isExpanded ? "▾" : "▸"} ${labelText}`;
  strip.addEventListener("click", () => {
    if (expandedProofIds.has(task.id)) expandedProofIds.delete(task.id);
    else expandedProofIds.add(task.id);
    render();
  });
  card.appendChild(strip);

  if (isExpanded) {
    const drawer = document.createElement("div");
    drawer.className = "proof-drawer";
    const textEl = document.createElement("div");
    textEl.textContent = task.proof_text || "Proof saved.";
    drawer.appendChild(textEl);

    const audioUrl = sessionAudioUrls.get(task.id);
    if (audioUrl) {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.src = audioUrl;
      audio.className = "card-audio";
      drawer.appendChild(audio);
    }
    card.appendChild(drawer);
  }

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const group = document.createElement("div");
  group.className = "action-group";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "card-btn";
  editBtn.textContent = "Edit proof";
  editBtn.addEventListener("click", () => openProofModal(task.id));

  const reopenBtn = document.createElement("button");
  reopenBtn.type = "button";
  reopenBtn.className = "card-btn";
  reopenBtn.textContent = "Reopen";
  reopenBtn.addEventListener("click", () => reopenTask(task.id));
  group.append(editBtn, reopenBtn);

  const del = document.createElement("button");
  del.type = "button";
  del.className = "card-btn delete-btn";
  del.textContent = "Delete";
  del.addEventListener("click", () => deleteTask(task.id));

  actions.append(group, del);
  card.appendChild(actions);
  return card;
}

// Receipt Modal
receiptBtn.addEventListener("click", () => {
  const mastered = tasks.filter((t) => t.completed);
  const xp = mastered.length * 25;
  const streak = computeStreakDays(tasks);
  const lines = [
    "STUDY DESK // MASTERY RECEIPT",
    `Mastered: ${mastered.length} / ${tasks.length}`,
    `XP: ${xp}  |  Proof Streak: ${streak}d`,
    "---",
    ...(mastered.length
      ? mastered.map((t) => `✓ ${normalizeTitle(t.title)} [${t.proof_mode || "proof"}]`)
      : ["No mastered cards yet."]),
  ];
  receiptText.textContent = lines.join("\n");
  receiptModal.hidden = false;
});

closeReceiptBtn.addEventListener("click", () => { receiptModal.hidden = true; });
receiptModal.addEventListener("click", (e) => { if (e.target === receiptModal) receiptModal.hidden = true; });
copyReceiptBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(receiptText.textContent || "");
    copyReceiptBtn.textContent = "Copied!";
    setTimeout(() => { copyReceiptBtn.textContent = "Copy receipt"; }, 1400);
  } catch { /* ignore */ }
});

// Proof Modal
function getSpeechCtor(): SpeechCtor | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition;
}

function stopDictation(): void {
  if (recognizer && isRecognizing) {
    try { recognizer.stop(); } catch { /* ignore */ }
  }
  isRecognizing = false;
  recognizer = null;
  toggleDictationBtn.textContent = "Start speaking";
}

function stopAudioTimer(): void {
  if (timerHandle !== null) {
    window.clearInterval(timerHandle);
    timerHandle = null;
  }
}

function stopAudioRecording(): void {
  stopAudioTimer();
  if (audioRecorder && audioRecorder.state !== "inactive") {
    try { audioRecorder.stop(); } catch { /* ignore */ }
  }
  if (audioStream) {
    audioStream.getTracks().forEach((t) => t.stop());
    audioStream = null;
  }
  recordAudioBtn.disabled = false;
  stopAudioBtn.disabled = true;
}

function hasValidProofForCurrentMode(): boolean {
  if (currentMode === "writing") return writingInput.value.trim().length > 0;
  if (currentMode === "dictation") return dictationInput.value.trim().length > 0;
  return modalTaskId !== null && sessionAudioUrls.has(modalTaskId);
}

function updateProofValidationUI(): void {
  const valid = hasValidProofForCurrentMode();
  saveProofBtn.disabled = !valid;
  if (valid) {
    proofHint.textContent = "Proof ready — save to mark Mastered (+25 XP).";
    proofHint.classList.add("is-ready");
  } else {
    proofHint.textContent = "Add a note, transcript, or voice clip to unlock mastery.";
    proofHint.classList.remove("is-ready");
  }
}

function setMode(mode: ProofMode): void {
  stopDictation();
  stopAudioRecording();
  currentMode = mode;
  modeTabs.forEach((t) => t.classList.toggle("active", t.dataset.mode === mode));
  writingPanel.hidden = mode !== "writing";
  dictationPanel.hidden = mode !== "dictation";
  audioPanel.hidden = mode !== "audio";

  if (mode === "audio" && modalTaskId) {
    const existing = sessionAudioUrls.get(modalTaskId);
    audioPlayback.hidden = !existing;
    discardAudioBtn.hidden = !existing;
    if (existing) {
      audioPlayback.src = existing;
      audioStatus.textContent = "Voice clip ready. Play back or discard.";
    } else {
      audioStatus.textContent = "Record a short voice explanation.";
    }
  }
  updateProofValidationUI();
}

function openProofModal(taskId: string): void {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;
  modalTaskId = taskId;
  activeTutorCardId = taskId;
  tutorApi?.refresh();
  proofTaskTitle.textContent = normalizeTitle(task.title);

  if (task.source_url) {
    proofSourceLink.href = task.source_url;
    proofSourceLink.textContent = `Open ${extractDomain(task.source_url)} ↗`;
    proofSourceLink.hidden = false;
  } else {
    proofSourceLink.hidden = true;
  }

  const mode: ProofMode = task.proof_mode ?? "writing";
  writingInput.value = mode === "writing" ? (task.proof_text ?? "") : "";
  dictationInput.value = mode === "dictation" ? (task.proof_text ?? "") : "";
  audioTimer.hidden = true;
  proofModal.hidden = false;
  setMode(mode);
}

function closeProofModal(): void {
  stopDictation();
  stopAudioRecording();
  proofModal.hidden = true;
  modalTaskId = null;
  tutorApi?.refresh();
}

writingInput.addEventListener("input", updateProofValidationUI);
dictationInput.addEventListener("input", updateProofValidationUI);

toggleDictationBtn.addEventListener("click", () => {
  if (isRecognizing) { stopDictation(); dictationStatus.textContent = "Stopped."; return; }
  const Ctor = getSpeechCtor();
  if (!Ctor) { dictationStatus.textContent = "STT unsupported — switch to Writing."; return; }
  const seed = dictationInput.value.trim();
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = true;
  rec.onresult = (e: SpeechEventLike) => {
    let spoken = "";
    for (let i = 0; i < e.results.length; i++) spoken += e.results[i][0].transcript;
    dictationInput.value = seed ? `${seed} ${spoken.trim()}` : spoken.trim();
    updateProofValidationUI();
  };
  rec.onerror = () => { dictationStatus.textContent = "Mic blocked — switch to Writing."; };
  rec.onend = () => { isRecognizing = false; toggleDictationBtn.textContent = "Start speaking"; };
  recognizer = rec;
  isRecognizing = true;
  toggleDictationBtn.textContent = "Stop speaking";
  dictationStatus.textContent = "Listening...";
  rec.start();
});

recordAudioBtn.addEventListener("click", async () => {
  if (!modalTaskId) return;
  try {
    audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    recordSeconds = 0;
    audioTimer.textContent = "00:00";
    audioTimer.hidden = false;
    timerHandle = window.setInterval(() => {
      recordSeconds += 1;
      audioTimer.textContent = formatTimer(recordSeconds);
    }, 1000);

    audioRecorder = new MediaRecorder(audioStream);
    audioRecorder.ondataavailable = (e: BlobEvent) => { if (e.data.size > 0) audioChunks.push(e.data); };
    audioRecorder.onstop = () => {
      const url = URL.createObjectURL(new Blob(audioChunks, { type: "audio/webm" }));
      if (modalTaskId) sessionAudioUrls.set(modalTaskId, url);
      audioPlayback.src = url;
      audioPlayback.hidden = false;
      discardAudioBtn.hidden = false;
      audioStatus.textContent = `Recorded (${formatTimer(recordSeconds)}). Ready to save.`;
      updateProofValidationUI();
    };
    audioRecorder.start();
    recordAudioBtn.disabled = true;
    stopAudioBtn.disabled = false;
    discardAudioBtn.hidden = true;
    audioStatus.textContent = "Recording...";
  } catch {
    stopAudioTimer();
    audioTimer.hidden = true;
    audioStatus.textContent = "Mic blocked — switch to Writing to complete.";
  }
});

stopAudioBtn.addEventListener("click", stopAudioRecording);

discardAudioBtn.addEventListener("click", () => {
  if (!modalTaskId) return;
  sessionAudioUrls.delete(modalTaskId);
  audioPlayback.hidden = true;
  audioPlayback.src = "";
  discardAudioBtn.hidden = true;
  audioTimer.hidden = true;
  audioStatus.textContent = "Clip discarded.";
  updateProofValidationUI();
});

modeTabs.forEach((tab) => tab.addEventListener("click", () => setMode(tab.dataset.mode as ProofMode)));
closeProofBtn.addEventListener("click", closeProofModal);
proofModal.addEventListener("click", (e) => { if (e.target === proofModal) closeProofModal(); });

saveProofBtn.addEventListener("click", async () => {
  if (!modalTaskId || !hasValidProofForCurrentMode()) return;
  const text =
    currentMode === "writing"
      ? writingInput.value.trim()
      : currentMode === "dictation"
        ? dictationInput.value.trim()
        : `Voice note (${formatTimer(recordSeconds)})`;

  const now = new Date().toISOString();
  const { error } = await supabaseClient
    .from("study_tasks")
    .update({
      completed: true,
      proof_mode: currentMode,
      proof_text: text,
      proof_updated_at: now,
    })
    .eq("id", modalTaskId);

  if (!error) {
    const t = tasks.find((x) => x.id === modalTaskId);
    if (t) {
      t.completed = true;
      t.proof_mode = currentMode;
      t.proof_text = text;
      t.proof_updated_at = now;
      lastMasteredId = t.id;
    }
    render();
    const done = tasks.filter((x) => x.completed).length;
    const pct = tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100);
    fireSparks(pct);
  }
  closeProofModal();
});

// Composer
toggleLinkBtn.addEventListener("click", () => {
  const expanded = toggleLinkBtn.getAttribute("aria-expanded") === "true";
  toggleLinkBtn.setAttribute("aria-expanded", String(!expanded));
  linkDrawer.hidden = expanded;
  if (!expanded) sourceUrlInput.focus();
});

attachmentInput.addEventListener("change", () => {
  const file = attachmentInput.files?.[0] || null;
  if (!file) { pendingFile = null; fileChipRow.hidden = true; return; }
  const ext = getFileExt(file.name);
  if (!ALLOWED_EXTS.has(ext) || file.size > MAX_FILE_BYTES) {
    attachmentInput.value = "";
    pendingFile = null;
    fileChipRow.hidden = true;
    return;
  }
  pendingFile = file;
  fileChipLabel.textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
  fileChipRow.hidden = false;
});

clearFileBtn.addEventListener("click", () => {
  pendingFile = null;
  attachmentInput.value = "";
  fileChipRow.hidden = true;
});

form.addEventListener("submit", async (e: Event) => {
  e.preventDefault();
  const title = normalizeTitle(taskInput.value);
  if (!title) return;
  const url = sourceUrlInput.value.trim() || null;
  await addTask(title, url, pendingFile);

  taskInput.value = "";
  sourceUrlInput.value = "";
  linkDrawer.hidden = true;
  toggleLinkBtn.setAttribute("aria-expanded", "false");
  pendingFile = null;
  attachmentInput.value = "";
  fileChipRow.hidden = true;
  taskInput.focus();
});

supabaseClient.auth.onAuthStateChange(
  async (_event: string, session: { user?: AuthUser } | null) => {
    if (session?.user) await enterWorkspace(session.user);
  }
);

(async () => {
  const { data } = await supabaseClient.auth.getSession();
  if (data.session?.user) await enterWorkspace(data.session.user);
})();