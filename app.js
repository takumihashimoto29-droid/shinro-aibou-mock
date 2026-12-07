/* app.js — 画面のしくみ。問いの中身は content.js にある。 */
(function () {
  "use strict";
  var C = window.AIBOU_CONTENT;
  var STORE_KEY = "aibou.v1";
  var STEPS = {};
  C.steps.forEach(function (s) { STEPS[s.id] = s; });

  var $screen = document.getElementById("screen");
  var $actions = document.getElementById("actions");
  var $stage = document.getElementById("stage");
  var $sheet = document.getElementById("sheet");
  var $sheetBody = document.getElementById("sheetBody");

  // ---------- 保存 ----------
  function blank() {
    return { answers: {}, marks: {}, pos: C.config.firstStep, history: [], edit: null, seenSafety: false, finished: false, rewritten: false };
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = Object.assign(blank(), JSON.parse(raw));
        if (C.config.onReopen === "first") { s.pos = C.config.firstStep; s.history = []; s.edit = null; }
        if (s.pos !== "roadmap" && s.pos !== "share" && !STEPS[s.pos]) s.pos = C.config.firstStep;
        return s;
      }
    } catch (e) { /* 読めないときは新しく始める */ }
    return blank();
  }
  var state = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 保存できない環境でも動かす */ }
  }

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
  function ans(key) { return (state.answers[key] || "").trim(); }
  function labelOf(key) {
    var all = [];
    C.roadmap.blocks.forEach(function (b) { all = all.concat(b.items); });
    all = all.concat(C.roadmap.experiences);
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].label;
    return key;
  }
  function buddy(pose, line) {
    return el("div", { class: "buddy" }, [
      el("div", { class: "buddy-img" }, [el("img", { src: "assets/hassy/" + (C.poses[pose] || C.poses.think), alt: "ハッシー" })]),
      el("div", { class: "bubble" }, [el("span", { class: "buddy-name", text: "ハッシー" }), line]),
    ]);
  }
  function btn(text, cls, onclick, extra) {
    var a = { class: "btn " + cls, type: "button", onclick: onclick };
    if (extra) Object.keys(extra).forEach(function (k) { a[k] = extra[k]; });
    return el("button", a, [text]);
  }
  function go(pos, opts) {
    opts = opts || {};
    if (!opts.noHistory) state.history.push({ pos: state.pos, edit: state.edit });
    if (state.history.length > 60) state.history.shift();
    state.pos = pos;
    if (pos === "roadmap") state.finished = true;
    save(); render();
    window.scrollTo(0, 0);
  }
  function back() {
    var h = state.history.pop();
    if (!h) return;
    state.pos = h.pos; state.edit = h.edit;
    save(); render(); window.scrollTo(0, 0);
  }

  // ---------- 問いの画面 ----------
  function renderStep(step) {
    var sec = C.sections[step.section];
    var editing = !!state.edit;
    var rewritingMark = editing && state.edit.queue;
    $stage.textContent = sec.label + "｜" + sec.value;

    var line = step.line;
    if (step.lineIfSkipped && !ans(step.lineIfSkipped.from)) line = step.lineIfSkipped.text;
    if (rewritingMark) line = C.rewriteLine;
    $screen.appendChild(buddy(rewritingMark ? "idea" : step.pose, line));

    $screen.appendChild(el("div", { class: "section-tag" }, [sec.label, el("span", { class: "value", text: sec.value })]));
    var q = (step.qIfEmpty && !ans(step.key)) ? step.qIfEmpty : step.q;
    $screen.appendChild(el("h1", { class: "question", text: q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));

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
    ta.addEventListener("input", function () { state.answers[step.key] = ta.value; save(); });
    $screen.appendChild(ta);

    if (!state.seenSafety) {
      $screen.appendChild(el("p", { class: "note-safe" }, [
        C.safety[0] + " ",
        el("button", { class: "linkish", type: "button", onclick: openSheet, text: "安心のきまり" }),
      ]));
    }

    // 下のボタン
    if (editing) {
      $actions.appendChild(btn(C.buttons.save, "btn-primary", function () { finishEdit(step); }));
      $actions.appendChild(btn(rewritingMark ? "今回はとばす" : C.buttons.backToRoadmap, "btn-ghost", function () { finishEdit(step, true); }));
    } else {
      var row = el("div", { class: "row" });
      if (state.history.length) row.appendChild(btn(C.buttons.back, "btn-secondary btn-back btn-small", back));
      row.appendChild(btn(C.buttons.next, "btn-primary", function () {
        markSafetySeen();
        go(ans(step.key) ? step.next : step.skipNext);
      }));
      $actions.appendChild(row);
      $actions.appendChild(btn(C.buttons.skip, "btn-ghost", function () { markSafetySeen(); go(step.skipNext); }));
    }
  }
  function markSafetySeen() { if (!state.seenSafety) { state.seenSafety = true; save(); } }

  function startEdit(stepId, queue) {
    state.history.push({ pos: state.pos, edit: state.edit });
    state.edit = queue ? { queue: queue } : { returnTo: state.pos };
    state.pos = stepId;
    save(); render(); window.scrollTo(0, 0);
  }
  function finishEdit(step, skipped) {
    if (state.edit && state.edit.queue) {
      if (!skipped) { delete state.marks[step.key]; state.rewritten = true; }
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

  // ---------- ロードマップ ----------
  function item(it, opts) {
    var v = ans(it.key);
    var marked = !!state.marks[it.key];
    var lbl = el("span", { class: "lbl" }, [
      el("span", null, [it.label, marked ? el("span", { class: "badge", text: "印" }) : null]),
      opts.editable ? el("span", { class: "edit", text: v ? "書き直す" : "書く" }) : null,
    ]);
    var body = el("span", { class: "val" + (v ? "" : " empty"), text: v || C.roadmap.emptyText });
    var tag = opts.editable ? "button" : "div";
    var a = { class: "item" + (marked ? " marked" : "") };
    if (opts.editable) { a.type = "button"; a.onclick = function () { startEdit(it.step); }; }
    return el(tag, a, [lbl, body]);
  }

  function renderRoadmap() {
    $stage.textContent = "ロードマップ";
    var line = state.rewritten ? C.roadmap.lineAfterRewrite : C.roadmap.line;
    $screen.appendChild(buddy(C.roadmap.pose, line));
    $screen.appendChild(el("h1", { class: "rm-title", text: C.roadmap.title }));
    $screen.appendChild(el("p", { class: "sub", text: "タップすると、その問いに戻って書き直せます。" }));
    C.roadmap.blocks.forEach(function (b) {
      $screen.appendChild(el("section", { class: "block" }, [el("h3", { text: b.title })].concat(
        b.items.map(function (it) { return item(it, { editable: true }); }))));
    });
    var exps = C.roadmap.experiences.filter(function (it) { return ans(it.key); });
    if (exps.length) {
      $screen.appendChild(el("details", { class: "exps" }, [el("summary", { text: "たまった経験（" + exps.length + "）" })].concat(
        exps.map(function (it) { return item(it, { editable: true }); }))));
    }
    $screen.appendChild(el("p", { class: "foot-credit", text: C.credit }));

    $actions.appendChild(btn(C.buttons.share, "btn-primary", function () { state.rewritten = false; go("share"); }));
    $actions.appendChild(btn("最初の問いから、もう一度考える", "btn-ghost", function () { state.rewritten = false; go(C.config.firstStep); }));
  }

  // ---------- 人に見せる ----------
  function renderShare() {
    var S = C.share;
    $stage.textContent = S.title + "｜" + S.value;
    $screen.appendChild(buddy(S.pose, S.line));
    $screen.appendChild(el("div", { class: "section-tag" }, [S.title, el("span", { class: "value", text: S.value })]));
    $screen.appendChild(el("p", { class: "sub", text: S.lead }));
    $screen.appendChild(el("div", { class: "share-qs" }, [
      el("div", { class: "refs-title", text: "聞き手に聞いてもらうこと" }),
      el("ol", null, S.questions.map(function (q) { return el("li", { text: q }); })),
    ]));
    $screen.appendChild(el("div", { class: "section-tag" }, ["印をつける", el("span", { class: "value", text: S.markValue })]));
    $screen.appendChild(el("p", { class: "sub", text: S.markLead }));

    var count = 0;
    C.roadmap.blocks.forEach(function (b) {
      var rows = b.items.map(function (it) {
        var on = !!state.marks[it.key];
        if (on) count++;
        var t = el("button", { class: "mark-toggle", type: "button", "aria-pressed": on ? "true" : "false",
          onclick: function () { if (state.marks[it.key]) delete state.marks[it.key]; else state.marks[it.key] = true; save(); render(); } },
          [on ? S.markOn : S.markOff]);
        return el("div", { class: "mark-row" }, [item(it, { editable: false }), t]);
      });
      $screen.appendChild(el("section", { class: "block" }, [el("h3", { text: b.title })].concat(rows)));
    });

    var queue = [];
    C.roadmap.blocks.forEach(function (b) { b.items.forEach(function (it) { if (state.marks[it.key]) queue.push(it.step); }); });
    var b1 = btn(C.buttons.rewriteMarked + "（" + count + "）", "btn-primary", function () { if (queue.length) startEdit(queue[0], queue); });
    if (!count) b1.disabled = true, b1.style.opacity = ".45";
    $actions.appendChild(b1);
    $actions.appendChild(btn(C.buttons.backToRoadmap, "btn-ghost", function () { go("roadmap"); }));
  }

  // ---------- メニュー（安心のきまり・消す・クレジット） ----------
  function openSheet() {
    $sheetBody.innerHTML = "";
    $sheetBody.appendChild(el("p", { text: C.normal }));
    $sheetBody.appendChild(el("ul", null, C.safety.map(function (s) { return el("li", { text: s }); })));
    $sheetBody.appendChild(el("p", { class: "sub", text: C.storageNote }));

    $sheetBody.appendChild(el("h3", { text: "メニュー" }));
    $sheetBody.appendChild(btn(C.buttons.toRoadmap, "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go("roadmap"); }));
    $sheetBody.appendChild(btn("最初の問いへ", "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go(C.config.firstStep); }));
    var del = btn("書いたことを全部消す", "btn-danger btn-small", function () {
      if (!del.classList.contains("armed")) { del.classList.add("armed"); del.textContent = "本当に消す（もう一度押す）"; return; }
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      state = blank(); closeSheet(); render(); window.scrollTo(0, 0);
    });
    $sheetBody.appendChild(del);
    $sheetBody.appendChild(el("p", { class: "credit", text: C.credit }));
    $sheet.hidden = false;
  }
  function closeSheet() { $sheet.hidden = true; markSafetySeen(); render(); }
  document.getElementById("menuBtn").addEventListener("click", openSheet);
  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  $sheet.addEventListener("click", function (e) { if (e.target === $sheet) closeSheet(); });

  // ---------- 描画 ----------
  function render() {
    $screen.innerHTML = ""; $actions.innerHTML = "";
    document.getElementById("brand").textContent = C.appName;
    if (state.pos === "roadmap") renderRoadmap();
    else if (state.pos === "share") renderShare();
    else renderStep(STEPS[state.pos] || STEPS[C.config.firstStep]);
  }
  render();
})();
