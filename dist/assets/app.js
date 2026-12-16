const isLLM = new URLSearchParams(location.search).get("channel") === "llm";
const storagePrefix = isLLM ? "llm-daily-" : "recsys-daily-";
const TOPIC_ORDER = [
  "生成式推荐",
  "LLM 与 Agent",
  "序列与会话推荐",
  "多模态推荐",
  "联邦与隐私推荐",
  "图与知识增强",
  "跨域与冷启动",
  "对话与交互推荐",
  "公平、可信与安全",
  "强化学习与长期价值",
  "评测、数据与复现",
  "工业系统与效率",
  "其他",
];

const topicColors = {
  "生成式推荐": "#e94f64",
  "LLM 与 Agent": "#f97316",
  "序列与会话推荐": "#2563eb",
  "多模态推荐": "#7c3aed",
  "联邦与隐私推荐": "#0891b2",
  "图与知识增强": "#0f766e",
  "跨域与冷启动": "#4f46e5",
  "对话与交互推荐": "#c026d3",
  "公平、可信与安全": "#d97706",
  "强化学习与长期价值": "#db2777",
  "评测、数据与复现": "#16a34a",
  "工业系统与效率": "#475569",
  "其他": "#64748b",
};

const NOTE_START_DATE = isLLM ? "2026-09-01" : "2026-09-10";

const state = {
  papers: [],
  topic: "全部",
  search: "",
  startDate: "",
  endDate: "",
  sort: isLLM ? "newest" : "score",
  notesOnly: false,
  savedOnly: false,
  interestOnly: false,
  saved: new Set(JSON.parse(localStorage.getItem(storagePrefix + "saved") || "[]")),
  followedTopics: new Set(JSON.parse(localStorage.getItem(storagePrefix + "followed-topics") || "[]")),
  customInterests: JSON.parse(localStorage.getItem(storagePrefix + "custom-interests") || "[]"),
  availableDates: new Map(),
  earliestDate: "",
  generatedAt: "",
  followLatest: true,
  calendarYear: null,
  calendarMonth: null,
  selectionState: "ready",
  pageSize: 30,
  lastCalendarNavAt: 0,
  lastCalendarNavDelta: 0,
  detailRequests: new Map(),
  fullArchivePromise: null,
};

const $ = selector => document.querySelector(selector);
const escapeHtml = (value = "") => String(value).replace(/[&<>'"]/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
}[char]));
const normalizeBullets = value => String(value || "")
  .split(/\n+/)
  .map(line => line.trim().replace(/^(?:🔸|•|-)+\s*/, ""))
  .filter(Boolean)
  .map(line => `🔸${line}`);
const bulletHtml = value => normalizeBullets(value)
  .map(line => `<p>${escapeHtml(line)}</p>`)
  .join("");
const hasFullTextNote = paper => Boolean(paper.has_full_text_note) || (paper.published >= NOTE_START_DATE
  && paper.note_basis === "full_text_pdf"
  && Boolean(paper.article_theme && paper.research_question && paper.main_contribution
    && paper.key_ideas && paper.analysis_summary && paper.personal_view));
const paperNoteText = paper => [
  "📝 论文笔记",
  "",
  `📖标题：${paper.title}`,
  `🌐来源：arXiv, ${paper.id}`,
  "",
  `笔记标题：${paper.article_theme}`,
  "",
  "🛎️文章简介",
  `🔸研究问题：${paper.research_question}`,
  `🔸主要贡献：${paper.main_contribution}`,
  "",
  "📝重点思路",
  ...normalizeBullets(paper.key_ideas),
  "",
  "🔎分析总结",
  ...normalizeBullets(paper.analysis_summary),
  "",
  "💡个人观点",
  paper.personal_view,
].join("\n");
async function copyPaperNote(paper) {
  const text = paperNoteText(paper);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
}
const formatDisplayDate = value => value
  ? new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(new Date(value + "T00:00:00"))
  : "—";
const formatDate = (year, month, day) => `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const shiftDate = (value, days) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return formatDate(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};
const parseDate = value => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const monthSerial = (year, month) => year * 12 + month;
const readDateHash = () => {
  const match = location.hash.match(/(?:^#|&)dates=(\d{4}-\d{2}-\d{2})(?:~(\d{4}-\d{2}-\d{2}))?/);
  return match ? { start: match[1], end: match[2] || match[1] } : null;
};
const updateDateHash = () => {
  if (!state.startDate) return;
  if (state.followLatest) {
    history.replaceState(null, "", `${location.pathname}${location.search}#latest`);
    return;
  }
  const range = state.startDate === state.endDate ? state.startDate : `${state.startDate}~${state.endDate}`;
  history.replaceState(null, "", `${location.pathname}${location.search}#dates=${range}`);
};
const resetPaging = () => { state.pageSize = 30; };

function setLatestWindow() {
  const today = beijingDateKey();
  state.startDate = shiftDate(today, -6);
  state.endDate = today;
  state.followLatest = true;
  state.selectionState = "ready";
  const date = parseDate(today);
  state.calendarYear = date.getFullYear();
  state.calendarMonth = date.getMonth();
}

async function fetchJson(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

function setupLLM() {
  document.body.classList.add("llm");
  document.title = "LLM 与 Agent · 每日论文";
  $(".brand h1").textContent = "LLM 与 Agent";
  $(".eyebrow").textContent = "LLM / AGENT DAILY";
  $(".intro").textContent = "追踪大语言模型与智能体技术，按日期和研究方向浏览 arXiv 新论文。";
  $(".topbar h2").textContent = "大模型与智能体";
  $(".site-switcher .active").removeAttribute("aria-current");
  $(".site-switcher .active").classList.remove("active");
  $("#llmLink").classList.add("active");
  $("#llmLink").setAttribute("aria-current", "page");
  $("#switchDaily").href = "./#latest";
  $("#switchDaily").textContent = "推荐系统";
  $(".project-callout strong").textContent = "每日追踪 · 2026 年 9 月 1 日起";
  $(".project-callout span").textContent = "按 arXiv 首次提交日期收录。每天优先为最新论文生成最多 50 篇中文 PDF 全文笔记，余量补历史。";
  $("#customInterestInput").placeholder = "如：KV Cache、MCP";
  $("#sortSelect option[value=score]").remove();
  $("#sortSelect").value = "newest";
  $(".score-explainer").hidden = true;
  $("footer p").textContent = "按标题关键词检索 arXiv，再结合摘要归类。未生成笔记的论文可直接查看原始摘要和 PDF。";
  $("#llmTools").hidden = false;
  $("#notesOnly").addEventListener("change", event => {
    state.notesOnly = event.target.checked;
    resetPaging();
    render();
  });
}

const dayCache = new Map();
let rangeRequest = 0;
async function loadRange() {
  if (!isLLM) return render();
  const request = ++rangeRequest;
  const days = [...state.availableDates.keys()].filter(day => day >= state.startDate && day <= state.endDate);
  state.papers = [];
  state.loading = true;
  $("#papers").setAttribute("aria-busy", "true");
  $("#papers").replaceChildren();
  renderSkeletons();
  $("#loadMore").hidden = true;
  $("#noteStats").textContent = "正在读取选中日期的论文…";
  $("#paperCount").textContent = $("#topicCount").textContent = "—";
  renderTopicFilters();
  const remaining = days.filter(day => !dayCache.has(day));
  async function worker() {
    while (remaining.length && request === rangeRequest) {
      const day = remaining.pop();
      const papers = await fetchJson(`./data/llm/${day}.json`, 30000);
      for (const p of papers) {
        p.url = "https://arxiv.org/abs/" + p.id;
        p.pdf_url = "https://arxiv.org/pdf/" + p.id;
      }
      dayCache.set(day, papers);
    }
  }
  try {
    await Promise.all(Array.from({length: 5}, worker));
    if (request !== rangeRequest) return;
    state.papers = days.flatMap(day => dayCache.get(day));
    state.loading = false;
    render();
  } catch {
    if (request !== rangeRequest) return;
    $("#papers").setAttribute("aria-busy", "false");
    $("#papers").innerHTML = '<button class="load-more" type="button">加载失败，点击重试</button>';
    $("#papers button").onclick = loadRange;
    $("#noteStats").textContent = "部分日期未能加载";
  }
}

async function init() {
  if (isLLM) setupLLM();
  renderSkeletons();
  try {
    let payload;
    if (isLLM) {
      payload = await fetchJson("./data/llm/index.json");
      state.availableDates = new Map(Object.entries(payload.days).sort());
      TOPIC_ORDER.splice(0, TOPIC_ORDER.length, ...payload.topics);
      const palette = Object.values(topicColors);
      TOPIC_ORDER.forEach((topic, i) => { topicColors[topic] = palette[i % palette.length]; });
    } else try {
      payload = await fetchJson("./data/recommendations-index.json");
    } catch {
      payload = await fetchJson("./data/recommendations.json", 25000);
    }
    state.papers = payload.papers || [];
    state.generatedAt = payload.generated_at || "";
    state.papers.forEach(paper => {
      const date = paper.published;
      if (date) state.availableDates.set(date, (state.availableDates.get(date) || 0) + 1);
    });

    const dates = [...state.availableDates.keys()].sort();
    const latest = dates.at(-1) || "";
    if (latest) {
      state.earliestDate = dates[0];
      const hashRange = readDateHash();
      const legacyDefault = !isLLM && hashRange
        && hashRange.start === dates[Math.max(0, dates.length - 7)]
        && hashRange.end === latest;
      if (!hashRange || location.hash === "#latest" || legacyDefault) {
        setLatestWindow();
      } else {
        state.startDate = hashRange.start;
        state.endDate = hashRange.end;
        state.followLatest = false;
        if (state.startDate > state.endDate) [state.startDate, state.endDate] = [state.endDate, state.startDate];
        const calendarDate = parseDate(state.endDate);
        state.calendarYear = calendarDate.getFullYear();
        state.calendarMonth = calendarDate.getMonth();
      }
    }

    renderCalendar();
    renderRangeDisplay();
    updateDateHash();
    renderTopicFilters();
    renderFollowedTopics();
    bindEvents();
    await loadRange();
  } catch {
    $("#papers").innerHTML = '<div class="empty"><strong>论文数据加载失败</strong><span>请稍后刷新页面。</span></div>';
    $("#papers").setAttribute("aria-busy", "false");
  }
}

function beijingDateKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function renderSkeletons() {
  const template = $("#skeletonTemplate");
  for (let i = 0; i < 4; i += 1) $("#papers").append(template.content.cloneNode(true));
}

function renderCalendar() {
  if (state.calendarYear == null) return;
  const year = state.calendarYear;
  const month = state.calendarMonth;
  const startWeekDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = beijingDateKey();
  const todayDate = parseDate(today);
  const earliestDate = state.earliestDate ? parseDate(state.earliestDate) : null;
  const visibleMonth = monthSerial(year, month);
  const earliestMonth = earliestDate ? monthSerial(earliestDate.getFullYear(), earliestDate.getMonth()) : visibleMonth;
  const latestMonth = monthSerial(todayDate.getFullYear(), todayDate.getMonth());
  const atEarliestMonth = visibleMonth <= earliestMonth;
  const atLatestMonth = visibleMonth >= latestMonth;
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  let html = `
    <div class="calendar-head">
      <button class="calendar-nav" type="button" data-calendar-nav="-1" aria-label="上个月" ${atEarliestMonth ? "disabled" : ""}>‹</button>
      <strong>${year} 年 ${month + 1} 月</strong>
      <button class="calendar-nav" type="button" data-calendar-nav="1" aria-label="下个月" ${atLatestMonth ? "disabled" : ""}>›</button>
    </div>
    <div class="calendar-grid">
      ${weekdays.map(day => `<span class="calendar-dow">${day}</span>`).join("")}
      ${Array.from({ length: startWeekDay }, () => '<span class="calendar-day"></span>').join("")}
  `;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = formatDate(year, month, day);
    const available = state.availableDates.has(date);
    const selectable = date <= today && (!state.earliestDate || date >= state.earliestDate);
    const classes = ["calendar-day"];
    if (selectable) classes.push("selectable");
    if (available) classes.push("available");
    if (state.startDate && state.endDate && date > state.startDate && date < state.endDate) classes.push("in-range");
    if (date === state.startDate || date === state.endDate) classes.push("selected");
    const count = state.availableDates.get(date) || 0;
    const title = available ? `${date} · ${count} 篇` : `${date} · 暂无论文`;
    html += `<button type="button" class="${classes.join(" ")}" ${selectable ? `data-date="${date}" title="${title}"` : "disabled"}>${day}</button>`;
  }
  html += "</div>";
  $("#datePicker").innerHTML = html;
}

function changeCalendarMonth(delta) {
  const now = Date.now();
  if (delta === state.lastCalendarNavDelta && now - state.lastCalendarNavAt < 350) return;

  const todayDate = parseDate(beijingDateKey());
  const earliestDate = state.earliestDate ? parseDate(state.earliestDate) : todayDate;
  const earliestMonth = monthSerial(earliestDate.getFullYear(), earliestDate.getMonth());
  const latestMonth = monthSerial(todayDate.getFullYear(), todayDate.getMonth());
  const currentMonth = monthSerial(state.calendarYear, state.calendarMonth);
  const targetMonth = Math.min(latestMonth, Math.max(earliestMonth, currentMonth + delta));
  if (targetMonth === currentMonth) return;

  state.lastCalendarNavAt = now;
  state.lastCalendarNavDelta = delta;
  state.calendarYear = Math.floor(targetMonth / 12);
  state.calendarMonth = targetMonth % 12;
  renderCalendar();
}

function renderRangeDisplay() {
  const display = $("#dateRangeDisplay");
  if (!state.startDate) {
    display.textContent = "暂无日期数据";
  } else if (state.followLatest) {
    display.textContent = `${state.startDate} → ${state.endDate} · 跟随最新`;
  } else if (state.selectionState === "picking") {
    display.textContent = `当前 ${state.startDate} · 再点一个日期可选区间`;
  } else if (state.startDate === state.endDate) {
    display.textContent = `当前：${state.startDate}`;
  } else {
    display.textContent = `${state.startDate} → ${state.endDate}`;
  }
}

function handleDateClick(date) {
  state.followLatest = false;
  if (state.selectionState === "ready") {
    state.startDate = date;
    state.endDate = date;
    state.selectionState = "picking";
  } else {
    if (date < state.startDate) {
      state.endDate = state.startDate;
      state.startDate = date;
    } else {
      state.endDate = date;
    }
    state.selectionState = "ready";
  }
  if (isLLM || state.selectionState === "ready") updateDateHash();
  resetPaging();
  renderCalendar();
  renderRangeDisplay();
  loadRange();
}

function renderTopicFilters() {
  const filterablePapers = state.papers.filter(matchesBaseFilters);
  const counts = filterablePapers.reduce((map, paper) => {
    const topic = paper.topic || "其他";
    map.set(topic, (map.get(topic) || 0) + 1);
    return map;
  }, new Map());
  const topics = ["全部", ...TOPIC_ORDER];
  $("#topicFilters").innerHTML = topics.map(topic => {
    const followed = state.followedTopics.has(topic);
    const count = topic === "全部" ? filterablePapers.length : (counts.get(topic) || 0);
    return `<div class="topic-row">
      <button class="topic-chip ${state.topic === topic ? "active" : ""}" type="button" data-topic="${escapeHtml(topic)}" title="${escapeHtml(topic)}">${escapeHtml(topic)} <small>${count}</small></button>
      ${topic === "全部" ? "<span></span>" : `<button class="topic-follow ${followed ? "followed" : ""}" type="button" data-follow-topic="${escapeHtml(topic)}" aria-label="${followed ? "取消关注" : "关注"}${escapeHtml(topic)}" aria-pressed="${followed}">${followed ? "★" : "☆"}</button>`}
    </div>`;
  }).join("");
}

function renderFollowedTopics() {
  const items = [
    ...[...state.followedTopics].map(value => ({ value, custom: false })),
    ...state.customInterests.map(value => ({ value, custom: true })),
  ];
  $("#followedTopics").innerHTML = items.length
    ? items.map(item => `<span class="followed-chip">${escapeHtml(item.value)}<button type="button" data-remove-interest="${escapeHtml(item.value)}" data-custom="${item.custom}" aria-label="移除 ${escapeHtml(item.value)}">×</button></span>`).join("")
    : '<span class="followed-empty">还没有关注方向</span>';
}

function persistInterests() {
  localStorage.setItem(storagePrefix + "followed-topics", JSON.stringify([...state.followedTopics]));
  localStorage.setItem(storagePrefix + "custom-interests", JSON.stringify(state.customInterests));
}

function toggleFollowedTopic(topic) {
  state.followedTopics.has(topic) ? state.followedTopics.delete(topic) : state.followedTopics.add(topic);
  persistInterests();
  renderTopicFilters();
  renderFollowedTopics();
  render();
}

function bindEvents() {
  $("#datePicker").addEventListener("click", event => {
    const nav = event.target.closest("[data-calendar-nav]");
    if (nav) {
      changeCalendarMonth(Number(nav.dataset.calendarNav));
      return;
    }
    const dateButton = event.target.closest("[data-date]");
    if (dateButton) handleDateClick(dateButton.dataset.date);
  });
  $("#resetDates").addEventListener("click", () => {
    setLatestWindow();
    updateDateHash();
    resetPaging();
    renderCalendar();
    renderRangeDisplay();
    loadRange();
  });
  $("#topicFilters").addEventListener("click", event => {
    const follow = event.target.closest("[data-follow-topic]");
    if (follow) {
      toggleFollowedTopic(follow.dataset.followTopic);
      return;
    }
    const button = event.target.closest("[data-topic]");
    if (!button) return;
    state.topic = button.dataset.topic;
    resetPaging();
    renderTopicFilters();
    render();
  });
  $("#clearTopic").addEventListener("click", () => {
    state.topic = "全部";
    resetPaging();
    renderTopicFilters();
    render();
  });
  $("#customInterestForm").addEventListener("submit", event => {
    event.preventDefault();
    const input = $("#customInterestInput");
    const value = input.value.trim();
    if (!value || state.customInterests.some(item => item.toLowerCase() === value.toLowerCase())) return;
    state.customInterests.push(value);
    input.value = "";
    persistInterests();
    renderFollowedTopics();
    resetPaging();
    render();
  });
  $("#followedTopics").addEventListener("click", event => {
    const remove = event.target.closest("[data-remove-interest]");
    if (!remove) return;
    const value = remove.dataset.removeInterest;
    if (remove.dataset.custom === "true") {
      state.customInterests = state.customInterests.filter(item => item !== value);
    } else {
      state.followedTopics.delete(value);
    }
    persistInterests();
    renderTopicFilters();
    renderFollowedTopics();
    render();
  });
  $("#interestOnly").addEventListener("click", () => {
    state.interestOnly = !state.interestOnly;
    $("#interestOnly").setAttribute("aria-pressed", String(state.interestOnly));
    resetPaging();
    render();
  });
  $("#searchInput").addEventListener("input", event => {
    state.search = event.target.value.trim().toLowerCase();
    resetPaging();
    render();
  });
  $("#sortSelect").addEventListener("change", event => {
    state.sort = event.target.value;
    resetPaging();
    render();
  });
  $("#savedToggle").addEventListener("click", () => {
    state.savedOnly = !state.savedOnly;
    $("#savedToggle").setAttribute("aria-pressed", String(state.savedOnly));
    resetPaging();
    render();
  });
  $("#papers").addEventListener("click", handleCardClick);
  $("#loadMore").addEventListener("click", () => {
    state.pageSize += 30;
    render();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) {
      event.preventDefault();
      $("#searchInput").focus();
    }
  });
}

function matchesInterest(paper) {
  if (!state.interestOnly) return true;
  if (state.followedTopics.has(paper.topic || "其他")) return true;
  const haystack = [paper.title, paper.abstract, paper.reason, paper.article_theme, paper.research_question, paper.main_contribution, paper.key_ideas, paper.analysis_summary, paper.personal_view, ...(paper.authors || []), ...(paper.institutions || [])].join(" ").toLowerCase();
  return state.customInterests.some(interest => haystack.includes(interest.toLowerCase()));
}

function matchesBaseFilters(paper) {
    if (state.notesOnly && !hasFullTextNote(paper)) return false;
    const inDate = (!state.startDate || paper.published >= state.startDate) && (!state.endDate || paper.published <= state.endDate);
    const inSaved = !state.savedOnly || state.saved.has(paper.id);
    if (!state.search) return inDate && inSaved && matchesInterest(paper);
    const haystack = [paper.title, ...(paper.authors || []), ...(paper.institutions || []), paper.abstract, paper.reason, paper.article_theme, paper.research_question, paper.main_contribution, paper.key_ideas, paper.analysis_summary, paper.personal_view, paper.reading_note, paper.id].join(" ").toLowerCase();
    return inDate && inSaved && matchesInterest(paper) && (!state.search || haystack.includes(state.search));
}

function visiblePapers() {
  return state.papers.filter(paper => {
    const inTopic = state.topic === "全部" || (paper.topic || "其他") === state.topic;
    return inTopic && matchesBaseFilters(paper);
  }).sort((a, b) => {
    if (isLLM) {
      const savedFirst = state.sort === "saved" && Number(state.saved.has(b.id)) - Number(state.saved.has(a.id));
      return savedFirst || b.published.localeCompare(a.published) || b.id.localeCompare(a.id);
    }
    if (state.sort === "newest") return b.published.localeCompare(a.published) || b.score - a.score;
    if (state.sort === "saved") return Number(state.saved.has(b.id)) - Number(state.saved.has(a.id)) || b.score - a.score;
    return b.score - a.score || b.published.localeCompare(a.published);
  });
}

function render() {
  if (state.loading) return;
  const allPapers = visiblePapers();
  renderTopicFilters();
  const papers = allPapers.slice(0, state.pageSize);
  const latest = [...state.availableDates.keys()].sort().at(-1);
  if (isLLM) $("#noteStats").textContent = `当前结果中 ${allPapers.filter(hasFullTextNote).length} 篇有全文笔记`;
  const checkedAt = state.generatedAt
    ? new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(state.generatedAt))
    : "—";
  $("#paperCount").textContent = allPapers.length;
  $("#topicCount").textContent = new Set(allPapers.map(paper => paper.topic)).size;
  $("#latestDate").textContent = checkedAt;
  $("#savedCount").textContent = state.saved.size;
  $("#dateSummary").textContent = latest ? `最新论文 ${latest} · ARXIV SIGNAL` : "ARXIV SIGNAL";
  $("#resultCopy").textContent = state.interestOnly
    ? "只显示我的关注方向"
    : state.savedOnly
      ? "仅显示已收藏论文"
      : state.search
        ? `检索“${state.search}”`
        : `${state.startDate} 至 ${state.endDate}`;
  $("#papers").setAttribute("aria-busy", "false");
  $("#papers").innerHTML = papers.length
    ? papers.map(renderCard).join("")
    : '<div class="empty"><strong>没有找到匹配论文</strong><span>试试换一个日期、方向或清除“只看关注”。</span></div>';
  const loadMore = $("#loadMore");
  loadMore.hidden = papers.length >= allPapers.length;
  loadMore.textContent = `再显示 ${Math.min(30, allPapers.length - papers.length)} 篇`;
}

async function loadPaperDetails(paper) {
  if (paper._detailsLoaded || Object.prototype.hasOwnProperty.call(paper, "abstract")) {
    paper._detailsLoaded = true;
    return paper;
  }
  if (state.detailRequests.has(paper.id)) return state.detailRequests.get(paper.id);

  const request = (async () => {
    try {
      const details = await fetchJson(`./data/papers/${encodeURIComponent(paper.id)}.json`, 12000);
      Object.assign(paper, details, { _detailsLoaded: true });
      return paper;
    } catch (detailError) {
      if (!state.fullArchivePromise) {
        state.fullArchivePromise = fetchJson("./data/recommendations.json", 25000);
      }
      let archive;
      try {
        archive = await state.fullArchivePromise;
      } catch {
        state.fullArchivePromise = null;
        throw detailError;
      }
      const completePaper = (archive.papers || []).find(item => item.id === paper.id);
      if (!completePaper) throw detailError;
      Object.assign(paper, completePaper, { _detailsLoaded: true });
      return paper;
    }
  })();
  state.detailRequests.set(paper.id, request);
  try {
    return await request;
  } catch (error) {
    state.detailRequests.delete(paper.id);
    throw error;
  }
}

function renderPaperDetails(paper) {
  const hasEditorialNote = hasFullTextNote(paper);
  const institutions = (paper.institutions || []).filter(Boolean);
  const organizationSector = paper.organization_sector || paper.institution_type || "机构未公开";
  const institutionHtml = institutions.length
    ? institutions.slice(0, 3).map(name => `<span class="institution-badge">${escapeHtml(name)}</span>`).join("") + (institutions.length > 3 ? `<span class="institution-empty">+${institutions.length - 3}</span>` : "")
    : '<span class="institution-empty">机构信息未公开</span>';
  const noteHtml = hasEditorialNote ? `<section class="full-note">
      <div class="full-note-heading"><h4>📝 论文笔记</h4><button type="button" data-action="copy-note">复制</button></div>
      <div class="note-identity"><p><b>📖 标题：</b>${escapeHtml(paper.title)}</p><p><b>🌐 来源：</b>arXiv, ${escapeHtml(paper.id)}</p></div>
      <h4>笔记标题</h4><p class="note-title">${escapeHtml(paper.article_theme)}</p>
      <h4>🛎️ 文章简介</h4>
      <p><b>🔸研究问题：</b>${escapeHtml(paper.research_question)}</p>
      <p><b>🔸主要贡献：</b>${escapeHtml(paper.main_contribution)}</p>
      <h4>📝 重点思路</h4><div class="note-bullets">${bulletHtml(paper.key_ideas)}</div>
      <h4>🔎 分析总结</h4><div class="note-bullets">${bulletHtml(paper.analysis_summary)}</div>
      <h4>💡 个人观点</h4><p>${escapeHtml(paper.personal_view)}</p>
      <p class="full-text-proof">基于 arXiv PDF 全文解读${paper.full_text_pages ? ` · ${paper.full_text_pages} 页` : ""}</p>
    </section>` : "";
  return `${noteHtml}
      <h4>${hasEditorialNote ? "论文原始摘要" : "摘要"}</h4><p>${escapeHtml(paper.abstract || "暂无摘要。")}</p>
      <h4>作者机构</h4><div class="institution-row"><span class="institution-type">${escapeHtml(organizationSector)}</span>${institutionHtml}</div>`;
}

function renderCard(paper) {
  const topic = paper.topic || "其他";
  const color = topicColors[topic] || topicColors["其他"];
  const saved = state.saved.has(paper.id);
  const followed = state.followedTopics.has(topic);
  const authors = (paper.authors || []).join(", ");
  const institutions = (paper.institutions || []).filter(Boolean);
  const hasEditorialNote = hasFullTextNote(paper);
  const focusLabel = hasEditorialNote ? (paper.focus_label || topic) : topic;
  const organizationSector = paper.organization_sector || paper.institution_type || "机构未公开";
  const primaryInstitution = paper.primary_institution_zh || paper.primary_institution || institutions[0] || "机构未公开";
  const noteSource = hasEditorialNote && paper.note_model
      ? `全文解读 · ${paper.note_model}`
      : "";
  const scoreHelp = `推荐分 ${paper.score}：用于阅读排序，综合推荐相关性、内容信号与新近程度；不等同于学术质量。`;
  const editorialHtml = hasEditorialNote ? `<dl class="editorial-summary">
      <div><dt>文章主题</dt><dd>${escapeHtml(paper.article_theme)}</dd></div>
      <div><dt>研究问题</dt><dd>${escapeHtml(paper.research_question)}</dd></div>
      <div><dt>主要贡献</dt><dd>${escapeHtml(paper.main_contribution)}</dd></div>
    </dl>` : "";
  return `<article class="paper-card" style="--topic-color:${color};--score:${Number(paper.score) || 0}" data-id="${escapeHtml(paper.id)}">
    <div class="paper-card-head">
      ${isLLM ? "" : `<div class="score" aria-label="${escapeHtml(scoreHelp)}" title="${escapeHtml(scoreHelp)}"><b>${paper.score}</b><small>推荐分</small></div>`}
      <div><h3 class="paper-title">${escapeHtml(paper.title)}</h3><p class="authors" title="${escapeHtml(authors)}">${escapeHtml(authors)}</p></div>
      <button class="save-button ${saved ? "saved" : ""}" type="button" data-action="save" aria-label="${saved ? "取消收藏" : "收藏"}" aria-pressed="${saved}">${saved ? "★" : "☆"}</button>
    </div>
    <div class="paper-meta">
      <span class="tag">${escapeHtml(topic)}</span>
      <button class="topic-save ${followed ? "followed" : ""}" type="button" data-action="follow-topic" aria-label="${followed ? "取消关注" : "关注"}${escapeHtml(topic)}" aria-pressed="${followed}">${followed ? "★" : "☆"}</button>
      <span>${escapeHtml(paper.published)}</span><span class="meta-sep">·</span>
      <a href="${escapeHtml(paper.url)}" target="_blank" rel="noopener">arXiv:${escapeHtml(paper.id)}</a>
      ${paper.categories?.length ? `<span class="meta-sep">·</span><span>${escapeHtml(paper.categories.join(" / "))}</span>` : ""}
    </div>
    <div class="paper-labels">${!isLLM || hasEditorialNote ? `<span>${escapeHtml(focusLabel)}</span>` : ""}${!isLLM || institutions.length ? `<span>${escapeHtml(organizationSector)}</span><span>${escapeHtml(primaryInstitution)}</span>` : ""}${noteSource && hasEditorialNote ? `<span class="note-source">${escapeHtml(noteSource)}</span>` : ""}</div>
    ${editorialHtml}
    <div class="card-actions"><button class="detail-button" type="button" data-action="abstract" aria-expanded="false">${hasEditorialNote ? "展开笔记" : "查看摘要"} ▼</button><a class="link-button" href="${escapeHtml(paper.pdf_url || paper.url.replace("/abs/", "/pdf/"))}" target="_blank" rel="noopener">PDF ↗</a></div>
    <div class="abstract-panel"><p class="detail-loading">展开后加载论文摘要与完整笔记。</p></div>
  </article>`;
}

async function handleCardClick(event) {
  const card = event.target.closest(".paper-card");
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (!card || !action) return;
  const paper = state.papers.find(item => item.id === card.dataset.id);
  if (action === "save") {
    state.saved.has(card.dataset.id) ? state.saved.delete(card.dataset.id) : state.saved.add(card.dataset.id);
    localStorage.setItem(storagePrefix + "saved", JSON.stringify([...state.saved]));
    render();
  }
  if (action === "follow-topic" && paper) toggleFollowedTopic(paper.topic || "其他");
  if (action === "copy-note" && paper) {
    const button = event.target.closest("[data-action='copy-note']");
    copyPaperNote(paper).then(() => {
      button.textContent = "已复制 ✓";
      window.setTimeout(() => { button.textContent = "复制"; }, 1800);
    });
    return;
  }
  if (action === "abstract") {
    const panel = card.querySelector(".abstract-panel");
    const button = event.target.closest("[data-action='abstract']");
    const retrying = Boolean(panel.querySelector(".detail-error"));
    const open = retrying || !panel.classList.contains("open");
    if (!open) {
      panel.classList.remove("open");
      button.setAttribute("aria-expanded", "false");
      button.textContent = hasFullTextNote(paper) ? "展开笔记 ▼" : "查看摘要 ▼";
      return;
    }

    panel.classList.add("open");
    panel.innerHTML = '<p class="detail-loading">正在加载摘要与完整笔记…</p>';
    button.disabled = true;
    button.setAttribute("aria-expanded", "true");
    button.textContent = "加载中…";
    try {
      await loadPaperDetails(paper);
      panel.innerHTML = renderPaperDetails(paper);
      button.textContent = hasFullTextNote(paper) ? "收起笔记 ▲" : "收起摘要 ▲";
    } catch {
      panel.innerHTML = '<p class="detail-error">详细内容加载失败，请检查网络后重试。</p>';
      button.textContent = "重试加载";
    } finally {
      button.disabled = false;
    }
  }
}

init();
