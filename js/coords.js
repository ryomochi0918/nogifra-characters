// オリジナルコーデ一覧ページ(coords.html)。data/coords.json を読み、メンバー・タイプ・専用ステータスの項目で絞り込む。
// 一覧(index.html)とは独立して動く(mermaid や common.js は使わない)。

const THEME_KEY = "nogifra-theme";

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}
function safeSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {}
}

function esc(str) {
  return String(str).replace(
    /[&<>"']/g,
    (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m],
  );
}

function track(name, params) {
  if (typeof gtag === "function") gtag("event", name, params);
}

const TYPE_CLASS = { 努力: "attr-doryoku", 感謝: "attr-kansha", 笑顔: "attr-egao" };

// ---- テーマ切り替え(index.html と同じ保存先)
(function setupTheme() {
  const btn = document.getElementById("themeToggle");
  btn.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    safeSet(THEME_KEY, next);
  });
})();

const state = { q: "", member: "", type: "", stats: new Set() };
let data = null;
let rows = []; // { el, coord, text }

function statHtml(s) {
  const value = s.unreadable || !s.value ? "読み取り不明" : s.value.replace(/^\+/, "+");
  const cls = s.unreadable || !s.value ? " coord-stat-unknown" : "";
  return `<li class="coord-stat${cls}"><span class="coord-stat-label">${esc(s.label)}</span><span class="coord-stat-value">${esc(value)}</span></li>`;
}

function cardLinkHtml(c) {
  const label = esc(c.costume);
  if (!c.path) return `<span class="coord-card-link">${label}</span>`;
  return `<a class="coord-card-link" href="${esc(c.path)}" data-attr="${esc(c.attribute)}" title="${esc(c.name)} / ${label} のスキルを見る">${label}</a>`;
}

function rowHtml(g) {
  const typeCls = TYPE_CLASS[g.type] || "";
  const nameHtml = g.flags && g.flags.includes("name") ? "(読み取り不明)" : esc(g.name);
  const cards = g.cards.length
    ? `<div class="coord-cards"><span class="coord-cards-label">付けられるカード</span>${g.cards.map(cardLinkHtml).join("")}</div>`
    : "";
  return `
    <div class="coord-head">
      <span class="coord-member">${esc(g.member)}</span>
      <span class="attr-badge ${typeCls}">${esc(g.type)}</span>
      <span class="coord-part">${esc(g.part || "")}</span>
    </div>
    <h2 class="coord-name">${nameHtml}</h2>
    <ul class="coord-stats">${[data.common, ...g.stats].map(statHtml).join("")}</ul>
    ${cards}`;
}

function build() {

  const memberSel = document.getElementById("memberFilter");
  data.members.forEach((m) => {
    const o = document.createElement("option");
    o.value = m.name;
    o.textContent = m.name;
    memberSel.appendChild(o);
  });

  const chips = document.getElementById("statChips");
  chips.innerHTML = data.statKinds
    .map(
      (k) =>
        `<button type="button" class="tab-btn coord-chip" data-k="${esc(k.k)}" aria-pressed="false">${esc(k.label)}<span class="coord-chip-count">${k.count}</span></button>`,
    )
    .join("");

  const list = document.getElementById("coordList");
  const frag = document.createDocumentFragment();
  rows = data.coords.map((g) => {
    const el = document.createElement("article");
    el.className = "coord-row";
    el.dataset.attr = g.type;
    el.innerHTML = rowHtml(g);
    frag.appendChild(el);
    const reading = (data.members.find((m) => m.name === g.member) || {}).reading || "";
    const text = normalizeForMatch([g.member, reading, g.name, g.part, ...g.cards.map((c) => c.costume)].join(" "));
    return { el, coord: g, text };
  });
  const empty = document.createElement("p");
  empty.className = "no-results";
  empty.id = "noResults";
  empty.textContent = "条件に合うコーデがありません";
  empty.hidden = true;
  frag.appendChild(empty);
  list.appendChild(frag);

  // 未収集のカード
  const un = data.uncollected || [];
  if (un.length) {
    document.getElementById("uncollected").hidden = false;
    document.getElementById("uncollectedSummary").textContent = `コーデのデータがまだ無いカード(${un.length}枚)`;
    document.getElementById("uncollectedList").innerHTML = un
      .map((u) => {
        const label = `${esc(u.name)} / ${esc(u.costume)}`;
        return u.path ? `<li><a href="${esc(u.path)}">${label}</a></li>` : `<li>${label}</li>`;
      })
      .join("");
  }
}

// カタカナ・全角英数の違いを無視して比べる(図鑑の検索と同じ)
function normalizeForMatch(s) {
  return String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function apply() {
  const q = normalizeForMatch(state.q.trim());
  let shown = 0;
  rows.forEach((r) => {
    const g = r.coord;
    let ok = true;
    if (state.member && g.member !== state.member) ok = false;
    if (ok && state.type && g.type !== state.type) ok = false;
    if (ok && state.stats.size) {
      const have = new Set(g.stats.map((s) => s.k));
      for (const k of state.stats) if (!have.has(k)) ok = false;
    }
    if (ok && q) ok = q.split(/\s+/).every((w) => r.text.includes(w));
    r.el.hidden = !ok;
    if (ok) shown++;
  });
  document.getElementById("noResults").hidden = shown > 0;
  document.getElementById("resultCount").textContent = `${shown}件`;
}

function syncControls() {
  document.getElementById("searchInput").value = state.q;
  document.getElementById("memberFilter").value = state.member;
  document.querySelectorAll("#typeFilter .attr-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.attr === state.type);
  });
  document.querySelectorAll("#statChips .coord-chip").forEach((b) => {
    const on = state.stats.has(b.dataset.k);
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function bind() {
  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.q = e.target.value;
    apply();
  });
  document.getElementById("memberFilter").addEventListener("change", (e) => {
    state.member = e.target.value;
    apply();
    track("coords_filter", { kind: "member" });
  });
  document.getElementById("typeFilter").addEventListener("click", (e) => {
    const b = e.target.closest(".attr-btn");
    if (!b) return;
    state.type = state.type === b.dataset.attr ? "" : b.dataset.attr;
    syncControls();
    apply();
    track("coords_filter", { kind: "type" });
  });
  document.getElementById("statChips").addEventListener("click", (e) => {
    const b = e.target.closest(".coord-chip");
    if (!b) return;
    const k = b.dataset.k;
    if (state.stats.has(k)) state.stats.delete(k);
    else state.stats.add(k);
    syncControls();
    apply();
    track("coords_filter", { kind: "stat" });
  });
  document.getElementById("resetFilter").addEventListener("click", () => {
    state.q = "";
    state.member = "";
    state.type = "";
    state.stats.clear();
    syncControls();
    apply();
  });
}

// ?member=名前&type=努力&stat=命中値 で絞り込んだ状態で開ける
function readQuery() {
  const p = new URLSearchParams(location.search);
  const member = p.get("member");
  if (member && data.members.some((m) => m.name === member)) state.member = member;
  const type = p.get("type");
  if (type && data.types.includes(type)) state.type = type;
  p.getAll("stat").forEach((k) => {
    if (data.statKinds.some((s) => s.k === k)) state.stats.add(k);
  });
}

fetch("data/coords.json")
  .then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  })
  .then((json) => {
    data = json;
    build();
    readQuery();
    bind();
    syncControls();
    apply();
  })
  .catch(() => {
    document.getElementById("coordList").innerHTML =
      '<p class="no-results">データを読み込めませんでした。ローカルで開く場合は簡易サーバー経由で開いてください。</p>';
  });
