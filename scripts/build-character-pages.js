#!/usr/bin/env node
// data/characters.json から、キャラ別ページ(c/{メンバー}/{衣装スラッグ}/index.html)と sitemap.xml を生成する。
// GitHub Actions のデプロイ時に実行する(.github/workflows/deploy.yml)。生成物はコミットしない(.gitignore で除外)。
// ローカルで確認するときは site/ で `node scripts/build-character-pages.js` を実行する。
//
// キャラ別ページは index.html の複製で、そのキャラの詳細を開いた状態にしたもの。
// 検索エンジン向けにタイトル・説明文・詳細の中身(原文・パッシブ表・関連キャラへのリンク)をHTMLに書き込み、
// 動きは一覧と同じ js/index.js が担う(URLからキャラを判定して詳細を開く)。

const fs = require("fs");
const path = require("path");
const {
  SITE_NAME,
  escapeHtml,
  characterLabel,
  characterPath,
  characterPageTitle,
  viewerTabDefs,
  viewerTabsHtml,
  viewerPanelsHtml,
  relatedFinder,
  relatedHtml,
} = require("../js/common.js");

const ROOT = path.resolve(__dirname, "..");
const SITE_URL = "https://ryomochi0918.github.io/nogifra-characters/";

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// トップの一覧(id="stage")に、JS が無くても辿れるキャラのページへのリンクを書き込む。
// カードは JS が描くので、そのままでは最初の HTML にキャラのページへのリンクが1本も無く、
// 検索エンジンがトップから先へ進めない。JS が動くと js/index.js の renderCards が中身を置き換え、
// JS が動く環境では css の `.js .static-index` で描画前から隠すので、利用者の見た目は変わらない。
// index.html を書き換えるのはデプロイ(GitHub Actions)か --index を付けたときだけ
// (ローカルで回したあと index.html に差分が残らないように。残ったら git checkout で戻す)。
const STATIC_PLACEHOLDER = "<!-- カードはJSでcharacters.jsonから生成 -->";
const STATIC_BLOCK_RE = /<!-- static-links:start -->[\s\S]*?<!-- static-links:end -->/;
const WRITE_INDEX = process.env.GITHUB_ACTIONS === "true" || process.argv.includes("--index");
// 前に書き込んだ一覧が残っていても、キャラ別ページには入れない
const indexHtml = read("index.html").replace(STATIC_BLOCK_RE, STATIC_PLACEHOLDER);

function staticLinksHtml(characters) {
  const byMember = new Map();
  characters.forEach((c) => {
    const p = characterPath(c);
    if (!p) return;
    if (!byMember.has(c.name)) byMember.set(c.name, []);
    byMember.get(c.name).push(`<a href="${escapeHtml(p)}">${escapeHtml(`${c.name}「${c.costume || c.title || ""}」`)}</a>`);
  });
  const items = [...byMember].map(([name, links]) => `<li><strong>${escapeHtml(name)}</strong> ${links.join(" ")}</li>`);
  return [
    "<!-- static-links:start -->",
    '<nav class="static-index" aria-label="キャラクター一覧">',
    `<h2>キャラクター一覧(${characters.length}件)</h2>`,
    `<ul>\n${items.join("\n")}\n</ul>`,
    "</nav>",
    "<!-- static-links:end -->",
  ].join("\n");
}

function truncate(text, max) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
}

// index.html の該当箇所を1か所だけ置き換える。見つからない・複数あるときは止める
// (index.html の書き方を変えたら、ここの正規表現も直すこと)
function replaceOnce(html, re, replacement, what) {
  const matches = html.match(new RegExp(re.source, "g"));
  if (!matches || matches.length !== 1) {
    throw new Error(`index.html の「${what}」が1か所に特定できません(${matches ? matches.length : 0}か所)`);
  }
  return html.replace(re, () => replacement);
}

const indexTitle = indexHtml.match(/<title>([^<]*)<\/title>/)[1];

function pageHtml(c, pagePath, related) {
  const url = SITE_URL + pagePath;
  const title = characterPageTitle(c);
  const shareTitle = title.replace(` | ${SITE_NAME}`, "");
  const description = truncate(
    `乃木フラ ${c.tier || "LR"}「${c.costume || c.title || ""}」${c.name}のスキルをフローチャートで図解。${(c.skills || [])[0]?.text || ""}`,
    120,
  );
  const tabs = viewerTabDefs(c);
  const attr = (v) => escapeHtml(v);

  let html = indexHtml;
  const r = (re, rep, what) => (html = replaceOnce(html, re, rep, what));
  r(/<html lang="ja">/, `<html lang="ja" data-index-title="${attr(indexTitle)}">`, "html要素");
  r(/<base href="\.\/" \/>/, '<base href="../../../" />', "base要素");
  r(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`, "title");
  r(/(?<=name="description"\s+content=")[^"]*/, attr(description), "meta description");
  r(/(?<=<link rel="canonical" href=")[^"]*/, url, "canonical");
  r(/(?<=property="og:title" content=")[^"]*/, attr(shareTitle), "og:title");
  r(/(?<=property="og:description"\s+content=")[^"]*/, attr(description), "og:description");
  r(/(?<=property="og:url" content=")[^"]*/, url, "og:url");
  r(/(?<=name="twitter:title" content=")[^"]*/, attr(shareTitle), "twitter:title");
  r(/(?<=name="twitter:description"\s+content=")[^"]*/, attr(description), "twitter:description");
  // 詳細を開いた状態にして、中身を書き込む(JSが動いたあとは js/index.js が同じものを描き直す)
  r(/<div class="viewer" id="viewer">/, '<div class="viewer open" id="viewer">', "詳細画面");
  r(/<h2 id="viewerTitle"><\/h2>/, `<h2 id="viewerTitle">${escapeHtml(c.name)}</h2>`, "詳細の名前");
  r(
    /<p class="subtitle" id="viewerSubtitle"><\/p>/,
    `<p class="subtitle" id="viewerSubtitle">${escapeHtml(c.title || "")}</p>`,
    "詳細の衣装名",
  );
  r(/<div class="tabs" id="viewerTabs"><\/div>/, `<div class="tabs" id="viewerTabs">${viewerTabsHtml(tabs)}</div>`, "詳細のタブ");
  r(/<div id="viewerPanels"><\/div>/, `<div id="viewerPanels">${viewerPanelsHtml(tabs)}</div>`, "詳細の原文・パッシブ");
  r(/(?<=id="viewerRelated"[^>]*>)(?=<\/nav>)/, relatedHtml(related), "関連キャラ");
  return html;
}

function main() {
  const characters = JSON.parse(read("data/characters.json"));
  const outDir = path.join(ROOT, "c");
  fs.rmSync(outDir, { recursive: true, force: true });

  const findRelated = relatedFinder(characters, JSON.parse(read("data/similar.json")));
  const seen = new Map();
  characters.forEach((c) => {
    const pagePath = characterPath(c);
    if (!pagePath) throw new Error(`ページのURLを作れません(スキル1の .mmd の名前を確認): ${characterLabel(c)}`);
    if (seen.has(pagePath)) {
      throw new Error(`URLが重複しています: ${pagePath}(${seen.get(pagePath)} と ${characterLabel(c)})`);
    }
    seen.set(pagePath, characterLabel(c));

    const file = path.join(ROOT, pagePath, "index.html");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, pageHtml(c, pagePath, findRelated(c)));
  });

  const urls = [SITE_URL, SITE_URL + "coords.html", ...[...seen.keys()].map((p) => SITE_URL + p)];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>
`;
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap);

  if (WRITE_INDEX) {
    const top = replaceOnce(indexHtml, new RegExp(STATIC_PLACEHOLDER), staticLinksHtml(characters), "一覧の置き場所");
    fs.writeFileSync(path.join(ROOT, "index.html"), top);
  }

  console.log(
    `キャラ別ページ ${seen.size}件と sitemap.xml を生成しました` +
      (WRITE_INDEX ? "。index.html の一覧にキャラのページへのリンクを書き込みました" : ""),
  );
}

main();
