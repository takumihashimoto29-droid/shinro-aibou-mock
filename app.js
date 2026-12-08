/* app.js — 画面のしくみ。問いの中身・文言は content.js にある。 */
(function () {
  "use strict";
  var C = window.AIBOU_CONTENT;
  var H = C.habit;
  var Q = C.quick, W0 = C.welcome, R = C.reset;
  var STORE_KEY = "aibou.v1";
  var STEPS = {};
  var CARDS = {};
  var KEYTYPE = {};
  C.steps.forEach(function (s) { STEPS[s.id] = s; if (s.type) KEYTYPE[s.key] = s.type; });
  // 理想カード：cards.js の木を、id 付きの平らな表にする（id は 分類-位置）
  var DECK = window.AIBOU_CARDS, D = DECK.deck;
  var CARD = {}, TOPS = {}, TAGS = [], TAGLABEL = {};
  DECK.categories.forEach(function (cat) {
    TAGS.push(cat.tag); TAGLABEL[cat.tag] = cat.label; TOPS[cat.tag] = [];
    (function walk(nodes, parent, prefix, lvl) {
      nodes.forEach(function (node, i) {
        var text = typeof node === "string" ? node : node[0];
        var kids = typeof node === "string" ? [] : node[1];
        var id = prefix + "-" + i;
        CARD[id] = { id: id, text: text, tag: cat.tag, lvl: lvl, parent: parent, kids: [] };
        if (parent) CARD[parent].kids.push(id); else TOPS[cat.tag].push(id);
        walk(kids, id, id, lvl + 1);
      });
    })(cat.tree, null, cat.tag, 1);
  });
  Object.keys(CARD).forEach(function (id) { CARDS[id] = CARD[id].text; });
  // 木の枝の並び（左→右）と色。own＝自分の言葉で書いたカード
  var TG = {}, ORDER = [];
  DECK.tree.groups.forEach(function (g) { g.tags.forEach(function (t, i) { TG[t] = { color: g.colors[i][0], ink: g.colors[i][1], group: g.name }; ORDER.push(t); }); });
  TAGLABEL.own = "自分の言葉";

  var $screen = document.getElementById("screen");
  var $actions = document.getElementById("actions");
  var $stage = document.getElementById("stage");
  var $sheet = document.getElementById("sheet");
  var $sheetBody = document.getElementById("sheetBody");

  // ---------- 日付（?date=YYYY-MM-DD で今日を変えられる：確かめる用） ----------
  function todayStr() {
    var m = /[?&]date=(\d{4}-\d{2}-\d{2})/.exec(location.search);
    if (m) return m[1];
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function dayNum(str) { var p = str.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  var TODAY = todayStr();

  // ---------- 保存 ----------
  function blank() {
    return {
      answers: {}, marks: {}, cardRun: null, pos: C.config.firstStep, history: [], edit: null,
      seenSafety: false, finished: false, rewritten: false,
      lastLeaf: null,  // 今「近い」にして木に伸びた葉（伸びる動きを1回だけ見せる）
      lastOpen: TODAY, days: { last: null, streak: 0, total: 0 }, daily: null,
      ms: {}, milestone: null, reward: null, rewardN: 0,
      customCards: {}, // 組み合わせカード・自分の言葉カード（id → {text, tag}）
      past: {},        // 書き直す前の答え（key → [{text, date}]）
      walked: [],      // 歩んだ一歩（{text, date}）
      walkLast: null,  // 前回の「次の一歩やった？」（{text, date, result}）
      name: "",        // 呼び名（この端末の中だけ）
      started: false,  // 最初の画面で「はじめる」を押した
      quickOpen: false, // はじめての短い流れでロードマップに来て、まだ続き（経験）に入っていない
      logic: { nodes: {}, seq: 0 }, // なんで？のツリー（理想→なんで？→さらになんで？→経験→次の一歩）。この端末の中だけ
      logicSel: null, logicMove: null, logicStepText: null, logicStruct: false,
      wf: null, wrun: null, // 今ひらいている「なんで？」カードの流れ（mode, parent）と、出したカード
    };
  }
  function ansOf(s, key) {
    var v = s.answers[key];
    if (v == null) return "";
    if (Array.isArray(v)) return v.map(function (id) { return cardTextOf(s, id); }).join("／");
    if (KEYTYPE[key] === "pick") return v ? cardTextOf(s, v) : "";
    return String(v).trim();
  }
  function cardTextOf(s, id) { return CARDS[id] || (s.customCards && s.customCards[id] && s.customCards[id].text) || ""; }
  function hasProgress(s) { return Object.keys(s.answers).some(function (k) { return ansOf(s, k); }); }
  function isPos(p) { return p === "roadmap" || p === "tree" || p === "share" || p === "done" || p === "rest" || p === "walk" || p === "logic" || p === "grow" || !!STEPS[p]; }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = Object.assign(blank(), JSON.parse(raw));
        var reopen = s.lastOpen !== TODAY && hasProgress(s) && s.started;
        s.lastOpen = TODAY;
        if (reopen && C.config.onReopen === "daily") startDaily(s);
        else if (reopen && C.config.onReopen === "first") { s.pos = C.config.firstStep; s.history = []; s.edit = null; }
        if (!isPos(s.pos)) s.pos = C.config.firstStep;
        return s;
      }
    } catch (e) { /* 読めないときは新しく始める */ }
    return blank();
  }

  // ---------- 今日の1問：アプリが1つ選ぶ（選択肢は出さない） ----------
  function chooseDaily(s) {
    if (!s.finished) {
      if (STEPS[s.pos]) return s.pos;
      if (s.quickOpen) return Q.resumeAt;
      if (s.daily && STEPS[s.daily.after]) return s.daily.after;
      return C.config.firstStep;
    }
    // 「明日できる一歩」が書いてあれば、まず「やってみた？」を聞く（まだやっていない一歩だけ。「まだ」の次の日は1回休む）
    var nextStep = ansOf(s, "next_step"), last = s.walkLast;
    var doneIt = last && last.text === nextStep && last.result === "done";
    var restAfterNotYet = last && last.text === nextStep && last.result === "notyet" && s.daily && s.daily.step === "walk";
    if (nextStep && !doneIt && !restAfterNotYet) return "walk";
    var items = [];
    C.roadmap.blocks.forEach(function (b) { items = items.concat(b.items); });
    var all = items.concat(C.roadmap.experiences);
    var fix = function (it) { return (it.step === "pick" && !ansOf(s, "ideal_cards")) ? "cards" : it.step; };
    var marked = all.filter(function (it) { return s.marks[it.key]; });
    if (marked.length) return fix(marked[0]);
    var empty = items.filter(function (it) { return !ansOf(s, it.key); });
    if (empty.length) return fix(empty[0]);
    var texts = items.filter(function (it) { return !STEPS[it.step].type; });
    return texts[s.days.total % texts.length].step;
  }
  function startDaily(s) {
    var step = chooseDaily(s);
    s.daily = { date: TODAY, step: step, done: false, after: null };
    s.pos = step; s.edit = null; s.history = [];
    if (STEPS[step] && STEPS[step].type === "cards") s.cardRun = continueRun(s.cardRun, s);
  }
  function dailyNow() {
    return !!(state.daily && !state.daily.done && state.daily.date === TODAY && state.pos === state.daily.step && !state.edit);
  }

  var state = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 保存できない環境でも動かす */ }
  }
  save();

  // ---------- 小道具 ----------
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else if (k === "text") n.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function ans(key) { return ansOf(state, key); }
  function labelOf(key) {
    var all = [];
    C.roadmap.blocks.forEach(function (b) { all = all.concat(b.items); });
    all = all.concat(C.roadmap.experiences);
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].label;
    return key;
  }
  function img(pose) { return el("img", { src: "assets/hassy/" + (C.poses[pose] || C.poses.think), alt: "ハッシー" }); }
  // ハッシーの呼びかけ：{name} を入れた名前にする（名前がないときは「{name}、」ごと消す・「{name}の」は「あなたの」）
  function nm(text) {
    if (typeof text !== "string") return text;
    var n = state.name;
    return text.replace(/、?\{name\}(、|の)?/g, function (m, after) {
      if (n) return m.replace("{name}", n);
      if (after === "の") return "あなたの";
      return m.charAt(0) === "、" && after ? "、" : "";
    });
  }
  function buddy(pose, lines, compact) {
    return el("div", { class: "buddy" + (compact ? " compact" : "") }, [
      el("div", { class: "buddy-img" }, [img(pose)]),
      el("div", { class: "bubble" }, (compact ? [] : [el("span", { class: "buddy-name", text: "ハッシー" })]).concat(lines.map(nm))),
    ]);
  }
  // ハッシー：節目があれば大きく喜ぶ。答えた直後なら、ごほうびのひとことと絵に変わる
  function hassy(pose, line, compact) {
    if (state.milestone) {
      var m = H.milestones[state.milestone];
      state.milestone = null; state.reward = null; save();
      return el("div", { class: "milestone" }, [
        el("div", { class: "ms-stickers", "aria-hidden": "true" }, [el("i"), el("i"), el("i")]),
        el("div", { class: "ms-img" }, [img(m.pose)]),
        el("div", { class: "ms-body" }, [el("div", { class: "ms-title", text: nm(m.title) }), el("div", { class: "ms-text", text: nm(m.text) })]),
      ]);
    }
    if (state.reward) {
      var r = state.reward;
      state.reward = null; save();
      if (compact) return buddy(r.pose, [el("b", { class: "reward", text: r.text })], true);
      return buddy(r.pose, [el("b", { class: "reward", text: r.text }), line ? el("br") : null, line || null]);
    }
    return buddy(pose, [line], compact);
  }
  function btn(text, cls, onclick, extra) {
    var a = { class: "btn " + cls, type: "button", onclick: onclick };
    if (extra) Object.keys(extra).forEach(function (k) { a[k] = extra[k]; });
    return el("button", a, [text]);
  }
  function go(pos, opts) {
    opts = opts || {};
    origin = null;
    if (!opts.noHistory) state.history.push({ pos: state.pos, edit: state.edit });
    if (state.history.length > 60) state.history.shift();
    state.pos = pos;
    if (STEPS[pos]) state.quickOpen = false;
    if (pos === "roadmap") { if (!state.quickOpen) state.finished = true; checkMilestones(); }
    if (STEPS[pos] && STEPS[pos].type === "cards") state.cardRun = continueRun(state.cardRun);
    save(); render();
    window.scrollTo(0, 0);
  }
  function back() {
    origin = null;
    var h = state.history.pop();
    if (!h) return;
    state.pos = h.pos; state.edit = h.edit;
    var st = STEPS[state.pos];
    if (st && st.type === "cards") state.cardRun = continueRun(state.cardRun);
    save(); render(); window.scrollTo(0, 0);
  }

  // ---------- 1歩を数える・ごほうび・節目 ----------
  function recordDay() {
    var d = state.days;
    if (d.last === TODAY) return;
    var gap = d.last ? dayNum(TODAY) - dayNum(d.last) : 0;
    d.streak = (d.last && gap === 1) ? d.streak + 1 : 1;
    d.total += 1;
    d.last = TODAY;
  }
  function roadmapComplete() {
    return C.roadmap.blocks.every(function (b) { return b.items.some(function (it) { return ans(it.key); }); });
  }
  function checkMilestones() {
    if (!state.ms.axis && ans("axis")) { state.ms.axis = true; state.milestone = state.milestone || "axis"; }
    if (!state.ms.roadmap && state.finished && roadmapComplete()) { state.ms.roadmap = true; state.milestone = "roadmap"; }
  }
  // 答えたとき（1行・カード1枚・「うまく言えない」も1歩）
  // ごほうび①：自分の発見（本人の言葉・選んだカードの分類を数えて返す）。絵は順番に変わる
  function answered(key, kind) {
    recordDay();
    keepPast(key);
    if (kind === "unsaid") state.reward = H.unsaidReward;
    else {
      var cur = key === "ideal_cards" || key === "ideal_best" ? lastCardDoc(key) : { text: ans(key), tag: null, kind: "text" };
      state.reward = { pose: H.rewards[state.rewardN % H.rewards.length].pose, text: discoveryLine(cur) };
      state.rewardN++;
      if (key && state.marks[key]) { delete state.marks[key]; state.milestone = "rewrite"; state.rewritten = true; }
    }
    checkMilestones();
  }

  // ---------- 自分の発見：数えるだけ（解釈しない） ----------
  var DS = C.discover;
  function cardDoc(id) {
    var t = cardTextOf(state, id);
    var tag = CARD[id] ? CARD[id].tag : (state.customCards[id] && state.customCards[id].tag);
    return { text: t, tag: tag && tag !== "own" ? tag : null, kind: "card" };
  }
  function lastCardDoc(key) {
    if (key === "ideal_best" && state.answers.ideal_best) return cardDoc(state.answers.ideal_best);
    var near = state.answers.ideal_cards || [];
    return near.length ? cardDoc(near[near.length - 1]) : { text: "", tag: null, kind: "card" };
  }
  // 材料：書いた答え（文字の問い）＋「近い」にしたカード
  function docs() {
    var list = [];
    C.steps.forEach(function (st) {
      if (st.type) return;
      if (list.some(function (d) { return d.key === st.key; })) return;
      var t = ans(st.key);
      if (t) list.push({ key: st.key, text: t, tag: null, kind: "text" });
    });
    (state.answers.ideal_cards || []).forEach(function (id) { var d = cardDoc(id); if (d.text) list.push(d); });
    // なんで？のツリーのメモ・自分の言葉
    if (state.logic && state.logic.nodes) Object.keys(state.logic.nodes).forEach(function (k) {
      var n = state.logic.nodes[k];
      if (n.memo) list.push({ key: "memo", text: n.memo, tag: null, kind: "text" });
      if (n.tag === "own" && n.kind !== "ideal") list.push({ key: "own", text: n.text, tag: null, kind: "text" });
    });
    return list;
  }
  // 言葉の取り出し：漢字2文字以上・カタカナ2文字以上・漢字1文字＋送りがな1文字（伝え・支え など）。答えごとに1回だけ数える
  function words(text) {
    var m = String(text).match(/[一-龠々〆ヵヶ]{2,}|[ァ-ヴー]{2,}|[一-龠々][ぁ-ゖ](?=[ぁ-ゖ])/g) || [];
    var seen = {};
    return m.filter(function (w) { if (seen[w] || DS.stopwords.indexOf(w) >= 0) return false; seen[w] = 1; return true; });
  }
  function counts() {
    var tag = {}, word = {};
    docs().forEach(function (d) {
      if (d.tag) tag[d.tag] = (tag[d.tag] || 0) + 1;
      words(d.text).forEach(function (w) { word[w] = (word[w] || 0) + 1; });
    });
    return { tag: tag, word: word };
  }
  function short(t) { t = String(t); return t.length > 26 ? t.slice(0, 25) + "…" : t; }
  function discoveryLine(cur) {
    var echo = (cur.kind === "card" ? DS.echoCard : DS.echoWrote).replace("{text}", short(cur.text));
    if (!cur.text || docs().length < DS.minMaterials) return echo;
    var c = counts(), best = null;
    if (cur.tag && c.tag[cur.tag] >= 2) best = { n: c.tag[cur.tag], line: DS.tagLine.replace("{label}", TAGLABEL[cur.tag]).replace("{n}", c.tag[cur.tag]) };
    words(cur.text).forEach(function (w) {
      var n = c.word[w];
      if (n >= 2 && (!best || n > best.n)) best = { n: n, line: DS.wordLine.replace("{word}", w).replace("{n}", n) };
    });
    return best ? best.line : echo;
  }
  // 一覧：2回以上出てきたもの（多い順）
  function findsList() {
    var c = counts(), list = [];
    Object.keys(c.tag).forEach(function (t) { if (c.tag[t] >= 2) list.push({ n: c.tag[t], text: DS.tagCount.replace("{label}", TAGLABEL[t]).replace("{n}", c.tag[t]) }); });
    Object.keys(c.word).forEach(function (w) { if (c.word[w] >= 2) list.push({ n: c.word[w], text: DS.wordCount.replace("{word}", w).replace("{n}", c.word[w]) }); });
    return list.sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
  }
  function findsCard(title) {
    var list = findsList();
    return el("div", { class: "finds" }, [
      el("div", { class: "finds-title", text: title }),
      list.length ? el("div", { class: "near-chips" }, list.map(function (f) { return el("span", { class: "chip find", text: f.text }); }))
                  : el("p", { class: "sub", text: DS.empty }),
    ]);
  }

  // ---------- ごほうび②：書き直す前の答えを残す ----------
  var origin = null; // 今の画面を開いたときの答え（{pos, key, val}）
  function keepPast(key) {
    if (!origin || origin.key !== key || DS.historyKeys.indexOf(key) < 0) return;
    var now = ans(key);
    if (origin.val && now && origin.val !== now) {
      var list = state.past[key] || (state.past[key] = []);
      list.push({ text: origin.val, date: TODAY });
    }
    origin = { pos: origin.pos, key: key, val: now };
  }
  function historyCard() {
    var rows = [];
    DS.historyKeys.forEach(function (k) {
      var list = state.past[k];
      if (!list || !list.length) return;
      var items = list.slice(-2).map(function (p) {
        return el("div", { class: "hist-old" }, [el("b", { text: DS.historyBefore.replace("{date}", p.date.slice(5).replace("-", "/")) }), "「" + p.text + "」"]);
      });
      rows.push(el("div", { class: "hist-row" }, [el("div", { class: "hist-label", text: labelOf(k) })].concat(items).concat([
        el("div", { class: "hist-arrow", text: "↓" }),
        el("div", { class: "hist-now" }, [el("b", { text: DS.historyNow }), "「" + ans(k) + "」"]),
      ])));
    });
    if (!rows.length) return null;
    return el("div", { class: "history" }, [el("div", { class: "finds-title", text: DS.historyTitle })].concat(rows));
  }

  // ---------- ごほうび③：「次の一歩やった？」 ----------
  function renderWalk() {
    var W = H.walk, stepText = ans("next_step");
    $stage.textContent = C.sections.next.label + "｜" + H.todayLabel;
    $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy("point", W.line));
    $screen.appendChild(el("h1", { class: "question", text: W.question.replace("{step}", stepText) }));
    if (state.walked.length) $screen.appendChild(el("p", { class: "sub", text: W.trailCount.replace("{n}", state.walked.length) }));
    $screen.appendChild(growthCard());
    var row = el("div", { class: "row" });
    row.appendChild(btn(W.notYet, "btn-secondary btn-choice", function () {
      recordDay();
      state.walkLast = { text: stepText, date: TODAY, result: "notyet" };
      state.reward = W.notYetReward;
      completeDaily(null);
    }));
    row.appendChild(btn(W.done, "btn-primary btn-choice", function () {
      recordDay();
      state.walked.push({ text: stepText, date: TODAY });
      state.walkLast = { text: stepText, date: TODAY, result: "done" };
      state.reward = W.doneReward;
      if (state.walked.length === 1) state.milestone = "firstWalk";
      else if (state.walked.length === 3) state.milestone = "walk3";
      state.daily.walked = true;
      completeDaily(null);
    }));
    $actions.appendChild(row);
    $actions.appendChild(btn(W.rewrite, "btn-ghost", function () {
      // 一歩を書き直す：今日の1問を「明日できる一歩」に切りかえる
      state.daily.step = "next3"; state.daily.rewriteStep = true;
      go("next3", { noHistory: true });
    }));
  }
  function trailCard() {
    if (!state.walked.length) return null;
    var W = H.walk;
    return el("section", { class: "block trail" }, [el("h2", { text: W.trailTitle })].concat(
      state.walked.slice().reverse().map(function (w) {
        return el("div", { class: "trail-item" }, [el("span", { class: "trail-date", text: w.date.slice(5).replace("-", "/") }), w.text]);
      })));
  }
  // 今日の1問が終わった → 「できた」画面へ
  function completeDaily(after) {
    state.daily.done = true;
    state.daily.after = after || null;
    go("done", { noHistory: true });
  }

  // ---------- 問いの画面 ----------
  function dailyBanner() {
    return el("div", { class: "daily-banner" }, [
      el("span", { class: "daily-tag", text: H.todayLabel }),
      state.days.streak ? el("span", { class: "streak-chip", text: "連続 " + state.days.streak + "日" }) : null,
    ]);
  }
  function renderStep(step) {
    if (!origin || origin.pos !== state.pos) origin = { pos: state.pos, key: step.key, val: ans(step.key) };
    var sec = C.sections[step.section];
    var editing = !!state.edit;
    var daily = dailyNow();
    var rewritingMark = (editing && state.edit.queue) || (daily && state.marks[step.key]);
    $stage.textContent = sec.label;

    var line = step.line;
    if (step.lineIfSkipped && !ans(step.lineIfSkipped.from)) line = step.lineIfSkipped.text;
    if (daily) line = !state.finished ? H.dailyLines.flow : state.marks[step.key] ? H.dailyLines.marked : ans(step.key) ? H.dailyLines.again : H.dailyLines.empty;
    else if (rewritingMark) line = C.rewriteLine;
    if (daily && state.daily.rewriteStep) line = H.walk.rewriteLine;
    if (daily) $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy(rewritingMark ? "idea" : step.pose, line));

    $screen.appendChild(el("div", { class: "section-tag" }, [sec.label]));
    var q = (step.qIfEmpty && !ans(step.key)) ? step.qIfEmpty : step.q;
    if (step.qWithBest && ans("ideal_best")) q = step.qWithBest.replace("{best}", ans("ideal_best"));
    $screen.appendChild(el("h1", { class: "question", text: q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));

    // 軸を書くときは「自分の発見」を材料として見せる
    if (step.section === "axis") $screen.appendChild(findsCard(DS.axisTitle));
    var refs = (step.refs || []).filter(function (k) { return ans(k); });
    if (refs.length) {
      $screen.appendChild(el("div", { class: "refs" }, [el("div", { class: "refs-title", text: "これまでに書いたこと" })].concat(
        refs.map(function (k) { return el("div", { class: "ref" }, [el("b", { text: labelOf(k) }), ans(k)]); }))));
    }
    if (rewritingMark) {
      $screen.appendChild(el("div", { class: "deepen" }, C.deepen.map(function (d) {
        return el("div", null, [el("b", { text: d.name }), d.q]);
      })));
    }

    var ta = el("textarea", { class: "answer", rows: "4", "aria-label": "答え", placeholder: step.placeholder || "1行でOK" });
    ta.value = state.answers[step.key] || "";
    $screen.appendChild(ta);
    safetyNote();

    var nextBtn = null, label = null;
    if (daily) {
      // 今日の1問：書いたら「これで今日の1歩」、空欄なら「今日はここまで」。ボタンは主に1つ
      label = function () { return ta.value.trim() ? H.oneStep : H.stop; };
      nextBtn = btn(label(), "btn-primary", function () {
        markSafetySeen();
        if (ans(step.key)) { answered(step.key); completeDaily(state.finished ? null : step.next); }
        else go("rest", { noHistory: true });
      });
      $actions.appendChild(nextBtn);
      $actions.appendChild(btn(C.buttons.skip, "btn-ghost", function () {
        markSafetySeen(); state.marks[step.key] = true; answered(step.key, "unsaid");
        completeDaily(state.finished ? null : step.skipNext);
      }));
    } else if (editing) {
      $actions.appendChild(btn(C.buttons.save, "btn-primary", function () { finishEdit(step); }));
      $actions.appendChild(btn(rewritingMark ? "今回はとばす" : C.buttons.backToRoadmap, "btn-ghost", function () { finishEdit(step, true); }));
    } else {
      var row = el("div", { class: "row" });
      if (state.history.length) row.appendChild(btn(C.buttons.back, "btn-secondary btn-back btn-small", back));
      label = function () { return ta.value.trim() ? C.buttons.next : C.buttons.skipEmpty; };
      nextBtn = btn(label(), "btn-primary", function () {
        markSafetySeen();
        if (ans(step.key)) { answered(step.key); go(quickTo(step, step.next)); }
        else go(quickTo(step, step.skipNext));
      });
      row.appendChild(nextBtn);
      $actions.appendChild(row);
      // 「うまく言えない」：そのまま先へ進み、ここに「言えなかった所」の印を自動でつける
      $actions.appendChild(btn(C.buttons.skip, "btn-ghost", function () {
        markSafetySeen();
        state.marks[step.key] = true;
        answered(step.key, "unsaid");
        go(quickTo(step, step.skipNext));
      }));
    }
    ta.addEventListener("input", function () {
      state.answers[step.key] = ta.value; save();
      if (nextBtn && label) nextBtn.textContent = label();
    });
  }
  // はじめての短い流れ：「なんで？」まで来たら、ロードマップに1つ載せて見せる（続きはあとで）
  function quickTo(step, to) {
    if (state.ms.first || step.id !== Q.atStep) return to;
    state.ms.first = true; state.quickOpen = true;
    state.milestone = "first";
    return "roadmap";
  }
  function safetyNote() {
    if (state.seenSafety) return;
    $screen.appendChild(el("p", { class: "note-safe" }, [
      C.safety[0] + " ",
      el("button", { class: "linkish", type: "button", onclick: openSheet, text: "安心のきまり" }),
    ]));
  }

  // ---------- 理想カードを選ぶ（中核アクション） ----------
  // 終わりなく出す。「近い」にしたものの近く（同じ分類の掘り下げ・近い組み合わせ・木で隣の分類）から次が出る。
  // run：n＝これまでに見た枚数 / sn＝今回開いてから見た枚数 / near＝「近い」/ seen＝出したカード / queue＝次に出す近くのカード
  //      w＝分類ごとの出しやすさ / wx＝場所（w0..）・相手（h0..）の出しやすさ / cur＝今のカード / snaps＝もどる用
  function newRun(near) {
    return { n: 0, sn: 0, near: (near || []).slice(), seen: [], queue: [], w: {}, wx: {}, cur: null, snaps: [], lastOwn: 0, lastMix: 0 };
  }
  function continueRun(run, s) {
    s = s || state;
    if (!run || !run.seen) return newRun(s.answers.ideal_cards || []);
    run.near = (s.answers.ideal_cards || []).slice();
    if (!run.wx) run.wx = {};
    if (!run.queue) run.queue = [];
    run.sn = 0; run.snaps = [];
    delete run.brk; delete run.roundN; delete run.rounds;
    return run;
  }
  function wOf(map, k) { return map[k] == null ? 1 : map[k]; }
  function bump(map, k, up) {
    map[k] = up ? Math.min(D.weightMax, wOf(map, k) * D.weightUp) : Math.max(D.weightMin, wOf(map, k) * D.weightDown);
  }
  function pickWeighted(list, weight) {
    var sum = 0; list.forEach(function (x) { sum += weight(x); });
    if (sum <= 0) return null;
    var r = Math.random() * sum;
    for (var i = 0; i < list.length; i++) { r -= weight(list[i]); if (r <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
  function isSeen(run, id) { return run.seen.indexOf(id) >= 0 || run.queue.indexOf(id) >= 0; }
  function cardObj(id) {
    var c = CARD[id];
    if (c) return { id: id, text: c.text, tag: c.tag, kind: c.parent ? "dig" : "base", parent: c.parent };
    var x = state.customCards[id];
    if (!x) return null;
    return { id: id, text: x.text, tag: x.tag, kind: x.kind || "mix", parent: x.parent || null };
  }
  // 場所・相手の部品（組み合わせ・近い組み合わせ）
  var M = DECK.mix;
  function partsOf(id) {
    if (/^gx~/.test(id)) return (state.customCards[id] && state.customCards[id].parts) || [];
    var m = /^mix-(\d+)-(\d+)-/.exec(id) || /^nx~.*~(\d+|x)~(\d+|x)$/.exec(id);
    if (!m) return [];
    var out = [];
    if (m[1] !== "x") out.push("w" + m[1]);
    if (m[2] !== "x") out.push("h" + m[2]);
    return out;
  }
  // 組み合わせ：どこで × だれと × 何をして（「近い」が多い分類・場所・相手ほど出やすい）
  function drawMix(run) {
    for (var t = 0; t < 30; t++) {
      var d = pickWeighted(range(M.doing.length), function (i) { return wOf(run.w, M.doing[i].tag); });
      var w = pickWeighted(range(M.where.length), function (i) { return wOf(run.wx, "w" + i); });
      var h = pickWeighted(range(M.who.length), function (i) { return wOf(run.wx, "h" + i); });
      var id = "mix-" + w + "-" + h + "-" + d;
      if (isSeen(run, id) || (M.where[w] + M.who[h] + M.doing[d].text).length > 27) continue;
      state.customCards[id] = { text: M.where[w] + "、" + M.who[h] + "、" + M.doing[d].text, tag: M.doing[d].tag, kind: "mix" };
      return cardObj(id);
    }
    return null;
  }
  // 近い組み合わせ：「近い」にしたカードに「どこで」「だれと」をつける（208枚 × 場所・相手 で、ほぼ終わりがない）
  var WHERE_NG = /外|国|世界|地元|家|街|町|自然|海|場所|住|暮らし|旅|めぐ|島|田舎/;
  var WHO_NG = /家族|仲間|ひとり|子ども|人と|チーム|一緒|好きな人|みんな|親|相手|誰か|人たち|友だち|友達/;
  function makeNearMix(run, baseId) {
    var c = CARD[baseId];
    if (!c) return null;
    var canW = !WHERE_NG.test(c.text), canH = !WHO_NG.test(c.text);
    if (!canW && !canH) return null;
    for (var t = 0; t < 20; t++) {
      var mode = canW && canH ? Math.floor(Math.random() * 3) : canW ? 0 : 1;
      var w = mode !== 1 ? pickWeighted(range(M.where.length), function (i) { return wOf(run.wx, "w" + i); }) : "x";
      var h = mode !== 0 ? pickWeighted(range(M.who.length), function (i) { return wOf(run.wx, "h" + i); }) : "x";
      var id = "nx~" + baseId + "~" + w + "~" + h;
      if (isSeen(run, id)) continue;
      var text = (w !== "x" ? M.where[w] + "、" : "") + (h !== "x" ? M.who[h] + "、" : "") + c.text;
      if (text.length > 30) continue;
      state.customCards[id] = { text: text, tag: c.tag, kind: "nx", parent: baseId };
      return cardObj(id);
    }
    return null;
  }
  function nearBases(run) { return run.near.filter(function (id) { return CARD[id]; }); }
  function drawNearMix(run) {
    var bases = nearBases(run);
    if (!bases.length) return null;
    // 最近「近い」にしたものほど選ばれやすい
    for (var t = 0; t < 6; t++) {
      var b = pickWeighted(range(bases.length), function (i) { return (i + 1) * wOf(run.w, CARD[bases[i]].tag); });
      var x = makeNearMix(run, bases[b]);
      if (x) return x;
    }
    return null;
  }
  // 分類から：まだ出していないカード（1段めを先に）。「近い」が多い分類ほど、「ちがう」が多い分類ほど出にくい
  function unseenOfTag(run, tag) {
    var pool = TOPS[tag].filter(function (id) { return !isSeen(run, id); });
    for (var lv = 2; !pool.length && lv <= 4; lv++) {
      pool = Object.keys(CARD).filter(function (id) { return CARD[id].tag === tag && CARD[id].lvl === lv && !isSeen(run, id); });
    }
    return pool;
  }
  function drawBase(run) {
    var tags = TAGS.slice();
    while (tags.length) {
      var tag = pickWeighted(tags, function (g) { return wOf(run.w, g); });
      if (!tag) break;
      var pool = unseenOfTag(run, tag);
      if (pool.length) return cardObj(pool[Math.floor(Math.random() * pool.length)]);
      tags.splice(tags.indexOf(tag), 1);
    }
    return null;
  }
  // 木で隣り合う枝（分類）のカードを1枚
  function neighborCard(run, tag) {
    var i = ORDER.indexOf(tag);
    var cand = [ORDER[i - 1], ORDER[i + 1]].filter(function (t) { return t && TOPS[t]; });
    if (!cand.length) return null;
    var t = pickWeighted(cand, function (g) { return wOf(run.w, g); });
    var pool = t ? unseenOfTag(run, t) : [];
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }
  // 全部見てしまったら、「近い」にしていないカードをまた出せるようにする（終わりを作らない）
  function recycle(run) {
    run.seen = run.seen.filter(function (id) { return !CARD[id]; });
    return drawBase(run);
  }
  var OWN = { id: "own", kind: "own", tag: "own" };
  function nextCard(run) {
    var n = run.n;
    if (n > 0 && n - run.lastOwn >= D.ownEvery) { run.lastOwn = n; return OWN; }
    while (run.queue.length) {
      var q = cardObj(run.queue.shift());
      if (q && run.seen.indexOf(q.id) < 0) return q;
    }
    if (n - run.lastMix >= D.mixEvery) { var m = drawMix(run); if (m) { run.lastMix = n; return m; } }
    if (Math.random() < D.nearMixRate) { var x = drawNearMix(run); if (x) return x; }
    return drawBase(run) || drawNearMix(run) || drawMix(run) || recycle(run) || OWN;
  }
  function snapshot(run) { var c = JSON.parse(JSON.stringify(run)); c.snaps = []; return c; }
  function colorOf(tag) { return TG[tag] || TG.own; }

  // ---------- 流れるカード：たくさんのカードが下から上へ流れ、近いものだけ親指でさわる ----------
  // 言い回しの組み合わせ（cards.js の gen）：やりたいこと × 言い方 × いつ／どこで／だれと
  var G = DECK.gen;
  function drawGen(run, tag) {
    for (var t = 0; t < 30; t++) {
      var ai = tag ? pickWeighted(range(G.acts.length).filter(function (i) { return G.acts[i].tag === tag; }), function () { return 1; })
                   : pickWeighted(range(G.acts.length), function (i) { return wOf(run.w, G.acts[i].tag); });
      if (ai == null) return null;
      var act = G.acts[ai];
      // 言い方の出やすさ（「正直に言うと」「それがあれば十分」は、くり返すと作り物に見えるので少なめ）
      var L = pickWeighted(act.ok.split(""), function (k) { return G.formWeight[k] == null ? 1 : G.formWeight[k]; });
      var forms = G.forms[L], fi = Math.floor(Math.random() * forms.length), f = forms[fi];
      if (/毎日/.test(f) && /毎/.test(act.a)) continue;
      var parts = [], v = "";
      if (f.indexOf("{w}") >= 0) {
        if (WHERE_NG.test(act.a)) continue;
        var w = pickWeighted(range(M.where.length), function (i) { return wOf(run.wx, "w" + i); });
        f = f.replace("{w}", M.where[w]); parts.push("w" + w); v += "w" + w;
      }
      if (f.indexOf("{h}") >= 0) {
        if (WHO_NG.test(act.a)) continue;
        var h = pickWeighted(range(M.who.length), function (i) { return wOf(run.wx, "h" + i); });
        f = f.replace("{h}", M.who[h]); parts.push("h" + h); v += "h" + h;
      }
      if (f.indexOf("{t}") >= 0) { var ti = Math.floor(Math.random() * G.time.length); f = f.replace("{t}", G.time[ti]); v += "t" + ti; }
      if (f.indexOf("{b}") >= 0) { var bi = Math.floor(Math.random() * G.timeBy.length); f = f.replace("{b}", G.timeBy[bi]); v += "b" + bi; }
      var id = "gx~" + ai + "~" + L + fi + "~" + v;
      if (isSeen(run, id) || f.replace("{a}", act.a).length > 28) continue; // 長すぎる文（4行をこえる）は出さない
      state.customCards[id] = { text: f.replace("{a}", act.a), tag: act.tag, kind: "gen", parts: parts };
      return cardObj(id);
    }
    return null;
  }
  // 流れに出す次の1枚（自分の言葉で書くカードは流さない）
  function flowNext(run) {
    while (run.queue.length) {
      var q = cardObj(run.queue.shift());
      if (q && run.seen.indexOf(q.id) < 0) return q;
    }
    var r = Math.random();
    var c = (r < 0.4 ? drawGen(run) : r < 0.55 ? drawMix(run) : r < 0.7 ? drawNearMix(run) : null);
    return c || drawBase(run) || drawGen(run) || drawMix(run) || recycle(run);
  }
  function reducedMotion() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }

  // ---------- 流れるカードのしくみ（理想カードと「なんで？」カードで同じものを使う） ----------
  // o.next()＝次のカード {id,text,tag,kind} / o.onSpawn(c) / o.onHold(c)＝色よけで待たせた / o.onDrop(c)＝さわらずに流れた
  // o.pick(c, it)＝さわった（すぐ呼ぶ）/ o.target()＝飛んでいく先の要素 / o.after(c)＝飛び終わったあと
  function flowEngine($flow, o) {
    var still = reducedMotion();
    var items = [], paused = false, held = false, alive = true, last = 0, raf = 0;
    var lanes = [{ x: 0, speed: 30, bottom: 0 }, { x: 1, speed: 37, bottom: 0 }];
    var GAP = 10, PAD = 16, held_back = [];
    function laneW() { return ($flow.clientWidth - PAD * 2 - GAP) / 2; }
    // 列のすぐ上のカードと、となりの列のいちばん下のカードとは、ちがう色にする
    function lastIn(lane) { var b = null; items.forEach(function (it) { if (it.lane === lane && !it.done && (!b || it.y > b.y)) b = it; }); return b; }
    function clash(c, lane) {
      var col = colorOf(c.tag).color;
      return lanes.some(function (l) { var b = lastIn(l); return b && colorOf(b.c.tag).color === col && (l === lane || Math.abs(b.y + b.h - (lane.bottom || 0)) < 140); });
    }
    function draw(lane) {
      for (var i = 0; i < held_back.length; i++) if (!clash(held_back[i], lane)) return held_back.splice(i, 1)[0];
      for (var t = 0; t < 5; t++) {
        var c = o.next();
        if (!c) return held_back.shift() || null;
        if (!clash(c, lane) || t === 4) return c;
        held_back.push(c); if (o.onHold) o.onHold(c); // 待たせたカードを、もう一度引かないように
      }
      return null;
    }
    function textNode(text) { return phrased(el("span", { class: "flow-text" }), text); }
    function spawn(lane, y) {
      var c = draw(lane);
      if (!c) return null;
      if (o.onSpawn) o.onSpawn(c);
      var col = colorOf(c.tag);
      var label = o.tagLabel ? o.tagLabel(c) : (TAGLABEL[c.tag] || "");
      var $c = el("button", { class: "flow-card kind-" + c.kind, type: "button", role: "listitem" }, [
        textNode(c.text),
        c.text.length > 9 && label ? el("span", { class: "flow-tag", text: label }) : null,
      ]);
      $c.style.background = col.color; $c.style.color = col.ink;
      $c.classList.add(c.text.length <= 8 ? "is-short" : "is-long");
      var w = laneW();
      $c.style.width = w + "px";
      $c.style.left = (PAD + (lane.x ? w + GAP : 0)) + "px";
      $flow.appendChild($c);
      var it = { c: c, el: $c, lane: lane, y: y, h: $c.offsetHeight, done: false };
      $c.style.transform = "translateY(" + y + "px)";
      $c.addEventListener("click", function () { pick(it); });
      items.push(it);
      lane.bottom = y + it.h;
      return it;
    }
    function fill() {
      var H0 = $flow.clientHeight;
      lanes.forEach(function (lane, li) {
        var y = li ? 56 : PAD;
        while (y < H0 + (still ? -40 : 60)) { var it = spawn(lane, y); if (!it) break; y += it.h + GAP; if (still && y > H0 - 20) break; }
      });
      if (still) items.slice().forEach(function (it) { if (it.y + it.h > $flow.clientHeight) { it.el.remove(); items.splice(items.indexOf(it), 1); } });
    }
    function drop(it) {
      it.done = true; it.el.remove(); items.splice(items.indexOf(it), 1);
      if (o.onDrop) o.onDrop(it.c);
    }
    function tick(t) {
      if (!alive) return;
      if (!$flow.isConnected) { alive = false; return; }
      var dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
      if (!paused) {
        var H0 = $flow.clientHeight;
        lanes.forEach(function (lane) { lane.bottom = -1e9; });
        // 列ごとに上から順に動かす。さわって抜けた所は、下のカードが速めに上がってつめる
        lanes.forEach(function (lane) {
          items.filter(function (it) { return it.lane === lane && !it.done; }).sort(function (a, b) { return a.y - b.y; }).forEach(function (it) {
            var ny = it.y - lane.speed * dt;
            if (lane.bottom > -1e8 && ny > lane.bottom + GAP + 2) ny = Math.max(lane.bottom + GAP, ny - 260 * dt);
            else if (lane.bottom < -1e8 && ny > 24) ny = Math.max(24, ny - 260 * dt); // 上が空いたら、いちばん上のカードも速めに上がる
            it.y = ny;
            it.el.style.transform = "translateY(" + it.y.toFixed(1) + "px)";
            if (it.y + it.h < -8) drop(it);
            else lane.bottom = it.y + it.h;
          });
        });
        lanes.forEach(function (lane) { if (lane.bottom < H0 + 4) spawn(lane, Math.max(H0 + 4, lane.bottom + GAP)); });
      }
      raf = requestAnimationFrame(tick);
    }
    $flow.addEventListener("pointerdown", function () { paused = true; });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) { $flow.addEventListener(ev, function () { paused = held; }); });
    function pick(it) {
      if (it.done) return;
      it.done = true;
      markSafetySeen();
      var card = it.c;
      o.pick(card, it);
      // カードが上の箱へ飛んでいく
      var $t = o.target(), tr = $t.getBoundingClientRect(), cr = it.el.getBoundingClientRect();
      var tx = tr.left + tr.width / 2 - (cr.left + cr.width / 2), ty = tr.top + tr.height * 0.45 - (cr.top + cr.height / 2);
      it.el.classList.add("picked");
      it.el.style.zIndex = 3;
      if (!still) {
        it.el.animate([
          { transform: "translateY(" + it.y + "px) scale(1)" },
          { transform: "translateY(" + (it.y - 8) + "px) scale(1.06)", offset: 0.25 },
          { transform: "translate(" + tx + "px," + (it.y + ty) + "px) scale(.12)", opacity: 0.2 },
        ], { duration: 520, easing: "cubic-bezier(.5,0,.6,1)", fill: "forwards" });
      }
      var y0 = it.y, lane = it.lane;
      setTimeout(function () {
        if (!$flow.isConnected) return;
        it.el.remove(); items.splice(items.indexOf(it), 1);
        o.after(card);
        if (still) { var nit = spawn(lane, y0); if (nit && nit.y + nit.h > $flow.clientHeight) { nit.el.remove(); items.pop(); } }
      }, still ? 0 : 480);
    }
    requestAnimationFrame(function () { fill(); if (!still) raf = requestAnimationFrame(tick); });
    return {
      still: still,
      stop: function () { alive = false; cancelAnimationFrame(raf); },
      toggle: function () { held = !held; paused = held; return held; },
      hold: function (on) { paused = on || held; },
    };
  }
  // 止める／流す のボタン（5秒より長く動く物には止めるボタン：taste-skill）
  function pauseButton(eng) {
    var F = C.flow;
    var $p = el("button", { class: "btn-pause", type: "button", "aria-pressed": "false", text: F.pause, onclick: function () {
      var h = eng.toggle(); $p.textContent = h ? F.play : F.pause; $p.setAttribute("aria-pressed", h ? "true" : "false");
    } });
    return $p;
  }

  function renderFlow(step) {
    var U = C.cardsUI, F = C.flow;
    var daily = dailyNow();
    var run = state.cardRun && state.cardRun.seen ? state.cardRun : (state.cardRun = newRun(state.answers.ideal_cards || []));
    run.cur = null;
    $stage.textContent = daily ? H.todayLabel : "";
    $screen.classList.add("is-flow");
    var still = reducedMotion();
    var $treeBox = el("div", { class: "flow-top" });
    var $tree = treeMini(null);
    var $say = phrased(el("p", { class: "flow-say", "aria-live": "polite" }), nm(daily ? H.dailyLines.flow : F.say));
    // 木の箱そのものが「木を見る」ボタン（葉が1枚から）。数は出さず、木の大きさで見せる
    var $open = el("button", { class: "btn btn-primary btn-pill", type: "button", text: F.toTree, onclick: function () { stopFlow(); markSafetySeen(); go("tree"); } });
    function setCount() {
      var n = (state.answers.ideal_cards || []).length;
      $treeBox.className = "flow-top" + (n ? (n >= 5 ? " is-big" : " is-mid") : " is-empty");
      $open.hidden = !n;
    }
    $treeBox.appendChild($tree);
    setCount();
    $screen.appendChild($treeBox);
    $screen.appendChild(el("div", { class: "flow-voice" }, [el("span", { class: "flow-face" }, [img("think")]), $say, $open]));
    var $flow = el("div", { class: "flow", role: "list", "aria-label": F.aria });
    $screen.appendChild(el("div", { class: "flow-window" }, [$flow]));
    function bottom() {
      $actions.innerHTML = "";
      var n = (state.answers.ideal_cards || []).length;
      if (!n) $actions.appendChild(el("p", { class: "flow-hint", text: still ? F.hintStill : F.hint }));
      $actions.appendChild(el("div", { class: "row row-mini row-tools" }, [
        btn(U.stop, "btn-ghost btn-mini", function () { stopFlow(); stopCards(); }),
        eng.still ? null : pauseButton(eng),
      ]));
    }
    var eng = flowEngine($flow, {
      next: function () { return flowNext(run); },
      onHold: function (c) { run.seen.push(c.id); },
      onSpawn: function (c) { run.seen.push(c.id); run.n++; run.sn++; },
      // さわらずに流れていったカード：組み合わせの文は残さない（「ちがう」ほど強くは覚えない）
      onDrop: function (c) {
        if (!state.answers.ideal_cards || state.answers.ideal_cards.indexOf(c.id) < 0) {
          if (c.kind === "mix" || c.kind === "nx" || c.kind === "gen") delete state.customCards[c.id];
        }
      },
      target: function () { return $tree; },
      pick: function (card) {
        run.snaps.push(snapshot(run)); if (run.snaps.length > 10) run.snaps.shift();
        var id = card.id;
        if (run.near.indexOf(id) < 0) run.near.push(id);
        state.answers.ideal_cards = run.near.slice();
        recordDay();
        if (dailyNow()) state.daily.done = true;
        bump(run.w, card.tag, true);
        partsOf(id).forEach(function (k) { bump(run.wx, k, true); });
        // 次は「近く」から：一段具体的なカード → 同じ分類の言い回し → 木で隣の分類
        var q = [], base = CARD[id] ? id : card.parent;
        if (base && CARD[base]) {
          var kids = CARD[base].kids.filter(function (k) { return !isSeen(run, k); });
          kids.sort(function () { return Math.random() - 0.5; });
          q = kids.slice(0, D.digMax);
          if (!q.length) { var nx = makeNearMix(run, base); if (nx) q.push(nx.id); }
        }
        if (!q.length) { var g = drawGen(run, card.tag); if (g) q.push(g.id); }
        if (Math.random() < D.neighborRate) { var nb = neighborCard(run, card.tag); if (nb) q.push(nb); }
        run.queue = q.concat(run.queue.filter(function (k) { return q.indexOf(k) < 0; })).slice(0, 8);
        save();
      },
      after: function (card) {
        var $n = treeMini(card.id);
        $tree.replaceWith($n); $tree = $n;
        phrased($say, flowLine(card));
        setCount(); bottom();
      },
    });
    stopFlow = eng.stop;
    bottom();
  }
  var stopFlow = function () {};
  // 日本語を文節の切れ目でだけ折り返す（CSS の keep-all と <wbr>）。切れ目にするのは：
  //  ・「、」「。」「」」のあと、「「」の前
  //  ・「を」のあと（次が「、」でなければ）
  //  ・漢字・カタカナのすぐあとの助詞（に・で・が・は・と・も・へ・や）のあと（次が助詞や「い」でなければ）
  var KANA_OR_KANJI = /[゠-ヿ一-鿿々]/, AFTER_STOP = "はをにでがともへやのかよねっ、。」』？！…ー";
  // ブラウザの単語の区切り（Intl.Segmenter）があれば、それで文節をつくる：中身の語から新しい文節を始め、
  // 助詞・助動詞・記号は前の文節につける
  var FN = ("の が を に で と は も へ や から まで より だけ ね よ か な だ です ます た たい い て って ない く し られる れる せる " +
    "ように よう いたい いる ている ば ても でも けど ず ずに ながら など ほど くらい さ たり だり ん う じゃ ちゃ れ られ させ れば ら っ").split(" ");
  var SEG = (window.Intl && Intl.Segmenter) ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
  function phrased(node, text) {
    if (SEG) {
      node.textContent = "";
      var cur = "", first = true, lastW = "";
      Array.from(SEG.segment(text)).forEach(function (p) {
        var w = p.segment, fn = (/[おご]$/.test(lastW) && lastW.length === 1 && /^[一-鿿]/.test(w)) || (w !== "お" && w !== "ご" && FN.indexOf(w) >= 0) || /^[、。」』？！…ー・）]+$/.test(w) || (/^[぀-ゟ]$/.test(w) && w !== "お" && w !== "ご") ||
          (/[一-鿿々]$/.test(cur) && /^[぀-ゟ]/.test(w)) || /[0-9０-９]$/.test(cur) ||
          (/^[぀-ゟ]/.test(w) && /[぀-ゟ]$/.test(cur) && FN.indexOf(lastW) < 0 && !/[、。」』]$/.test(cur));
        if (!first && !fn && cur && !/[「『（]$/.test(cur)) { node.appendChild(document.createTextNode(cur)); node.appendChild(document.createElement("wbr")); cur = ""; }
        cur += w; first = false; lastW = w;
      });
      if (cur) node.appendChild(document.createTextNode(cur));
      node.classList.add("phrased");
      return node;
    }
    node.textContent = "";
    var buf = "";
    function cut() { if (buf) { node.appendChild(document.createTextNode(buf)); buf = ""; node.appendChild(document.createElement("wbr")); } }
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i), nx = text.charAt(i + 1), pv = text.charAt(i - 1);
      if ((ch === "「" || ch === "『") && buf) cut();
      buf += ch;
      if (!nx) break;
      if ("、。".indexOf(ch) >= 0 && "、。」』".indexOf(nx) < 0) cut();
      else if ("」』".indexOf(ch) >= 0 && "、。」』とをがはのにも".indexOf(nx) < 0) cut();
      else if (ch === "を" && nx !== "、") cut();
      else if ("にでがはともへや".indexOf(ch) >= 0 && KANA_OR_KANJI.test(pv) && AFTER_STOP.indexOf(nx) < 0 && !(ch === "で" && nx === "い")) cut();
      else if ("がは".indexOf(ch) >= 0 && pv === "の" && AFTER_STOP.indexOf(nx) < 0) cut();
      else if ("にでがはとも".indexOf(ch) >= 0 && KANA_OR_KANJI.test(nx) && pv !== "ー") cut();
      else if (ch === "て" && text.substr(i + 1, 3) === "いたい") cut();
    }
    if (buf) node.appendChild(document.createTextNode(buf));
    node.classList.add("phrased");
    return node;
  }
  // 選んだときのひとこと：同じ分類が3・5・8枚めになったら「枝が太くなってきた」、ほかは木の変化を言う
  var reactN = 0;
  function flowLine(card) {
    var F = C.flow, n = 0;
    (state.answers.ideal_cards || []).forEach(function (id) { if (leafTag(id) === card.tag) n++; });
    if (n === 3 || n === 5 || n === 8) return F.thick.replace("{label}", TAGLABEL[card.tag] || "");
    if (card.text.length > 14) return F.reactLong.replace("{label}", TAGLABEL[card.tag] || "");
    return F.react[reactN++ % F.react.length].replace("{t}", card.text);
  }

  function renderCards(step) {
    stopFlow();
    if (!state.edit && state.oneByOne !== true) return renderFlow(step);
    var U = C.cardsUI;
    var daily = dailyNow();
    var run = state.cardRun && state.cardRun.seen ? state.cardRun : (state.cardRun = newRun(state.answers.ideal_cards || []));
    $stage.textContent = daily ? H.todayLabel : "";
    if (!run.cur) { run.cur = nextCard(run); save(); }
    var card = run.cur;
    var grow = state.lastLeaf; state.lastLeaf = null;
    $screen.classList.add("is-cards");

    $screen.appendChild(treeMini(grow));
    if (daily) $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy(step.pose, daily ? H.dailyLines.flow : step.line, true));

    var col = colorOf(card.tag);
    var badge = null, from = null;
    if (card.kind === "dig") { badge = U.digLabel; from = U.digFrom.replace("{parent}", CARDS[card.parent]); }
    else if (card.kind === "nx") { badge = U.nearMixLabel; from = U.digFrom.replace("{parent}", CARDS[card.parent]); }
    else if (card.kind === "mix") badge = U.mixLabel;
    else if (card.kind === "own") badge = U.ownLabel;

    if (card.kind === "own") {
      // 自分の言葉で書くカード（書かなくても「今はいい」で次へ）
      var ta = el("textarea", { class: "answer own-input", rows: "2", "aria-label": "自分の言葉の理想", placeholder: U.ownPlaceholder });
      var $own = el("div", { class: "idea-card own" }, [
        el("span", { class: "card-badge", text: badge }),
        el("div", { class: "own-text", text: U.ownText }), ta,
      ]);
      $screen.appendChild(el("div", { class: "card-stage" }, [$own]));
      var row0 = el("div", { class: "row" });
      row0.appendChild(btn(U.ownSkip, "btn-secondary btn-choice", function () { decide(false); }));
      row0.appendChild(btn(U.ownSave, "btn-primary btn-choice", function () {
        var t = ta.value.trim(); if (!t) { ta.focus(); return; }
        var id = "own-" + Date.now();
        state.customCards[id] = { text: t, tag: "own", kind: "own" };
        decide(true, id);
      }));
      $actions.appendChild(row0);
    } else {
      var $card = el("div", { class: "idea-card kind-" + card.kind, role: "group", "aria-label": "理想カード" }, [
        el("div", { class: "card-q", text: step.q }),
        badge ? el("span", { class: "card-badge", text: badge }) : null,
        el("span", { class: "stamp stamp-near", text: U.near }),
        el("span", { class: "stamp stamp-far", text: U.far }),
        from ? el("div", { class: "dig-from", text: from }) : null,
        el("div", { class: "idea-text", text: card.text }),
        el("span", { class: "card-tag", text: TAGLABEL[card.tag] || "" }),
      ]);
      $card.style.background = col.color; $card.style.color = col.ink;
      $screen.appendChild(el("div", { class: "card-stage" }, [$card]));
      // スワイプ（左右）
      var x0 = null, dx = 0;
      $card.addEventListener("pointerdown", function (e) { x0 = e.clientX; dx = 0; $card.setPointerCapture(e.pointerId); $card.classList.add("dragging"); });
      $card.addEventListener("pointermove", function (e) {
        if (x0 === null) return;
        dx = e.clientX - x0;
        $card.style.transform = "translateX(" + dx + "px) rotate(" + (dx / 18) + "deg)";
        $card.classList.toggle("lean-near", dx > 40);
        $card.classList.toggle("lean-far", dx < -40);
      });
      var end = function () {
        if (x0 === null) return;
        x0 = null; $card.classList.remove("dragging");
        if (dx > 80) decide(true);
        else if (dx < -80) decide(false);
        else { $card.style.transform = ""; $card.classList.remove("lean-near", "lean-far"); }
      };
      $card.addEventListener("pointerup", end);
      $card.addEventListener("pointercancel", end);
      var row = el("div", { class: "row" });
      row.appendChild(btn(U.far, "btn-secondary btn-choice", function () { decide(false); }));
      row.appendChild(btn(U.near, "btn-primary btn-choice", function () { decide(true); }));
      $actions.appendChild(row);
    }

    // 親指の所に出すのは「ちがう／近い」と、もう1つだけ。「もどる」「木を見る」はメニューへ（木は上の絵を押しても開く）
    var sub = el("div", { class: "row row-mini" });
    if (state.edit) sub.appendChild(btn(C.buttons.backToRoadmap, "btn-ghost btn-mini", function () { endCardEdit(step); }));
    else sub.appendChild(btn(U.stop, "btn-ghost btn-mini", function () { stopCards(); }));
    $actions.appendChild(sub);

    var busy = false;
    function decide(isNear, ownId) {
      if (busy) return; busy = true;
      markSafetySeen();
      var $c = $screen.querySelector(".idea-card");
      if ($c) $c.classList.add(isNear ? "fly-right" : "fly-left");
      setTimeout(function () {
        var snap = snapshot(run);
        var id = ownId || card.id;
        var parts = partsOf(card.id);
        if (card.id !== "own") run.seen.push(card.id);
        if (isNear) {
          if (run.near.indexOf(id) < 0) run.near.push(id);
          state.answers.ideal_cards = run.near.slice();
          state.lastLeaf = id;
          recordDay();
          var text = discoveryLine(cardDoc(id));
          if (dailyNow()) { state.daily.done = true; text += " " + U.dailyNearDone.replace("{n}", state.days.streak); }
          state.reward = { pose: H.rewards[state.rewardN % H.rewards.length].pose, text: text };
          state.rewardN++;
          if (card.tag !== "own") bump(run.w, card.tag, true);
          parts.forEach(function (k) { bump(run.wx, k, true); });
          // 次は「近く」から：同じ分類の一段具体的なカード → なければ近い組み合わせ → 木で隣の分類
          var base = CARD[id] ? id : card.parent;
          var q = [];
          if (base && CARD[base]) {
            var kids = CARD[base].kids.filter(function (k) { return !isSeen(run, k); });
            kids.sort(function () { return Math.random() - 0.5; });
            q = kids.slice(0, D.digMax);
            if (!q.length) { var nx = makeNearMix(run, base); if (nx) q.push(nx.id); }
          }
          if (card.tag !== "own" && Math.random() < D.neighborRate) { var nb = neighborCard(run, card.tag); if (nb) q.push(nb); }
          run.queue = q.concat(run.queue.filter(function (k) { return q.indexOf(k) < 0; })).slice(0, 8);
        } else {
          if (card.tag !== "own") bump(run.w, card.tag, false);
          parts.forEach(function (k) { bump(run.wx, k, false); });
          // 「ちがう」にした組み合わせの文は残さない
          if (card.kind === "mix" || card.kind === "nx") delete state.customCards[card.id];
        }
        run.n++; run.sn++; run.cur = null;
        run.snaps.push(snap); if (run.snaps.length > 10) run.snaps.shift();
        state.answers.ideal_cards = run.near.slice();
        save(); render();
      }, 220);
    }
  }
  function undoCard() {
    var run = state.cardRun;
    if (!run.snaps || !run.snaps.length) return;
    var prev = run.snaps.pop();
    var snaps = run.snaps;
    state.cardRun = prev; prev.snaps = snaps;
    state.answers.ideal_cards = prev.near.slice();
  }
  // 「今日はここまで」：本人が押したときだけ。選んだ所までを残して休む（1枚でも見ていれば今日の1歩）
  function stopCards() {
    var run = state.cardRun;
    state.answers.ideal_cards = run.near.slice();
    if (run.sn > 0) recordDay();
    if (state.daily && state.pos === state.daily.step && run.sn > 0) state.daily.done = true;
    state.edit = null;
    go("rest", { noHistory: true });
  }
  // ロードマップから「近いと選んだカード」を書き直しに来たとき
  function endCardEdit(step) {
    var run = state.cardRun;
    state.answers.ideal_cards = run.near.slice();
    if (run.sn > 0) answered(step.key);
    finishEdit(step, run.sn === 0);
  }

  // ---------- 木：「近い」にしたカードが葉になり、分類ごとの枝が伸びる ----------
  function leafTag(id) {
    if (CARD[id]) return CARD[id].tag;
    var x = state.customCards[id];
    return x && TG[x.tag] ? x.tag : "own";
  }
  function ancestorsOf(id) {
    var out = [], cur = id, guard = 0;
    while (guard++ < 8) {
      var p = CARD[cur] ? CARD[cur].parent : (state.customCards[cur] && state.customCards[cur].parent);
      if (!p) break;
      out.push(p); cur = p;
    }
    return out;
  }
  function treeData() {
    var near = (state.answers.ideal_cards || []).filter(function (id) { return cardTextOf(state, id); });
    var leaves = {}, roots = {}, n = 0;
    near.forEach(function (id) {
      var tag = leafTag(id);
      var par = null;
      ancestorsOf(id).some(function (a) { if (leaves[a]) { par = a; return true; } return false; });
      var lf = { id: id, tag: tag, kids: [] };
      leaves[id] = lf; n++;
      if (par) leaves[par].kids.push(lf); else (roots[tag] = roots[tag] || []).push(lf);
    });
    // 1本の枝に葉は6枚まで。それより多い分は、前の葉から小枝で出す（重ならないように）
    Object.keys(roots).forEach(function (tag) {
      var r = roots[tag];
      if (r.length <= 6) return;
      r.slice(6).forEach(function (lf, i) { r[i % 6].kids.push(lf); });
      roots[tag] = r.slice(0, 6);
    });
    return { leaves: leaves, roots: roots, n: n };
  }
  var SVGNS = "http://www.w3.org/2000/svg";
  // 木の絵（SVG）。opts.big＝木の画面用 / opts.grow＝今伸びた葉の id / opts.fruits＝ロードマップの育ち
  function valuesTree(opts) {
    opts = opts || {};
    var T = treeData();
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "vtree" + (opts.big ? " big" : ""));
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "あなたの木：葉 " + T.n + "枚");
    svg.setAttribute("preserveAspectRatio", "xMidYMax meet");
    var gBranch = document.createElementNS(SVGNS, "g"), gLeaf = document.createElementNS(SVGNS, "g");
    var box = { x0: -60, x1: 60, y0: -40 };
    function fit(x, y, r) { box.x0 = Math.min(box.x0, x - r); box.x1 = Math.max(box.x1, x + r); box.y0 = Math.min(box.y0, y - r); }
    function add(parent, tag, at) {
      var n = document.createElementNS(SVGNS, tag);
      Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); });
      parent.appendChild(n); return n;
    }
    // 輪郭つきの線（濃い色の太線の上に色の線）
    function limb(x1, y1, x2, y2, w, color, grow) {
      var d = "M" + x1.toFixed(1) + " " + y1.toFixed(1) + " L" + x2.toFixed(1) + " " + y2.toFixed(1);
      var cls = grow ? "grow" : "";
      add(gBranch, "path", { d: d, stroke: "#16233A", "stroke-width": w + 2, "stroke-linecap": "round", fill: "none", pathLength: 1, class: cls });
      if (w > 2) add(gBranch, "path", { d: d, stroke: color, "stroke-width": w, "stroke-linecap": "round", fill: "none", pathLength: 1, class: cls });
    }
    function leaf(x, y, r, lf) {
      var c = colorOf(lf.tag);
      var isNew = opts.grow && lf.id === opts.grow;
      // 葉の形（とがった楕円）。向きは葉ごとに少しずつ変える
      var hsh = 0; for (var k = 0; k < lf.id.length; k++) hsh = (hsh * 31 + lf.id.charCodeAt(k)) % 360;
      var rot = (hsh % 120) - 60, R = r * 1.25, Wd = r * 0.8;
      var d = "M0," + (-R) + " C" + Wd + "," + (-R * 0.45) + " " + Wd + "," + (R * 0.45) + " 0," + R + " C" + (-Wd) + "," + (R * 0.45) + " " + (-Wd) + "," + (-R * 0.45) + " 0," + (-R) + "Z";
      var g = add(gLeaf, "g", { transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") rotate(" + rot + ")" });
      add(g, "path", { d: d, fill: c.color, stroke: "#16233A", "stroke-width": isNew ? 2.6 : 1.2, class: "leaf" + (isNew ? " leaf-new" : "") });
      add(g, "path", { d: "M0," + (-R * 0.7) + " L0," + (R * 0.7), stroke: "#16233A", "stroke-width": 0.9, fill: "none" });
      fit(x, y, r + 4);
    }
    var A = 80, slots = ORDER.length;
    var trunkH = T.n ? 64 + Math.min(90, T.n * 4) : 22;
    var BLUE = "#003DA5";
    if (!T.n) {
      // たね：小さな芽だけ
      limb(0, 0, 0, -trunkH, 5, BLUE);
      add(gLeaf, "ellipse", { cx: -9, cy: -trunkH - 2, rx: 9, ry: 5, fill: "#FFFFFF", stroke: "#16233A", "stroke-width": 1.2, transform: "rotate(-25 -9 " + (-trunkH - 2) + ")" });
      add(gLeaf, "ellipse", { cx: 9, cy: -trunkH - 4, rx: 9, ry: 5, fill: "#FFFFFF", stroke: "#16233A", "stroke-width": 1.2, transform: "rotate(25 9 " + (-trunkH - 4) + ")" });
      fit(0, -trunkH - 10, 12);
    } else {
      limb(0, 0, 0, -trunkH, 9 + Math.min(9, Math.floor(T.n / 3)), BLUE); // 葉がふえるほど幹が太る
    }
    // 枝の向き：分類ごとに決まった向き（左＝人とのつながり … 右＝挑戦・活躍）。伸びた枝どうしが重ならないよう、順番は保ったまま間をあける
    var act = [];
    ORDER.forEach(function (tag, si) { if (T.roots[tag]) act.push({ tag: tag, a: -A + si * (2 * A / (slots - 1)) }); });
    var GAP = Math.min(30, 2 * A / Math.max(1, act.length - 1));
    for (var it = 0; it < 40; it++) {
      for (var i = 1; i < act.length; i++) {
        var diff = act[i].a - act[i - 1].a;
        if (diff < GAP) { var d = (GAP - diff) / 2; act[i - 1].a -= d; act[i].a += d; }
      }
      act.forEach(function (x) { x.a = Math.max(-A, Math.min(A, x.a)); });
    }
    function size(lf) { return lf.kids.reduce(function (n, k) { return n + size(k); }, 1); }
    act.forEach(function (x) {
      var roots = T.roots[x.tag];
      var a = x.a * Math.PI / 180;
      var dx = Math.sin(a), dy = -Math.cos(a);
      var oy = -trunkH + Math.abs(x.a) / 90 * trunkH * 0.6;
      // 葉の数（小枝の先も数える）で間をとる
      var units = roots.map(function (lf) { return 1 + (size(lf) - 1) * 0.5; });
      var total = units.reduce(function (p, q) { return p + q; }, 0);
      var sp = Math.max(12, Math.min(22, 190 / total));
      var len = 34 + sp * (total - units[units.length - 1]) + 16;
      var isNewBranch = opts.grow && roots.length === 1 && roots[0].id === opts.grow;
      limb(0, oy, dx * len, oy + dy * len, 4 + Math.min(6, Math.round(total)), BLUE, isNewBranch); // 葉が集まるほど枝が太る
      fit(dx * len, oy + dy * len, 8);
      var t = 34;
      roots.forEach(function (lf, j) {
        var bx = dx * t, by = oy + dy * t;
        var side = j % 2 ? 1 : -1;
        var lx = bx + (-dy) * 13 * side, ly = by + dx * 13 * side;
        limb(bx, by, lx, ly, 1.5, "#16233A", opts.grow === lf.id);
        leaf(lx, ly, 12, lf);
        twigs(lf, lx, ly, a + side * 0.5, 1);
        t += sp * units[j];
      });
    });
    // 掘り下げ・近い組み合わせ：もとの葉から小枝が出る
    // 葉から1本の小枝をのばし、その上に左右交互に並べる（多くても重ならない）
    function twigs(lf, x, y, a, depth) {
      var n = lf.kids.length;
      if (!n) return;
      var step = Math.max(10, 15 - depth * 2), dxs = Math.sin(a), dys = -Math.cos(a);
      var L = 12 + step * (n - 1) + 4;
      limb(x, y, x + dxs * L, y + dys * L, 1.5, "#16233A", n === 1 && opts.grow === lf.kids[0].id);
      lf.kids.forEach(function (kid, i) {
        var d = 12 + step * i, side = i % 2 ? 1 : -1;
        var bx = x + dxs * d, by = y + dys * d;
        var x2 = bx + (-dys) * 7 * side, y2 = by + dxs * 7 * side;
        limb(bx, by, x2, y2, 1.2, "#16233A", opts.grow === kid.id);
        leaf(x2, y2, Math.max(7, 9.5 - depth), kid);
        twigs(kid, x2, y2, a + side * 0.6, depth + 1);
      });
    }
    // 実：ロードマップの4つのまとまりに言葉が入るたびに1つ。歩んだ一歩は根もとの足あと
    if (opts.fruits) {
      var spots = [[-30, -7], [-46, -7], [-62, -7], [-78, -7]];
      opts.fruits.parts.forEach(function (p, i) {
        if (i >= spots.length || p.ratio <= 0) return;
        var r = p.ratio >= 1 ? 7 : 4.5;
        add(gLeaf, "rect", { x: spots[i][0] - r, y: spots[i][1] - r, width: r * 2, height: r * 2, rx: 3, fill: "#003DA5", stroke: "#16233A", "stroke-width": 1.2, transform: "rotate(12 " + spots[i][0] + " " + spots[i][1] + ")" });
        fit(spots[i][0], spots[i][1], r + 4);
      });
      var steps = Math.min(8, state.walked.length);
      for (var s = 0; s < steps; s++) {
        add(gLeaf, "ellipse", { cx: 18 + s * 9, cy: s % 2 ? 4 : 1, rx: 3, ry: 1.8, fill: "#16233A" });
        fit(18 + s * 9, 2, 4);
      }
    }
    // 根っこ：なんで？のツリー（整理の画面と同じデータ）。理由が根になり、「さらになんで？」で根が深くなる。
    // 経験は根の先の白い四角、次の一歩は黒い丸。木の画面（opts.big）とロードマップの木にだけ描く
    var yb = 14, gRoot = document.createElementNS(SVGNS, "g");
    function rootLimb(n, x, y, a, len, depth) {
      var x2 = x + Math.sin(a) * len, y2 = y + Math.cos(a) * len * 0.75;
      var d = "M" + x.toFixed(1) + " " + y.toFixed(1) + " L" + x2.toFixed(1) + " " + y2.toFixed(1);
      add(gRoot, "path", { d: d, stroke: "#16233A", "stroke-width": Math.max(1.6, 5 - depth * 1.2) + 2, "stroke-linecap": "round", fill: "none" });
      add(gRoot, "path", { d: d, stroke: BLUE, "stroke-width": Math.max(1.2, 5 - depth * 1.2), "stroke-linecap": "round", fill: "none" });
      if (n.kind === "exp") add(gRoot, "rect", { x: (x2 - 4.5).toFixed(1), y: (y2 - 4.5).toFixed(1), width: 9, height: 9, rx: 2, fill: "#FFFFFF", stroke: "#16233A", "stroke-width": 1.2 });
      else if (n.kind === "step") add(gRoot, "circle", { cx: x2.toFixed(1), cy: y2.toFixed(1), r: 4.5, fill: "#16233A" });
      else add(gRoot, "circle", { cx: x2.toFixed(1), cy: y2.toFixed(1), r: 5, fill: colorOf(n.tag).color, stroke: "#16233A", "stroke-width": 1.2 });
      box.x0 = Math.min(box.x0, x2 - 8); box.x1 = Math.max(box.x1, x2 + 8); yb = Math.max(yb, y2 + 8);
      if (false) {
        var t = n.text.length > 8 ? n.text.slice(0, 7) + "…" : n.text;
        var tx = add(gRoot, "text", { x: x2.toFixed(1), y: (y2 + 16).toFixed(1), "text-anchor": "middle", "font-size": 9, "font-weight": 700, fill: "#16233A", class: "root-label" });
        tx.textContent = t; yb = Math.max(yb, y2 + 22);
        box.x0 = Math.min(box.x0, x2 - t.length * 5); box.x1 = Math.max(box.x1, x2 + t.length * 5);
      }
      var ks = lkids(n.id);
      ks.forEach(function (k, i) { rootLimb(k, x2, y2, a + (ks.length === 1 ? 0.15 : -0.45 + i * (0.9 / (ks.length - 1))), Math.max(12, len * 0.72), depth + 1); });
    }
    if (opts.big || opts.fruits) {
      var rk = [];
      lroots().forEach(function (r) { rk = rk.concat(lkids(r.id)); });
      rk.forEach(function (n, i) {
        var deg = rk.length === 1 ? 0 : -60 + i * (120 / (rk.length - 1));
        rootLimb(n, deg / 6, 8, deg * Math.PI / 180, 40, 1);
      });
    }
    // 地面
    var minW = opts.big ? 260 : 170, minH = opts.big ? 190 : 100;
    var w = Math.max(minW, box.x1 - box.x0 + 24), cx = (box.x0 + box.x1) / 2;
    var x0 = cx - w / 2, h = Math.max(minH, 14 - box.y0 + 12);
    add(svg, "rect", { x: (x0 + 10).toFixed(1), y: 0, width: (w - 20).toFixed(1), height: 8, rx: 4, fill: "#D3E1F5", stroke: "#16233A", "stroke-width": 1 });
    svg.appendChild(gRoot); svg.appendChild(gBranch); svg.appendChild(gLeaf);
    var y0v = 14 - h;
    svg.setAttribute("viewBox", x0.toFixed(1) + " " + y0v.toFixed(1) + " " + w.toFixed(1) + " " + (yb - y0v).toFixed(1));
    return svg;
  }
  // カードの画面の上の小さな木（押すと木の画面へ）
  function treeMini(grow) {
    var U = C.cardsUI, n = (state.answers.ideal_cards || []).length;
    var a = { class: "tree-mini" };
    if (n) { a.role = "button"; a.tabindex = "0"; a["aria-label"] = U.toTree; a.onclick = function () { go("tree"); };
      a.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go("tree"); } }; }
    return el("div", a, [
      valuesTree({ grow: grow }),
      el("span", { class: "tree-mini-label" }, [
        el("b", { text: U.treeMini }),
        el("span", { text: n ? U.treeLeaves.replace("{n}", n) : U.treeEmpty }),
      ]),
    ]);
  }
  // 木の画面：全体＋伸びた枝の一覧
  function renderTree() {
    var T = C.tree, U = C.cardsUI;
    var near = state.answers.ideal_cards || [];
    $stage.textContent = "";
    $screen.appendChild(hassy(T.pose, near.length ? T.line : T.lineEmpty));
    $screen.appendChild(el("h1", { class: "display", text: T.title }));
    var whyNodes = [];
    lroots().forEach(function (r) { whyNodes = whyNodes.concat(lkids(r.id)); });
    if (whyNodes.length) $screen.appendChild(el("button", { class: "roots", type: "button", onclick: function () { go("logic"); } }, [
      el("span", { class: "roots-head" }, [el("b", { text: C.logic.rootsTitle }), el("span", { class: "roots-go", text: C.logic.treeLink })]),
      el("span", { class: "near-chips" }, whyNodes.slice(0, 3).map(function (n) { return el("span", { class: "chip", text: n.text + (lkids(n.id).length ? "（+" + (lsub(n.id).length - 1) + "）" : "") }); }).concat(whyNodes.length > 3 ? [el("span", { class: "chip", text: "ほか" + (whyNodes.length - 3) })] : [])),
    ]));
    $screen.appendChild(growthCard(true));
    var data = treeData();
    var rows = ORDER.filter(function (t) { return data.roots[t]; }).map(function (t) {
      var list = [];
      (function walk(ls) { ls.forEach(function (lf) { list.push(lf.id); walk(lf.kids); }); })(data.roots[t]);
      var c = colorOf(t);
      return el("div", { class: "branch-row" }, [
        el("div", { class: "branch-head" }, [
          el("span", { class: "dot", style: "background:" + c.color }),
          el("b", { text: TAGLABEL[t] }),
          el("span", { class: "branch-n", text: list.length + "枚" }),
        ]),
        el("div", { class: "near-chips" }, list.slice(-6).map(function (id) { return el("span", { class: "chip", text: cardTextOf(state, id) }); })),
      ]);
    });
    if (rows.length) $screen.appendChild(el("section", { class: "branches" }, [el("h2", { text: T.branches })].concat(rows)));
    $actions.appendChild(btn(T.more, "btn-primary", function () { go("cards"); }));
    var sub = el("div", { class: "row row-mini" });
    if (near.length) sub.appendChild(btn(T.toPick, "btn-ghost btn-mini", function () { go("pick"); }));
    sub.appendChild(btn(U.stop, "btn-ghost btn-mini", function () { go("rest", { noHistory: true }); }));
    $actions.appendChild(sub);
  }

  // ---------- 近いカードから1枚選ぶ（既定値：最後に「近い」にした1枚） ----------
  function renderPick(step) {
    if (!origin || origin.pos !== state.pos) origin = { pos: state.pos, key: step.key, val: ans(step.key) };
    var sec = C.sections[step.section];
    var daily = dailyNow();
    var near = (state.answers.ideal_cards || []).slice().reverse().slice(0, 30);
    $stage.textContent = sec.label;
    if (daily) $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy(step.pose, step.line));
    $screen.appendChild(el("h1", { class: "question", text: step.q }));
    if (!near.length) {
      $screen.appendChild(el("p", { class: "sub", text: "まだ「近い」にしたカードがありません。" }));
      $actions.appendChild(btn(C.tree.more, "btn-primary", function () { go("cards"); }));
      return;
    }
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));
    var sel = near.indexOf(state.answers.ideal_best) >= 0 ? state.answers.ideal_best : near[0];
    var list = el("div", { class: "pick-list" }, near.map(function (id) {
      var c = colorOf(leafTag(id));
      var b = el("button", { class: "pick" + (sel === id ? " on" : ""), type: "button", "aria-pressed": sel === id ? "true" : "false", onclick: function () {
        sel = id;
        Array.prototype.forEach.call(list.children, function (x) { x.classList.remove("on"); x.setAttribute("aria-pressed", "false"); });
        b.classList.add("on"); b.setAttribute("aria-pressed", "true");
      } }, [el("span", { class: "dot", style: "background:" + c.color }), el("span", { text: cardTextOf(state, id) })]);
      return b;
    }));
    $screen.appendChild(list);
    $actions.appendChild(btn(step.confirm, "btn-primary", function () {
      state.answers.ideal_best = sel;
      answered(step.key);
      if (daily) completeDaily(state.finished ? null : step.next);
      else if (state.edit) finishEdit(step);
      else go(step.next);
    }));
    if (state.history.length && !state.edit && !daily) $actions.appendChild(btn(C.buttons.back, "btn-ghost btn-mini", back));
  }
  function markSafetySeen() { if (!state.seenSafety) { state.seenSafety = true; save(); } }

  function startEdit(stepId, queue) {
    state.history.push({ pos: state.pos, edit: state.edit });
    state.edit = queue ? { queue: queue } : { returnTo: state.pos };
    state.pos = stepId;
    if (STEPS[stepId].type === "cards") state.cardRun = continueRun(state.cardRun);
    save(); render(); window.scrollTo(0, 0);
  }
  function finishEdit(step, skipped) {
    var isCardStep = !!step.type; // カード・1枚選びは answered 済み
    if (!skipped && !isCardStep && ans(step.key)) answered(step.key);
    if (state.edit && state.edit.queue) {
      if (!skipped) {
        var head = STEPS[state.edit.queue[0]];
        [step.key, head && head.key].forEach(function (k) {
          if (k && state.marks[k]) { delete state.marks[k]; state.milestone = "rewrite"; }
        });
        state.rewritten = true;
      }
      var rest = state.edit.queue.slice(1);
      if (rest.length) { state.edit = { queue: rest }; state.pos = rest[0]; save(); render(); window.scrollTo(0, 0); return; }
      state.edit = null;
      go("roadmap", { noHistory: true });
      return;
    }
    var to = (state.edit && state.edit.returnTo) || "roadmap";
    state.edit = null;
    go(to, { noHistory: true });
  }

  // ---------- 育ち具合・連続日数 ----------
  function growth() {
    var parts = C.roadmap.blocks.map(function (b) {
      var n = b.items.filter(function (it) { return ans(it.key); }).length;
      return { title: b.title, ratio: n / b.items.length };
    });
    // 歩んだ一歩も育ち具合に入れる
    parts.push({ title: H.walk.growthLabel, ratio: Math.min(1, state.walked.length / H.walk.growthGoal) });
    var total = parts.reduce(function (a, p) { return a + p.ratio; }, 0) / parts.length;
    var stage = H.stages[0];
    H.stages.forEach(function (s) { if (total >= s.min) stage = s; });
    return { parts: parts, total: total, stage: stage };
  }
  // 育ち：木（「近い」の葉）＋ロードマップの実＋歩んだ一歩。百分率は出さない
  function growthCard(big) {
    var g = growth();
    return el("div", { class: "growth" + (big ? " big" : "") }, [
      valuesTree({ big: big, fruits: g }),
      el("div", { class: "growth-body" }, [
        el("div", { class: "growth-head" }, [el("span", { text: H.growthTitle }), el("b", { class: "stage-chip", text: g.stage.name })]),
        // ロードマップのまとまりごとに「言葉が入った／まだ」だけを見せる（百分率やメーターは出さない）
        el("div", { class: "growth-parts" }, g.parts.map(function (p) {
          return el("span", { class: "gpart" + (p.ratio > 0 ? " on" : "") }, [p.title, el("small", { text: p.ratio >= 1 ? " そろった" : p.ratio > 0 ? " 入った" : " まだ" })]);
        })),
      ]),
    ]);
  }
  function streakCard(withMessage) {
    var d = state.days;
    var msg = d.total <= 1 ? H.streakFirst : d.streak === 1 ? H.streakRestart.replace("{total}", d.total - 1) : H.streakKeep;
    return el("div", { class: "streak" }, [
      el("div", { class: "streak-num" }, [el("b", { text: String(d.streak) }), el("span", { text: H.streakUnit })]),
      d.total !== d.streak ? el("div", { class: "streak-total", text: H.totalLabel.replace("{total}", d.total) }) : null,
      withMessage ? el("p", { class: "streak-msg", text: msg }) : null,
    ]);
  }

  // ---------- 今日の1歩：できた ----------
  function renderDone() {
    $stage.textContent = H.todayLabel;
    var r = state.reward;
    $screen.appendChild(hassy(r ? r.pose : "guts", null));
    $screen.appendChild(el("h1", { class: "display", text: H.doneTitle }));
    $screen.appendChild(streakCard(true));
    $screen.appendChild(growthCard());
    // 次にやることは1つだけ ＋「今日はここまで」
    var after = state.daily && state.daily.after;
    if (state.daily && state.daily.walked) {
      $screen.appendChild(trailCard());
      $actions.appendChild(btn(H.walk.nextButton, "btn-primary", function () { state.daily.walked = false; state.pos = "roadmap"; startEdit("next3"); }));
    } else if (after && STEPS[after]) $actions.appendChild(btn(H.continueFlow, "btn-primary", function () { go(after, { noHistory: true }); }));
    else $actions.appendChild(btn(H.toRoadmap, "btn-primary", function () { go("roadmap", { noHistory: true }); }));
    $actions.appendChild(btn(H.stop, "btn-ghost", function () { go("rest", { noHistory: true }); }));
  }
  function renderRest() {
    $stage.textContent = "";
    $screen.appendChild(hassy(H.restPose, H.restLine));
    $screen.appendChild(el("h1", { class: "display", text: H.restTitle }));
    if (state.days.total) $screen.appendChild(streakCard(false));
    $screen.appendChild(growthCard(true));
    // 行き止まりにしない：めくる続きを1つだけ置く
    $actions.appendChild(btn(C.tree.more, "btn-primary", function () { go("cards"); }));
    if (state.ms.first || state.finished) $actions.appendChild(btn(H.toRoadmap, "btn-ghost btn-mini", function () { go("roadmap"); }));
    $screen.appendChild(resetLink());
  }

  // ---------- 最初の画面：名前を入れて、はじめる ----------
  function renderWelcome() {
    $stage.textContent = "";
    $screen.classList.add("is-welcome");
    var colors = [TG.family, TG.freedom, TG.challenge];
    $screen.appendChild(el("section", { class: "hero" }, [
      el("h1", { class: "hero-title" }, W0.title.split("/").map(function (t, i) { return el("span", { class: i ? "big b" + i : "lead", text: t }); })),
      el("div", { class: "hero-stickers", "aria-hidden": "true" }, W0.stickers.map(function (t, i) {
        var sp = el("span", { class: "sticker s" + i, text: t });
        sp.style.background = colors[i % colors.length].color; sp.style.color = colors[i % colors.length].ink;
        return sp;
      })),
      el("div", { class: "hero-hassy" }, [img(W0.pose)]),
    ]));
    if (W0.line) $screen.appendChild(el("p", { class: "hero-line", text: W0.line }));
    var inp = el("input", { class: "name-input", type: "text", id: "nameInput", "aria-label": W0.q,
      placeholder: W0.placeholder, maxlength: String(W0.maxLength), autocomplete: "off", enterkeyhint: "go" });
    inp.value = state.name || "";
    var form = el("form", { class: "welcome-form", onsubmit: function (e) { e.preventDefault(); start(); } }, [
      el("label", { class: "field-label", for: "nameInput", text: W0.q }), inp,
    ]);
    $screen.appendChild(form);
    $screen.appendChild(el("p", { class: "privacy", text: W0.privacy }));
    function start() {
      state.name = inp.value.trim().slice(0, W0.maxLength);
      state.started = true;
      if (!STEPS[state.pos] && !hasProgress(state)) state.pos = C.config.firstStep;
      state.history = [];
      save(); inp.blur(); render(); window.scrollTo(0, 0);
    }
    $actions.appendChild(btn(W0.start, "btn-primary", start));
  }

  // ---------- はじめからやり直す（同じ端末で次の人が使うとき）。目立たない所に置き、2回押すと消える ----------
  function resetAll() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
    origin = null;
    state = blank(); save(); $sheet.hidden = true; render(); window.scrollTo(0, 0);
  }
  function resetLink() {
    var b = el("button", { class: "reset-link", type: "button", text: R.link });
    b.addEventListener("click", function () {
      if (!b.classList.contains("armed")) { b.classList.add("armed"); b.textContent = R.confirm; return; }
      resetAll();
    });
    return el("div", { class: "reset-wrap" }, [b]);
  }

  // ---------- ロードマップ ----------
  function item(it, opts) {
    var v = ans(it.key);
    var marked = !!state.marks[it.key];
    var lbl = el("span", { class: "lbl" }, [
      el("span", null, [it.label, marked ? el("span", { class: "badge", text: "印" }) : null]),
      opts.editable ? el("span", { class: "edit", text: v ? "書き直す" : "書く" }) : null,
    ]);
    // 選んだカードは多くなるので、新しい6枚だけ見せる
    if (it.key === "ideal_cards" && Array.isArray(state.answers.ideal_cards) && state.answers.ideal_cards.length > 6) {
      var ids = state.answers.ideal_cards;
      v = ids.slice(-6).map(function (id) { return cardTextOf(state, id); }).join("／") + "／ほか" + (ids.length - 6) + "枚（木で全部見られる）";
    }
    var body = el("span", { class: "val" + (v ? "" : " empty"), text: v || (opts.next ? (state.quickOpen ? C.roadmap.nextTextQuick : C.roadmap.nextText) : C.roadmap.emptyText) });
    var tag = opts.editable ? "button" : "div";
    var a = { class: "item" + (marked ? " marked" : "") + (opts.next ? " is-next" : "") };
    if (opts.editable) { a.type = "button"; a.onclick = function () { startEdit(it.step); }; }
    return el(tag, a, [lbl, body]);
  }
  // ロードマップで次に入る1つ：問いの順で、まだ空のもの
  function nextEmptyKey() {
    var keys = {};
    C.roadmap.blocks.forEach(function (b) { b.items.forEach(function (it) { keys[it.key] = 1; }); });
    var st = C.steps.filter(function (x) { return keys[x.key] && !ans(x.key); })[0];
    return st ? st.key : null;
  }
  function markQueue() {
    var q = [];
    shareBlocks().forEach(function (b) { b.items.forEach(function (it) { if (state.marks[it.key]) q.push(it.step); }); });
    return q;
  }

  function renderRoadmap() {
    $stage.textContent = "ロードマップ";
    var line = state.rewritten ? C.roadmap.lineAfterRewrite : C.roadmap.line;
    if (state.quickOpen) line = Q.roadmapLine;
    $screen.appendChild(hassy(C.roadmap.pose, line));
    $screen.appendChild(el("h1", { class: "display", text: C.roadmap.title }));
    var row = el("div", { class: "rm-meta" }, [state.days.streak ? el("span", { class: "streak-chip", text: "連続 " + state.days.streak + "日" }) : null]);
    $screen.appendChild(row);
    $screen.appendChild(growthCard());
    $screen.appendChild(el("p", { class: "sub", text: "タップすると、その問いに戻って書き直せます。" }));
    // 空の箱は並べない：入ったものと「次に入る1つ」だけ（印のついたものは空でも出す）
    var nextKey = nextEmptyKey();
    C.roadmap.blocks.forEach(function (b, bi) {
      var shown = b.items.filter(function (it) { return ans(it.key) || state.marks[it.key] || it.key === nextKey; });
      if (!shown.length) return;
      $screen.appendChild(el("section", { class: "block" }, [el("h2", { text: b.title })].concat(
        shown.map(function (it) { return item(it, { editable: true, next: it.key === nextKey && !ans(it.key) }); })).concat([bi === 0 ? historyCard() : null])));
    });
    var restN = 0;
    C.roadmap.blocks.forEach(function (b) { b.items.forEach(function (it) { if (!ans(it.key) && !state.marks[it.key] && it.key !== nextKey) restN++; }); });
    if (restN) $screen.appendChild(el("p", { class: "sub rm-rest", text: C.roadmap.restText.replace("{n}", restN) }));
    var trail = trailCard(); if (trail) $screen.appendChild(trail);
    $screen.appendChild(findsCard(DS.title));
    var exps = C.roadmap.experiences.filter(function (it) { return ans(it.key) || state.marks[it.key]; });
    if (exps.length) {
      $screen.appendChild(el("details", { class: "exps" }, [el("summary", { text: "たまった経験（" + exps.length + "）" })].concat(
        exps.map(function (it) { return item(it, { editable: true }); }))));
    }
    $screen.appendChild(el("p", { class: "foot-credit", text: C.credit }));
    $screen.appendChild(resetLink());

    // 次にやることは1つだけ：はじめての流れなら続き、印があれば書き直し、なければ人に見せる。＋「今日はここまで」
    var q = markQueue();
    if (state.quickOpen) $actions.appendChild(btn(Q.continueButton, "btn-primary", function () { go(Q.resumeAt); }));
    else if (q.length) $actions.appendChild(btn(C.buttons.rewriteMarked + "（" + q.length + "）", "btn-primary", function () { state.rewritten = false; startEdit(q[0], q); }));
    else $actions.appendChild(btn(C.buttons.share, "btn-primary", function () { state.rewritten = false; go("share"); }));
    $actions.appendChild(btn(H.stop, "btn-ghost", function () { state.rewritten = false; go("rest"); }));
  }

  // ---------- 人に見せる ----------
  function renderShare() {
    var S = C.share;
    $stage.textContent = S.title + "｜" + S.value;
    $screen.appendChild(hassy(S.pose, S.line));
    $screen.appendChild(el("div", { class: "section-tag" }, [S.title, el("span", { class: "value", text: S.value })]));
    $screen.appendChild(el("p", { class: "sub", text: S.lead }));
    $screen.appendChild(el("div", { class: "share-qs" }, [
      el("div", { class: "refs-title", text: "聞き手に聞いてもらうこと" }),
      el("ol", null, S.questions.map(function (q) { return el("li", { text: q }); })),
    ]));
    $screen.appendChild(el("div", { class: "section-tag" }, ["印をつける", el("span", { class: "value", text: S.markValue })]));
    $screen.appendChild(el("p", { class: "sub", text: S.markLead }));

    // 空の項目は並べず、最後に「まだ空いている所」として1つにたたむ（開けば印はつけられる）
    var emptyRows = [];
    var markRow = function (it) {
        var on = !!state.marks[it.key];
        var t = el("button", { class: "mark-toggle", type: "button", "aria-pressed": on ? "true" : "false",
          onclick: function () { if (state.marks[it.key]) delete state.marks[it.key]; else state.marks[it.key] = true; save(); render(); } },
          [on ? S.markOn : S.markOff]);
        return el("div", { class: "mark-row" }, [item(it, { editable: false }), t]);
    };
    shareBlocks().forEach(function (b) {
      var shown = b.items.filter(function (it) { return ans(it.key) || state.marks[it.key]; });
      b.items.forEach(function (it) { if (shown.indexOf(it) < 0) emptyRows.push(it); });
      if (shown.length) $screen.appendChild(el("section", { class: "block" }, [el("h2", { text: b.title })].concat(shown.map(markRow))));
    });
    if (emptyRows.length) $screen.appendChild(el("details", { class: "exps" }, [el("summary", { text: S.emptySummary.replace("{n}", emptyRows.length) })].concat(emptyRows.map(markRow))));

    var queue = markQueue();
    var b1 = btn(C.buttons.rewriteMarked + "（" + queue.length + "）", "btn-primary", function () { if (queue.length) startEdit(queue[0], queue); });
    if (!queue.length) { b1.disabled = true; b1.style.opacity = ".45"; }
    $actions.appendChild(b1);
    $actions.appendChild(btn(C.buttons.backToRoadmap, "btn-ghost", function () { go("roadmap"); }));
  }

  // 人に見せる画面で並べるもの：ロードマップ＋（書いたか印のある）経験
  function shareBlocks() {
    var exps = C.roadmap.experiences.filter(function (it) { return ans(it.key) || state.marks[it.key]; });
    return exps.length ? C.roadmap.blocks.concat([{ title: "経験", items: exps }]) : C.roadmap.blocks;
  }

  // ---------- メニュー（安心のきまり・消す・クレジット） ----------
  function openSheet() {
    $sheetBody.innerHTML = "";
    $sheetBody.appendChild(el("p", { text: C.normal }));
    $sheetBody.appendChild(el("ul", null, C.safety.map(function (s) { return el("li", { text: s }); })));
    $sheetBody.appendChild(el("p", { class: "sub", text: C.storageNote }));

    $sheetBody.appendChild(el("h2", { text: "メニュー" }));
    // カードの画面のときだけ：1枚もどる・木を見る
    var cur = state.started && STEPS[state.pos] && STEPS[state.pos].type === "cards" ? state.cardRun : null;
    if (cur && cur.snaps && cur.snaps.length) $sheetBody.appendChild(btn(C.cardsUI.undoMenu, "btn-secondary btn-small", function () { undoCard(); save(); closeSheet(); }));
    if (cur && !state.edit) $sheetBody.appendChild(btn(state.oneByOne ? C.flow.toFlow : C.flow.toOne, "btn-secondary btn-small", function () { state.oneByOne = !state.oneByOne; save(); closeSheet(); }));
    if (cur && cur.near && cur.near.length) $sheetBody.appendChild(btn(C.cardsUI.toTree, "btn-secondary btn-small", function () { $sheet.hidden = true; markSafetySeen(); go("tree"); }));
    if (state.logic && Object.keys(state.logic.nodes).length) $sheetBody.appendChild(btn(C.logic.treeLink, "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go("logic"); }));
    $sheetBody.appendChild(btn(C.buttons.toRoadmap, "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go("roadmap"); }));
    $sheetBody.appendChild(btn(C.buttons.share, "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go("share"); }));
    $sheetBody.appendChild(btn("最初の問いへ", "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go(C.config.firstStep); }));
    var del = btn(R.link, "btn-danger btn-small", function () {
      if (!del.classList.contains("armed")) { del.classList.add("armed"); del.textContent = R.confirm; return; }
      resetAll();
    });
    $sheetBody.appendChild(del);
    $sheetBody.appendChild(el("p", { class: "sub", text: R.note }));
    $sheetBody.appendChild(el("p", { class: "credit", text: C.credit }));
    $sheet.hidden = false;
  }
  function closeSheet() { $sheet.hidden = true; markSafetySeen(); render(); }
  document.getElementById("menuBtn").addEventListener("click", openSheet);
  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  $sheet.addEventListener("click", function (e) { if (e.target === $sheet) closeSheet(); });

  // 見出しの先頭のかぎかっこ（「『（など）は字の右半分にあるので、半字ぶん左へ出して文字の頭をそろえる
  var OPENERS = "「『（【〈《〔［｛“‘";
  function hangOpeners(root) {
    root.querySelectorAll(".display, .question, .idea-text, .ms-title, .hero-title, .card-q, .dig-from, .bubble").forEach(function (h) {
      if (h.querySelector(".hang")) return;
      var w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), t;
      // 空白だけの所と、吹き出しの「ハッシー」の名札はとばす
      while ((t = w.nextNode()) && (!t.nodeValue.trim() || (t.parentNode.closest && t.parentNode.closest(".buddy-name")))) { }
      if (!t) return;
      var v = t.nodeValue, i = v.search(/\S/);
      if (i < 0 || OPENERS.indexOf(v.charAt(i)) < 0) return;
      var sp = document.createElement("span");
      sp.className = "hang"; sp.textContent = v.charAt(i);
      var rest = document.createTextNode(v.slice(i + 1));
      t.parentNode.insertBefore(sp, t); t.parentNode.insertBefore(rest, t); t.parentNode.removeChild(t);
      fitHang(sp);
    });
  }
  // 書体によって、かっこの字の左の空きがちがうので、実際の字の形を測って、その分だけ左へ出す（測れなければ半字）
  var hangCache = {}, hangCanvas = null;
  function fitHang(sp) {
    var cs = getComputedStyle(sp), font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily, key = font + "|" + sp.textContent;
    if (!(key in hangCache)) {
      try {
        hangCanvas = hangCanvas || document.createElement("canvas");
        var px = parseFloat(cs.fontSize) || 16, W = Math.ceil(px * 3), Hh = Math.ceil(px * 2);
        hangCanvas.width = W; hangCanvas.height = Hh;
        var x = hangCanvas.getContext("2d");
        x.font = font; x.textBaseline = "middle";
        var inkLeft = function (ch) {
          x.clearRect(0, 0, W, Hh); x.fillText(ch, px, Hh / 2);
          var d = x.getImageData(0, 0, W, Hh).data, m = Infinity;
          for (var y = 0; y < Hh; y++) for (var i = 0; i < W; i++) if (d[(y * W + i) * 4 + 3] > 60 && i < m) { m = i; break; }
          return m - px;
        };
        var off = inkLeft(sp.textContent) - Math.max(0, inkLeft("永"));
        hangCache[key] = isFinite(off) && off > 0 && off < px ? -off : null;
      } catch (e) { hangCache[key] = null; }
    }
    sp.style.marginLeft = hangCache[key] == null ? "" : hangCache[key].toFixed(1) + "px";
  }
  // 書体の読み込みが終わったら、測り直す
  function refitHang() { hangCache = {}; document.querySelectorAll(".hang").forEach(fitHang); }
  if (document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(refitHang);
    if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", refitHang);
  }

  // ---------- なんで？のツリー（ロジックツリー）：本人の端末にたまる ----------
  // state.logic.nodes：{ id, kind: ideal|why|exp|step, parent, text, tag, tags, memo, order, src, date }
  // 理想（ideal）がいちばん左。右へ なんで？ → さらになんで？ → 経験 → 次の一歩。木の絵の「根っこ」も同じデータから描く
  var LG = C.logic, WHY = DECK.why;
  H.milestones.whyFirst = LG.first;
  function parseWhy(list, pre) {
    return list.map(function (s, i) {
      var p = s.split("|"), tags = (p[1] || "").split(",").filter(Boolean);
      return { id: pre + i, text: p[0], tags: tags, tag: tags[0] || "own" };
    });
  }
  var WP = { why: parseWhy(WHY.reasons, "wr"), deeper: parseWhy(WHY.deeper, "wd"), exp: parseWhy(WHY.exps, "we"),
    step: WHY.steps.map(function (t, i) { var tg = ORDER.filter(function (x) { return x !== "own"; }); return { id: "ws" + i, text: t, tags: [], tag: tg[(i * 5) % tg.length] }; }) };
  var KIND_OF_MODE = { why: "why", wider: "why", deeper: "why", exp: "exp", step: "step" };
  function LS() { if (!state.logic || !state.logic.nodes) state.logic = { nodes: {}, seq: 0 }; return state.logic; }
  function lnode(id) { return id ? LS().nodes[id] : null; }
  function lall() { var N = LS().nodes; return Object.keys(N).map(function (k) { return N[k]; }); }
  function lkids(id) { return lall().filter(function (n) { return n.parent === id; }).sort(function (a, b) { return a.order - b.order; }); }
  function ldepth(id) { var d = 0, n = lnode(id); while (n && n.parent && d < 12) { d++; n = lnode(n.parent); } return d; }
  function lchain(id) { var out = [], n = lnode(id); while (n && out.length < 12) { out.unshift(n); n = lnode(n.parent); } return out; }
  function lsub(id) { var out = [id]; lkids(id).forEach(function (k) { out = out.concat(lsub(k.id)); }); return out; }
  function lroots() {
    var best = state.answers.ideal_best;
    return lall().filter(function (n) { return !n.parent; }).sort(function (a, b) { return (b.src === best) - (a.src === best) || a.order - b.order; });
  }
  // 今の理想（いちばん近い1枚）の根。なければ作る。前に「なんで？」を文で書いていたら、それも1枚にして入れる
  function ensureRoot() {
    var near = state.answers.ideal_cards || [];
    var src = state.answers.ideal_best || near[near.length - 1] || "none";
    var r = lall().filter(function (n) { return !n.parent && n.src === src; })[0];
    if (r) return r.id;
    var S = LS(), id = "n" + (++S.seq);
    var text = src !== "none" ? cardTextOf(state, src) : LG.noIdeal;
    S.nodes[id] = { id: id, kind: "ideal", parent: null, text: text || LG.noIdeal, tag: src !== "none" ? leafTag(src) : "own", tags: [], memo: "", order: lroots().length, src: src, date: TODAY };
    var old = String(state.answers.ideal_why || "").trim();
    if (old && !lall().some(function (n) { return n.kind === "why"; })) addNode("why", id, { text: old, tag: "own", tags: [] });
    return id;
  }
  function addNode(kind, parent, card) {
    var S = LS(), id = "n" + (++S.seq), sib = lkids(parent);
    S.nodes[id] = { id: id, kind: kind, parent: parent, text: card.text, tag: card.tag || "own", tags: card.tags || [], memo: card.memo || "", order: sib.length ? sib[sib.length - 1].order + 1 : 0, src: card.id || null, date: TODAY };
    syncLogic();
    return id;
  }
  function lremove(id) { lsub(id).forEach(function (k) { delete LS().nodes[k]; }); if (state.logicSel && !lnode(state.logicSel)) state.logicSel = null; syncLogic(); }
  // ロードマップとそろえる：「なんで？」＝今の理想の理由（大事な順）、「明日できる一歩」＝ツリーの一番右の葉（まだ書いていなければ）
  function syncLogic() {
    var r = lroots()[0];
    if (!r) return;
    var w = lkids(r.id).filter(function (n) { return n.kind === "why"; });
    state.answers.ideal_why = w.map(function (n) { return n.text + (n.memo ? "（" + n.memo + "）" : ""); }).join("／");
    var steps = lall().filter(function (n) { return n.kind === "step"; });
    var now = String(state.answers.next_step || "").trim();
    if (steps.length && (!now || now === state.logicStepText)) { state.answers.next_step = steps[0].text; state.logicStepText = steps[0].text; }
    else if (!steps.length && now && now === state.logicStepText) { state.answers.next_step = ""; state.logicStepText = null; }
  }
  // 次に流す「なんで？」カード：親の分類に近いものほど出やすい。同じ親にすでにあるものは出さない
  function whyRun(mode, parent) {
    var key = mode + ":" + parent;
    if (!state.wrun || state.wrun.key !== key) state.wrun = { key: key, seen: [] };
    return state.wrun;
  }
  function whyNext(run, mode, parent) {
    var pn = lnode(parent), want = {};
    lchain(parent).forEach(function (n) { want[n.tag] = 1; (n.tags || []).forEach(function (t) { want[t] = 1; }); });
    var used = {}; lkids(parent).forEach(function (n) { used[n.text] = 1; });
    var pool = mode === "exp" ? WP.exp : mode === "step" ? WP.step : mode === "deeper" ? WP.deeper.concat(WP.why) : WP.why.concat(WP.deeper);
    var main = mode === "deeper" ? WP.deeper : mode === "why" || mode === "wider" ? WP.why : pool;
    var ok = function (c) { return run.seen.indexOf(c.id) < 0 && !used[c.text] && c.text !== (pn && pn.text); };
    var cand = pool.filter(ok);
    if (!cand.length) { run.seen = []; cand = pool.filter(ok); }
    if (!cand.length) return null;
    var c = pickWeighted(cand, function (x) { return (x.tags.some(function (t) { return want[t]; }) ? 5 : 1) * (main.indexOf(x) >= 0 ? 1 : 0.4); });
    return { id: c.id, text: c.text, tag: c.tag, tags: c.tags, kind: "why" };
  }

  // ---------- メモ（書かなくても進める） ----------
  var curEng = null;
  function openMemo(o) {
    // o: { id }＝その葉のメモ / { own: true, mode, parent }＝自分の言葉で1枚つくる。o.done＝閉じたあと
    var M = LG.memo, n = lnode(o.id), kind = o.own ? KIND_OF_MODE[o.mode] : n.kind;
    if (curEng) curEng.hold(true);
    var ta = el("textarea", { class: "answer memo-input", rows: "2", maxlength: "80", "aria-label": o.own ? M.ownTitle : M.title, placeholder: o.own ? M.placeholder.own : (M.placeholder[kind] || M.placeholder.why) });
    ta.value = o.own ? "" : (n.memo || "");
    var chips = o.own ? [] : (WHY.memoChips[kind] || WHY.memoChips.why);
    var $save = btn(o.own ? M.saveOwn : M.save, "btn-primary", function () {
      var v = ta.value.trim().replace(/[、,\s]+$/, "");
      if (o.own) { if (!v) { ta.focus(); return; } var id = addNode(kind, o.parent, { text: v, tag: "own", tags: [] }); state.logicSel = id; recordDay(); }
      else { n.memo = v; syncLogic(); }
      save(); close(true);
    });
    var $sheetM = el("div", { class: "sheet memo-sheet", role: "presentation" }, [
      el("div", { class: "sheet-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "memoTitle" }, [
        el("h2", { id: "memoTitle", class: "memo-title" }, n ? [el("span", { class: "dot", style: "background:" + colorOf(n.tag).color }), n.text] : [M.ownTitle]),
        el("p", { class: "sub", text: o.own ? M.ownLead : M.lead }),
        chips.length ? el("div", { class: "memo-chips" }, chips.map(function (t) {
          return el("button", { class: "chip chip-btn", type: "button", text: t, onclick: function () { ta.value = ta.value.trim() ? t + "、" + ta.value.trim() : t + "、"; ta.focus(); } });
        })) : null,
        ta,
        el("div", { class: "memo-actions" }, [$save, btn(M.cancel, "btn-ghost btn-link", function () { close(false); })]),
      ]),
    ]);
    function close(changed) {
      $sheetM.remove();
      if (curEng) curEng.hold(false);
      if (o.done) o.done(changed); else if (changed) render();
    }
    $sheetM.addEventListener("click", function (e) { if (e.target === $sheetM) close(false); });
    document.body.appendChild($sheetM);
    setTimeout(function () { ta.focus(); }, 30);
  }

  // ---------- ロジックツリーの絵（箱と線） ----------
  // opts.only＝見せる id の表（なければ全部）/ opts.sel＝えらんでいる id / opts.move＝移している id / opts.onTap(id) / opts.mini
  function kindName(n) {
    if (n.kind === "ideal") return LG.cols[0];
    if (n.kind === "exp") return LG.cols[4];
    if (n.kind === "step") return LG.cols[5];
    var d = 0, p = lnode(n.parent); while (p && p.kind === "why" && d < 5) { d++; p = lnode(p.parent); }
    return LG.cols[Math.min(3, d + 1)];
  }
  function logicTree(rootIds, opts) {
    opts = opts || {};
    var BW = opts.mini ? 146 : 150, GX = opts.mini ? 22 : 30, GY = opts.mini ? 6 : 10, HEAD = opts.mini ? 0 : 30;
    var $c = el("div", { class: "lt-canvas" });
    var $svg = document.createElementNS(SVGNS, "svg");
    $svg.setAttribute("class", "lt-lines"); $svg.setAttribute("aria-hidden", "true");
    $c.appendChild($svg);
    var show = function (n) { return !opts.only || opts.only[n.id]; };
    var list = [], boxes = {}, maxCol = 0, hasStep = false;
    (function walk(ids) {
      ids.forEach(function (n) { if (!show(n)) return; list.push(n); if (n.kind === "step") hasStep = true; else maxCol = Math.max(maxCol, ldepth(n.id)); walk(lkids(n.id)); });
    })(rootIds.map(lnode).filter(Boolean));
    var stepCol = maxCol + 1;
    function colOf(n) { return n.kind === "step" ? stepCol : ldepth(n.id); }
    var inSub = opts.move ? lsub(opts.move) : [];
    list.forEach(function (n) {
      var col = colorOf(n.tag);
      var cls = "lt-node k-" + n.kind + (opts.sel === n.id ? " is-sel" : "") + (opts.move === n.id ? " is-moving" : "");
      var target = opts.move && n.kind !== "step" && inSub.indexOf(n.id) < 0 && lnode(opts.move).parent !== n.id;
      if (target) cls += " is-target";
      var kids = [];
      if (opts.outline) kids.push(el("span", { class: "lt-kind", text: kindName(n) }));
      kids.push(phrased(el("span", { class: "lt-text" }), n.text));
      if (n.memo && !opts.mini) kids.push(el("span", { class: "lt-memo", text: n.memo }));
      var a = { class: cls, style: opts.outline ? "" : "width:" + BW + "px" };
      // 理想の箱（ブランドの青）とまぎれないよう、青の理由は水色にする
      if (n.kind === "why") { if (col.color === "#003DA5") col = { color: "#7EC8DE", ink: "#16233A" }; a.style += ";background:" + col.color + ";color:" + col.ink; }
      var $b;
      if (opts.onTap) { a.type = "button"; a["aria-pressed"] = opts.sel === n.id ? "true" : "false"; a.onclick = function () { opts.onTap(n.id, target); }; $b = el("button", a, kids); }
      else $b = el("div", a, kids);
      boxes[n.id] = $b; $c.appendChild($b);
    });
    // 見出し（列の名前）
    var heads = [];
    function layOutline() {
      // 上から下へ枝分かれするツリー：いちばん上に理想を1つ、そこから「なんで？」が横に並んで枝分かれし、
      // それぞれの下に さらになんで？→経験→次の一歩 が続く（右へ少しずつ入る）。列が入りきらないときは横にスクロール
      var full = $c.parentNode ? $c.parentNode.clientWidth - 20 : 320, IND = 0, GAPX = 12, y = 0, paths = [], W = full;
      var hOf = function (n) { return boxes[n.id].offsetHeight; };
      rootIds.map(lnode).filter(function (r) { return r && boxes[r.id]; }).forEach(function (r, ri) {
        if (ri) y += 22;
        var ks = lkids(r.id).filter(function (k) { return boxes[k.id]; });
        var k = ks.length, colW = k ? Math.max(104, Math.floor((full - GAPX * (k - 1)) / k)) : full;
        var span = k ? k * colW + (k - 1) * GAPX : full;
        W = Math.max(W, span);
        boxes[r.id].style.width = Math.min(full, span) + "px"; r._x = Math.max(0, (Math.min(full, span) < span ? 0 : 0)); r._y = y;
        var rh = hOf(r); y += rh;
        if (!k) { y += GY; return; }
        var rcx = r._x + Math.min(full, span) / 2, bus = y + 12, top = y + 24, maxY = top;
        paths.push("M" + rcx + " " + (r._y + rh) + " V" + bus);
        ks.forEach(function (kn, i) {
          var x0 = i * (colW + GAPX), cy = top;
          (function walk(n, d) {
            var ind = Math.min(d, 3) * IND;
            n._x = x0 + ind; n._y = cy;
            boxes[n.id].style.width = (colW - ind) + "px";
            cy += hOf(n) + GY;
            lkids(n.id).filter(function (c) { return boxes[c.id]; }).forEach(function (c) { walk(c, d + 1); });
          })(kn, 0);
          paths.push("M" + (x0 + colW / 2) + " " + bus + " V" + top);
          maxY = Math.max(maxY, cy);
        });
        paths.push("M" + Math.min(colW / 2, rcx) + " " + bus + " H" + Math.max((k - 1) * (colW + GAPX) + colW / 2, rcx));
        y = maxY;
      });
      list.forEach(function (n) {
        boxes[n.id].style.transform = "translate(" + n._x + "px," + n._y + "px)";
        var p = lnode(n.parent);
        if (!p || !p.parent || !boxes[p.id]) return;
        // 同じ列の中：箱の左の外に線を出して、親から子へかぎ形でつなぐ
        var rail = n._x - 6, py = p._y + Math.min(20, hOf(p) / 2), cy = n._y + Math.min(20, hOf(n) / 2);
        paths.push("M" + p._x + " " + py.toFixed(1) + " H" + rail + " V" + cy.toFixed(1) + " H" + n._x);
      });
      $svg.innerHTML = "";
      paths.forEach(function (d) { var pth = document.createElementNS(SVGNS, "path"); pth.setAttribute("d", d); $svg.appendChild(pth); });
      $svg.setAttribute("width", W); $svg.setAttribute("height", y);
      $c.style.width = W + "px"; $c.style.height = y + "px";
    }
    function lay() {
      if (opts.outline) return layOutline();
      var hOf = function (n) { return boxes[n.id].offsetHeight; };
      var y = HEAD;
      function place(n) {
        var ks = lkids(n.id).filter(function (k) { return boxes[k.id]; });
        var top = y;
        if (!ks.length) { n._y = y; y += hOf(n) + GY; return; }
        ks.forEach(place);
        var a = ks[0]._y, b = ks[ks.length - 1]._y + hOf(ks[ks.length - 1]);
        n._y = Math.max(top, (a + b) / 2 - hOf(n) / 2);
        y = Math.max(y, n._y + hOf(n) + GY);
      }
      rootIds.forEach(function (id) { var r = lnode(id); if (r && boxes[id]) { place(r); y += GY * 2; } });
      var W = 0, Hh = 0, paths = [];
      list.forEach(function (n) {
        var x = colOf(n) * (BW + GX);
        n._x = x;
        boxes[n.id].style.transform = "translate(" + x + "px," + n._y.toFixed(1) + "px)";
        W = Math.max(W, x + BW); Hh = Math.max(Hh, n._y + hOf(n));
      });
      list.forEach(function (n) {
        var p = lnode(n.parent);
        if (!p || !boxes[p.id]) return;
        var x1 = p._x + BW, y1 = p._y + hOf(p) / 2, x2 = n._x, y2 = n._y + hOf(n) / 2, mx = x1 + GX / 2;
        paths.push("M" + x1 + " " + y1.toFixed(1) + " H" + mx + " V" + y2.toFixed(1) + " H" + x2);
      });
      $svg.innerHTML = "";
      paths.forEach(function (d) { var pth = document.createElementNS(SVGNS, "path"); pth.setAttribute("d", d); $svg.appendChild(pth); });
      $svg.setAttribute("width", W); $svg.setAttribute("height", Hh);
      $c.style.width = W + "px"; $c.style.height = (Hh + 4) + "px";
      // 列の見出し：その列にある種類の名前
      heads.forEach(function (h) { h.remove(); }); heads = [];
      if (!opts.mini) {
        var colKinds = {};
        list.forEach(function (n) { var c = colOf(n); var k = n.kind === "why" ? (ldepth(n.id) === 1 ? 1 : ldepth(n.id) === 2 ? 2 : 3) : n.kind === "ideal" ? 0 : n.kind === "exp" ? 4 : 5; (colKinds[c] = colKinds[c] || {})[k] = 1; });
        Object.keys(colKinds).forEach(function (c) {
          var names = Object.keys(colKinds[c]).map(function (k) { return LG.cols[k]; });
          var h = el("div", { class: "lt-head", style: "width:" + BW + "px;transform:translateX(" + (c * (BW + GX)) + "px)", text: names.join("・") });
          $c.appendChild(h); heads.push(h);
        });
      }
    }
    $c._lay = lay;
    $c._box = function (id) { return boxes[id]; };
    void hasStep;
    return $c;
  }

  // ---------- 「なんで？」を流れるカードで選ぶ ----------
  function renderWhyStep(step) {
    var root = ensureRoot();
    save();
    renderWhyFlow("why", root, step);
  }
  function renderWhyFlow(mode, parent, step) {
    var M = LG.modes[mode], pn = lnode(parent), F = C.flow;
    if (!pn) { go("logic", { noHistory: true }); return; }
    var daily = dailyNow();
    var run = whyRun(mode, parent);
    var added = [];
    $stage.textContent = step ? C.sections.ideal.label : M.lens;
    $screen.classList.add("is-flow", "is-why");
    if (daily) $screen.appendChild(dailyBanner());
    var $top = el("div", { class: "flow-top why-top" });
    var $scroll = el("div", { class: "lt-scroll" });
    var $mini = null;
    function only() {
      var o = {}; lchain(parent).forEach(function (n) { o[n.id] = 1; });
      // 上の小さなツリーは、新しい3つまで（読める大きさで入りきるように）
      lkids(parent).slice(-3).forEach(function (n) { o[n.id] = 1; });
      return o;
    }
    function drawMini(newId) {
      var $n = logicTree([lchain(parent)[0].id], { mini: true, only: only(), sel: newId });
      if ($mini) $mini.replaceWith($n); else $scroll.appendChild($n);
      $mini = $n; $n._lay();
      var b = newId && $n._box(newId);
      var pb = $n._box(parent);
      if (pb) $scroll.scrollLeft = Math.max(0, parseFloat(pb.style.transform.slice(10)) - 24);
      if (b) { $scroll.scrollTop = Math.max(0, parseFloat(b.style.transform.split(",")[1]) - 40); if (!reducedMotion()) b.animate([{ transform: b.style.transform + " scale(.6)", opacity: 0 }, { transform: b.style.transform + " scale(1)", opacity: 1 }], { duration: 260, easing: "ease-out" }); }
    }
    $top.appendChild($scroll);
    $screen.appendChild($top);
    drawMini(null);
    $screen.appendChild(el("h1", { class: "question why-q", text: M.q.replace("{t}", pn.text) }));
    var $say = phrased(el("p", { class: "flow-say", "aria-live": "polite" }), nm(M.say));
    $screen.appendChild(el("div", { class: "flow-voice" }, [el("span", { class: "flow-face" }, [img(mode === "step" ? "point" : "think")]), $say]));
    var $flow = el("div", { class: "flow", role: "list", "aria-label": M.q.replace("{t}", pn.text) });
    $screen.appendChild(el("div", { class: "flow-window" }, [$flow]));
    function finish() {
      stopFlow();
      markSafetySeen();
      if (!step) { state.logicSel = added.length ? added[added.length - 1] : state.logicSel; go("logic", { noHistory: true }); return; }
      if (!ans(step.key)) syncLogic();
      if (daily) { answered(step.key); completeDaily(null); return; }
      if (state.edit) { finishEdit(step); return; }
      answered(step.key);
      if (!state.ms.first) { state.ms.first = true; state.quickOpen = true; state.milestone = "whyFirst"; }
      state.logicSel = added.length ? added[added.length - 1] : null;
      go("logic");
    }
    function bottom() {
      $actions.innerHTML = "";
      var n = lkids(parent).length;
      if (added.length) $actions.appendChild(btn(LG.toOrganizeN + "（" + added.length + "）", "btn-primary", finish));
      else if (!step) $actions.appendChild(btn(LG.done, "btn-secondary", function () { stopFlow(); go("logic", { noHistory: true }); }));
      else $actions.appendChild(el("p", { class: "flow-hint", text: LG.hintEmpty }));
      void n;
      var sub = el("div", { class: "row row-mini row-tools" });
      var lastId = added[added.length - 1];
      if (lastId) sub.appendChild(btn(LG.memoFor, "btn-ghost btn-mini", function () { openMemo({ id: lastId, done: function () { drawMini(lastId); } }); }));
      sub.appendChild(btn(LG.own, "btn-ghost btn-mini", function () {
        openMemo({ own: true, mode: mode, parent: parent, done: function (ch) { if (ch) { added.push(state.logicSel); drawMini(state.logicSel); phrased($say, LG.react.replace("{t}", lnode(state.logicSel).text)); bottom(); } } });
      }));
      if (step && !added.length) sub.appendChild(btn(LG.unsaid, "btn-ghost btn-mini", function () {
        stopFlow(); markSafetySeen();
        state.marks[step.key] = true;
        answered(step.key, "unsaid");
        if (daily) completeDaily(null); else go(quickTo(step, step.skipNext));
      }));
      if (!eng.still) sub.appendChild(pauseButton(eng));
      $actions.appendChild(sub);
    }
    var eng = flowEngine($flow, {
      next: function () { return whyNext(run, mode, parent); },
      onSpawn: function (c) { run.seen.push(c.id); },
      onHold: function (c) { run.seen.push(c.id); },
      tagLabel: function () { return mode === "step" ? "次の一歩" : mode === "exp" ? "経験" : ""; },
      target: function () { return $top; },
      pick: function (c) {
        var id = addNode(KIND_OF_MODE[mode], parent, c);
        added.push(id); state.logicSel = id;
        recordDay();
        if (daily) state.daily.done = true;
        save();
      },
      after: function (c) {
        drawMini(added[added.length - 1]);
        phrased($say, LG.react.replace("{t}", c.text));
        bottom();
      },
    });
    curEng = eng;
    stopFlow = eng.stop;
    bottom();
  }

  // ---------- 整理の画面（ロジックツリー） ----------
  var removeArmed = null, logicKeep = null, lastPos = null;
  function renderLogic() {
    var keep = logicKeep; logicKeep = null;
    $stage.textContent = LG.title;
    $screen.classList.add("is-logic");
    var roots = lroots();
    if (!roots.length) { ensureRoot(); save(); roots = lroots(); }
    var sel = lnode(state.logicSel) ? state.logicSel : null;
    if (!sel) { var all = lall().filter(function (n) { return n.kind !== "ideal"; }); sel = all.length ? all[all.length - 1].id : roots[0].id; state.logicSel = sel; }
    var moving = state.logicMove && lnode(state.logicMove) ? state.logicMove : null;
    // ハッシーは、節目のときと、枝を移すときだけ（図を広く見せる）
    if (state.milestone || moving) $screen.appendChild(hassy(LG.pose, moving ? LG.lineMove : LG.line, true));
    $screen.appendChild(el("div", { class: "logic-head" }, [
      el("h1", { class: "display logic-title", text: LG.title }),
      el("p", { class: "sub logic-sub", text: nm(LG.sub) }),
    ]));
    var $scroll = el("div", { class: "lt-scroll full", tabindex: "0", "aria-label": LG.title });
    var tree = logicTree(roots.map(function (r) { return r.id; }), {
      sel: sel, move: moving, outline: true,
      onTap: function (id, isTarget) {
        if (moving) {
          if (id === moving) { state.logicMove = null; save(); render(); return; }
          if (!isTarget) return;
          var n = lnode(moving), sib = lkids(id);
          n.parent = id; n.order = sib.length ? sib[sib.length - 1].order + 1 : 0;
          state.logicMove = null; state.logicSel = moving; syncLogic(); save(); render(); return;
        }
        if (state.logicSel !== id) state.logicStruct = false;
        state.logicSel = id; removeArmed = null; save(); render();
      },
    });
    $scroll.appendChild(tree);
    $screen.appendChild(el("div", { class: "lt-box" }, [$scroll]));
    tree._lay();
    function scrollIt() {
      if (keep) { $scroll.scrollLeft = keep.x; $scroll.scrollTop = keep.y; return; }
      var b = tree._box(sel);
      if (b) { var yy = parseFloat(b.style.transform.split(",")[1]); $scroll.scrollTop = Math.max(0, yy - $scroll.clientHeight + b.offsetHeight + 40); }
    }
    scrollIt(); requestAnimationFrame(scrollIt);
    if (!lall().some(function (n) { return n.kind !== "ideal"; })) $screen.appendChild(el("p", { class: "sub", text: LG.empty }));
    logicActions(sel, moving);
  }
  function startGrow(mode, parent) {
    state.wf = { mode: mode, parent: parent };
    go("grow", { noHistory: true });
  }
  function logicActions(sel, moving) {
    var n = lnode(sel), L = LG.lens;
    if (moving) {
      $actions.appendChild(el("p", { class: "flow-hint", text: LG.lineMove }));
      $actions.appendChild(btn(LG.moveCancel, "btn-secondary btn-small", function () { state.logicMove = null; save(); render(); }));
      return;
    }
    var isIdeal = n.kind === "ideal";
    $actions.appendChild(el("div", { class: "logic-sel" }, [
      el("p", null, [el("span", { text: LG.picked }), el("b", { text: "「" + n.text + "」" })]),
      btn(n.memo ? LG.memoEdit : LG.memoBtn, "btn-ghost btn-mini btn-text", function () { openMemo({ id: sel }); }),
    ]));
    var sib = isIdeal ? [] : lkids(n.parent), i = sib.indexOf(sib.filter(function (x) { return x.id === sel; })[0]);
    function swap(j) { var a = sib[i], b = sib[j], t = a.order; a.order = b.order; b.order = t; if (a.order === b.order) a.order += j < i ? -1 : 1; syncLogic(); save(); render(); }
    // 並べかえる：上へ・下へ・枝を移す・外す（4つの問いの1つ。押すと、この4つに入れかわる）
    if (state.logicStruct && !isIdeal) {
      var grid = el("div", { class: "lens-grid" });
      var upB = btn("↑ " + LG.up, "btn-secondary btn-small", function () { if (i > 0) swap(i - 1); }); upB.disabled = i <= 0;
      var dnB = btn("↓ " + LG.down, "btn-secondary btn-small", function () { if (i < sib.length - 1) swap(i + 1); }); dnB.disabled = i >= sib.length - 1;
      grid.appendChild(upB); grid.appendChild(dnB);
      grid.appendChild(btn(LG.move, "btn-secondary btn-small", function () { state.logicMove = sel; state.logicStruct = false; save(); render(); }));
      var rm = btn(removeArmed === sel ? LG.removeArmed : LG.remove, "btn-secondary btn-small btn-rm" + (removeArmed === sel ? " armed" : ""), function () {
        if (removeArmed !== sel) { removeArmed = sel; rm.textContent = LG.removeArmed; rm.classList.add("armed"); return; }
        removeArmed = null; var p = n.parent; lremove(sel); state.logicSel = p; save(); render();
      });
      grid.appendChild(rm);
      $actions.appendChild(grid);
      $actions.appendChild(btn(LG.structDone, "btn-ghost btn-link", function () { state.logicStruct = false; removeArmed = null; save(); render(); }));
      return;
    }
    function lensBtn(lens, label, fn) {
      return el("button", { class: "lens", type: "button", "data-lens": lens, onclick: fn }, [el("b", { text: label })]);
    }
    function grow(mode, parent) { return function () { startGrow(mode, parent); }; }
    var struct = function () { state.logicStruct = true; save(); render(); };
    // 4つの問い：今えらんでいる箱でできるものだけ（押せないボタンは出さない）
    var acts = [];
    if (isIdeal) acts.push(lensBtn("deeper", "なんで？", grow("why", sel)));
    if (n.kind === "why") acts.push(lensBtn("deeper", L.deeper.act, grow("deeper", sel)), lensBtn("wider", L.wider.act, grow("wider", n.parent)), lensBtn("struct", LG.structAct, struct), lensBtn("exp", L.exp.act, grow("exp", sel)));
    if (n.kind === "exp") acts.push(lensBtn("step", L.step.act, grow("step", sel)), lensBtn("wider", "ほかの経験", grow("exp", n.parent)), lensBtn("struct", LG.structAct, struct));
    if (n.kind === "step") acts.push(lensBtn("wider", "ほかの一歩", grow("step", n.parent)), lensBtn("struct", LG.structAct, struct));
    $actions.appendChild(el("div", { class: "lens-grid" }, acts));
    logicNav();
  }
  function logicNav() {
    $actions.appendChild(el("div", { class: "row row-mini row-tools logic-nav" }, [
      btn(LG.toTree, "btn-ghost btn-mini btn-text", function () { go("tree"); }),
      btn(state.quickOpen ? C.quick.continueButton : LG.toRoadmap, "btn-ghost btn-mini btn-text", function () { state.quickOpen ? go(C.quick.resumeAt) : go("roadmap"); }),
    ]));
  }

  // ---------- 描画 ----------
  function render() {
    stopFlow(); curEng = null;
    var ps = document.querySelector(".lt-scroll.full");
    logicKeep = ps && lastPos === "logic" && state.pos === "logic" ? { x: ps.scrollLeft, y: ps.scrollTop } : null;
    lastPos = state.pos;
    $screen.innerHTML = ""; $actions.innerHTML = ""; $screen.className = "screen";
    document.getElementById("brand").textContent = C.appName;
    document.getElementById("menuBtn").hidden = !state.started;
    if (!state.started) renderWelcome();
    else if (state.pos === "roadmap") renderRoadmap();
    else if (state.pos === "tree") renderTree();
    else if (state.pos === "share") renderShare();
    else if (state.pos === "done") renderDone();
    else if (state.pos === "rest") renderRest();
    else if (state.pos === "walk") renderWalk();
    else if (state.pos === "logic") renderLogic();
    else if (state.pos === "grow") { if (state.wf && lnode(state.wf.parent)) renderWhyFlow(state.wf.mode, state.wf.parent, null); else { state.pos = "logic"; renderLogic(); } }
    else {
      var st = STEPS[state.pos] || STEPS[C.config.firstStep];
      if (st.type === "cards") renderCards(st);
      else if (st.type === "pick") renderPick(st);
      else if (st.id === "why") renderWhyStep(st);
      else renderStep(st);
    }
    hangOpeners($screen);
  }
  render();
})();
