const STORAGE = {
  chats: "orion_chats",
  knowledge: "orion_knowledge",
  settings: "orion_settings",
};

const $ = (selector) => document.querySelector(selector);
const chatList = $("#chatList");
const messagesEl = $("#messages");
const welcome = $("#welcome");
const input = $("#messageInput");
const sidebar = $("#sidebar");
const overlay = $("#overlay");

let chats = load(STORAGE.chats, []);
let knowledge = load(STORAGE.knowledge, []);
let settings = load(STORAGE.settings, {});
let activeChatId = null;

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

function makeId() { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

function ensureChat() {
  if (activeChatId && chats.some((chat) => chat.id === activeChatId)) return;
  const chat = { id: makeId(), title: "Новый чат", messages: [], updatedAt: Date.now() };
  chats.unshift(chat);
  activeChatId = chat.id;
  save(STORAGE.chats, chats);
  renderChatList();
}

function activeChat() { return chats.find((chat) => chat.id === activeChatId); }

function renderChatList() {
  chatList.innerHTML = "";
  chats
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .forEach((chat) => {
      const button = document.createElement("button");
      button.className = `chat-item${chat.id === activeChatId ? " active" : ""}`;
      button.textContent = chat.title;
      button.addEventListener("click", () => {
        activeChatId = chat.id;
        closeSidebar();
        renderMessages();
        renderChatList();
      });
      chatList.appendChild(button);
    });
}

function renderMessages() {
  const chat = activeChat();
  messagesEl.innerHTML = "";
  welcome.style.display = chat?.messages.length ? "none" : "flex";
  if (!chat) return;

  chat.messages.forEach((message) => {
    const row = document.createElement("div");
    row.className = `message ${message.role}`;
    row.innerHTML = `
      <div class="message-avatar">${message.role === "user" ? "А" : "O"}</div>
      <div class="message-body"></div>
    `;
    row.querySelector(".message-body").textContent = message.content;
    messagesEl.appendChild(row);
  });
  $("#chat").scrollTop = $("#chat").scrollHeight;
}

function addMessage(role, content) {
  const chat = activeChat();
  chat.messages.push({ role, content });
  chat.updatedAt = Date.now();
  if (role === "user" && chat.title === "Новый чат") {
    chat.title = content.slice(0, 34) + (content.length > 34 ? "…" : "");
  }
  save(STORAGE.chats, chats);
  renderChatList();
  renderMessages();
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[char]);
}

function getRelevantKnowledge(query) {
  if (!knowledge.length) return "";
  const terms = query.toLowerCase().split(/\W+/).filter((term) => term.length > 3);
  const ranked = knowledge.map((item) => {
    const text = item.content.toLowerCase();
    const score = terms.reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0);
    return { ...item, score };
  }).sort((a, b) => b.score - a.score);

  return ranked
    .filter((item) => item.score > 0 || !terms.length)
    .slice(0, 3)
    .map((item) => `Источник "${item.name}":\n${item.content.slice(0, 1200)}`)
    .join("\n\n");
}

async function askApi(prompt) {
  if (!settings.apiUrl || !settings.apiKey) return null;
  const context = getRelevantKnowledge(prompt);
  const system = context
    ? `Используй следующую базу знаний для ответа. Если информации недостаточно, честно скажи об этом.\n\n${context}`
    : "Отвечай кратко, ясно и по-русски.";
  const chatMessages = activeChat().messages.slice(-10).map(({ role, content }) => ({ role, content }));

  const response = await fetch(`${settings.apiUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify({
      model: settings.apiName || "gpt-4o-mini",
      messages: [{ role: "system", content: system }, ...chatMessages],
    }),
  });
  if (!response.ok) throw new Error(`API вернул ${response.status}`);
  const data = await response.json();
  return data.choices?.[0]?.message?.content?.trim();
}

function localAnswer(prompt) {
  const context = getRelevantKnowledge(prompt);
  const lower = prompt.toLowerCase();
  if (context) {
    return `На основе загруженных материалов:\n\n${context.slice(0, 1400)}\n\nПодключите API в настройках для более точной генерации ответа.`;
  }
  if (/(привет|здравствуй)/.test(lower)) return "Привет! Я готов помочь с текстом, планом, анализом или любой другой задачей.";
  if (/план|день/.test(lower)) return "Вот простой план:\n\n1. Выделите одну главную цель.\n2. Разделите её на 3–5 конкретных шагов.\n3. Начните с самой важной задачей и ограничьте отвлекающие факторы.\n4. Оставьте время на проверку и передышку.";
  if (/объясни|тема/.test(lower)) return "Назовите тему или вставьте текст — я объясню главное простыми словами, дам краткую суть и примеры.";
  if (/идея|креатив/.test(lower)) return "Попробуйте начать с обратного: определите проблему, найдите сильное ограничение и придумайте решение, которое нарушает обычную логику. Если назовёте сферу проекта, я предложу несколько конкретных направлений.";
  return "Я готов ответить на это задание. Для полной работы подключите совместимый API в настройках или добавьте документы в базу знаний.";
}

async function sendMessage(prompt) {
  const text = prompt.trim();
  if (!text) return;
  ensureChat();
  addMessage("user", text);
  input.value = "";
  resizeInput();

  const chat = activeChat();
  const typing = document.createElement("div");
  typing.className = "message assistant";
  typing.innerHTML = '<div class="message-avatar">O</div><div class="message-body typing">Думаю</div>';
  messagesEl.appendChild(typing);
  $("#chat").scrollTop = $("#chat").scrollHeight;

  let answer;
  try {
    answer = await askApi(text);
  } catch (error) {
    answer = `Не удалось обратиться к API: ${error.message}\n\nИспользован локальный режим.`;
  }
  typing.remove();
  addMessage("assistant", answer || localAnswer(text));
}

async function addKnowledgeFiles(files) {
  for (const file of files) {
    if (!/\.(txt|md|json|csv)$/i.test(file.name)) continue;
    const content = await file.text();
    if (!content.trim()) continue;
    knowledge.unshift({ id: makeId(), name: file.name, content: content.slice(0, 50000) });
  }
  save(STORAGE.knowledge, knowledge);
  renderKnowledge();
}

function renderKnowledge() {
  $("#knowledgeCount").textContent = knowledge.length;
  $("#knowledgeList").innerHTML = knowledge.length
    ? knowledge.map((item) => `
      <div class="knowledge-item">
        <span>${escapeHtml(item.name)}</span>
        <button data-remove="${item.id}" aria-label="Удалить">×</button>
      </div>`).join("")
    : '<div class="knowledge-item"><span>База знаний пуста</span></div>';
}

function openPanel(id) {
  const panel = document.getElementById(id);
  if (typeof panel.showModal === "function") panel.showModal();
  else panel.setAttribute("open", "");
}
function closeSidebar() {
  sidebar.classList.remove("open");
  overlay.classList.remove("show");
}
function resizeInput() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
}

$("#newChat").addEventListener("click", () => {
  const chat = { id: makeId(), title: "Новый чат", messages: [], updatedAt: Date.now() };
  chats.unshift(chat);
  activeChatId = chat.id;
  save(STORAGE.chats, chats);
  closeSidebar();
  renderChatList();
  renderMessages();
  input.focus();
});
$("#composerForm").addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(input.value);
});
input.addEventListener("input", resizeInput);
// Submit Enter explicitly so Shift+Enter remains a line break.
input.addEventListener("keypress", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage(input.value);
  }
});
document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => sendMessage(button.dataset.prompt));
});
$("#knowledgeButton").addEventListener("click", () => openPanel("knowledgePanel"));
$("#settingsButton").addEventListener("click", () => openPanel("settingsPanel"));
document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => document.getElementById(button.dataset.close).close());
});
$("#knowledgeInput").addEventListener("change", (event) => addKnowledgeFiles(event.target.files));
$("#fileInput").addEventListener("change", (event) => addKnowledgeFiles(event.target.files));
$("#attachButton").addEventListener("click", () => $("#fileInput").click());
$("#knowledgeList").addEventListener("click", (event) => {
  const id = event.target.dataset.remove;
  if (!id) return;
  knowledge = knowledge.filter((item) => item.id !== id);
  save(STORAGE.knowledge, knowledge);
  renderKnowledge();
});
$("#clearKnowledge").addEventListener("click", () => {
  knowledge = [];
  save(STORAGE.knowledge, knowledge);
  renderKnowledge();
});
$("#settingsForm").addEventListener("submit", (event) => {
  event.preventDefault();
  settings = {
    apiName: $("#apiModel").value.trim(),
    apiUrl: $("#apiUrl").value.trim(),
    apiKey: $("#apiKey").value.trim(),
  };
  save(STORAGE.settings, settings);
  $("#modelName").textContent = settings.apiName || "Orion Local";
  $("#settingsPanel").close();
});
$("#openSidebar").addEventListener("click", () => {
  sidebar.classList.add("open");
  overlay.classList.add("show");
});
$("#closeSidebar").addEventListener("click", closeSidebar);
overlay.addEventListener("click", closeSidebar);
$("#shareButton").addEventListener("click", async () => {
  if (navigator.share) await navigator.share({ title: "Orion", url: location.href });
  else navigator.clipboard?.writeText(location.href);
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLower()) {
    event.preventDefault();
    $("#newChat").click();
  }
});

if (!chats.length) ensureChat();
if (!activeChatId) activeChatId = chats[0]?.id;
$("#apiModel").value = settings.apiName || "Orion Local";
$("#apiUrl").value = settings.apiUrl || "";
$("#apiKey").value = settings.apiKey || "";
$("#modelName").textContent = settings.apiName || "Orion Local";
renderChatList();
renderMessages();
renderKnowledge();
