/*
 * content.js — 問いの文言・順番・分岐・ハッシーのひとことを、すべてここにまとめる。
 * 画面のしくみ（app.js）は触らずに、このファイルだけ差し替えれば中身が変わる。
 *
 * 中核となるアクション（12/7 決定）：アバウトな理想のカードを、親指だけで「近い」ものを選んでいく。
 *   → 最初の問いは type: "cards"（カード選び）→ type: "pick"（一番近い1枚）→「なんで？」
 *   → カードの中身は cards.js にまとめてある
 *
 * まだ決まっていないこと（共通仕様 20261207 より）は「【仮】」と書いた所に仮置きしている。
 *   - 「誰かに話す」段階で聞き手に何を渡すか        → share
 *   - 一番の狙いにするギャップ                        → 今は特定のギャップに寄せていない
 *
 * step の項目
 *   type      : なし＝1行書く問い / "cards"＝カードを1枚ずつ「近い」「ちがう」で選ぶ / "pick"＝近いカードから1枚選ぶ
 *   id        : 問いの名前（next / skipNext / roadmap から指す）
 *   section   : 上に出す段階の名前（sections のキー）
 *   key       : 答えをためる場所。同じ key を持つ問いは同じ答えを書き直す
 *   q         : 問い（1画面に1つ）。qIfEmpty があると、key の答えが空のときはそちらを出す
 *   sub       : 問いの下に添える補足（なくてよい）
 *   refs      : 上に参考として見せる、これまでの答え（key の配列）
 *   pose/line : ハッシーの絵（poses の名前）とひとこと
 *   next      : 1行でも書いて「次へ」を押したときの行き先（"roadmap" でまとめ画面）
 *   skipNext  : 空欄のまま「とばして次へ」、または「うまく言えない」を押したときの行き先
 *               （行き止まりを作らない。選ばせずにそのまま進む）
 *               「うまく言えない」を押した問いには、自動で「言えなかった所」の印がつく
 */
window.AIBOU_CONTENT = {
  appName: "進路の相棒",

  config: {
    // 中核アクション：開いて最初に出すのは、理想カードを選ぶ画面
    firstStep: "cards",
    // 2回目以降に（別の日に）開いたとき：
    //   "daily"＝「今日の1問」を1つだけ出す（アプリが選ぶ）/ "resume"＝続きから / "first"＝いつも firstStep から
    onReopen: "daily",
  },

  // 最初の画面：名前（ニックネーム）を入れて、はじめる。名前はこの端末の中（localStorage）だけに残る
  // ハッシーのひとことの中の {name} が、入れた名前に変わる（名前がないときは「{name}、」ごと消える）
  welcome: {
    pose: "fullbody",
    title: "10年後の自分に、/近い？/ちがう？", // 「/」で改行。1つめは小さく、2つめからは大きく
    line: "",
    q: "ハッシーです。呼び名は？（なくてもOK）",
    placeholder: "例：あだ名でOK",
    maxLength: 12,
    start: "カードをめくる",
    privacy: "入力は、この端末の中だけに残ります",
    // 最初の画面に貼るステッカー（cards.js にある本物のカードの文言）
    stickers: ["人の役に立ちたい", "自由な時間がほしい", "世界で活躍したい"],
  },

  // はじめて使う人の短い流れ（発表の場で数分で終わるように）：
  //   理想カードを選ぶ（「近い」で木に枝が伸びる）→ 木の画面から1枚えらぶ → なんで？に一言 → ロードマップに1つ載る
  //   そのあとは「続きを書く」で、いつもの流れ（経験から）に戻れる
  quick: {
    atStep: "why",     // この問いに答えたら（「うまく言えない」でも）ロードマップへ
    resumeAt: "exp1",  // 続きはここから
    roadmapLine: "{name}、ロードマップに最初の1つが載ったよ。続きは、いつでも1問ずつ。",
    continueButton: "続きを書く（経験から）",
  },

  // 同じ端末で次の人が使うとき（目立たない所に置く。2回押すと消える）
  reset: {
    link: "はじめからやり直す",
    confirm: "本当に全部消す（もう一度押す）",
    note: "名前と書いたことを、この端末から全部消して最初の画面にもどります。",
  },

  // 段階の名前。label は短い呼び名、value は昇華した部分の呼び名（マジ価値指針の言葉）
  sections: {
    ideal: { label: "理想", value: "理想ドリブン" },
    exp: { label: "経験", value: "アウトプット→思考" },
    axis: { label: "自分の軸", value: "アウトプット→思考" },
    path: { label: "道すじ", value: "Hack Everything" },
    compare: { label: "比べる", value: "理想ドリブン" },
    next: { label: "次の一歩", value: "アウトプット→思考" },
  },

  // ハッシーの絵（pose の名前 → assets/hassy のファイル）。新しく生成せず、この中だけを使う
  poses: {
    think: "hassy_pose_think.jpg",
    idea: "hassy_pose_idea.jpg",
    point: "hassy_pose_point.jpg",
    surprise: "hassy_pose_surprise.jpg",
    guts: "hassy_pose_guts.jpg",
    phone: "hassy_pose_phone.jpg",
    torso: "hassy_torso.jpg",
    fullbody: "hassy_fullbody_crop.jpg",
  },

  // 理想カードの中身（分類・掘り下げ・組み合わせ・出し方）は cards.js にある。ここは画面の文言だけ
  cardsUI: {
    near: "近い",
    far: "ちがう",
    undo: "もどる",
    undoMenu: "1枚前のカードにもどる",
    stop: "今日はここまで",
    toTree: "木を見る",
    swipeHint: "右にスワイプで「近い」、左で「ちがう」",
    digLabel: "掘り下げ",
    digFrom: "「{parent}」が近いなら…",
    mixLabel: "組み合わせ",
    nearMixLabel: "近い組み合わせ",
    ownLabel: "自分の言葉で",
    ownText: "どのカードもしっくりこない？ 自分の言葉で書いてみよう",
    ownPlaceholder: "例：好きな人たちと、小さな島で暮らしたい",
    ownSave: "近いに入れる",
    ownSkip: "今はいい",
    // 木（「近い」にしたカードが葉になって枝が伸びる）
    treeMini: "あなたの木",
    treeLeaves: "葉 {n}枚",
    treeEmpty: "「近い」で、ここに枝が伸びるよ",
    dailyNearDone: "今日の1歩、できた。連続{n}日め。",
  },

  // 流れるカード（たくさんのカードが下から上へ流れる。近いものだけさわる）
  flow: {
    say: "{name}、近いと思ったカードだけ、さわってね。",
    hint: "さわると、木に入る。指でおさえると止まる",
    hintStill: "さわると、木に入る",
    toTree: "木を見る",
    toTreeEmpty: "カードを選ぶと、木が育つ",
    // カードを選んだときのひとこと（数ではなく、木の変化を言う）
    react: ["「{t}」が、葉になった。", "「{t}」の枝が伸びた。", "「{t}」、木に入れたよ。"],
    thick: "「{label}」の枝が、太くなってきた。",
    reactLong: "「{label}」に、葉が1枚ふえた。",
    aria: "流れてくる理想カード",
    toOne: "1枚ずつ「近い／ちがう」で見る",
    toFlow: "流れるカードにもどる",
    pause: "止める",
    play: "流す",
  },

  // 木の画面
  tree: {
    title: "あなたの木",
    pose: "point",
    line: "{name}、枝が多い向きが、今の{name}の大事にしているもの。めくるほど育つよ。",
    lineEmpty: "「近い」を選ぶと、ここに枝が伸びるよ。",
    branches: "伸びた枝",
    branchCount: "{label} {n}枚",
    more: "カードの続きをめくる",
    toPick: "いちばん近い1枚をえらぶ",
  },

  steps: [
    // ---- G 理想 ----
    {
      id: "cards", type: "cards", section: "ideal", key: "ideal_cards",
      q: "10年後のあなたに、近い？",
      pose: "think", line: "{name}、考えすぎなくていいよ。近い？ ちがう？",
      next: "pick", skipNext: "exp1",
    },
    {
      id: "pick", type: "pick", section: "ideal", key: "ideal_best",
      q: "「近い」にした中で、いちばん近いのは？",
      sub: "最後に選んだ1枚にしてあるよ。ちがえばタップで変えてね。",
      confirm: "この1枚にする",
      pose: "point", line: "いいね、{name}。その中から1枚だけ。",
      next: "why", skipNext: "why",
    },
    {
      id: "why", section: "ideal", key: "ideal_why",
      q: "なんで？",
      qWithBest: "「{best}」って、なんで？",
      sub: "一言でいいよ。言葉にならなければ「うまく言えない」でOK。",
      placeholder: "例：家族に楽をさせたいから",
      pose: "think", line: "{name}、ひとつだけ聞かせて。",
      next: "exp1", skipNext: "exp1",
    },

    // ---- R 経験 ----
    {
      id: "exp1", section: "exp", key: "exp_absorbed",
      q: "時間を忘れるくらい夢中になったことは？",
      sub: "小さなことでいいよ。授業・部活・趣味・家のこと、なんでも。",
      pose: "torso", line: "理想が出てこなくても大丈夫。経験から考えよう。",
      lineIfSkipped: { from: "ideal_why", text: "理想はあとで戻ってこよう。まずは経験から。" },
      next: "exp2", skipNext: "exp2",
    },
    {
      id: "exp2", section: "exp", key: "exp_praised",
      q: "人にほめられたこと・感謝されたことは？",
      pose: "point", line: "言われてうれしかった一言、ある？",
      next: "exp3", skipNext: "exp3",
    },
    {
      id: "exp3", section: "exp", key: "exp_learned",
      q: "そこから学んだことは？",
      refs: ["exp_absorbed", "exp_praised"],
      pose: "idea", line: "書いたものを読み返してみよう。",
      next: "exp4", skipNext: "exp4",
    },
    {
      id: "exp4", section: "exp", key: "exp_fail",
      q: "うまくいかなかった経験を思い出すと、そのとき何に気づいた？",
      sub: "思い出したくないことは書かなくてよいよ。",
      pose: "think", line: "思いつかなければ、そのまま次へ。",
      next: "exp5", skipNext: "exp4b",
    },
    {
      id: "exp5", section: "exp", key: "exp_change",
      q: "その後、どう変わった？",
      refs: ["exp_fail"],
      pose: "idea", line: "変わったこと、小さくてもいいよ。",
      next: "axis1", skipNext: "axis1",
    },
    {
      id: "exp4b", section: "exp", key: "exp_redo",
      q: "もう一度その場面に戻れるなら、どうする？",
      sub: "うまくいかなかった場面でなくても、心に残っている場面でOK。",
      pose: "think", line: "別の角度から聞いてみるね。",
      next: "axis1", skipNext: "axis1",
    },

    // ---- R 軸 ----
    {
      id: "axis1", section: "axis", key: "axis_words",
      q: "書いた経験に、何度も出てくる言葉や考え方は？",
      refs: ["exp_absorbed", "exp_praised", "exp_learned", "exp_fail", "exp_change", "exp_redo"],
      pose: "point", line: "ここまで書いたことを見返してみよう。",
      next: "axis2", skipNext: "axis2",
    },
    {
      id: "axis2", section: "axis", key: "axis",
      q: "「〜を大切にしている」「〜なときに力を発揮できる」の形で言うと？",
      refs: ["axis_words"],
      placeholder: "例：人の役に立てたと感じるときに、力を発揮できる",
      pose: "idea", line: "これが「自分の軸」。仮でいいよ。",
      next: "ideal3", skipNext: "ideal3",
    },

    // ---- 軸が見えたら理想に戻る ----
    {
      id: "ideal3", section: "ideal", key: "ideal",
      q: "あなたの軸を見て、理想に書き足したい・書き直したいところはある？",
      qIfEmpty: "軸が見えてきたね。選んだカードと軸を見て、何の制限もないとしたら、10年後、どこで、だれと、何をしていたい？",
      refs: ["ideal_best", "ideal_cards", "ideal_why", "axis"],
      prefill: true,
      pose: "point", line: "理想に戻ってきたよ。",
      next: "path1", skipNext: "path1",
    },

    // ---- O 道すじ ----
    {
      id: "path1", section: "path", key: "path_other",
      q: "理想に近づく道は、ほかにもある？",
      sub: "大学・専門学校・就職だけじゃなく、枠を超えて広げてみよう。",
      refs: ["ideal", "ideal_best"],
      pose: "surprise", line: "「ほかには？」を考えると、道が増えるよ。",
      next: "path2", skipNext: "path2",
    },
    {
      id: "path2", section: "path", key: "path_now",
      q: "今の部活やコースを、どう使える？",
      pose: "point", line: "今いる場所も、道すじの一部。",
      next: "compare", skipNext: "compare",
    },

    // ---- O 軸で比べる ----
    {
      id: "compare", section: "compare", key: "compare",
      q: "どの道があなたの軸にいちばん合う？ それはなぜ？",
      refs: ["axis", "path_other", "path_now"],
      pose: "think", line: "軸をものさしにして比べてみよう。",
      next: "next1", skipNext: "next1",
    },

    // ---- W 次の一歩 ----
    {
      id: "next1", section: "next", key: "next_gain",
      q: "次の進路で得たいことは？",
      pose: "idea", line: "もうすぐロードマップができるよ。",
      next: "next2", skipNext: "next2",
    },
    {
      id: "next2", section: "next", key: "next_years",
      q: "そのために、これから数年で何をする？",
      refs: ["next_gain"],
      pose: "point", line: "ざっくりで大丈夫。",
      next: "next3", skipNext: "next3",
    },
    {
      id: "next3", section: "next", key: "next_step",
      q: "明日できる一歩は？",
      placeholder: "例：気になる学校のサイトを1つ見る",
      pose: "point", line: "小さければ小さいほどいい。",
      next: "roadmap", skipNext: "roadmap",
    },
  ],

  // ロードマップ画面のまとめ方。step は「書き直す」で開く問い
  roadmap: {
    title: "あなたのロードマップ",
    pose: "guts",
    line: "{name}、できたね！ 1回で完成させなくていい。何度でも書き直そう。",
    lineAfterRewrite: "書き直せたね。また誰かに話してみよう。",
    blocks: [
      { title: "理想", items: [
        { key: "ideal_best", label: "いちばん近い理想", step: "pick" },
        { key: "ideal_why", label: "なんで？", step: "why" },
        { key: "ideal_cards", label: "近いと選んだカード", step: "cards" },
        { key: "ideal", label: "10年後の理想（ことばで）", step: "ideal3" },
      ]},
      { title: "自分の軸", items: [
        { key: "axis", label: "自分の軸", step: "axis2" },
        { key: "axis_words", label: "何度も出てくる言葉", step: "axis1" },
      ]},
      { title: "道すじ", items: [
        { key: "path_other", label: "ほかの道", step: "path1" },
        { key: "path_now", label: "今の部活・コースの使い方", step: "path2" },
        { key: "compare", label: "軸にいちばん合う道", step: "compare" },
      ]},
      { title: "次の一歩", items: [
        { key: "next_gain", label: "次の進路で得たいこと", step: "next1" },
        { key: "next_years", label: "これから数年でやること", step: "next2" },
        { key: "next_step", label: "明日できる一歩", step: "next3" },
      ]},
    ],
    // たまった経験（折りたたみで見せる）
    experiences: [
      { key: "exp_absorbed", label: "夢中になったこと", step: "exp1" },
      { key: "exp_praised", label: "ほめられた・感謝されたこと", step: "exp2" },
      { key: "exp_learned", label: "そこから学んだこと", step: "exp3" },
      { key: "exp_fail", label: "うまくいかなかったときの気づき", step: "exp4" },
      { key: "exp_change", label: "その後の変化", step: "exp5" },
      { key: "exp_redo", label: "もう一度戻れるなら", step: "exp4b" },
    ],
    emptyText: "まだ空白。ここから書けるよ",
    nextText: "次はここに入るよ。タップで書ける",
    nextTextQuick: "下の「続き」で経験を書いたら、次はここに入るよ",
    restText: "まだ空いている所が、あと{n}つ。1つ入るたびに、ここに増えていくよ。",
  },

  // 「人に見せる」（あえて、共有する → ジブンゴーストバスター）
  // 【仮】聞き手に何を渡すか未定。今は「画面をそのまま見せて、下の3つを聞いてもらう」
  share: {
    title: "人に見せる",
    value: "あえて、共有する",
    lead: "見せてもいいと思える部分だけで大丈夫。画面を見せて、聞き手にこう聞いてもらおう。",
    questions: [
      "この“自分の軸”、わたしっぽいと思う？",
      "わかりにくいところはある？",
      "この将来像を読んで、どう感じた？",
    ],
    markLead: "話してみて、言えなかった所・伝わらなかった所・言葉が出てこなかった所に印をつけよう。",
    markValue: "ジブンゴーストバスター",
    markOn: "印あり",
    markOff: "印をつける",
    emptySummary: "まだ空いている所（{n}）",
    pose: "phone",
    line: "話してみると、足りない所が見えてくるよ。",
  },

  // 習慣を積み重ねるしくみ（怠惰な親指の人向け：簡単な操作で、ちょっとうれしい反応）
  habit: {
    todayLabel: "今日の1問",
    // 今日の1問の選び方：印のある所 → まだ空いている所 → 前に書いた所を順番に（ロードマップがそろうまでは「続きの問い」）
    dailyLines: {
      flow: "{name}、昨日の続きから。1枚「近い」を選べば今日の1歩。",
      marked: "前に「うまく言えない」だった所。4つの問いをヒントに、1行だけ。",
      empty: "まだ空いている所だよ。1行でOK。",
      again: "前に書いた所。読み返して、足したいことはある？",
    },
    oneStep: "これで今日の1歩",
    // 今日の1問で空欄のときの主ボタン（何も数えずに休む）
    stop: "今日はここまで",
    continueFlow: "続きの問いへ",
    toRoadmap: "ロードマップを見る",

    doneTitle: "今日の1歩、できた！",
    streakUnit: "日連続",
    streakFirst: "1日め。明日も、ここから1問だけ。",
    streakKeep: "その調子。明日も1問だけでいいよ。",
    // 途切れても責めない
    streakRestart: "おかえり！ また今日から1日め。これまでの{total}日は消えないよ。",
    totalLabel: "これまで {total}日",

    restTitle: "また明日ね",
    restLine: "{name}、1日1歩で十分。明日開いたら、1問だけ出すね。",
    restPose: "phone",

    growthTitle: "ロードマップの育ち",
    stages: [
      { min: 0, name: "たね" },
      { min: 0.2, name: "芽" },
      { min: 0.45, name: "若木" },
      { min: 0.7, name: "木" },
      { min: 1, name: "実がなった" },
    ],

    // 答えるたびに変わる、ハッシーのひとことと絵（順番に回して、毎回同じにならないように）
    rewards: [
      { pose: "guts", text: "いいね！" },
      { pose: "idea", text: "なるほど、そう来たか。" },
      { pose: "point", text: "それ、大事なところだね。" },
      { pose: "surprise", text: "おお、意外！" },
      { pose: "torso", text: "書けたね。それで十分。" },
      { pose: "think", text: "ふむふむ。読み返すと、また見えてくるよ。" },
      { pose: "guts", text: "1歩前進！" },
      { pose: "idea", text: "言葉にできたね。" },
    ],
    unsaidReward: { pose: "torso", text: "言えなかった所が見つかったのも1歩だよ。" },

    // 節目（少し大きく喜ぶ）
    milestones: {
      axis: { title: "自分の軸が、初めて書けた！", text: "これがあなたのものさしになるよ。", pose: "guts" },
      roadmap: { title: "ロードマップがそろった！", text: "理想・軸・道すじ・次の一歩、ぜんぶに言葉が入ったよ。", pose: "guts" },
      rewrite: { title: "言えなかった所を、書き直せた！", text: "ジブンゴーストバスター成功。また誰かに話してみよう。", pose: "surprise" },
      firstWalk: { title: "最初の一歩を歩いた！", text: "決めたことを、ほんとうにやったね。足あとに残しておくよ。", pose: "guts" },
      first: { title: "ロードマップに1つ載った！", text: "{name}の理想が、ロードマップの最初の1つになったよ。", pose: "guts" },
      walk3: { title: "歩んだ一歩が3つたまった！", text: "足あとが増えてきたね。ロードマップの木にも入っているよ。", pose: "guts" },
    },

    // 「次の一歩やった？」（その先の報酬）。効果（夢がかなう等）は約束しない
    walk: {
      question: "前に決めた一歩「{step}」、やってみた？",
      line: "どっちでも大丈夫。正直に押してね。",
      done: "やった",
      notYet: "まだ",
      rewrite: "一歩を書き直す",
      rewriteLine: "一歩は小さくしていいよ。明日できそうなことを1つ。",
      doneReward: { pose: "guts", text: "やったね！ 歩んだ一歩として、足あとに残したよ。" },
      notYetReward: { pose: "torso", text: "まだでも大丈夫。今日やってもいいし、一歩を小さくしてもいいよ。" },
      nextButton: "次の一歩を決める",
      trailTitle: "足あと（歩んだ一歩）",
      trailCount: "歩んだ一歩 {n}歩",
      growthLabel: "歩んだ一歩",
      growthGoal: 5, // 育ち具合のメーターで「満タン」とみなす歩数
    },
  },

  // 自分の発見（毎回の報酬）：本人が書いた言葉・選んだカードの言葉と分類を数えて返すだけ。
  // アプリが解釈したり、性格や向いている進路を言ったりはしない
  discover: {
    minMaterials: 3, // 答え・「近い」カードがこの数より少ないうちは、今の答えをそのまま返す
    echoWrote: "「{text}」って書いたね。",
    echoCard: "「{text}」を選んだね。",
    tagLine: "「{label}」のカードを選ぶのは{n}回目だね。",
    wordLine: "「{word}」が{n}回出てきたね。",
    title: "自分の発見",
    lead: "あなたの答えと選んだカードに、何度も出てきたもの。",
    axisTitle: "自分の発見（軸を書く材料）",
    empty: "答えていくと、何度も出てくる言葉がここにたまるよ。",
    tagCount: "カード「{label}」×{n}",
    wordCount: "「{word}」×{n}",
    // 数えない言葉（どの答えにも出やすい言葉）
    stopwords: ["自分", "今日", "明日", "一番", "思っ", "言っ", "書い", "行っ", "出来", "何か", "人生", "将来", "10年後"],
    // 書き直したとき、前の答えを残して並べて見せる項目
    historyKeys: ["ideal", "ideal_best", "ideal_why"],
    historyTitle: "前はこう書いていた → 今はこう",
    historyBefore: "前（{date}）",
    historyNow: "今",
  },

  // 「なんで？」もカードで選ぶ（流れるカード）→ 本人の端末にたまる → 4つの問い（さらに、なんで？／ほかには？／並べかえる／昔の経験とつなぐ）で広げる → ロジックツリーで整理
  logic: {
    // 流れる「なんで？」カードの画面。mode ごと（why＝理由 / deeper＝さらになんで？ / exp＝昔の経験 / step＝次の一歩）
    modes: {
      why:    { q: "「{t}」って、なんで？", say: "近い理由を、さわってね。いくつでもいいよ。", lens: "なんで？" },
      wider:  { q: "「{t}」、ほかの理由は？", say: "ほかにも近い理由があれば、さわってね。", lens: "ほかには？" },
      deeper: { q: "「{t}」って、さらになんで？", say: "もう一段、奥の理由。近いものをさわってね。", lens: "さらに、なんで？" },
      exp:    { q: "「{t}」と、つながる経験は？", say: "思い当たる経験をさわってね。いつのことかは、メモに。", lens: "昔の経験とつなぐ" },
      step:   { q: "「{t}」のために、次の一歩は？", say: "小さくていいよ。できそうな一歩をさわってね。", lens: "次の一歩" },
    },
    noIdeal: "10年後の理想",
    react: "「{t}」が、ツリーに入った。",
    toOrganize: "整理する",
    toOrganizeN: "ツリーで整理する",
    done: "ツリーにもどる",
    memoFor: "メモを書く",
    own: "自分の言葉で",
    unsaid: "うまく言えない",
    hintEmpty: "近いものをさわると、ツリーに入る",
    // メモ（書かなくても進める）
    memo: {
      title: "ひとことメモ",
      lead: "書かなくてもOK。タップで書き出しが入るよ。",
      placeholder: { why: "例：中学で部活をやめたとき、そう思った", exp: "例：中2の夏、後輩に教えたとき", step: "例：今週の土曜に", own: "例：だれにも言ってないけど…" },
      ownTitle: "自分の言葉で書く",
      ownLead: "カードにない理由を、ひとことで。",
      save: "これでいい",
      saveOwn: "ツリーに入れる",
      cancel: "とじる",
    },
    // 整理の画面（ロジックツリー）
    title: "なんで？の整理",
    sub: "上が理想。下へ枝分かれするほど、奥の理由。箱をタップして選ぶ。",
    pose: "point",
    line: "{name}、いちばん上が理想。下へ枝分かれするほど、奥の理由。経験と次の一歩もつなげよう。",
    lineMove: "移す先を、タップしてね。",
    cols: ["理想", "なんで？", "さらになんで？", "もっと奥", "経験", "次の一歩"],
    picked: "えらんでいる：",
    lens: {
      deeper: { act: "さらになんで？" },
      wider: { act: "ほかには？" },
      exp: { act: "昔の経験とつなぐ" },
      step: { act: "次の一歩を置く" },
    },
    up: "上へ（大事）",
    upShort: "上へ",
    down: "下へ",
    move: "枝を移す",
    moveCancel: "移すのをやめる",
    memoBtn: "メモを書く",
    memoEdit: "メモを直す",
    structAct: "並べかえる",
    structDone: "4つの問いにもどる",
    remove: "外す",
    removeArmed: "本当に外す",
    toTree: "木で見る",
    toRoadmap: "ロードマップ",
    empty: "まだ理由がないよ。「ほかには？」から選んでみよう。",
    treeLink: "なんで？を整理する",
    rootsNote: "根っこ＝なんで？。整理の画面と同じ中身だよ。",
    rootsTitle: "根っこ（なんで？）",
    first: { title: "なんで？が、ツリーに入った！", text: "{name}の理想の理由が、整理のツリーとロードマップに入ったよ。", pose: "guts" },
  },

  // 書き直すときに出す、4つの問い（足りない所を見つけるヒント）
  deepen: [
    { name: "さらに、なんで？", q: "その奥の理由は？" },
    { name: "ほかには？", q: "ほかの理由や場面は？" },
    { name: "並べかえる", q: "どれが一番？ 何で比べる？" },
    { name: "昔の経験とつなぐ", q: "これまでとどうつながる？ これからは？" },
  ],
  rewriteLine: "印をつけた所だよ。4つの問いをヒントに書き直してみよう。",

  // 安心のための決まり
  normal: "将来に不安があるのは普通のこと。このアプリは進路を決めたり勧めたりしません。答えはあなたの中にあります。",
  safety: [
    "思い出したくないこと・書きたくないことは、書かなくてよい。",
    "人に見せるのは、見せてもいいと思える部分だけでよい。",
    "つらくなったら、担任の先生や保健室の先生など、話しやすい大人に相談しよう。",
  ],
  storageNote: "書いたことはこのスマホの中（ブラウザ）にだけ保存されます。どこにも送信しません。",

  buttons: {
    next: "次へ",
    skip: "うまく言えない",
    skipEmpty: "とばして次へ",
    save: "書き直した",
    back: "もどる",
    toRoadmap: "ロードマップを見る",
    share: "人に見せる",
    rewriteMarked: "印の所を書き直す",
    backToRoadmap: "ロードマップにもどる",
  },

  credit: "イラスト：橋本拓海オリジナルキャラクター「ハッシー」",
};
