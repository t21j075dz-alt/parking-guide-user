"use strict";
const mapDisplay = window.ParkingMapDisplay;

/* =========================================================
   【利用者アプリのデータフロー】

   facilities.js
      ↓ 施設一覧
   利用者が施設・条件を選択
      ↓
   Supabase設定あり：最新レイアウトを取得
   設定なし／通信失敗：parking-layouts.js を使用
      ↓
   parkingSpace と buildingEntrance を使って案内候補を選択
      ↓
   区画マップ・詳細案内へ表示

   実店舗のリアルタイム空き情報はまだ取得していない。
   管理レイアウトがない施設だけ研究用シミュレーションへフォールバックする。
   ========================================================= */

/* =========================================================
   駐車場案内：画面制御

   研究対象施設は facilities.js、駐車場レイアウトは
   parking-layouts.js から読み込む。位置情報と運転確認は
   location-safety.js が担当する。
   ========================================================= */

const DEMO_FACILITY = Object.freeze({
  id: "ous-main-gate-experiment",
  name: "実験用駐車場（岡山理科大学正門）",
  prefecture: "岡山県",
  municipality: "岡山市",
  address: "岡山県岡山市北区理大町1-1 岡山理科大学正門",
  category: "experiment",
  latitude: 34.6998,
  longitude: 133.9280,
  demoDistance: 0.8,
  layoutId: "ous-main-gate-experiment",
  targetBuildingId: null,
  isDemo: true,
});

// 録画動画をYOLOで解析しながら案内する研究実演施設。
// 実際の「自宅テスト用」とは別IDなので、現地の現在の空き情報を書き換えない。
const VIDEO_REPLAY_FACILITY_ID = "home-video-demo-001";
const NIKKO_REPLAY_FACILITY_ID = "nikko-test-001";
const RECORDED_REPLAY_FACILITY_IDS = new Set([VIDEO_REPLAY_FACILITY_ID,NIKKO_REPLAY_FACILITY_ID]);
function isRecordedReplayFacility(facility){
  return facility?.isRecordedExperiment === true
    && RECORDED_REPLAY_FACILITY_IDS.has(facility?.id);
}
const VIDEO_REPLAY_FACILITY = Object.freeze({
  id: VIDEO_REPLAY_FACILITY_ID,
  name: "実験用駐車場（自宅駐車場録画用）",
  displayName: "実験用駐車場（自宅駐車場録画用）",
  prefecture: "岡山県",
  municipality: "岡山市（実験地点は現在地）",
  address: "現在地（録画実演用・実際の現在の空き情報ではありません）",
  category: "experiment",
  locationVerified: false,
  coordinateSource: "端末の現在地を実験用として利用。自宅の住所は公開しない",
  operatingStatus: "active",
  layoutId: "home-test-001", // 3モード共通の編集マップ
  isDemo: false,
  isPrivateTest: true,
  requiresLocalCalibration: true,
  isRecordedExperiment: true,
  researchSpaceCount: 6,
  statusNote: "録画を使った案内です。現在の空き情報ではありません。",
});

// 音声テストは実際の空き状況を使用せず、共通マップの空き区画で案内を試す。
const VOICE_TEST_FACILITY_ID = "home-voice-test-001";
const VOICE_TEST_FACILITY = Object.freeze({
  id: VOICE_TEST_FACILITY_ID,
  name: "実験用駐車場（音声テスト用）",
  displayName: "実験用駐車場（音声テスト用）",
  prefecture: "岡山県",
  municipality: "岡山市（実験地点は現在地）",
  address: "現在地（音声テスト用・空き状況は模擬データ）",
  category: "experiment",
  locationVerified: false,
  coordinateSource: "実験用3施設は端末に保存した同じ現在地を使用。住所を公開しない",
  operatingStatus: "active",
  layoutId: "home-test-001",
  isDemo: false,
  isPrivateTest: true,
  requiresLocalCalibration: true,
  isVoiceTest: true,
  researchSpaceCount: 6,
  statusNote: "音声案内の確認用です。実際の空き情報ではありません。",
});

// sampleRole は研究上の分類に使用し、一覧の表示条件にはしない。
// 同じ駐車場を使う3つの実験を一覧で連続表示し、選び間違いを防ぐ。
const HOME_LIVE_FACILITY = FACILITY_CATALOG.find((facility) => facility.id === "home-test-001");
const FACILITIES = Object.freeze([
  DEMO_FACILITY,
  VIDEO_REPLAY_FACILITY,
  ...(HOME_LIVE_FACILITY ? [HOME_LIVE_FACILITY] : []),
  VOICE_TEST_FACILITY,
  ...FACILITY_CATALOG.filter((facility) => facility.id !== "home-test-001"),
]);

const CATEGORY_LABELS = Object.freeze({
  supermarket: "スーパー・食品店",
  "home-center": "ホームセンター",
  "discount-store": "ディスカウントストア",
  drugstore: "ドラッグストア",
  restaurant: "ファミレス・飲食店",
  "roadside-station": "道の駅",
  "shopping-center": "複合商業施設",
  experiment: "実験用駐車場",
});

const CATEGORY_LABELS_EN = Object.freeze({
  supermarket: "Supermarket / grocery",
  "home-center": "Home center",
  "discount-store": "Discount store",
  drugstore: "Drugstore",
  restaurant: "Family restaurant / dining",
  "roadside-station": "Roadside station",
  "shopping-center": "Shopping complex",
  experiment: "Test parking lot",
});

function getCategoryLabel(category) {
  return (isEnglish() ? CATEGORY_LABELS_EN : CATEGORY_LABELS)[category] ?? category;
}

function getFacilityDisplayName(facility) {
  return facility?.displayName || facility?.name || "";
}

function getSelectedDestinationName() {
  return state.selectedDestination?.name ?? null;
}

const PRIORITY_LABELS = Object.freeze({
  balanced: "おまかせ",
  near: "入口に近い",
  wide: "幅にゆとりがある",
});

const SPACE_TYPE_LABELS = Object.freeze({
  standard: "普通車",
  compact: "軽自動車",
  accessible: "車いす使用者用",
  priority: "優先区画",
  ev: "EV充電",
});

const SPACE_TYPE_LABELS_EN = Object.freeze({
  standard: "Standard",
  compact: "Kei car",
  accessible: "Accessible",
  priority: "Priority parking",
  ev: "EV charging",
});

const PRIORITY_LABELS_EN = Object.freeze({
  balanced: "Recommended",
  near: "Near entrance",
  wide: "More space",
});

/*
 * 固有名詞は元データを保持し、UI文言だけ日本語／英語を切り替える。
 * 静的HTMLは日本語文言を英訳辞書で置換する。
 */
const STATIC_JA_EN = Object.freeze({
  "駐車": "Parked",
  "案内先の車両を確認": "Confirm vehicle in assigned space",
  "はい、自分の車です": "Yes, it is my car",
  "いいえ、別の車です（再探索）": "No, another car (find another space)",
  "車両の持ち主はカメラだけでは特定できません。安全に停車してから操作してください。": "The camera detects occupancy, not the owner. Answer only after stopping safely.",
  "YOLOは駐車枠の車両占有を検知しますが、車の持ち主までは判定できません。安全に停車してから選択してください。": "YOLO detects whether a space is occupied, not whose car it is. Answer only after stopping safely.",
  "駐車完了": "Parked",
  "駐車位置を記録しました": "Parking location recorded",
  "駐車した区画番号": "Your parking space number",
  "この番号と駐車場マップを、出庫するまで確認できます。": "This space number and map will remain available until you depart.",
  "案内と位置情報の監視は終了しました。出庫時に「出庫してホームへ戻る」を押してください。": "Guidance and location tracking have ended. Tap Departure when you leave.",
  "出庫してホームへ戻る": "Departure — return home",
  "その他の車種・専用区画": "Other vehicles / dedicated spaces",
  "車種・専用用途を選択": "Choose vehicle or dedicated use",
  "専用・予約区画は現地の利用条件をご確認ください。": "Check eligibility and reservations for dedicated spaces.",
  "研究用デモ · 実際の空き情報ではありません": "Research demo · Not live availability",
  "移動状態：未確認": "Motion: not checked",
  "目的の店舗を選んでください。": "Choose your destination.",
  "満：空きなし · 混：残りわずか · 空：空きあり · —：未確認": "Full · Busy: few spaces left · Open · —: unknown",
  "約250m以内で、空き区画を自動検索します。": "Automatically searches within about 250 m.",
  "案内の対象はカメラで確認できる区画のみです。営業時間や駐車の可否は現地の表示を優先してください。": "Only monitored spaces are included. Follow posted hours and parking restrictions.",
  "音声が聞こえない場合は、安全な場所に停車して画面をご確認ください。": "If you cannot hear guidance, stop safely before checking the screen.",
  "録画・音声テストは実際の空き状況と異なります。20秒を超えて更新のない区画は案内しません。": "Recordings and audio tests are not live. Spaces without updates for over 20 seconds are excluded.",
  "施設名・住所で検索": "Search by name or address",
  "自動案内": "Automatic guidance",
  "施設から約250m以内で空きを探します。": "Search within about 250 m of the destination.",
  "保存済みの案内音声を優先": "Prefer downloaded voice guidance",
  "端末によって選べる音声が異なります。": "Available voices vary by device.",
  "利用規約・プライバシー・このアプリについて": "Terms, privacy and about this app",
  "区画番号や混雑状況を音声で案内します。": "Hear space numbers and availability.",
  "音声・接続の詳細設定": "Voice and connection settings",
  "メディア再生（Safari向け）": "Media playback (Safari)",
  "案内音声を優先": "Prioritize guidance",
  "オンにすると、店舗名・区画番号を含む日本語案内文を外部サービス tts.quest に送信します。通信できない場合は端末音声に戻ります。設定は停車中に行ってください。": "When enabled, Japanese guidance including store names and space numbers is sent to the external service tts.quest. Device speech is used if unavailable. Change settings while parked.",
  "接続診断：テスト後に表示します。": "Connection results appear after testing.",
  "音が聞こえないとき": "If you cannot hear the voice",
  "停車中に「音声を試す」で確認し、再生中に端末・車載機の音量を調整してください。WebアプリからBluetooth・CarPlayの出力先は変更できません。": "While parked, test the voice and adjust the device or car volume during playback. This app cannot change Bluetooth or CarPlay output.",
  "再生方式は端末によって効果が異なります。通話向け音声はマイクを使用しません。電子音と読み上げの音量は一致しない場合があります。": "Playback modes vary by device. Call-style playback does not use the microphone. The test tone and voice may have different volumes.",
  "音声・速度・音量は言語ごとに保存します。": "Voice, rate and volume are saved per language.",
  "画面ロック中や他のアプリの使用中は、自動案内が止まる場合があります。": "Automatic guidance may stop while the screen is locked or another app is in use.",
  "運転中の操作は控え、音声案内をご利用ください。": "Use voice guidance and avoid screen controls while driving.",
  "空き区画が見つかりませんでした": "No available space was found",
  "公道で順番待ちをせず、周囲の安全を確認してそのまま通過してください。": "Do not queue on the public road. Check your surroundings and safely continue past the entrance.",
  "別の駐車場をご利用ください。": "Please use another parking lot.",
  "別の施設を選ぶ": "Choose another facility",
  "満：満車 · 混：混雑 · 空：空車 · —：未確認": "Full: no free spaces · Busy: few spaces remain · Open: spaces available · —: unknown",
  "デモの空き状況は起動時にランダム表示します。「空き状況を更新」で再抽選できます。": "Demo availability is randomized at launch. Refresh availability to draw again.",
  "このアプリについて": "About this app",
  "卒業研究用の試作です。実店舗の空き情報は取得していません。登録済み施設は管理レイアウトの保存時点のデータ、未登録施設はデモを表示します。実際の駐車可否は現地の表示に従ってください。": "Graduation research prototype. Live availability is not collected. Registered facilities use saved layout data; other facilities show a demo. Follow on-site signs when parking.",
  "「混」は空き3区画以下、または利用可能な区画の20％以下の場合に表示します。状態不明の区画がある場合は「—」です。": "Busy means at most 3 spaces or 20% of usable spaces remain. Unknown data is shown as —.",
  "研究用：空き区画からランダムに案内します。": "Research: randomly selects an available space.",

  "本文へ移動": "Skip to main content",
  "駐車場案内": "Parking Space Guide",
  "施設": "Facility",
  "条件": "Options",
  "区画": "Space",
  "案内": "Guide",
  "卒業研究用の試作です。実店舗の空き情報は取得していません。駐車区画の検索結果は、管理データ未登録の施設ではシミュレーションを表示します。":
    "Graduation research prototype. Live parking occupancy is not currently collected. Facilities without registered layout data use simulated results.",
  "現在地": "Current location",
  "まだ取得していません": "Location not started",
  "現在地の取得中に移動状態を確認します。": "Movement status is checked while location is active.",
  "現在地を取得": "Start location",
  "取得を停止": "Stop location",
  "位置情報について": "About location data",
  "現在地は距離表示と移動状態の確認に使用します。位置情報はこのページ内で処理し、保存・送信しません。":
    "Location is used for distance display and movement checks. It is processed on this page and is not stored or transmitted.",
  "ブラウザー版のため、画面を閉じた後やバックグラウンドでの常時取得は行いません。":
    "Because this is a browser app, location is not continuously tracked after the page is closed or while it is suspended in the background.",
  "利用する施設を選択": "Select a facility",
  "岡山県の研究対象施設と道の駅日光の実験用駐車場を掲載しています。":
    "Research facilities in Okayama and the Nikko recorded experiment are listed.",
  "絞り込み": "Filters",
  "都道府県": "Prefecture",
  "市町村": "Municipality",
  "すべての市町村": "All municipalities",
  "カテゴリ": "Category",
  "すべての都道府県": "All prefectures",
  "すべてのカテゴリ": "All categories",
  "近い順": "Sort by distance",
  "クリア": "Clear filters",
  "条件に一致する施設がありません。": "No facilities match the selected filters.",
  "← 施設選択へ戻る": "← Back to facilities",
  "駐車区画の条件": "Parking options",
  "目的店舗": "Destination store",
  "この敷地内で行きたい店舗を選択してください。": "Choose the store you want to visit within this site.",
  "行き先": "Destination",
  "目的店舗を選択": "Select a destination store",
  "利用する駐車区画": "Parking space type",
  "普通車": "Standard vehicle",
  "普通車用の空き区画から案内": "Guide to an available standard space",
  "軽自動車": "Kei car",
  "「軽」の区画から案内": "Guide to an available kei-car space",
  "車いす使用者用": "Accessible",
  "「♿」の区画から案内": "Guide to an accessible parking space",
  "EV充電を利用": "Use EV charging",
  "EV用の区画から案内": "Guide to an available EV charging space",
  "優先する条件": "Preference",
  "おまかせ": "Recommended",
  "入口までの距離と停めやすさをもとに選択": "Choose using entrance distance and ease of parking",
  "入口に近い": "Near entrance",
  "案内対象の建物入口に近い区画を優先": "Prefer spaces near the target entrance",
  "幅にゆとりがある": "More space",
  "幅の広い区画を優先": "Prefer wider spaces",
  "施設へ近づいたら自動表示": "Show automatically near the facility",
  "この条件を保存すると、位置情報を使って選択施設への接近を確認します。約250m以内に入ると空き区画を自動検索して表示します。":
    "After starting automatic guidance, your location is checked. An available space is shown automatically when you are within about 250 m of the selected facility.",
  "まだ自動案内を開始していません。": "Automatic guidance has not started.",
  "音声案内を使用": "Use voice guidance",
  "案内先が決まったときに端末の音声で読み上げます。": "Read the selected parking space aloud when guidance is ready.",
  "音声": "Voice",
  "自動（聞き取りやすい音声）": "Automatic (clear voice)",
  "この条件で自動案内を開始": "Start automatic guidance",
  "今すぐ空き区画を確認": "Check available space now",
  "マルナカ 中井町店では現在、条件に合う空き区画から研究用にランダムで1区画を案内します。":
    "For Marunaka Nakaicho, this prototype currently selects one matching available space at random.",
  "自宅テスト地点": "Home test location",
  "正確な自宅位置は公開データに保存しません。自宅にいるときに現在地をこの端末だけへ登録してください。":
    "Your exact home location is not stored in public data. While at the test location, save the current position only on this device.",
  "テスト地点はまだ登録されていません。": "The test location has not been saved on this device.",
  "現在地をテスト地点として登録": "Save current location as test point",
  "登録地点を削除": "Delete saved test point",
  "← 条件選択へ戻る": "← Back to options",
  "待機": "Waiting",
  "自動案内中": "Automatic guidance active",
  "目的施設への接近を待っています": "Waiting to approach the destination",
  "約250m以内に入ると、空き区画を自動で検索して表示します。":
    "When you come within about 250 m, an available parking space will be searched and displayed automatically.",
  "目的施設": "Destination facility",
  "住所": "Address",
  "利用する区画": "Parking space type",
  "優先条件": "Preference",
  "位置情報を確認しています…": "Checking your location…",
  "Google Mapsで目的施設を開く": "Open destination in Google Maps",
  "自宅テスト用では、端末内に登録した座標をGoogle Mapsへ渡します。":
    "For the home test facility, the coordinate stored on this device is passed to Google Maps.",
  "走行中は画面を操作せず、自動案内が開始されるまでそのままお待ちください。":
    "Do not operate the screen while driving. Wait for guidance to start automatically.",
  "案内を終了": "End guidance",
  "案内先の駐車区画": "Recommended parking space",
  "案内先": "Destination",
  "選択条件": "Selected option",
  "駐車場マップ": "Parking map",
  "空き": "Available",
  "使用中": "Occupied",
  "建物入口": "Building entrance",
  "区画までの案内を見る": "View parking guidance",
  "音声で案内": "Voice guidance",
  "空き状況を更新": "Refresh availability",
  "← 区画表示へ戻る": "← Back to parking space",
  "駐車区画までの案内": "Parking guidance",
  "現地の標識・一方通行・歩行者を優先してください。": "Follow on-site signs, one-way restrictions, and give priority to pedestrians.",
  "駐車場内へ進む": "Enter the parking area",
  "現地の入口・進行方向を確認してください。": "Check the entrance and traffic direction on site.",
  "案内先区画へ進む": "Proceed to the selected space",
  "管理画面で経路データを登録すると、ここを実際の案内経路に置き換えられます。":
    "When route data is registered in the admin app, this can be replaced with actual route guidance.",
  "案内先に到着": "Arrive at the selected space",
  "路面の区画番号と画面表示を確認してください。": "Confirm the pavement marking and the space shown on screen.",
  "安全上の注意": "Safety notice",
  "運転者は走行中に画面を操作しないでください。": "Drivers must not operate the screen while driving.",
  "最初の画面へ戻る": "Back to start",
  "運転中ですか？": "Are you driving?",
  "移動を検知しました。GPSだけでは運転者と同乗者を区別できないため、操作する方の状況を確認します。":
    "Movement was detected. GPS alone cannot tell whether you are the driver or passenger, so please confirm your situation.",
  "はい、運転中です": "Yes, I am driving",
  "いいえ、運転していません": "No, I am not driving",
  "操作をやめる": "Cancel",
  "運転中の操作は同乗者に依頼するか、安全な場所に停車してから行ってください。":
    "Ask a passenger to operate the app, or stop in a safe place before using it.",
  "安全な場所に停車するまで操作できません。": "Controls are locked until you stop in a safe place.",
  "安全な場所に停車したので再開する": "I have stopped safely",
  "岡山理科大学 工学部 情報工学科 卒業研究": "Okayama University of Science — Graduation Research",
  "試作システムのため、実際の駐車案内には使用できません。":
    "Prototype system. Do not rely on it for real-world parking guidance.",
  "日本語は端末の利用可能な音声を使い、Google日本語がある場合は優先します。English表示では英語・中国語・韓国語・スペイン語を選べます。":
    "Japanese uses an available device voice, preferring Google Japanese if installed. English view offers other languages.",
  "日本語 / 端末音声": "Japanese / Device voice",
  "日本語 / 保存済み音声＋端末音声": "Japanese / Prepared + device voice",
  "音声案内言語": "Voice guidance language",
  "音声を試す": "Test voice",
  "音声ファイル方式を試す（外部音声合成）": "Try audio-file voice (external synthesis)",
  "オンにすると、日本語案内文（店舗名・区画番号を含む）を外部のVOICEVOX音声合成サービス（tts.quest）へ送信します。生成音声をチャイムと同じWeb Audioで再生します。通信が必要で、時間がかかる・利用できない場合は端末の読み上げに戻ります。運転中は設定しないでください。": "When enabled, Japanese guidance text (including store names and space numbers) is sent to the third-party VOICEVOX synthesis service (tts.quest). The resulting audio plays over Web Audio, like the test tone. Internet access is required; if slow or unavailable, device speech is used. Configure only while parked.",
  "VOICEVOX:春日部つむぎ（外部サービス tts.quest に接続）": "VOICEVOX:Kasukabe Tsumugi (third-party tts.quest service)",

  "読み上げ音声": "Reading voice",
  "自動（端末の音声）": "Automatic (device voice)",
  "読み上げ速度": "Speech rate",
  "0.8倍": "0.8×", "0.9倍": "0.9×", "1.0倍": "1.0×", "1.1倍": "1.1×",
  "アプリ内の音声音量": "In-app voice volume",
  "通話向け音声": "Communication-style audio",
  "メディア再生（Safari向け・音楽が止まる場合あり）": "Media playback (for Safari; may pause music)",
  "Safariではメディア再生、その他のブラウザーでは通話向け音声を初期設定にします。停車中に「音声を試す」で確認してください。": "Safari defaults to media playback; other browsers default to communication audio. Test while parked.",
  "音声・速度・音量は言語ごとに保存します。小さく聞こえる場合は別の読み上げ音声も試してください。端末音声は100%が上限です。外部音声ファイルは小さい音を補正して再生します。": "Voice, rate and volume are saved per language. Try another reading voice if it sounds quiet. Device speech is limited to 100%; quiet external audio files are level-corrected.",
  "音量の初期値は100%です。音が小さい場合は、安全な場所に停車して「音声を試す」を押し、再生中に端末やBluetooth接続先の音量を上げてください。": "Volume defaults to 100%. If quiet, stop safely, tap Test voice, and increase your device or Bluetooth output volume while it plays.",
  "Bluetooth・CarPlayの音声設定": "Bluetooth / CarPlay audio settings",
  "音楽と同時に再生": "Mix with music",
  "案内音声を優先（音楽が止まる場合あり）": "Prioritize guidance (may pause music)",
  "通話向け音声（標準）": "Communication-style guidance (default)",
  "通話向けの設定は本物の電話ではありません。マイクは起動せず、音が小さくなったり受話口から出たりする場合もあります。停車中にお試しください。":
    "This does not place a call or access the microphone. Audio may become quieter or play through the earpiece. Test only while parked.",
  "端末の標準設定に任せる": "Use device default",
  "接続先のテスト音": "Test output sound",
  "標準では通話向け音声を使います。音が聞こえない場合は、安全な場所に停車して再生方式を切り替えてください。":
    "Communication-style audio is the default. If inaudible, stop safely and try another playback mode.",
  "通話向け音声では、電子音で出力先を準備してから読み上げます。接続先のテスト音は電子音、音声を試すは読み上げ音声なので、音量は一致しません。":
    "In communication mode, a brief tone prepares the output before speech. The output test plays a tone, while Test voice uses synthesized speech, so the volume may differ.",
  "BluetoothやCarPlayの音量・出力先はWebアプリから直接変更できません。車載機とiPhoneの設定も確認してください。":
    "Web apps cannot directly change Bluetooth or CarPlay volume and output routing. Check your car audio and iPhone settings.",
  "言語を選ぶと、その言語の音声を自動で試聴します。対応音声が端末にない場合は画面に表示します。":
    "Selecting a language automatically plays a voice sample. If the voice is unavailable on the device, the app shows that on screen.",
  "音声はアプリ側で最大音量に設定しています。音が小さい場合は、安全な場所に停車して「音声を試す」を押し、再生中に端末やBluetooth接続先の音量を上げてください。":
    "Voice guidance is already set to the maximum app volume. If it sounds quiet, stop in a safe place, tap “Test voice,” and increase your device or Bluetooth output volume while the sample plays.",
  "再生方式の切り替えは対応ブラウザーでのみ有効です。画面ロック中や他のアプリを使用中は、位置情報の更新や新しい音声案内が止まる場合があります。": "Playback mode selection works only in supported browsers. When the screen is locked or another app is active, location updates and new voice prompts may stop.",
});

const STATIC_EN_JA = Object.freeze(
  Object.fromEntries(Object.entries(STATIC_JA_EN).map(([ja, en]) => [en, ja])),
);

function isEnglish() {
  return state.language === "en";
}

function ui(ja, en) {
  return isEnglish() ? en : ja;
}

function getSpaceTypeLabel(type) {
  return (isEnglish() ? SPACE_TYPE_LABELS_EN : SPACE_TYPE_LABELS)[type] ?? mapDisplay.spaceTypeLabel(type,isEnglish());
}

function getPriorityLabel(priority) {
  return (isEnglish() ? PRIORITY_LABELS_EN : PRIORITY_LABELS)[priority] ?? priority;
}

function translateStaticPage() {
  const map = isEnglish() ? STATIC_JA_EN : STATIC_EN_JA;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  nodes.forEach((node) => {
    const raw = node.nodeValue ?? "";
    const trimmed = raw.trim();
    const replacement = map[trimmed];
    if (!replacement) return;
    node.nodeValue = raw.replace(trimmed, replacement);
  });

  document.documentElement.lang = isEnglish() ? "en" : "ja";
  document.title = ui(
    "駐車場案内",
    "Parking Space Guide",
  );

  languageButton.textContent = isEnglish() ? "日本語" : "English";
  languageButton.setAttribute(
    "aria-label",
    ui("表示言語を英語へ切り替える", "Switch display language to Japanese"),
  );
}

function applyLanguage(language) {
  state.language = language === "en" ? "en" : "ja";
  translateStaticPage();
  updateExtendedSpaceTypes();
  applyTheme(document.documentElement.dataset.theme ?? "light");
  applyTextSizeLabel();
  initializeFilters();
  renderFacilities();
  updateProximityStatus();
  if (state.selectedFacility) {
    selectedFacilityName.textContent = shortName(state.selectedFacility);
    updateScopeNotice();
    updateDestinationPanel();
    updateRandomGuidanceNote();
    updatePrivateTestLocationPanel();
    updateWaitingScreen();
  }
  if (state.recommendedSpace) {
    const random = RANDOM_GUIDANCE_FACILITY_IDS.has(state.selectedFacility?.id);
    priorityBadge.textContent = random
      ? `${getSpaceTypeLabel(state.requestedSpaceType)} / ${ui("おまかせ", "Suggested")}`
      : `${getSpaceTypeLabel(state.requestedSpaceType)} / ${getPriorityLabel(state.selectedPriority)}`;
    if (Number.isFinite(state.recommendedSpace.entranceDistanceMeters)) {
      spaceDescription.textContent = ui(
        `建物入口まで約${Math.round(state.recommendedSpace.entranceDistanceMeters)}m`,
        `About ${Math.round(state.recommendedSpace.entranceDistanceMeters)} m to the entrance`,
      );
    }
    searchStatus.textContent = random
      ? ui(
          `${getFacilityDisplayName(state.selectedFacility)}では研究用として、条件に合う空き区画からランダムに案内しています。`,
          `For ${getFacilityDisplayName(state.selectedFacility)}, this prototype randomly selects one matching available space.`,
        )
      : ui("案内先を表示しています。", "Showing the selected parking space.");
    updatedTime.textContent = new Intl.DateTimeFormat(isEnglish() ? "en-US" : "ja-JP", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
  }
  if (state.currentScreen === "parked") updateParkedScreenCopy();
  if (state.currentSpaces.length && state.recommendedSpace) {
    renderParkingMap(state.currentSpaces, state.recommendedSpace, state.currentLayout);
  } else if (renderedMap) {
    renderRegisteredLayout(renderedMap.layout, renderedMap.space);
  }
  updateSearchResultNotice();
  updateVoiceModeUi();
  window.dispatchEvent(new CustomEvent("parking:languagechange", {
    detail: { language: state.language },
  }));
  try {
    localStorage.setItem("parkingGuideLanguage", state.language);
    localStorage.setItem("parkingGuideGuidanceVoiceLanguage", state.guidanceVoiceLanguage);
  } catch {
    /* 保存できない環境でも現在の言語は維持する。 */
  }
}

function restoreLanguage() {
  let saved = "ja";
  try {
    saved = localStorage.getItem("parkingGuideLanguage") ?? "ja";
  } catch {
    saved = "ja";
  }
  try {
    const savedLanguage = localStorage.getItem("parkingGuideGuidanceVoiceLanguage");
    const supportedGuidanceLanguages = new Set([
      "en-US",
      "en-GB",
      "zh-CN",
      "ko-KR",
      "es-ES",
    ]);
    state.guidanceVoiceLanguage = supportedGuidanceLanguages.has(savedLanguage)
      ? savedLanguage
      : "en-US";
    const savedOutputMode = localStorage.getItem("parkingGuideVoiceOutputModeV3");
    const previousOutputMode = localStorage.getItem("parkingGuideVoiceOutputModeV2");
    const legacyOutputMode = localStorage.getItem("parkingGuideVoiceOutputMode");
    state.voiceOutputMode = restoreVoiceOutputMode(
      savedOutputMode ?? (previousOutputMode === "mix" ? "mix" : null),
      previousOutputMode ?? legacyOutputMode,
    );
    const profiles = JSON.parse(localStorage.getItem("parkingGuideVoiceProfiles") || "{}");
    state.voiceProfiles = profiles && typeof profiles === "object" && !Array.isArray(profiles) ? profiles : {};
    state.cloudVoiceEnabled = localStorage.getItem("parkingGuideCloudVoiceEnabled") !== "false";
    localStorage.removeItem("parkingGuideVoiceURI");
  } catch {
    state.guidanceVoiceLanguage = "en-US";
    state.voiceOutputMode = getDefaultVoiceOutputMode();
    state.cloudVoiceEnabled = true;
  }
  applyLanguage(saved);
}

/* 選択施設からこの距離以内へ入ると、自動で案内先を表示する。 */
const AUTO_GUIDANCE_DISTANCE_KM = 0.25;
const AUTO_GUIDANCE_MAX_ACCURACY_METERS = 80;
const PRIVATE_TEST_FACILITY_ID = "home-test-001";
const PRIVATE_TEST_COORDINATE_STORAGE_KEY = "parkingGuidePrivateTestCoordinatesV1";
// 実験施設ごとに別の座標を保持する。自宅の旧保存キーは変更しない。
function isPrivateTestFacility(facility) {
  return Boolean(facility?.requiresLocalCalibration || facility?.id === PRIVATE_TEST_FACILITY_ID);
}
function privateTestStorageKey(facility) {
  // 同じ現地で行う3つの実験は、端末内の現在地を共用する。
  if ([PRIVATE_TEST_FACILITY_ID, VIDEO_REPLAY_FACILITY_ID, VOICE_TEST_FACILITY_ID].includes(facility?.id)) {
    return PRIVATE_TEST_COORDINATE_STORAGE_KEY;
  }
  return facility?.id
    ? `${PRIVATE_TEST_COORDINATE_STORAGE_KEY}:${facility.id}`
    : PRIVATE_TEST_COORDINATE_STORAGE_KEY;
}
const RANDOM_GUIDANCE_FACILITY_IDS = new Set(["target_021", PRIVATE_TEST_FACILITY_ID]);

const SCREEN_ORDER = Object.freeze(["facility", "condition", "waiting", "result", "parked"]);

const state = {
  currentScreen: "facility",
  language: "ja",
  voiceEnabled: true,
  guidanceVoiceLanguage: "en-US",
  voiceOutputMode: getDefaultVoiceOutputMode(),
  voiceProfiles: {},
  cloudVoiceEnabled: true,
  lastSearchWasAuto: false,
  selectedFacility: null,
  selectedDestination: null,
  voiceTestRun: null, // 実カメラ・本番の案内とは独立した試験の進行状態
  resolvedFacilityCoordinates: new Map(),
  resolvingFacilityCoordinates: new Map(),
  // 店舗ごとのデモ状態を保持し、再描画やGPS更新だけでは抽選し直さない。
  demoParkingSpaces: new Map(),
  selectedPriority: "balanced",
  requestedSpaceType: "standard",
  autoProximityArmed: false,
  autoTriggeredFacilityId: null,
  proximitySearchRunning: false,
  pendingPrivateTestCalibration: false,
  searchOutcome: null,
  resultSimulation: false,
  resultLive: false,
  recommendedSpace: null,
  arrivalCheck: null, // 案内中の区画での車両検知を確認する。本人認証とは区別する。
  parkedSpace: null, // 確認した駐車区画を出庫まで表示する（端末内の今回の案内のみ）。
  currentSpaces: [],
  currentLayout: null,
  guideEntrance: null,
  userLocation: null,
  searchSequence: 0,
  searchRequestId: 0,
  filters: { prefecture: "", municipality: "", category: "" },
  sortByDistance: false,
};

/* =========================================================
   DOM参照
   ========================================================= */

const facilityList = document.querySelector("#facility-list");
const facilityQuery = document.querySelector("#facility-query");
const areaToggle = document.querySelector("#toggle-filters");
const areaFilters = document.querySelector("#area-filters");
const filterForm = document.querySelector("#facility-filter-form");
const prefectureFilter = document.querySelector("#prefecture-filter");
const municipalityFilter = document.querySelector("#municipality-filter");
const categoryFilter = document.querySelector("#category-filter");
const resetFiltersButton = document.querySelector("#reset-filters-button");
const sortDistanceButton = document.querySelector("#sort-distance-button");
const facilityCount = document.querySelector("#facility-count");
const facilityEmpty = document.querySelector("#facility-empty");
const textSizeButton = document.querySelector("#text-size-button");
const themeButton = document.querySelector("#theme-button");
const languageButton = document.querySelector("#language-button");
const themeColorMeta = document.querySelector('meta[name="theme-color"]');
const conditionForm = document.querySelector("#condition-form");
const searchNowButton = document.querySelector("#search-now-button");
const voiceEnabledInput = document.querySelector("#voice-enabled");
const voiceModeLabel = document.querySelector("#voice-mode-label");
const englishVoiceRow = document.querySelector("#english-voice-row");
const guidanceVoiceInputs = [...document.querySelectorAll('input[name="guidanceVoiceLanguage"]')];
const voiceSelect = document.querySelector("#voice-select");
const voiceRateSelect = document.querySelector("#voice-rate");
const voiceVolumeInput = document.querySelector("#voice-volume");
const voiceVolumeLabel = document.querySelector("#voice-volume-label");
const voicePreviewButton = document.querySelector("#voice-preview-button");
const voicePrepareButton = document.querySelector("#voice-prepare-button");
const voicePrepareNamesButton = document.querySelector("#voice-prepare-names-button");
const voicePrepareCancelButton = document.querySelector("#voice-prepare-cancel-button");
const voicePrepareStatus = document.querySelector("#voice-prepare-status");
const voiceOutputModeSelect = document.querySelector("#voice-output-mode");
const cloudVoiceInput = document.querySelector("#cloud-voice-enabled");
const cloudVoiceDiagnostic = document.querySelector("#cloud-voice-diagnostic");
const voiceOutputTestButton = document.querySelector("#voice-output-test-button");
const voiceOutputStatus = document.querySelector("#voice-output-status");
const voiceStatus = document.querySelector("#voice-status");
const randomGuidanceNote = document.querySelector("#random-guidance-note");
const privateTestLocationPanel = document.querySelector("#private-test-location-panel");
const privateTestLocationStatus = document.querySelector("#private-test-location-status");
const privateTestLocationTitle = document.querySelector("#private-test-location-title");
const savePrivateTestLocationButton = document.querySelector("#save-private-test-location-button");
const clearPrivateTestLocationButton = document.querySelector("#clear-private-test-location-button");
const proximityStatus = document.querySelector("#proximity-status");
const selectedFacilityName = document.querySelector("#selected-facility-name");
const destinationFieldset = document.querySelector("#destination-fieldset");
const destinationSelect = document.querySelector("#destination-select");
const waitingFacilityName = document.querySelector("#waiting-facility-name");
const waitingFacilityAddress = document.querySelector("#waiting-facility-address");
const waitingSpaceType = document.querySelector("#waiting-space-type");
const waitingPriority = document.querySelector("#waiting-priority");
const waitingDestinationRow = document.querySelector("#waiting-destination-row");
const waitingDestinationName = document.querySelector("#waiting-destination-name");
const waitingProximityStatus = document.querySelector("#waiting-proximity-status");
const waitingGoogleMapsLink = document.querySelector("#waiting-google-maps-link");
const waitingGoogleMapsNote = document.querySelector("#waiting-google-maps-note");
const searchStatus = document.querySelector("#search-status");
const resultContent = document.querySelector("#result-content");
const noSpaceContent = document.querySelector("#no-space-content");
const noSpaceDescription = document.querySelector("#no-space-description");
const noSpaceTitle = document.querySelector("#no-space-title");
const congestionNotice = document.querySelector("#congestion-notice");
const spaceNumber = document.querySelector("#space-number");
const spaceDescription = document.querySelector("#space-description");
const priorityBadge = document.querySelector("#priority-badge");
const parkingMap = document.querySelector("#parking-map");
const parkingMapTitle = document.querySelector("#parking-map-title");
const mapViewControls = document.querySelector("#map-view-controls");
const mapFocusButton = document.querySelector("#map-focus-button");
const mapOverviewButton = document.querySelector("#map-overview-button");
// 表示倍率は利用者側だけの状態。保存された配置データには書き込まない。
let mapViewMode = "focus";
let renderedMap = null;
const updatedTime = document.querySelector("#updated-time");
const voiceGuideButton = document.querySelector("#voice-guide-button");
const retryButton = document.querySelector("#retry-button");
const endGuidanceButton = document.querySelector("#end-guidance-button");
const parkingArrivalPanel = document.querySelector("#parking-arrival-panel");
const parkingArrivalStatus = document.querySelector("#parking-arrival-status");
const parkingArrivalConfirm = document.querySelector("#parking-arrival-confirm");
const parkingArrivalOther = document.querySelector("#parking-arrival-other");
const parkingArrivalActions = document.querySelector("#parking-arrival-actions");
const parkedSpaceNumber = document.querySelector("#parked-space-number");
const parkedFacilityName = document.querySelector("#parked-facility-name");
const parkedMapSlot = document.querySelector("#parked-map-slot");
const resultMapSlot = document.querySelector("#result-map-slot");
const parkingMapSection = document.querySelector("#parking-map-section");
const parkedDepartureButton = document.querySelector("#parked-departure-button");

/* =========================================================
   案内先に車両を検知 → 本人確認 → 駐車中 / 別区画へ再探索
   YOLOは空き枠の占有のみ判定し、車両の持ち主は認証しない。
   動画再生・模擬データ・古いカメラ情報では本人確認を発火しない。
   ========================================================= */
function startArrivalCheck(facility, space, live) {
  // 録画と実カメラは別の証拠として扱う。録画から実際の駐車完了は確定しない。
  const recorded = isRecordedReplayFacility(facility);
  state.arrivalCheck = (live && facility && !facility.isVoiceTest && space?.uid
      && (!facility.isRecordedExperiment || recorded))
    ? { facilityId: facility.id, uid: space.uid, recorded, startedAt: Date.now(),
        occupiedSince: null, hitCount: 0, lastCheckedAt: 0,
        seenAvailable: recorded && space.occupancyStatus==="available" && space.isMonitoringTarget===true, seenApproach: false,
        confirmed: false, announced: false }
    : null;
  updateParkingArrivalPanel();
}

function updateParkingArrivalPanel() {
  if (!parkingArrivalPanel) return;
  const check = state.arrivalCheck;
  const visible = state.currentScreen === "result"
    && state.resultLive && state.searchOutcome === "found"
    && check?.uid === state.recommendedSpace?.uid
    && check.facilityId === state.selectedFacility?.id;
  parkingArrivalPanel.hidden = !visible;
  parkingArrivalPanel.classList.toggle("is-confirmed", Boolean(visible && check?.confirmed));
  if (!visible) return;
  const recorded = check.recorded === true;
  const heading = document.querySelector("#parking-arrival-heading");
  if (heading) heading.textContent = recorded
    ? ui("録画の駐車状況", "Parking in the recording")
    : ui("案内先の車両を確認", "Confirm vehicle in assigned space");
  const explanation = parkingArrivalPanel.querySelector(".muted");
  if (explanation) explanation.textContent = recorded
    ? ui("過去の映像で検知した結果です。現在の駐車状況ではありません。",
         "This result comes from recorded footage, not current parking conditions.")
    : ui("安全に停車してからお答えください。", "Answer only after stopping safely.");
  parkingArrivalConfirm.textContent = recorded
    ? ui("録画の駐車結果を確認", "Confirm recorded parking")
    : ui("はい、自分の車です", "Yes, it is my car");
  if (parkingArrivalOther) parkingArrivalOther.textContent = recorded
    ? ui("別の空き区画を探す", "Find another space")
    : ui("いいえ、別の車です（再探索）", "No, search another space");

  // 一度検知が確定したら通信が一瞬切れても確認ボタンを消さない。
  if (check.confirmed) {
    parkingArrivalStatus.textContent = recorded
      ? ui("録画の案内先で停車を検知しました。結果をご確認ください。",
           "A vehicle stopped in the assigned space in the recording. Review the result.")
      : ui("案内中の駐車枠で車を検知しました。駐車したのはご自身の車ですか？安全に停車してから選んでください。",
           "A vehicle was detected in your assigned space. Is it your car? Answer after stopping safely.");
    parkingArrivalConfirm.disabled = false;
    if (parkingArrivalOther) parkingArrivalOther.disabled = false;
    if (parkingArrivalActions) parkingArrivalActions.hidden = false;
    return;
  }

  const info = window.ParkingLiveStatus?.snapshot(check.facilityId);
  if (!info?.published || info.error) {
    parkingArrivalStatus.textContent = recorded
      ? ui("録画の判定情報を取得できません。", "Recorded parking data is unavailable.")
      : ui("最新のカメラ情報を取得できません。案内先を確認しています。",
           "Live camera status is unavailable. Checking the assigned space.");
    check.occupiedSince = null;
    check.hitCount = 0;
    check.lastCheckedAt = 0;
  } else {
    const row = info.rows?.get(check.uid);
    const timestamp = Date.parse(row?.checked_at || "");
    const now = Date.now();
    const fresh = Number.isFinite(timestamp) && timestamp <= now + 5000
      && now - timestamp >= -5000 && now - timestamp <= 20000;
    const validSource = row?.source === (recorded ? "recorded_video_demo" : "yolo");
    const newReading = fresh && validSource && timestamp > check.startedAt;

    // 録画では「空き」または「駐車し始めた」段階を見届けてから
    // 「停止」へ移った場合だけ反応する。再生開始時からの駐車車両には反応しない。
    if (recorded && newReading && row.status === "available"
        && row.occupancy_phase === "available") {
      check.seenAvailable = true;
      check.seenApproach = false;
    } else if (recorded && newReading && row.status === "occupied"
        && row.occupancy_phase === "parking_in") {
      check.seenApproach = true;
    }
    const matchingOccupation = newReading && row.status === "occupied"
      && (!recorded || (row.occupancy_phase === "stopped"
          && (check.seenAvailable || check.seenApproach)));

    if (!matchingOccupation) {
      check.occupiedSince = null;
      check.hitCount = 0;
      check.lastCheckedAt = 0;
      parkingArrivalStatus.textContent = recorded
        ? ui("録画内で案内先の区画を確認しています。車が停車するとお知らせします。",
             "Monitoring the assigned space in the recording.")
        : ui("案内中の駐車枠をカメラで確認しています。車を検知するとお知らせします。",
             "Monitoring your assigned space. We will notify you when a vehicle is detected.");
    } else {
      // 同じ更新時刻を何度受け取っても連続検知には数えない。
      if (timestamp > check.lastCheckedAt) {
        if (check.occupiedSince === null) check.occupiedSince = now;
        check.lastCheckedAt = timestamp;
        check.hitCount += 1;
      }
      const wasConfirmed = check.confirmed;
      check.confirmed = check.hitCount >= 2 && now - check.occupiedSince >= 2000;
      if (check.confirmed && !wasConfirmed && !check.announced) {
        check.announced = true;
        if (state.voiceEnabled) {
          if (recorded) {
            // 録画の注記は画面に残し、通常のナビと同じ調子で停車検知を案内する。
            if (["ja-JP", "en-US", "en-GB"].includes(getGuidanceSpeechLocale()))
              speakPreparedScript("arrival_video_confirm");
            else
              speakText(ui("ご案内した駐車枠に車を検知しました。安全に停車してから画面をご確認ください。",
                "A vehicle was detected in the assigned space. Check the screen after stopping safely."));
          } else {
            speakPreparedScript("arrival_detected");
          }
        }
      }
      parkingArrivalStatus.textContent = check.confirmed
        ? (recorded
            ? ui("録画の案内先で停車を検知しました。結果をご確認ください。",
                 "A vehicle stopped in the assigned space in the recording. Review the result.")
            : ui("案内中の駐車枠で車を検知しました。駐車したのはご自身の車ですか？安全に停車してから選んでください。",
                 "A vehicle was detected in your assigned space. Is it your car? Answer after stopping safely."))
        : ui("案内先の車両を検知しました。続けて確認しています…",
             "Vehicle detected in the assigned space. Confirming…");
    }
  }
  parkingArrivalConfirm.disabled = !check.confirmed;
  if (parkingArrivalOther) parkingArrivalOther.disabled = !check.confirmed;
  if (parkingArrivalActions) parkingArrivalActions.hidden = !check.confirmed;
}

const PARKED_SESSION_KEY = "parkingGuideParkedSessionV1";
/** 店舗から戻るまでの駐車位置を、この端末だけに保存する。 */
function saveParkedSession(space) {
  if (!state.selectedFacility?.id || !space?.uid) return;
  const record = {
    facilityId: state.selectedFacility.id,
    uid: space.uid,
    id: space.id,
    savedAt: Date.now(),
  };
  // 通信が途切れてもマップを表示できるよう、小さな公開配置図だけ保持。
  try {
    if (state.currentLayout) {
      const layoutJson = JSON.stringify(state.currentLayout);
      if (layoutJson.length < 450000) record.layout = state.currentLayout;
    }
    localStorage.setItem(PARKED_SESSION_KEY, JSON.stringify(record));
  } catch { /* 端末の保存容量が足りない場合も今回の駐車画面は維持する。 */ }
}

/** アプリ再読込後も駐車区画を表示。持ち主・車両画像・現在地は保存しない。 */
function restoreParkedSession() {
  let record;
  try { record = JSON.parse(localStorage.getItem(PARKED_SESSION_KEY) || "null"); }
  catch { return false; }
  if (!record || typeof record.facilityId !== "string"
      || typeof record.uid !== "string" || typeof record.id !== "string"
      || record.uid.length > 160 || record.id.length > 160) return false;
  const facility = FACILITIES.find(item => item.id === record.facilityId);
  if (!facility) return false;
  state.selectedFacility = facility;
  const id = facility.layoutId ?? facility.id;
  const savedLayout = record.layout?.facilityId === id && Array.isArray(record.layout.objects)
    ? record.layout : null;
  const layout = getFacilityLayout(facility) || savedLayout;
  const spaces = layout ? createLayoutParkingSpaces(layout, facility) : [];
  const matching = spaces.find(space => space.uid === record.uid);
  const parked = {
    ...(matching || {spaceType:"standard"}),
    uid: record.uid, id: record.id,
    occupancyStatus: "occupied", isOccupied: true,
  };
  state.currentSpaces = spaces.length
    ? spaces.map(space => space.uid === parked.uid ? parked : space)
    : [parked];
  state.parkedSpace = parked;
  state.recommendedSpace = parked;
  state.currentLayout = layout;
  state.guideEntrance = layout ? getGuideEntrance(layout, facility) : null;
  state.arrivalCheck = null;
  state.searchOutcome = "found";
  state.resultLive = false;
  state.autoProximityArmed = false;
  if (parkedSpaceNumber) parkedSpaceNumber.textContent = parked.id;
  if (parkedFacilityName) parkedFacilityName.textContent = getFacilityDisplayName(facility);
  showScreen("parked", {addHistory:false,moveFocus:false});
  updateParkedScreenCopy();
  if (parkedMapSlot && parkingMapSection) parkedMapSlot.append(parkingMapSection);
  renderParkingMap(state.currentSpaces, parked, layout);
  return true;
}

/** 録画結果と実際の駐車位置を画面で混同しない。 */
function updateParkedScreenCopy() {
  const recorded = isRecordedReplayFacility(state.selectedFacility);
  const title = document.querySelector("#parked-title");
  const label = document.querySelector("#parked-screen .parked-location-card .result-label");
  const detail = document.querySelector("#parked-screen .parked-location-card .muted");
  const notice = document.querySelector("#parked-screen .parked-notice");
  if (title) title.textContent = recorded
    ? ui("録画で駐車を確認しました", "Parking detected in recording")
    : ui("駐車位置を記録しました", "Parking location saved");
  if (label) label.textContent = recorded
    ? ui("録画内で駐車した区画", "Space in the recording")
    : ui("駐車した区画番号", "Your parking space");
  if (detail) detail.textContent = recorded
    ? ui("過去映像の判定結果です。現在の駐車位置は記録していません。",
         "This is a recorded result. No current parking location was saved.")
    : ui("この番号と駐車場マップを、出庫するまで確認できます。",
         "This space number and map remain available until departure.");
  if (notice) notice.textContent = recorded
    ? ui("案内を終了すると施設選択へ戻ります。",
         "Finish to return to the facility list.")
    : ui("案内と位置情報の監視は終了しました。出庫時に下のボタンを押してください。",
         "Guidance and location monitoring have ended. Use the button when departing.");
  if (parkedDepartureButton) parkedDepartureButton.textContent = recorded
    ? ui("確認を終了して戻る", "Finish and return")
    : ui("出庫してホームへ戻る", "Depart and return home");
}

/** YOLO検知と本人の回答が一致した場合だけ、案内を終了して駐車位置を残す。 */
function confirmOwnParking() {
  const check = state.arrivalCheck;
  const space = state.recommendedSpace;
  if (!check?.confirmed || state.currentScreen !== "result"
      || state.searchOutcome !== "found" || !space
      || check.uid !== space.uid || check.facilityId !== state.selectedFacility?.id) return false;
  if (window.parkingSafety && !window.parkingSafety.guardOperation()) return false;
  const recorded = check.recorded === true;
  state.parkedSpace = { ...space, occupancyStatus: "occupied", isOccupied: true };
  state.currentSpaces = state.currentSpaces.map(item =>
    item.uid === space.uid ? state.parkedSpace : item);
  // 録画は実際の駐車位置ではないので端末に駐車位置として保存しない。
  if (!recorded) saveParkedSession(space);
  state.autoProximityArmed = false;
  state.proximitySearchRunning = false;
  state.autoTriggeredFacilityId = null;
  state.arrivalCheck = null;
  window.parkingSafety?.stop?.(ui("駐車位置を記録し、案内を終了しました。", "Parking recorded. Guidance ended."));
  cancelSpeech();
  if (parkedSpaceNumber) parkedSpaceNumber.textContent = space.id;
  if (parkedFacilityName) parkedFacilityName.textContent = getFacilityDisplayName(state.selectedFacility);
  showScreen("parked");
  updateParkedScreenCopy();
  // 同じマップを専用画面へ移すため、位置・縮尺や建物入口が保持される。
  if (parkedMapSlot && parkingMapSection) parkedMapSlot.append(parkingMapSection);
  renderParkingMap(state.currentSpaces, space, state.currentLayout);
  if (state.voiceEnabled) {
    if (["ja-JP", "en-US", "en-GB"].includes(getGuidanceSpeechLocale())) {
      // 録画利用時も同一の完了台本を使用し、言語別の音声を選ぶ。
      speakPreparedScript("parking_completed", {}, { userGesture: true });
    } else {
      speakText(ui("駐車完了を記録しました。出庫時は出庫ボタンを押してください。",
        "Parking recorded. Tap Departure when you leave."), { userGesture: true });
    }
  }
  return true;
}

/** 他車だった場合は、検知済みの区画を除外して最新空き枠を再検索する。 */
function rejectOtherCar() {
  const check = state.arrivalCheck;
  if (!check?.confirmed || state.currentScreen !== "result"
      || check.uid !== state.recommendedSpace?.uid
      || check.facilityId !== state.selectedFacility?.id) return false;
  if (window.parkingSafety && !window.parkingSafety.guardOperation()) return false;
  const excludedUid = check.uid;
  state.arrivalCheck = null;
  if (parkingArrivalPanel) parkingArrivalPanel.hidden = true;
  state.searchSequence += 1;
  void runSpaceSearch(null, { fromRetry: true, excludedSpaceUid: excludedUid });
  return true;
}

parkingArrivalConfirm?.addEventListener("click", confirmOwnParking);
parkingArrivalOther?.addEventListener("click", rejectOtherCar);
function departParkedLocation() {
  if (state.currentScreen !== "parked" || !state.parkedSpace) return false;
  if (window.parkingSafety && !window.parkingSafety.guardOperation()) return false;
  // 出庫を本人が明示してから位置図を破棄し、ホームへ戻る。
  endGuidance();
  return true;
}
parkedDepartureButton?.addEventListener("click", departParkedLocation);

/* =========================================================
   施設一覧・絞り込み・距離
   ========================================================= */

/** 選択肢を作り直し、指定した値を反映する。 */
function setSelectOptions(select, items, defaultLabel, selectedValue = "") {
  select.replaceChildren(new Option(defaultLabel, ""));
  items.forEach(([value, label]) => select.add(new Option(label, value)));
  select.value = selectedValue;
}

/** 空値を除き、施設データの値を日本語順で返す。 */
function getDistinctValues(facilities, key) {
  return [...new Set(facilities.map((facility) => facility[key]).filter(Boolean))].sort(
    (first, second) => first.localeCompare(second, "ja"),
  );
}

/** 研究対象施設から絞り込み項目を作る。 */
function initializeFilters() {
  setSelectOptions(
    prefectureFilter,
    REGION_PREFECTURES.map((value) => [value, value]),
    ui("すべての都道府県", "All prefectures"),
    state.filters.prefecture,
  );
  const cities = REGION_MUNICIPALITIES[state.filters.prefecture] || [];
  if (!cities.includes(state.filters.municipality)) state.filters.municipality = "";
  if (municipalityFilter) {
    setSelectOptions(municipalityFilter, cities.map(value => [value, value]), ui("すべての市町村", "All municipalities"), state.filters.municipality);
    municipalityFilter.disabled = !cities.length;
  }
  setSelectOptions(
    categoryFilter,
    Object.entries(isEnglish() ? CATEGORY_LABELS_EN : CATEGORY_LABELS),
    ui("すべてのカテゴリ", "All categories"),
    state.filters.category,
  );
}

/** 現在の絞り込み条件に一致する施設を返す。 */
function getFilteredFacilities() {
  const normalized = text => text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g,"");
  const query=normalized(facilityQuery.value || "");
  return FACILITIES.filter((facility) =>
    (!query || normalized([getFacilityDisplayName(facility),facility.name,facility.address,facility.municipality].join(" ")).includes(query)) &&
    Object.entries(state.filters).every(
      ([key, value]) => !value || (key === "municipality" ? regionMunicipality(facility) : facility[key]) === value,
    ),
  );
}

/** 緯度経度から直線距離をkmで求める。 */
function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const earthRadiusKm = 6371;
  const toRadians = (degree) => (degree * Math.PI) / 180;
  const latitudeDifference = toRadians(lat2 - lat1);
  const longitudeDifference = toRadians(lon2 - lon1);
  const startLatitude = toRadians(lat1);
  const endLatitude = toRadians(lat2);

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(startLatitude) *
      Math.cos(endLatitude) *
      Math.sin(longitudeDifference / 2) ** 2;

  const clampedA = Math.min(1, Math.max(0, a));
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
}

/** 自宅テスト用の正確な座標は、このブラウザー端末内だけに保持する。 */
function readPrivateTestCoordinate(facility = state.selectedFacility) {
  try {
    const saved = JSON.parse(localStorage.getItem(privateTestStorageKey(facility)) ?? "null");
    if (!saved || !Number.isFinite(saved.latitude) || !Number.isFinite(saved.longitude)) {
      return null;
    }
    return {
      latitude: saved.latitude,
      longitude: saved.longitude,
      accuracy: Number.isFinite(saved.accuracy) ? saved.accuracy : null,
      savedAt: saved.savedAt ?? null,
      source: "端末内テスト地点",
    };
  } catch {
    return null;
  }
}

/** 現在のGPS位置を公開せず端末内だけへ保存する。 */
function savePrivateTestCoordinate(location) {
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    return false;
  }
  try {
    localStorage.setItem(privateTestStorageKey(state.selectedFacility), JSON.stringify({
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: Number.isFinite(location.accuracy) ? location.accuracy : null,
      savedAt: new Date().toISOString(),
    }));
    return true;
  } catch {
    return false;
  }
}

function clearPrivateTestCoordinate() {
  try {
    localStorage.removeItem(privateTestStorageKey(state.selectedFacility));
  } catch {
    /* 保存領域を利用できない環境では何もしない。 */
  }
}

/** 自宅テスト用の端末内登録状態を条件画面へ反映する。 */
function updatePrivateTestLocationPanel() {
  const isPrivateTest = isPrivateTestFacility(state.selectedFacility);
  if (privateTestLocationPanel) privateTestLocationPanel.hidden = !isPrivateTest;
  if (!isPrivateTest || !privateTestLocationStatus) return;
  if (privateTestLocationTitle) privateTestLocationTitle.textContent = ui(
    `${getFacilityDisplayName(state.selectedFacility)}：実験地点（現在地）`,
    `Test location (current position): ${getFacilityDisplayName(state.selectedFacility)}`,
  );
  const saved = readPrivateTestCoordinate(state.selectedFacility);
  if (!saved) {
    privateTestLocationStatus.textContent = ui(
      state.pendingPrivateTestCalibration
        ? "位置情報を取得中です。取得できしだい、この端末へテスト地点を登録します。"
        : "テスト地点はまだ登録されていません。",
      state.pendingPrivateTestCalibration
        ? "Getting your location. The test point will be saved on this device when a valid position is available."
        : "The test location has not been saved on this device.",
    );
    return;
  }

  const accuracyText = Number.isFinite(saved.accuracy)
    ? ui(` / 登録時精度 約${Math.round(saved.accuracy)}m`, ` / accuracy about ${Math.round(saved.accuracy)} m`)
    : "";
  privateTestLocationStatus.textContent = ui(
    `テスト地点をこの端末に登録済みです${accuracyText}。正確な座標は外部へ送信しません。`,
    `Test point saved on this device${accuracyText}. The exact coordinate is not uploaded.`,
  );
}

/**
 * 固定座標がない新規候補は、管理画面と同じ国土地理院住所検索で補完する。
 * 取得値はページ内メモリだけに保持し、施設マスター自体は書き換えない。
 */
async function ensureFacilityCoordinate(facility) {
  if (!facility || isPrivateTestFacility(facility)) {
    return getFacilityCoordinate(facility);
  }

  const existing = getFacilityCoordinate(facility);
  if (existing) return existing;

  if (state.resolvingFacilityCoordinates.has(facility.id)) {
    return state.resolvingFacilityCoordinates.get(facility.id);
  }

  const address = String(facility.address ?? "").trim();
  if (facility.locationVerified !== true || !address) {
    return null;
  }

  const task = (async () => {
    try {
      const response = await fetch(
        `https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(address)}`,
        { cache: "no-store" },
      );
      if (!response.ok) return null;

      const data = await response.json();
      const candidates = Array.isArray(data) ? data : (data.features ?? []);
      const coordinates = candidates[0]?.geometry?.coordinates;
      const longitude = Number(coordinates?.[0]);
      const latitude = Number(coordinates?.[1]);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

      const resolved = {
        latitude,
        longitude,
        source: "確認済み住所から国土地理院住所検索",
      };
      state.resolvedFacilityCoordinates.set(facility.id, resolved);
      updateFacilityDistances();
      if (state.selectedFacility?.id === facility.id) {
        updateProximityStatus();
        if (state.currentScreen === "waiting") updateWaitingScreen();
      }
      return resolved;
    } catch {
      return null;
    } finally {
      state.resolvingFacilityCoordinates.delete(facility.id);
    }
  })();

  state.resolvingFacilityCoordinates.set(facility.id, task);
  return task;
}

/**
 * 施設の代表座標を取得する。
 *
 * 優先順位：
 * 1. 公式MAP等から固定登録した施設座標
 * 2. 管理画面で確認済み住所から決定し、layout.backgroundへ保存した中心座標
 *
 * 店舗名だけを検索した曖昧な座標は使わない。
 */
function getFacilityCoordinate(facility) {
  if (isPrivateTestFacility(facility)) {
    // 公開住所・管理用航空写真の座標を代用せず、この施設専用の登録地点だけを使う。
    return readPrivateTestCoordinate(facility);
  }

  const resolvedCoordinate = facility?.id
    ? state.resolvedFacilityCoordinates.get(facility.id)
    : null;
  if (resolvedCoordinate) {
    return resolvedCoordinate;
  }

  if (Number.isFinite(facility?.latitude) && Number.isFinite(facility?.longitude)) {
    return {
      latitude: facility.latitude,
      longitude: facility.longitude,
      source: facility.coordinateSource ?? "施設マスター",
    };
  }

  const layout = getFacilityLayout(facility);
  const background = layout?.background;
  if (
    background &&
    ["verified-coordinate", "verified-address", "manual-adjustment", "manual-coordinate"].includes(
      background.locatedBy,
    ) &&
    Number.isFinite(background.centerLat) &&
    Number.isFinite(background.centerLng)
  ) {
    return {
      latitude: background.centerLat,
      longitude: background.centerLng,
      source: background.coordinateSource ?? "管理レイアウト",
    };
  }

  return null;
}

/** 現在地と確認済み施設座標がそろっている場合だけ直線距離を返す。 */
function getFacilityDistance(facility) {
  if (!state.userLocation) {
    return null;
  }

  const coordinate = getFacilityCoordinate(facility);
  if (!coordinate) {
    return null;
  }

  return calculateDistanceKm(
    state.userLocation.latitude,
    state.userLocation.longitude,
    coordinate.latitude,
    coordinate.longitude,
  );
}

/** 施設カード内の距離表示を更新する。 */
function updateFacilityDistance(button, facility) {
  const distance = getFacilityDistance(facility);
  const distanceElement = button.querySelector(".facility-distance");

  if (distance === null) {
    distanceElement.textContent = "";
  } else {
    distanceElement.textContent = facility.isDemo && !state.userLocation
      ? ui(`参考距離 約${distance.toFixed(1)} km`, `Reference distance about ${distance.toFixed(1)} km`)
      : ui(`現在地から直線 約${distance.toFixed(1)} km`, `About ${distance.toFixed(1)} km straight-line from your location`);
  }

  button.setAttribute(
    "aria-label",
    [getFacilityDisplayName(facility), getCategoryLabel(facility.category), distanceElement.textContent, getOccupancyLabel(getFacilityOccupancy(facility))].filter(Boolean).join("、"),
  );
}

function isExample(facility) {
  return facility.isVoiceTest || facility.isRecordedExperiment || facility.isPrivateTest || facility.isDemo || false;
}
function shortName(facility) {
  return ({
    "home-test-001": ui("自宅駐車場","Home parking"),
    "home-video-demo-001": ui("自宅駐車場（録画）","Home parking (recording)"),
    "home-voice-test-001": ui("音声テスト","Voice preview"),
    "ous-main-gate-experiment": ui("岡山理科大学 正門","Okayama University of Science"),
    "nikko-test-001": ui("道の駅日光（録画）","Nikko (recording)"),
  })[facility.id] || getFacilityDisplayName(facility);
}
function updateScopeNotice() {
  const notice=document.querySelector("#guide-scope");
  const facility=state.selectedFacility;
  if(!notice || !facility)return;
  const count=getFacilityLayout(facility)?.objects.filter(o=>o.objectType==="parkingSpace").length||0;
  notice.hidden=false;
  notice.textContent=facility.isVoiceTest ? ui("音声テスト用の画面です。","Voice test only.")
    : isRecordedReplayFacility(facility) ? ui("録画を使った案内です。現在の空き状況とは異なります。","Recorded data, not live availability.")
    : count ? ui(`カメラの監視範囲内（${count}区画）から探します。`,`Searching ${count} spaces in camera coverage.`)
    : ui("現在、空き状況を確認できません。","Availability is currently unknown.");
}

/** 施設一覧を表示する。 */
function renderFacilities() {
  const filtered = getFilteredFacilities();
  const sorted = [...filtered].sort((a,b)=>Number(isExample(a))-Number(isExample(b)));
  facilityQuery.placeholder = ui("施設名・住所で検索","Search by name or address");
  const count=Object.values(state.filters).filter(Boolean).length;
  areaToggle.textContent=ui("絞り込み","Filters")+(count?" ("+count+")":"");
  sortDistanceButton.setAttribute("aria-pressed",String(state.sortByDistance));
  const distanceNotice=document.querySelector("#distance-notice");
  distanceNotice.hidden=!state.sortByDistance||!!state.userLocation;
  distanceNotice.textContent=distanceNotice.hidden?"":ui("近い順に並べるには、設定で現在地の取得を許可してください。","Enable location in settings to sort by distance.");
  resetFiltersButton.disabled=!count && !facilityQuery.value && !state.sortByDistance;
  updateScopeNotice();

  if (state.sortByDistance) {
    sorted.sort((first, second) => {
      const firstDistance = getFacilityDistance(first);
      const secondDistance = getFacilityDistance(second);
      return (firstDistance ?? Infinity) - (secondDistance ?? Infinity);
    });
  }

  facilityList.replaceChildren();
  facilityCount.textContent = isEnglish() ? `${sorted.length} facilities` : `${sorted.length}件`;
  facilityEmpty.hidden = sorted.length > 0;

  sorted.forEach((facility) => {
    const article = document.createElement("article");
    article.className = "facility-row";

    const button = document.createElement("button");
    button.className = "facility-button";
    button.type = "button";
    button.dataset.facilityId = facility.id;

    const main = document.createElement("span");
    main.className = "facility-main";

    const name = document.createElement("span");
    name.className = "facility-name";
    name.textContent = shortName(facility);

    const meta = document.createElement("span");
    meta.className = "facility-meta";
    meta.textContent = [
      facility.prefecture,
      regionMunicipality(facility),
      getCategoryLabel(facility.category),
      facility.operatingStatus === "opening-scheduled" ? "開店予定" : "",
    ]
      .filter(Boolean)
      .join(" / ");

    const distance = document.createElement("span");
    distance.className = "facility-distance";

    const action = document.createElement("span");
    action.className = "facility-action";

    if (facility.operatingStatus === "opening-scheduled") {
      button.disabled = true;
      button.setAttribute("aria-disabled", "true");
      action.textContent = facility.plannedOpen === "2026-11" ? "2026年11月開業予定" : "開業予定";
    } else {
      const occupancy = getFacilityOccupancy(facility);
      action.className = "facility-action facility-availability";
      const badge = document.createElement("span");
      badge.className = `availability-badge availability-${occupancy.level}`;
      // 録画や模擬データの「空き」を現時点の空車と誤認させない。
      const known = ["open","busy","full"].includes(occupancy.level);
      const demo = known && occupancy.simulation && facility.id !== VOICE_TEST_FACILITY_ID && !isRecordedReplayFacility(facility);
      const sampleOnly = (isRecordedReplayFacility(facility) && !(known && occupancy.live)) ||
        facility.id === VOICE_TEST_FACILITY_ID || (occupancy.simulation && !demo);
      badge.textContent = sampleOnly ? (facility.isVoiceTest ? ui("テスト","Test") :
        isRecordedReplayFacility(facility) ? (occupancy.live&&occupancy.total?ui("録画反映中","Recorded live updates"):ui("録画待ち","Recorded · Waiting")) : ui("参考","Sample"))
        : ({rest:ui("休業","Day off"),closed:ui("時間外","Closed"),full:ui("満車","Full"),
          busy:ui("混雑","Busy"),open:ui("空きあり","Available"),unknown:ui("未確認","Unknown")})[occupancy.level];
      if(sampleOnly)badge.className="availability-badge availability-unknown";
      const partlyVerified = !sampleOnly && occupancy.live && occupancy.level === "unknown" && occupancy.available > 0;
      if(partlyVerified){badge.textContent=ui("一部確認済み","Partly verified");badge.classList.add("availability-partial");}
      action.append(badge);
      if(demo){
        const source=document.createElement("small");
        source.textContent=ui(`デモ 残り${occupancy.available}/${occupancy.total}台`,`Demo · ${occupancy.available}/${occupancy.total} free`);
        action.append(source);
      } else if(isRecordedReplayFacility(facility)&&occupancy.live&&occupancy.total){
        const source=document.createElement("small");
        source.textContent=ui(`録画 空き ${occupancy.available} / ${occupancy.total}`,`Recording: ${occupancy.available} / ${occupancy.total} free`);
        action.append(source);
      } else if(partlyVerified){
        const source=document.createElement("small");
        source.textContent=ui(`空き確認済み ${occupancy.available}区画`,`${occupancy.available} confirmed free`);
        action.append(source);
      } else if(!sampleOnly && occupancy.live && occupancy.total && occupancy.level!=="unknown"){
        const source=document.createElement("small");
        source.textContent=ui(`空き ${occupancy.available} / ${occupancy.total}`,`${occupancy.available} of ${occupancy.total} free`);
        action.append(source);
      }
      action.title = getOccupancyLabel(occupancy);
    }

    const hours = document.createElement("span");
    hours.className = "facility-hours";
    const operation = getOperatingStatus(facility,null);
    hours.textContent = operation?.hours ? operation.hours : "";
    main.append(name, meta, hours);
    if (facility.statusNote && !isRecordedReplayFacility(facility) && facility.id !== VOICE_TEST_FACILITY_ID) {
      const status = document.createElement("span");
      status.className = "facility-status";
      status.textContent = facility.statusNote;
      main.append(status);
    }
    main.append(distance);
    button.append(main, action);
    article.append(button);
    facilityList.append(article);
    updateFacilityDistance(button, facility);
  });
}

/** GPS更新時は並び順を変えず、距離表示だけを更新する。 */
function updateFacilityDistances() {
  facilityList.querySelectorAll("[data-facility-id]").forEach((button) => {
    const facility = FACILITIES.find((item) => item.id === button.dataset.facilityId);
    if (facility) {
      updateFacilityDistance(button, facility);
    }
  });
}



/* =========================================================
   管理画面からのクラウドレイアウト取得
   ========================================================= */

// クラウドで削除された施設を過去の通信結果から復活させないよう、同梱分を分離する。
const bundledParkingLayouts = window.PARKING_LAYOUTS ?? {};
let remoteLayoutRequestId = 0;

/** Supabaseに保存された最新レイアウトを読み込み、同梱データより優先する。 */
async function loadRemoteParkingLayouts() {
  const config = window.PARKING_REMOTE_CONFIG ?? {};
  const url = String(config.supabaseUrl ?? "").replace(/\/$/, "");
  const publishableKey = String(config.publishableKey ?? "");
  if (config.enabled !== true || !/^https:\/\//.test(url) || publishableKey.length <= 10) {
    return;
  }

  const requestId = ++remoteLayoutRequestId;
  try {
    const response = await fetch(`${url}/rest/v1/parking_user_layouts?select=facility_id,layout_data,updated_at`, {
      headers: {
        apikey: publishableKey,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      return;
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || requestId !== remoteLayoutRequestId) return;
    const layouts = { ...bundledParkingLayouts };
    rows.forEach((row) => {
      if (row?.facility_id && row.layout_data?.facilityId === row.facility_id
          && Array.isArray(row.layout_data.objects)
          && row.layout_data.objects.every((item) => item && typeof item === "object")) {
        layouts[row.facility_id] = row.layout_data;
      }
    });
    window.PARKING_LAYOUTS = layouts;
    if (state.currentScreen === "facility" && window.ParkingLiveStatus) {
      const ids=Object.keys(layouts).filter(id=>layouts[id].cameraOnly &&
        layouts[id].objects.some(o=>o.objectType==="parkingSpace"));
      void Promise.all(ids.map(id=>window.ParkingLiveStatus.refresh(id))).then(()=>{
        if (requestId === remoteLayoutRequestId && state.currentScreen==="facility") renderFacilities();
      });
    }
    window.ParkingTrafficSafety?.refresh?.();
    renderFacilities();
  } catch {
    /* 通信できない場合は同梱の parking-layouts.js を使う。 */
  }
}


/* =========================================================
   管理用Webアプリのレイアウトデータ連携
   ========================================================= */

/**
 * 管理画面と同じ店舗識別キーを生成する。
 * 店舗差し替え後にSupabaseや静的JSへ旧店舗レイアウトが残っていても、
 * 新店舗へ誤表示しないために使用する。
 */
function getFacilityIdentityKeyForUser(facility) {
  if (!facility) {
    return null;
  }
  return [
    facility.id,
    facility.name,
    facility.address ?? "",
    facility.facilityRevision ?? 1,
  ].join("|");
}

/** facilityId に対応する駐車場レイアウトを返す。 */
function getFacilityLayout(facility) {
  if (!facility || !window.PARKING_LAYOUTS) {
    return null;
  }
  const sharedMapId = facility.id===VIDEO_REPLAY_FACILITY_ID && window.PARKING_LAYOUTS[facility.id]?.cameraOnly
    ? facility.id : facility.layoutId ?? facility.id;
  const layout = window.PARKING_LAYOUTS[sharedMapId];
  // 録画・リアルタイム・音声テストは同一の配置図を参照する。
  // 判定状態は常に facility.id 側で分け、決して流用しない。
  if (!layout || layout.facilityId !== sharedMapId || !Array.isArray(layout.objects)) {
    return null;
  }

  /*
   * revision 2以上は対象店舗そのものを置換したID。
   * identityKeyが一致しない旧店舗レイアウトは使用しない。
   */
  if (Number(facility.facilityRevision) >= 2
      && layout.facilityIdentityKey !== getFacilityIdentityKeyForUser(facility)) {
    return null;
  }

  return layout;
}

/** 案内基準に使用できる建物出入口を取得する。 */
function getGuideEntrance(layout, facility) {
  if (!layout) return null;

  const entrances = layout.objects.filter((object) =>
    object.objectType === "buildingEntrance" &&
    object.publicAccess !== false &&
    Number.isFinite(object.x) &&
    Number.isFinite(object.y),
  );

  const targetBuildingId = state.selectedDestination?.buildingId ?? facility?.targetBuildingId ?? null;
  const targetIds = new Set([targetBuildingId,...(state.selectedDestination?.buildingAliases || [])]);

  if (targetBuildingId) {
    const matching = entrances.filter(
      (entrance) => targetIds.has(entrance.buildingId),
    );
    return matching.find((entrance) => entrance.guideTarget === true)
      ?? matching[0]
      ?? null;
  }

  return entrances.find((entrance) => entrance.guideTarget === true)
    ?? entrances[0]
    ?? null;
}

/** レイアウト上の2点間距離を計算する。 */
function calculateLayoutDistance(space, entrance, layout) {
  if (!space || !entrance) {
    return { score: Infinity, meters: null };
  }

  const centerX = space.x + (Number(space.width) || 0) / 2;
  const centerY = space.y + (Number(space.height) || 0) / 2;
  const pixels = Math.hypot(centerX - entrance.x, centerY - entrance.y);
  const scale = layout?.canvas?.scaleMetersPerPixel;

  return {
    score: pixels,
    meters: Number.isFinite(scale) && scale > 0 ? pixels * scale : null,
  };
}

/** 管理画面から登録された駐車区画を検索用データへ変換する。 */
function createLayoutParkingSpaces(layout, facility) {
  const entrance = getGuideEntrance(layout, facility);

  return layout.objects
    .filter((object) => object.objectType === "parkingSpace")
    .filter((object) => mapDisplay.isGuidableType(object.spaceType ?? "standard"))
    .filter((object) => Number.isFinite(object.x) && Number.isFinite(object.y))
    .map((object, index) => {
      const distance = calculateLayoutDistance(object, entrance, layout);
      const status = object.status ?? "unknown";
      const width = Number(object.width) || 0;
      const height = Number(object.height) || 0;

      return {
        id: mapDisplay.spaceName(object) || object.uid || `区画${index + 1}`,
        uid: object.uid || `space_${index + 1}`,
        number: index + 1,
        isOccupied: status !== "available",
        occupancyStatus: status,
        isWide: object.spaceType === "accessible" || width > height * 0.65,
        spaceType: object.spaceType ?? "standard",
        entranceDistanceMeters: distance.meters,
        distanceScore: distance.score,
        sourceObject: object,
      };
    });
}

/** レイアウト未登録時に動作確認用の12区画を作る。 */
function createDemoParkingSpaces() {
  // 空車・混雑・満車を各1/3で抽選する。実店舗の状況を表す値ではない。
  const level = ["open", "busy", "full"][Math.floor(Math.random() * 3)];
  const availableCount = level === "full" ? 0 : level === "busy"
    ? 1 + Math.floor(Math.random() * 3) : 4 + Math.floor(Math.random() * 9);
  const shuffled = Array.from({ length: 12 }, (_, index) => index + 1);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  const availableNumbers = new Set(shuffled.slice(0, availableCount));
  const typeByNumber = new Map([
    [1, "accessible"],
    [3, "compact"],
    [4, "ev"],
    [7, "accessible"],
    [9, "compact"],
    [10, "ev"],
  ]);

  return Array.from({ length: 12 }, (_, index) => {
    const number = index + 1;
    const distanceMeters = Math.max(20, 82 - number * 5);
    const spaceType = typeByNumber.get(number) ?? "standard";
    return {
      id: `B-${String(number).padStart(2, "0")}`,
      uid: `demo_b_${String(number).padStart(2, "0")}`,
      number,
      isOccupied: !availableNumbers.has(number),
      occupancyStatus: availableNumbers.has(number) ? "available" : "occupied",
      isWide: spaceType === "accessible",
      spaceType,
      entranceDistanceMeters: distanceMeters,
      distanceScore: distanceMeters,
      sourceObject: null,
    };
  });
}

function getDemoParkingSpaces(facility) {
  const id = facility?.id ?? DEMO_FACILITY.id;
  if (!state.demoParkingSpaces.has(id)) {
    state.demoParkingSpaces.set(id, createDemoParkingSpaces());
  }
  // 案内候補の処理から、一覧側の保持データを変更させない。
  return state.demoParkingSpaces.get(id).map((space) => ({ ...space }));
}

/** 日光の過去録画は8区画。現在の映像がないときは全区画を未確認にする。 */
function getRecordedExperimentUnknownSpaces(facility) {
  // The old eight fictional stalls would incorrectly imply that a video
  // covers the whole Nikko parking area. Only real management-map slots
  // may be used for route guidance.
  if (facility?.id === NIKKO_REPLAY_FACILITY_ID) return [];
  const count = Number.isInteger(facility?.researchSpaceCount)
    && facility.researchSpaceCount > 0 && facility.researchSpaceCount <= 100
    ? facility.researchSpaceCount : 8;
  return Array.from({ length: count }, (_, index) => ({
    id: `space_${String(index + 1).padStart(3, "0")}`,
    uid: `space_${String(index + 1).padStart(3, "0")}`,
    number: index + 1,
    isOccupied: true,
    occupancyStatus: "unknown",
    isWide: false,
    spaceType: "standard",
    entranceDistanceMeters: null,
    distanceScore: Infinity,
    sourceObject: null,
  }));
}

/** 基本5種類以外は分類付きセレクトへまとめる。 */
function updateExtendedSpaceTypes(){
  const select=document.querySelector('#extended-space-type');if(!select)return;
  const selected=select.value,groups=new Map();select.replaceChildren();
  for(const [key,preset] of Object.entries(mapDisplay.spacePresets)){
    if(['standard','compact','accessible','ev','priority'].includes(key)||!preset.guidable)continue;
    if(!groups.has(preset.group)){const g=document.createElement('optgroup');g.label=isEnglish()?({'乗用車':'Passenger vehicles','大型車・貨物車':'Large vehicles / trucks','バス':'Buses','二輪・自転車':'Bikes / mobility','優先・配慮':'Priority','充電':'Charging','専用・契約':'Dedicated / permit','荷さばき':'Loading'})[preset.group]||preset.group:preset.group;groups.set(preset.group,g);select.append(g);}
    const option=document.createElement('option');option.value=key;option.textContent=getSpaceTypeLabel(key);groups.get(preset.group).append(option);
  }
  if(selected&&mapDisplay.isGuidableType(selected))select.value=selected;
  select.onchange=()=>{document.querySelector('input[name="spaceType"][value="extended"]').checked=true;};
}

/** 希望条件に合う空き区画を1件選ぶ。 */
function selectRecommendedSpace(spaces, priority, requestedSpaceType = "standard", randomize = false) {
  const availableSpaces = spaces.filter((space) =>
    !space.isOccupied && mapDisplay.isGuidableType(space.spaceType) && space.spaceType === requestedSpaceType,
  );
  if (availableSpaces.length === 0) {
    return null;
  }

  if (randomize) {
    return availableSpaces[Math.floor(Math.random() * availableSpaces.length)];
  }

  if (priority === "near") {
    return [...availableSpaces].sort(
      (first, second) => first.distanceScore - second.distanceScore,
    )[0];
  }

  if (priority === "wide") {
    return availableSpaces.find((space) => space.isWide) ?? availableSpaces[0];
  }

  const nearSpaces = [...availableSpaces].sort(
    (first, second) => first.distanceScore - second.distanceScore,
  );
  return nearSpaces.find((space) => space.isWide) ?? nearSpaces[0];
}

/** オブジェクトの描画サイズを管理画面と同じ保存値から取得する。 */
function getLayoutObjectSize(object) {
  const fallbackSizes = {
    buildingEntrance: [22, 22],
    parkingEntrance: [26, 26],
    noEntry: [26, 26],
    evCharger: [22, 22],
    roadSign: [10, 12],
  };
  const fallback = fallbackSizes[object.objectType] ?? [70, 70];
  return {
    width: Number(object.width) > 0 ? Number(object.width) : fallback[0],
    height: Number(object.height) > 0 ? Number(object.height) : fallback[1],
  };
}

/** 管理画面と同じ中心回転を考慮した外接矩形を返す。 */
function getRotatedObjectBounds(object) {
  const { width, height } = getLayoutObjectSize(object);
  const x = Number(object.x) || 0;
  const y = Number(object.y) || 0;
  const angle = (Number(object.rotation) || 0) * Math.PI / 180;
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const corners = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ].map(([px, py]) => {
    const dx = px - centerX;
    const dy = py - centerY;
    return {
      x: centerX + dx * cosine - dy * sine,
      y: centerY + dx * sine + dy * cosine,
    };
  });
  return {
    minX: Math.min(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxX: Math.max(...corners.map((point) => point.x)),
    maxY: Math.max(...corners.map((point) => point.y)),
  };
}

/**
 * 配置されていない外周余白を利用者画面だけでトリミングする。
 * 保存レイアウト自体は変更しないので管理画面の座標は保持される。
 */
function calculateLayoutCrop(layout, supportedTypes) {
  const canvasWidth = Number(layout.canvas?.width) || 1000;
  const canvasHeight = Number(layout.canvas?.height) || 700;
  const visibleObjects = (layout.objects ?? []).filter((object) =>
    supportedTypes.has(object.objectType));

  if (!visibleObjects.length) {
    return { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
  }

  const bounds = visibleObjects.map(getRotatedObjectBounds);
  const extent=Math.max(Math.max(...bounds.map(b=>b.maxX))-Math.min(...bounds.map(b=>b.minX)),Math.max(...bounds.map(b=>b.maxY))-Math.min(...bounds.map(b=>b.minY)));
  const logicalPadding = Math.max(.001,extent*.04);
  const minX = Math.max(0, Math.min(...bounds.map((item) => item.minX)) - logicalPadding);
  const minY = Math.max(0, Math.min(...bounds.map((item) => item.minY)) - logicalPadding);
  const maxX = Math.min(canvasWidth, Math.max(...bounds.map((item) => item.maxX)) + logicalPadding);
  const maxY = Math.min(canvasHeight, Math.max(...bounds.map((item) => item.maxY)) + logicalPadding);

  return {
    x: minX,
    y: minY,
    width: Math.max(.001, maxX - minX),
    height: Math.max(.001, maxY - minY),
  };
}

/**
 * 案内区画と対象入口の両方が入る範囲を作り、画面と同じ縦横比に広げる。
 * 縦横を同じ倍率にするため、区画・道路の位置や回転は変形しない。
 * 余白は画面上のラベル分を確保する。端の区画でも番号が切れない。
 */
function calculateGuidanceViewport(layout, recommendedSpace, supportedTypes, entrance) {
  const screenWidth = parkingMap.clientWidth || 360;
  const screenHeight = parkingMap.clientHeight || 400;
  const aspect = screenWidth / screenHeight;
  const target = recommendedSpace?.sourceObject;
  const points = target ? [target, ...(entrance ? [entrance] : [])] : [];
  let bounds;
  if (mapViewMode === "focus" && points.length) {
    const boxes = points.map(getRotatedObjectBounds);
    bounds = {
      x: Math.min(...boxes.map((box) => box.minX)),
      y: Math.min(...boxes.map((box) => box.minY)),
      width: Math.max(...boxes.map((box) => box.maxX)) - Math.min(...boxes.map((box) => box.minX)),
      height: Math.max(...boxes.map((box) => box.maxY)) - Math.min(...boxes.map((box) => box.minY)),
    };
  } else {
    bounds = calculateLayoutCrop(layout, supportedTypes);
  }
  const focused=mapViewMode === "focus" && points.length>0;
  const horizontalPadding = focused ? Math.min(80, screenWidth * 0.24) : 18;
  const verticalPadding = focused ? 64 : 44;
  const width = Math.max(.001, bounds.width) / Math.max(0.1, 1 - 2 * horizontalPadding / screenWidth);
  const height = Math.max(.001, bounds.height) / Math.max(0.1, 1 - 2 * verticalPadding / screenHeight);
  const viewWidth = Math.max(width, height * aspect);
  const viewHeight = viewWidth / aspect;
  return {
    x: bounds.x + bounds.width / 2 - viewWidth / 2,
    y: bounds.y + bounds.height / 2 - viewHeight / 2,
    width: viewWidth,
    height: viewHeight,
    scale: screenWidth / viewWidth,
  };
}

let guidanceLabelRects = [];

/** 読める大きさの番号・入口ラベルを、回転させず実際の中心位置に付ける。 */
function appendGuidanceMarker(object, crop, kind, text) {
  const { width, height } = getLayoutObjectSize(object);
  const marker = document.createElement("div");
  marker.className = `guidance-map-marker guidance-map-marker--${kind}`;
  marker.style.left = `${((Number(object.x) + width / 2 - crop.x) / crop.width) * 100}%`;
  marker.style.top = `${((Number(object.y) + height / 2 - crop.y) / crop.height) * 100}%`;
  marker.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "guidance-map-label";
  if (kind === "space") {
    const caption = document.createElement("small");
    caption.textContent = ui("案内先", "Your space");
    const number = document.createElement("strong");
    number.textContent = text;
    label.append(caption, number);
  } else {
    label.textContent = text;
  }
  const bounds = {width:parkingMap.clientWidth || 360,height:parkingMap.clientHeight || 400};
  const anchor = {x:(Number(object.x)+width/2-crop.x)*crop.scale,y:(Number(object.y)+height/2-crop.y)*crop.scale};
  const labelWidth = Math.min(bounds.width-8, kind === "space" ? Math.max(90,Math.min(164,mapDisplay.units(text)*25+20)) : 112);
  const labelHeight = kind === "space" ? 62 : 38;
  const rect = mapDisplay.placeLabel(anchor,labelWidth,labelHeight,guidanceLabelRects,bounds);
  guidanceLabelRects.push(rect);
  label.style.left = `${rect.x-anchor.x}px`;
  label.style.top = `${rect.y-anchor.y}px`;
  label.style.bottom = "auto";
  label.style.width = `${rect.width}px`;
  label.style.height = `${rect.height}px`;
  label.style.transform = "none";
  label.style.setProperty("--guidance-number-size", `${mapDisplay.fitLabel(text,rect.width-20,38,28)}px`);
  marker.append(label);
  parkingMap.append(marker);
}

/** 管理画面の配置を使い、案内に必要な情報を利用者向けに表示する。 */
function renderRegisteredLayout(layout, recommendedSpace) {
  parkingMap.replaceChildren();
  guidanceLabelRects = [];
  parkingMap.className = "parking-map parking-map--layout";
  parkingMapTitle.textContent = ui("駐車場マップ", "Parking map");

  if (renderedMap?.layout !== layout || renderedMap?.space?.uid !== recommendedSpace?.uid) {
    mapViewMode = "focus";
  }
  renderedMap = { layout, space: recommendedSpace };
  mapViewControls.hidden = false;
  mapFocusButton.textContent = ui("案内先を拡大", "Focus on space");
  mapOverviewButton.textContent = ui("全体を見る", "Show overview");
  mapFocusButton.setAttribute("aria-pressed", String(mapViewMode === "focus"));
  mapOverviewButton.setAttribute("aria-pressed", String(mapViewMode === "overview"));

  const polygonTypes = new Set([
    "parkingLot",
    "excludedParkingLot",
    "building",
    "road",
    "nationalRoad",
    "prefecturalRoad",
    "publicRoad",
  ]);

  const supportedTypes = new Set(mapDisplay.types);

  const entrance = state.guideEntrance;
  const crop = calculateGuidanceViewport(layout, recommendedSpace, supportedTypes, entrance);
  parkingMap.removeAttribute("style");
  parkingMap.dataset.cropped = "true";
  parkingMap.dataset.viewMode = mapViewMode;
  parkingMap.setAttribute("aria-label", ui(
    `駐車場マップ。案内先 ${recommendedSpace?.id ?? ""}。${entrance ? "対象の店舗入口を表示しています。" : "案内対象の入口は未登録です。"}`,
    `Parking map. Your space: ${recommendedSpace?.id ?? ""}. ${entrance ? "The destination entrance is shown." : "No destination entrance is registered."}`,
  ));

  const visibleSpaceStates = new Map(state.currentSpaces.map(space => [space.uid, space.occupancyStatus]));
  const videoPhaseLabels = {
    available: ui("空き", "Available"),
    parking_in: ui("駐車中", "Parking in"),
    stopped: ui("停車中", "Stopped"),
    exiting: ui("出庫中", "Exiting"),
    unknown: ui("確認中", "Checking"),
  };
  const visibleSpacePhases = new Map(state.currentSpaces.map(space => [space.uid, space.occupancyPhase]));
  layout.objects
    .filter((object) => supportedTypes.has(object.objectType))
    .forEach((object) => {
      const displayStatus = object.objectType === "parkingSpace"
        ? visibleSpaceStates.get(object.uid) ?? object.status : object.status;
      const item = document.createElement("div");
      item.className = `map-object map-object--${object.objectType}`;
      item.dataset.objectType = object.objectType;
      item.dataset.screenScale = String(crop.scale);
      /*
       * 管理画面と同じ仕様：x/y は常にオブジェクト外接矩形の左上。
       * 小型設備も中心座標へ変換せず、同じwidth/height/rotationを比率縮小する。
       */
      item.style.left = `${(((Number(object.x) || 0) - crop.x) / crop.width) * 100}%`;
      item.style.top = `${(((Number(object.y) || 0) - crop.y) / crop.height) * 100}%`;

      const { width: objectWidth, height: objectHeight } = getLayoutObjectSize(object);
      const hasSize = Number.isFinite(objectWidth) && Number.isFinite(objectHeight)
        && objectWidth > 0 && objectHeight > 0;

      if (hasSize) {
        item.style.width = `${(objectWidth / crop.width) * 100}%`;
        item.style.height = `${(objectHeight / crop.height) * 100}%`;
        item.style.transform = `rotate(${Number(object.rotation) || 0}deg)`;

        if (polygonTypes.has(object.objectType)) {
          const points = Array.isArray(object.polygonPoints) && object.polygonPoints.length >= 3
            ? object.polygonPoints
            : [
                { x: 0, y: 0 },
                { x: objectWidth, y: 0 },
                { x: objectWidth, y: objectHeight },
                { x: 0, y: objectHeight },
              ];

          item.classList.add("map-object--polygon");
          const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          svg.classList.add("user-polygon-shape");
          svg.setAttribute("viewBox", `0 0 ${objectWidth} ${objectHeight}`);
          svg.setAttribute("preserveAspectRatio", "none");
          const polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
          polygon.classList.add("user-polygon-fill");
          polygon.setAttribute("points", points.map((point) => `${point.x},${point.y}`).join(" "));
          svg.append(polygon);
          item.append(svg);
        }
      }

      if (object.objectType === "roadSign") mapDisplay.appendSign(item,object);
      if (object.objectType === "pavementMarking") mapDisplay.appendPavement(item,object);
      if (mapDisplay.roads.has(object.objectType)) {
        mapDisplay.appendRoute(item,object,layout);
        mapDisplay.appendSurface(item,object,layout);
      }
      const appendLabel = (text) => {
        if (!text) return;
        const label = document.createElement("span");
        label.className = "map-object-label";
        label.textContent = text;
        mapDisplay.applyTypography(item,{...object,name:text},crop.scale);
        label.title = text;
        label.style.position = "absolute";
        label.style.inset = "10%";
        label.style.transform = "none";
        item.append(label);
      };

      if (object.objectType === "parkingSpace") {
        item.dataset.spaceType = object.spaceType ?? "standard";
        item.dataset.markingStyle = object.markingStyle ?? "uShape";
        item.style.setProperty("--space-line-color", object.markingColor ?? "#ffffff");
        item.style.setProperty("--space-line-width", `${Math.max(.2,(Number(object.markingWidth)||.35)*crop.scale)}px`);
        item.style.setProperty("--map-number-color", "var(--color-text)");
        mapDisplay.appendParking(item,object);

        mapDisplay.appendType(item,object);
        const displayNumber = [mapDisplay.displayGroupName(object),mapDisplay.spaceNumber(object)].filter(Boolean).join("\n");
        mapDisplay.applyTypography(item,object,crop.scale);
        if (object.uid !== recommendedSpace?.uid && objectWidth*crop.scale >= 6) {
          const numberMark=document.createElement("span");numberMark.className="space-number-mark";numberMark.textContent=displayNumber;numberMark.setAttribute("aria-hidden","true");item.append(numberMark);
        }

        const isRecommended = object.uid === recommendedSpace?.uid;
        const isParked = state.currentScreen === "parked" && state.parkedSpace?.uid === object.uid;
        const isOccupied = !mapDisplay.isGuidableType(object.spaceType ?? "standard") || displayStatus !== "available";
        item.classList.toggle("is-occupied", isOccupied);
        item.classList.toggle("is-blocked", displayStatus === "blocked");
        item.classList.toggle("is-recommended", isRecommended && (!isOccupied || isParked));
        item.classList.toggle("is-parked", isParked);
        const cameraOutside = state.selectedFacility?.id === NIKKO_REPLAY_FACILITY_ID
          && object.cameraCoverage === "outside";
        const phase = !cameraOutside && isRecordedReplayFacility(state.selectedFacility)
          ? visibleSpacePhases.get(object.uid) : null;
        if (cameraOutside || (phase && videoPhaseLabels[phase])) {
          const phaseTag = document.createElement("span");
          phaseTag.className = "replay-phase-badge";
          phaseTag.dataset.phase = cameraOutside ? "outside" : phase;
          phaseTag.textContent = cameraOutside ? ui("カメラ外", "Outside camera") : videoPhaseLabels[phase];
          phaseTag.setAttribute("aria-hidden", "true");
          item.append(phaseTag);
          item.dataset.replayPhase = cameraOutside ? "outside" : phase;
        }
        item.setAttribute("role", "listitem");
        item.setAttribute(
          "aria-label",
          `${mapDisplay.displaySpaceName(object) || ui("区画","Space")}、${isParked ? ui("自分の駐車位置","Your parked space") : cameraOutside ? ui("カメラ範囲外・空き未確認","Outside camera · availability unknown") : phase && videoPhaseLabels[phase] ? videoPhaseLabels[phase] : isRecommended && !isOccupied ? ui("案内先","Destination") : displayStatus === "occupied" ? ui("使用中","Occupied") : displayStatus === "blocked" ? ui("障害物あり","Blocked") : displayStatus === "unavailable" ? ui("利用不可","Unavailable") : isOccupied ? ui("未確認","Unknown") : ui("空き","Available")}`,
        );
      } else if (object.objectType === "buildingEntrance") {
        mapDisplay.appendEntrance(item,object);
        // 非公開入口は利用者の入口表示から除く。対象入口だけに大きいラベルを付ける。
        if (object.publicAccess === false) return;
        item.setAttribute("aria-label", mapDisplay.displayName(object) || ui("建物入口", "Building entrance"));
        item.classList.toggle("is-guide-entrance", object.uid === entrance?.uid);
      } else if (object.objectType === "parkingEntrance") {
        mapDisplay.appendEntrance(item,object);
        const accessLabel = object.accessType === "entrance"
          ? ui("入口", "Entrance")
          : object.accessType === "exit"
            ? ui("出口", "Exit")
            : ui("出入口", "Access");
        const defaultNames = new Set(["駐車場入口", "駐車場出口", "駐車場出入口", "Parking entrance", "Parking exit", "Parking access"]);
        const customName = mapDisplay.displayName(object).trim();
        appendLabel(customName && !defaultNames.has(customName)
          ? `${accessLabel}｜${customName}`
          : ui(`駐車場${accessLabel}`, `Parking ${accessLabel.toLowerCase()}`));
        item.dataset.accessType = object.accessType ?? "both";
      } else if (object.objectType === "road") {
        if (object.trafficDirection === "oneWay") {
          item.setAttribute("aria-label", ui("一方通行", "One way"));
          item.dataset.trafficDirection = "oneWay";
        }
      } else if (object.objectType === "noEntry") {
        mapDisplay.appendSign(item,{...object,signType:"noEntry"});
        item.setAttribute("aria-label",ui("進入禁止","No entry"));
      } else if (object.objectType === "evCharger") {
        appendLabel(mapDisplay.displayName(object) || "EV充電");
      } else if (["stopLine", "speedBump", "cartCorral", "bicycleParking",
        "motorcycleParking", "loadingZone", "parkingLot"].includes(object.objectType)) {
        // 形状を残し、管理用の名称・コピー名は利用者マップへ表示しない。
      } else if (object.objectType === "building") {
        appendLabel(mapDisplay.displayName(object) || ui("建物","Building"));
      } else if (object.objectType === "roadSign") {
        item.setAttribute("aria-label",mapDisplay.displayName(object) || "道路標識");
      } else if (object.objectType === "excludedParkingLot") {
        appendLabel(mapDisplay.displayName(object) || "対象外駐車場");
      } else if (object.objectType === "nationalRoad") {
        if (!object.routeNumber) appendLabel(mapDisplay.displayName(object) || "国道");
      } else if (object.objectType === "prefecturalRoad") {
        if (!object.routeNumber) appendLabel(mapDisplay.displayName(object) || "県道");
      } else if (object.objectType === "publicRoad") {
        appendLabel(mapDisplay.displayName(object) || "公道");
      }

      parkingMap.append(item);
      // 建物名称の領域を予約し、案内ラベルが名称を隠さないようにする。
      if (object.objectType === "building" && item.querySelector(".map-object-label")) {
        const labelBounds = item.querySelector(".map-object-label").getBoundingClientRect?.();
        const mapBounds = parkingMap.getBoundingClientRect?.();
        if (labelBounds?.width > 0 && mapBounds) guidanceLabelRects.push({
          x: labelBounds.left-mapBounds.left, y: labelBounds.top-mapBounds.top,
          width: labelBounds.width, height: labelBounds.height,
        });
      }
    });
  if (recommendedSpace?.sourceObject) {
    const object = recommendedSpace.sourceObject;
    appendGuidanceMarker(object, crop, "space", mapDisplay.displaySpaceName(object) || recommendedSpace.id);
  }
  if (entrance) {
    appendGuidanceMarker(entrance, crop, "entrance", ui("店舗入口", "Store entrance"));
  }

}

/** レイアウト未登録時の研究用区画図を表示する。 */
function renderDemoParkingMap(spaces, recommendedSpace) {
  renderedMap = null;
  mapViewControls.hidden = true;
  delete parkingMap.dataset.viewMode;
  delete parkingMap.dataset.cropped;
  parkingMap.setAttribute("aria-label", ui("参考の駐車区画", "Sample parking spaces"));
  parkingMap.replaceChildren();
  parkingMap.className = "parking-map parking-map--demo";
  parkingMap.removeAttribute("style");
  parkingMapTitle.textContent = ui("参考の駐車場マップ", "Sample parking map");

  spaces.forEach((space) => {
    const item = document.createElement("div");
    const isRecommended = space.id === recommendedSpace.id;
    let status = "空き";

    item.className = "parking-space";
    if (space.isOccupied) {
      item.classList.add("is-occupied");
      status = "使用中";
    }
    if (isRecommended) {
      item.classList.add("is-recommended");
      if (state.currentScreen === "parked") item.classList.add("is-parked");
      status = state.currentScreen === "parked" ? "駐車位置" : "案内先";
    }

    item.innerHTML = '<span class="parking-space-number"></span><span class="parking-space-state"></span>';
    item.querySelector(".parking-space-number").textContent = space.id;
    item.querySelector(".parking-space-state").textContent = status;
    item.setAttribute("role", "listitem");
    item.setAttribute("aria-label", `${space.id}、${status}`);
    parkingMap.append(item);
  });
}

/** 登録レイアウトがあれば実マップ、なければデモ図を表示する。 */
function renderParkingMap(spaces, recommendedSpace, layout) {
  if (layout && spaces.some((space) => space.sourceObject)) {
    renderRegisteredLayout(layout, recommendedSpace);
  } else {
    renderDemoParkingMap(spaces, recommendedSpace);
  }
}

/** 表示範囲の変更は検索や空き状況の更新を行わず、現在の案内先を維持する。 */
function setMapViewMode(mode) {
  if (!renderedMap) return;
  mapViewMode = mode;
  renderRegisteredLayout(renderedMap.layout, renderedMap.space);
}
mapFocusButton.addEventListener("click", () => setMapViewMode("focus"));
mapOverviewButton.addEventListener("click", () => setMapViewMode("overview"));

// スマホの回転・文字拡大・非表示画面からの復帰でも同じ縦横倍率で再配置する。
if ("ResizeObserver" in window) {
  let mapResizeFrame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(mapResizeFrame);
    mapResizeFrame = requestAnimationFrame(() => {
      if (renderedMap && parkingMap.clientWidth && parkingMap.clientHeight) {
        renderRegisteredLayout(renderedMap.layout, renderedMap.space);
      }
    });
  });
  observer.observe(parkingMap);
}

/* =========================================================
   画面遷移・検索
   ========================================================= */

/** 指定した4画面（施設・条件・待機・区画）のうち1画面だけを表示する。 */
function showScreen(screenName, options = {}) {
  const { addHistory = true, moveFocus = true } = options;
  if (screenName !== "result") window.ParkingLiveStatus?.stop();
  if (!SCREEN_ORDER.includes(screenName)) {
    return;
  }

  if (screenName !== state.currentScreen && screenName !== "result") {
    state.searchRequestId += 1;
    cancelSpeech();
  }
  if (state.currentScreen === "voice-test"
      && !["voice-test", "voice-test-complete"].includes(screenName)) {
    state.voiceTestRun = null; // 前画面へ戻った後の遅延通知を破棄する。
  }
  if (screenName === "facility" || screenName === "condition" || screenName === "parked") {
    state.autoProximityArmed = false;
    state.autoTriggeredFacilityId = null;
  }

  document.querySelectorAll("[data-screen]").forEach((screen) => {
    screen.hidden = screen.dataset.screen !== screenName;
  });

  state.currentScreen = screenName;
  if (typeof CustomEvent === "function") window.dispatchEvent?.(new CustomEvent("parking:screenchange", { detail: { screen: screenName } }));
  window.ParkingTrafficSafety?.refresh?.();
  if (["facility", "condition"].includes(screenName)) {
  }
  if (screenName === "facility") {
    renderFacilities();
  }

  if (addHistory) {
    window.history.pushState({ screen: screenName }, "", `#${screenName}`);
  }

  window.scrollTo({ top: 0, behavior: "auto" });
  if (moveFocus && !document.querySelector("#driving-dialog")?.open) {
    document.querySelector(`#${screenName}-title`)?.focus();
  }
}

/** 保存レイアウトの店舗情報を優先し、旧データの建物IDも維持する。 */
function getFacilityDestinations(facility = state.selectedFacility) {
  const saved=getFacilityLayout(facility)?.destinations;
  return (Array.isArray(saved)?saved:facility?.destinations || []).filter(d=>d && typeof d.id==="string" && typeof d.name==="string");
}
function getOperatingStatus(facility=state.selectedFacility, destination=state.selectedDestination) {
  // 音声の試験中に共通マップの店舗営業時間でテストを遮らない。
  if (facility?.id === VOICE_TEST_FACILITY_ID) return { closed: false, preOpening: false, hours: "音声テストはいつでも利用できます" };
  if(isRecordedReplayFacility(facility))return {closed:false,preOpening:false,hours:ui("録画実演（現在の営業時間とは独立）","Recorded demo (not current opening hours)")};
  const site=getFacilityLayout(facility)?.operations || facility?.operations;
  const siteStatus=window.ParkingOperations?.operating(site);
  if(siteStatus?.closed || !destination?.operations)return siteStatus;
  return window.ParkingOperations?.operating(destination.operations);
}
let lastClosingAnnouncementKey="";
function getClosingAnnouncementKey() {
  const operation=getOperatingStatus();
  return operation?.closingSoon?`${state.selectedFacility?.id}:${state.selectedDestination?.id||""}:${operation.closingKey}`:"";
}
function announceClosingTimeIfNeeded() {
  if(document.hidden || !state.voiceEnabled || !["waiting","result"].includes(state.currentScreen))return false;
  const key=getClosingAnnouncementKey();
  if(!key || key===lastClosingAnnouncementKey || window.speechSynthesis?.speaking)return false;
  const locale = getGuidanceSpeechLocale();
  const spoken = (locale === "ja-JP" || /^en(?:-|$)/i.test(locale)) && window.ParkingVoiceGuideScripts
    ? speakPreparedScript("closing_soon")
    : speakText(getClosingAnnouncement());
  if(spoken)lastClosingAnnouncementKey=key;
  return spoken;
}
function getClosingAnnouncement(locale=getGuidanceSpeechLocale()) {
  if(!getOperatingStatus()?.closingSoon)return "";
  const messages={"ja-JP":"閉店まで1時間以内です。ご利用時間にご注意ください。", "en-US":"This destination closes within one hour. ","en-GB":"This destination closes within one hour. ","zh-CN":"目的地将在一小时内结束营业。", "ko-KR":"목적지가 한 시간 이내에 영업을 종료합니다. ","es-ES":"Este destino cierra en menos de una hora. "};
  return messages[locale] || messages["en-US"];
}
function updateDestinationCards() {
  const host=document.querySelector("#destination-cards");if(!host)return;
  host.replaceChildren();
  for(const destination of getFacilityDestinations()){
    const status=getOperatingStatus(state.selectedFacility,destination);
    const button=document.createElement("button");button.type="button";button.className="destination-card";
    button.dataset.destinationId=destination.id;
    button.setAttribute("aria-pressed",String(state.selectedDestination?.id===destination.id));
    const name=document.createElement("strong");name.textContent=isEnglish()?(destination.nameEn||destination.name):destination.name;
    const hours=document.createElement("span");hours.textContent=status?.hours || ui("営業時間未登録","Hours not provided");
    const detail=document.createElement("small");detail.textContent=status?.closureKind==="rest"?ui("休：定休日・臨時休業","Day off / temporarily closed"):status?.preOpening?ui("閉：開店前（案内可能）","Closed before opening · early guidance available"):status?.closed?ui("閉：営業時間外","Closed outside opening hours"):status?.closingSoon?ui("閉店まで1時間以内","Closes within one hour"):status?.unknown?ui("営業時間未確認","Hours unverified"):ui("営業中","Open");
    button.append(name,hours,detail);
    button.onclick=()=>{destinationSelect.value=destination.id;saveSelectedDestination();updateDestinationCards();};
    host.append(button);
  }
}

/** 複合施設だけ目的店舗選択を表示する。 */
function updateDestinationPanel() {
  const facility = state.selectedFacility;
  const destinations = getFacilityDestinations(facility);
  const isCompound = destinations.length > 0;

  destinationFieldset.hidden = !isCompound;
  destinationSelect.required = isCompound;
  destinationSelect.replaceChildren(
    new Option(ui("目的店舗を選択", "Select a destination store"), ""),
  );

  destinations.forEach((destination) => {
    destinationSelect.add(new Option(destination.name, destination.id));
  });

  if (isCompound && state.selectedDestination
      && destinations.some((item) => item.id === state.selectedDestination.id)) {
    state.selectedDestination = destinations.find(item=>item.id===state.selectedDestination.id);
    destinationSelect.value = state.selectedDestination.id;
  } else {
    state.selectedDestination = null;
    destinationSelect.value = "";
  }
  updateDestinationCards();
}

/** 現在のプルダウンから目的店舗を状態へ反映する。 */
function saveSelectedDestination() {
  const destinations = getFacilityDestinations();
  state.selectedDestination = destinations.find(
    (destination) => destination.id === destinationSelect.value,
  ) ?? null;
  if (state.selectedDestination) {
    preloadPreparedStoreName(state.selectedDestination.nameReading || state.selectedDestination.name);
    preloadPreparedGuidanceClips();
  }
}

function updateRandomGuidanceNote() {
  if (!randomGuidanceNote || !state.selectedFacility) return;
  const random = RANDOM_GUIDANCE_FACILITY_IDS.has(state.selectedFacility.id);
  randomGuidanceNote.hidden = !random;
  if (random) {
    randomGuidanceNote.textContent = ui(
      "研究用：空き区画からランダムに案内します。",
      `For ${getFacilityDisplayName(state.selectedFacility)}, this prototype selects one matching available space at random.`,
    );
  }
}

/** Google Maps検索URLを施設情報から生成する。 */
function getFacilityGoogleMapsUrl(facility) {
  if (!facility) return null;

  if (isPrivateTestFacility(facility)) {
    const coordinate = readPrivateTestCoordinate(facility);
    if (!coordinate) return null;
    const query = `${coordinate.latitude},${coordinate.longitude}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  const address = String(facility.address ?? "").trim();
  const destination = state.selectedDestination?.name;
  const query = [
    destination || getFacilityDisplayName(facility),
    address,
  ].filter(Boolean).join(" ");
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** 自動案内の待機画面へ施設情報・条件・Google Mapsリンクを反映する。 */
function updateWaitingScreen() {
  const facility = state.selectedFacility;
  if (!facility) return;

  waitingFacilityName.textContent = getFacilityDisplayName(facility);
  waitingFacilityAddress.textContent = isPrivateTestFacility(facility)
    ? ui(
        "この端末で設定する場所（施設の住所ではありません）",
        "Location set on this device (not the facility address)",
      )
    : (facility.address || ui("住所未登録", "Address not registered"));
  waitingSpaceType.textContent = getSpaceTypeLabel(state.requestedSpaceType);
  waitingPriority.textContent = RANDOM_GUIDANCE_FACILITY_IDS.has(facility.id)
    ? ui("おまかせ", "Suggested")
    : getPriorityLabel(state.selectedPriority);
  const destinationName = getSelectedDestinationName();
  waitingDestinationRow.hidden = !destinationName;
  waitingDestinationName.textContent = destinationName ?? "";

  const mapsUrl = getFacilityGoogleMapsUrl(facility);
  if (mapsUrl) {
    waitingGoogleMapsLink.href = mapsUrl;
    waitingGoogleMapsLink.hidden = false;
  } else {
    waitingGoogleMapsLink.removeAttribute("href");
    waitingGoogleMapsLink.hidden = true;
  }
  waitingGoogleMapsNote.hidden = !isPrivateTestFacility(facility) || !mapsUrl;
}

/** 条件画面と待機画面へ同じ接近状態を表示する。 */
function setProximityMessage(message) {
  if (proximityStatus) proximityStatus.textContent = message;
  if (waitingProximityStatus) waitingProximityStatus.textContent = message;
}

/** 条件画面の入力内容を検索状態へ保存する。 */
function saveSearchConditions() {
  const checkedPriority = conditionForm.querySelector('input[name="priority"]:checked');
  const checkedSpaceType = conditionForm.querySelector('input[name="spaceType"]:checked');
  state.selectedPriority = checkedPriority?.value ?? "balanced";
  const selectedType = checkedSpaceType?.value === "extended"
    ? document.querySelector('#extended-space-type')?.value : checkedSpaceType?.value;
  state.requestedSpaceType = mapDisplay.isGuidableType(selectedType) ? selectedType : "standard";
  state.voiceEnabled = voiceEnabledInput?.checked !== false;
  const checkedGuidanceVoice = guidanceVoiceInputs.find((input) => input.checked);
  const selectedGuidanceLanguage = checkedGuidanceVoice?.value ?? "en-US";
  state.guidanceVoiceLanguage = ["en-US", "en-GB", "zh-CN", "ko-KR", "es-ES"]
    .includes(selectedGuidanceLanguage)
    ? selectedGuidanceLanguage
    : "en-US";
  saveSelectedDestination();
}

/** 選択施設までの実測距離を返す。位置情報がない場合はnull。 */
function getSelectedFacilityProximityKm() {
  if (!state.userLocation || !state.selectedFacility) {
    return null;
  }
  const coordinate = getFacilityCoordinate(state.selectedFacility);
  if (!coordinate) {
    return null;
  }
  return calculateDistanceKm(
    state.userLocation.latitude,
    state.userLocation.longitude,
    coordinate.latitude,
    coordinate.longitude,
  );
}

/** 接近監視中の状態を条件画面へ表示する。 */
function updateProximityStatus() {
  if (!proximityStatus && !waitingProximityStatus) return;

  if (!state.autoProximityArmed || !state.selectedFacility) {
    setProximityMessage(ui(
      "まだ自動案内を開始していません。",
      "Automatic guidance has not started.",
    ));
    return;
  }

  if (!state.userLocation) {
    setProximityMessage(ui(
      "位置情報を待っています。ブラウザーで位置情報を許可してください。",
      "Waiting for location. Please allow location access in your browser.",
    ));
    return;
  }

  const distanceKm = getSelectedFacilityProximityKm();
  if (distanceKm === null) {
    setProximityMessage(isPrivateTestFacility(state.selectedFacility)
      ? ui(
          "現在地を登録すると、近づいたときに案内を開始できます。",
          "Save your current location to start guidance automatically as you approach.",
        )
      : ui(
          "施設の場所が確認できないため、自動案内を開始できません。",
          "Guidance cannot start because the facility location is unavailable.",
        ));
    return;
  }

  const meters = Math.round(distanceKm * 1000);
  const accuracy = Number(state.userLocation.accuracy);
  const accuracyText = Number.isFinite(accuracy)
    ? ui(`（測位精度 約${Math.round(accuracy)}m）`, ` (accuracy about ${Math.round(accuracy)} m)`)
    : "";

  setProximityMessage(meters <= AUTO_GUIDANCE_DISTANCE_KM * 1000
    ? ui(
        `施設付近です。空き区画を確認しています…${accuracyText}`,
        `You are near the facility. Checking available spaces…${accuracyText}`,
      )
    : ui(
        `施設まで直線約${meters}m。約250m以内で自動案内を開始します。${accuracyText}`,
        `About ${meters} m straight-line to the facility. Guidance will start automatically within about 250 m.${accuracyText}`,
      ));
}

/**
 * 位置情報更新時に接近判定を行う。
 * 同じ施設では1回だけ自動表示し、GPS精度が著しく低い測位では発火させない。
 */
async function checkAutomaticProximitySearch() {
  updateProximityStatus();

  if (!state.autoProximityArmed
      || !state.selectedFacility
      || !state.userLocation
      || state.proximitySearchRunning
      || state.autoTriggeredFacilityId === state.selectedFacility.id) {
    return;
  }

  const accuracy = Number(state.userLocation.accuracy);
  if (Number.isFinite(accuracy) && accuracy > AUTO_GUIDANCE_MAX_ACCURACY_METERS) {
    return;
  }

  const distanceKm = getSelectedFacilityProximityKm();
  if (distanceKm === null || distanceKm > AUTO_GUIDANCE_DISTANCE_KM) {
    return;
  }

  state.proximitySearchRunning = true;
  state.autoTriggeredFacilityId = state.selectedFacility.id;
  try {
    await runSpaceSearch(null, { autoTriggered: true, skipSafetyGuard: true });
  } finally {
    state.proximitySearchRunning = false;
  }
}

/** 選択施設に応じて登録済みレイアウトまたはデモ区画を準備する。 */
const demoDraws = new Map();
function usesCameraResults(facility) {
  return facility.id === PRIVATE_TEST_FACILITY_ID || RECORDED_REPLAY_FACILITY_IDS.has(facility.id)
    || facility.prefecture === "栃木県" || facility.isRecordedExperiment;
}

function simulateLayout(facility, layout) {
  const raw = createLayoutParkingSpaces(layout, facility);
  const spaces = raw;
  const ids = spaces.filter(s => !["unavailable","blocked"].includes(s.occupancyStatus)).map(s => s.uid).sort();
  const key = JSON.stringify(ids);
  let draw = demoDraws.get(facility.id);
  if (!draw || draw.key !== key) {
    const limit = Math.min(ids.length, Math.max(3, Math.floor(ids.length / 5)));
    const level = Math.floor(Math.random() * (ids.length > limit ? 3 : 2));
    const count = !level || !limit ? 0 : level === 1 ? 1 + Math.floor(Math.random() * limit)
      : limit + 1 + Math.floor(Math.random() * (ids.length - limit));
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    draw = {key, available:new Set(ids.slice(0,count))};
    demoDraws.set(facility.id,draw);
  }
  const simulated = spaces.map(space => {
    if (["blocked","unavailable"].includes(space.occupancyStatus))
      return {...space, isOccupied:true, occupancyStatus:"unavailable"};
    const free = draw.available.has(space.uid);
    return {...space, isOccupied:!free, occupancyStatus:free?"available":"occupied"};
  });
  return (window.ParkingOperations?.shared(simulated) ?? simulated).map(space =>
    space.occupancyStatus === "blocked" ? {...space, occupancyStatus:"unavailable"} : space);
}

function prepareSpaces(facility) {
  const layout = getFacilityLayout(facility);
  if (getOperatingStatus(facility, facility===state.selectedFacility?state.selectedDestination:null)?.closed) return {layout, spaces:[], entrance:null, isSimulation:false, isLive:false};
  const camera = usesCameraResults(facility);
  if (!camera && !facility.isVoiceTest && facility.id !== VOICE_TEST_FACILITY_ID &&
      (facility.prefecture === "岡山県" || facility.isDemo || /^target_/.test(facility.id))) {
    return {layout, spaces:layout ? simulateLayout(facility, layout) : getDemoParkingSpaces(facility),
      entrance:layout ? getGuideEntrance(layout,facility) : null, isSimulation:true, isLive:false};
  }
  if (layout) {
    if (facility.isVoiceTest) {
      // 案内の読み上げ試験専用。カメラやSupabaseの満空状態を見ない。
      const spaces = createLayoutParkingSpaces(layout, facility).map(space =>
        space.occupancyStatus === "unavailable" ? space : {
          ...space, occupancyStatus: "available", isOccupied: false,
        });
      return {
        layout, spaces: window.ParkingOperations?.shared(spaces) ?? spaces,
        entrance: getGuideEntrance(layout, facility),
        isSimulation: true, isLive: false,
      };
    }
    const live = window.ParkingLiveStatus?.snapshot(facility.id)?.published === true;
    let spaces = window.ParkingLiveStatus?.apply(
      facility.id, createLayoutParkingSpaces(layout, facility),
    ) ?? createLayoutParkingSpaces(layout, facility);
    if ((layout.cameraOnly || camera) && !live) {
      // 編集画面で仮設定した空きや録画結果を、現在の空きとして案内しない。
      spaces = spaces.map(space => ({ ...space, isOccupied: true, occupancyStatus: "unknown" }));
    }
    return { layout, spaces:window.ParkingOperations?.shared(spaces) ?? spaces, entrance: getGuideEntrance(layout, facility), isSimulation: false, isLive: live };
  }

  // 公開版では未設定・通信失敗時に架空の空き区画を生成しない。
  if ((camera || window.PARKING_REMOTE_CONFIG?.enabled) && !facility.isVoiceTest) {
    return {layout:null, spaces:[], entrance:null, isSimulation:false, isLive:false};
  }
  return {
    layout: null,
    spaces: (facility.isRecordedExperiment || facility.isVoiceTest)
      ? getRecordedExperimentUnknownSpaces(facility) : getDemoParkingSpaces(facility),
    entrance: null,
    isSimulation: true,
  };
}

/**
 * カメラ情報が変わったらマップと警告だけを更新する。
 * 運転中に勝手に案内先を変更したり、音声を割り込ませたりしない。
 */
async function refreshActiveMap(facility) {
  const config=window.PARKING_REMOTE_CONFIG;
  const requestId=state.searchRequestId;
  if(!config?.enabled)return;
  try{
    const url=config.supabaseUrl.replace(/\/$/,"")+"/rest/v1/parking_user_layouts?facility_id=eq."+encodeURIComponent(facility.id)+"&select=layout_data";
    const response=await fetch(url,{headers:{apikey:config.publishableKey},cache:"no-store",signal:AbortSignal.timeout(3000)});
    if(!response.ok)return;
    const rows=await response.json();
    if(requestId!==state.searchRequestId||state.selectedFacility!==facility||state.currentScreen!=="result")return;
    const layout=rows[0]?.layout_data;
    if(layout?.cameraOnly && layout.facilityId===facility.id && Array.isArray(layout.objects)){
      window.PARKING_LAYOUTS={...window.PARKING_LAYOUTS,[facility.id]:layout};
    }
  }catch{ /* 空き判定の取得失敗は live-status 側で無効にする。 */ }
}
function beginLiveUpdates(facility,{excludedSpaceUid=null}={}) {
  // 自宅の実地実験中は未公開でも公開状態を定期確認する。
  // 動画実演も公開OFF→ONの切替をユーザー画面に反映する。
  // 現在の自宅駐車場とは別施設なので、録画を実ライブとは表示しない。
  if ((!state.resultLive && facility.id !== PRIVATE_TEST_FACILITY_ID
       && !isRecordedReplayFacility(facility))
      || !window.ParkingLiveStatus) return;
  let nextMapRefresh = 0;
  window.ParkingLiveStatus.watch(facility.id, async () => {
    const searchId=state.searchRequestId;
    if (state.currentLayout?.cameraOnly && Date.now() >= nextMapRefresh) {
      nextMapRefresh = Date.now() + (isRecordedReplayFacility(facility) ? 10000 : 0);
      await refreshActiveMap(facility);
    }
    if(searchId!==state.searchRequestId)return;
    if (state.currentScreen !== "result" || state.selectedFacility !== facility) return;
    const current = prepareSpaces(facility);
    if (state.currentLayout?.cameraOnly && current.layout) state.currentLayout=current.layout;
    state.currentSpaces = current.spaces;
    if ((state.currentLayout?.cameraOnly || isRecordedReplayFacility(facility)) && state.recommendedSpace) {
      const target=current.spaces.find(s=>s.uid===state.recommendedSpace.uid);
      if(!target || !current.isLive || ["unknown","blocked","unavailable"].includes(target.occupancyStatus)) {
        cancelSpeech();
        state.recommendedSpace=null;
        state.searchOutcome="not-found";
        state.arrivalCheck=null;
        resultContent.hidden=true;
        state.destinationLost=true;
        spaceNumber.textContent="";
        parkingMap.replaceChildren();
        publishGuidanceTranscript("",ui("案内を停止しました","Guidance stopped"));
      }
    }
    state.resultLive = current.isLive === true;
    if (isRecordedReplayFacility(facility) && state.searchOutcome==="not-found"
        && !state.destinationLost && !state.recommendedSpace && current.isLive===true) {
      const candidates=current.spaces.filter(s=>s.uid!==excludedSpaceUid && s.isMonitoringTarget===true && s.occupancyStatus==="available");
      const next=selectRecommendedSpace(candidates,state.selectedPriority,state.requestedSpaceType,false);
      if(next){
        cancelSpeech();
        state.currentLayout=current.layout;
        state.resultSimulation=current.isSimulation;
        state.guideEntrance=current.entrance;
        state.recommendedSpace=next;
        startArrivalCheck(facility,next,true);
        showFoundGuidance(facility,current,state.selectedPriority,{
          autoTriggered:state.lastSearchWasAuto,fromRetry:state.lastSearchWasRetry});
        return;
      }
    }
    if (state.recommendedSpace && state.currentLayout) {
      renderParkingMap(state.currentSpaces, state.recommendedSpace, state.currentLayout);
    }
    updateParkingArrivalPanel();
    updateSearchResultNotice();
    renderFacilities();
  });
}

/** 状態が不明な区画や利用不可の区画を「空き」に数えない。混雑の閾値は研究用。 */
function summarizeOccupancy(spaces, simulation = false, live = false) {
  const usable = spaces.filter(space => space.occupancyStatus !== "unavailable");
  const available = usable.filter(space => !space.isOccupied).length;
  const unknown = usable.filter(space => space.occupancyStatus === "unknown" ||
    (space.occupancyStatus && !["available", "occupied"].includes(space.occupancyStatus))).length;
  const total = usable.length;
  const level = !total || unknown ? "unknown" : !available ? "full"
    : available <= 3 || available / total <= 0.2 ? "busy" : "open";
  return { available, total, unknown, level, simulation, live };
}
function getFacilityOccupancy(facility) {
  const operatingStatus=getOperatingStatus(facility,null);
  if (operatingStatus?.closureKind==="rest") {
    return {level:"rest", available:0, total:0, unknown:0};
  }
  // 開店60分前の案内は可能だが、実際の営業時間前なので施設一覧には「閉」と表示する。
  if (operatingStatus?.closed || operatingStatus?.preOpening) {
    return {level:"closed",preOpening:operatingStatus.preOpening===true, available:0, total:0, unknown:0};
  }
  const prepared = prepareSpaces(facility);
  // 道の駅日光は全駐車場マップを保持する一方、録画カメラの画角に
  // 入った区画だけを集計。画角外や古い判定は件数の分母にも含めない。
  const observed = isRecordedReplayFacility(facility)
    ? prepared.spaces.filter(space=>space.isMonitoringTarget===true)
    : prepared.spaces;
  return { ...summarizeOccupancy(observed, prepared.isSimulation, prepared.isLive),
    registeredSpaces: prepared.spaces.length,
    recordedExperiment: facility?.isRecordedExperiment === true,
    videoDemo: isRecordedReplayFacility(facility),
    voiceTest: facility?.id === VOICE_TEST_FACILITY_ID };
}
function getOccupancyLabel(occupancy) {
  // 未確認を「満車」や「空きあり」と同一視しない。
  if (occupancy.videoDemo || occupancy.recordedExperiment)
    return occupancy.live && occupancy.total
      ? ui(`録画の判定反映中：空き${occupancy.available}／${occupancy.total}区画（実際の空きではありません）`,
           `Recorded updates: ${occupancy.available}/${occupancy.total} free in footage (not live availability)`)
      : ui("録画の判定待ち（現在の空きは未確認）", "Waiting for recorded results (not live availability)");
  if (occupancy.voiceTest)
    return ui("音声確認用（現在の空きは未確認）", "Voice preview (not current availability)");
  const label = {
    rest:ui("休業日", "Closed today"),
    closed:ui("営業時間外", "Outside opening hours"),
    full:ui("満車", "Full"), busy:ui("混雑", "Busy"),
    open:ui("空きあり", "Spaces available"),
    unknown:ui("空き状況未確認", "Availability unknown"),
  }[occupancy.level] || ui("空き状況未確認", "Availability unknown");
  if (occupancy.level === "unknown" && occupancy.live && occupancy.available > 0)
    return ui(`空き確認済み ${occupancy.available}区画（未確認あり）`, `${occupancy.available} confirmed free · some unverified`);
  if (["rest", "closed", "unknown"].includes(occupancy.level)) return label;
  const count = ui(`空き${occupancy.available}区画`, `${occupancy.available} spaces free`);
  if (occupancy.simulation) return ui(`デモ：${label} · ${count}`,`Demo: ${label} · ${count}`);
  return occupancy.live ? `${label} · ${count}`
    : ui(`登録情報：${label}（現在の空きは未確認）`,
         `Saved information: ${label} (current availability unknown)`);
}
function renderReplayBreakdown(recorded, occupancy) {
  const panel = document.querySelector("#replay-breakdown");
  const advice = document.querySelector("#no-space-content .no-space-advice");
  const symbol = document.querySelector("#no-space-content .no-space-symbol");
  if (advice) advice.hidden = recorded;
  if (symbol) symbol.hidden = recorded;
  const spaces = recorded && occupancy.live && occupancy.total
    ? state.currentSpaces.filter(s => s.isMonitoringTarget && s.occupancyStatus !== "unavailable") : [];
  panel.hidden = !spaces.length;
  const list = document.querySelector("#replay-groups");
  list.replaceChildren();
  if (!spaces.length) return;
  const groups = new Map();
  const counts = [];
  for (const s of spaces) {
    const label = s.occupancyStatus === "available" && !s.isOccupied ? ui("空き","Free")
      : s.occupancyStatus === "occupied" ? (s.occupancyPhase === "parking_in" ? ui("入庫中","Entering")
        : s.occupancyPhase === "exiting" ? ui("出庫中","Leaving") : ui("駐車中","Parked"))
      : s.occupancyStatus === "blocked" ? ui("利用不可","Blocked") : ui("未確認","Unverified");
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(s.id);
  }
  for (const [label,ids] of groups) {
    counts.push(label+" "+ids.length);
    const line = document.createElement("p");
    line.textContent = label+"　"+ids.join(isEnglish() ? ", " : "、");
    list.append(line);
  }
  document.querySelector("#replay-totals").textContent = counts.join("　");
  const time = Math.max(...spaces.map(s => Date.parse(s.liveCheckedAt) || 0));
  document.querySelector("#replay-stamp").textContent = time
    ? ui("最終受信データの判定時刻 ","Last detection ")+new Date(time).toLocaleTimeString(isEnglish()?"en-GB":"ja-JP") : "";
}

function updateSearchResultNotice() {
  if (!state.searchOutcome) return;
  const occupancy = { ...getFacilityOccupancy(state.selectedFacility),
    recordedExperiment: state.selectedFacility?.isRecordedExperiment === true };
  const homeTest = state.selectedFacility?.id === PRIVATE_TEST_FACILITY_ID;
  const cameraState = homeTest ? window.ParkingLiveStatus?.snapshot(PRIVATE_TEST_FACILITY_ID) : null;
  const liveNotPublished = homeTest && cameraState?.published !== true;
  const liveError = homeTest && cameraState?.published === true && cameraState.error;
  const isOperating = occupancy.level !== "rest" && occupancy.level !== "closed";
  const recorded = isRecordedReplayFacility(state.selectedFacility) || occupancy.recordedExperiment;
  const voicePreview = state.selectedFacility?.id === VOICE_TEST_FACILITY_ID;
  const chosenIsUnavailable = (state.resultLive || state.currentLayout?.cameraOnly) && state.recommendedSpace
    && !state.currentSpaces.some(space => space.uid === state.recommendedSpace.uid && !space.isOccupied);

  renderReplayBreakdown(recorded,occupancy);
  noSpaceContent.dataset.stopped = String(Boolean(state.destinationLost));
  if (state.destinationLost) {
    searchStatus.textContent=ui("案内先の空き状況を確認できなくなりました。","Availability for your space can no longer be verified.");
    noSpaceContent.hidden=false;
    congestionNotice.hidden=true;
    noSpaceTitle.textContent=ui("案内を停止しました","Guidance stopped");
    noSpaceDescription.textContent=ui("安全な場所に停車してから、もう一度探してください。","Stop safely before searching again.");
    return;
  }
  if (state.arrivalCheck?.confirmed && state.arrivalCheck.uid === state.recommendedSpace?.uid) {
    searchStatus.textContent = recorded
      ? ui("録画の中で駐車を確認しました。現在の空き状況ではありません。",
           "Parking was detected in the recording. This is not current availability.")
      : ui("案内先で駐車を確認しました。安全に停車して自分の車か確認してください。",
           "Parking detected. Stop safely and confirm whether it is your car.");
  } else if (chosenIsUnavailable) {
    searchStatus.textContent = ui("案内先の状況が変わりました。停車後に空き状況を更新してください。",
      "The space has changed. Stop safely and refresh availability.");
  } else if (recorded) {
    searchStatus.textContent = occupancy.live&&occupancy.total
      ? ui(`録画を逐次反映中：空き ${occupancy.available}／${occupancy.total}区画（現在の空きではありません）`,
           `Recorded updates: ${occupancy.available}/${occupancy.total} free in footage (not current availability)`)
      : ui("録画の判定結果を待っています。現在の空きは未確認です。","Waiting for recorded results, not current availability.");
  } else if (voicePreview) {
    searchStatus.textContent = ui("音声案内の確認用です。実際の空き状況ではありません。",
      "Voice guidance preview. These are not real-time spaces.");
  } else if (isOperating && occupancy.simulation) {
    searchStatus.textContent = getOccupancyLabel(occupancy);
  } else if (isOperating && (liveNotPublished || liveError)) {
    searchStatus.textContent = ui("現在の空き状況を確認できません。",
      "Current availability cannot be checked.");
  } else if (occupancy.level === "unknown") {
    searchStatus.textContent = occupancy.live && occupancy.available > 0
      ? ui("空きが確認できた区画のみ案内します。未確認の区画もあります。", "Guidance uses confirmed free spaces only. Some spaces are unverified.")
      : ui("空き状況は未確認です。現地の表示をご確認ください。",
      "Availability is unknown. Follow on-site signs.");
  } else if (occupancy.level === "rest" || occupancy.level === "closed") {
    searchStatus.textContent = getOccupancyLabel(occupancy);
  } else if (!occupancy.live) {
    searchStatus.textContent = ui("登録情報をもとに案内しています。現在の空きは未確認です。",
      "Guidance uses saved information. Current availability is unknown.");
  } else {
    searchStatus.textContent = ui("監視範囲内の空き状況です。現地の表示を優先してください。",
      "Guidance uses current data. Follow on-site signs.");
  }

  congestionNotice.hidden = occupancy.level !== "busy" || state.searchOutcome !== "found";
  congestionNotice.textContent = occupancy.live
    ? ui(`混雑しています。空きは残り${occupancy.available}区画です。`, `Busy: ${occupancy.available} spaces left.`)
    : ui(`参考情報では残り${occupancy.available}区画です。現地でご確認ください。`,
         `Sample information shows ${occupancy.available} free spaces. Check on-site.`);
  noSpaceContent.hidden = state.searchOutcome !== "not-found";
  if (recorded && isOperating && state.searchOutcome === "not-found") {
    const error = window.ParkingLiveStatus?.snapshot(state.selectedFacility.id)?.error;
    const waiting = !occupancy.live || !occupancy.total;
    noSpaceTitle.textContent = error ? ui("録画データの取得に失敗しました","Could not load recording data")
      : waiting ? ui("録画の更新待ち","Waiting for recorded results")
      : occupancy.available ? ui("指定条件に合う空きがありません","No matching space")
      : occupancy.unknown ? ui("空き区画を確認中です","Checking for free spaces")
      : ui("録画内の対象区画は満車です","All monitored spaces in the recording are occupied");
    noSpaceDescription.textContent = waiting || error
      ? ui("最新の判定を自動で再取得します。","Retrying automatically.")
      : occupancy.available
        ? ui("区画の種類や検索条件を確認してください。","Check the requested space type and search criteria.")
        : ui("条件に合う空きが確認でき次第、自動で案内します。","Guidance will start when a matching space is available.");
    return;
  }
  if (noSpaceTitle) noSpaceTitle.textContent = (isOperating && (liveNotPublished || liveError))
    || (recorded && occupancy.level !== "full") || occupancy.level === "unknown"
      ? ui("空き状況を確認できません", "Availability unavailable")
      : ui("案内できる駐車区画がありません", "No suitable parking space");
  noSpaceDescription.textContent = occupancy.level === "rest"
    ? ui("本日は休業日です。別の施設をご利用ください。",
         "This facility is closed today. Please choose another.")
    : occupancy.level === "closed"
      ? (occupancy.preOpening
        ? ui("開店前です。入庫できるかは現地の表示をご確認ください。",
             "Not yet open. Follow on-site parking access signs.")
        : ui("営業時間外です。別の施設をご利用ください。",
             "The facility is closed. Please choose another."))
    : recorded
      ? ui("録画判定を更新しています。案内できる空き区画が確認されると案内を開始します。現在の空き状況とは異なります。",
           "Waiting for an available space in the recorded results. This is not current availability.")
    : isOperating && (liveNotPublished || liveError)
      ? ui("最新の空き状況がわかりません。時間をおいて再度お試しください。",
           "Current availability is unavailable. Please try again later.")
    : occupancy.level === "full"
      ? (state.resultSimulation
        ? ui("参考データでは満車です。更新すると内容が変わる場合があります。",
             "Sample data shows a full parking lot. Refresh to see a new sample.")
        : occupancy.live
          ? ui("現在確認できる区画は満車です。現地の表示をご確認ください。",
               "Verified spaces are full. Check on-site signs.")
          : ui("登録情報では満車です。現地でご確認ください。",
               "Saved information shows full occupancy. Confirm on-site."))
    : occupancy.level === "unknown"
      ? ui("空き状況が未確認です。現地の表示をご確認ください。",
           "Availability is unknown. Please check on-site.")
    : ui(`${getSpaceTypeLabel(state.requestedSpaceType)}の空き区画が見つかりませんでした。条件を変更するか、現地でご確認ください。`,
         `No suitable ${getSpaceTypeLabel(state.requestedSpaceType)} space was found. Try another type or check on-site.`);
}
function getFacilitySpokenName(locale) {
  const facility = state.selectedFacility;
  // 画面では録画実験と明示するが、通常の音声案内では施設名だけを自然に読む。
  // 録画結果は現地の現在の状況として扱わず、区画状態の鮮度確認は従来どおり行う。
  if (facility?.id === VIDEO_REPLAY_FACILITY_ID)
    return locale === "ja-JP" ? "自宅駐車場" : "Home parking lot";
  if (locale === "ja-JP") return facility?.nameReading || window.PARKING_SPEECH_READINGS?.[facility?.id] || getFacilityDisplayName(facility);
  return getFacilityDisplayName(facility);
}
function getNoSpaceGuidanceMessage(locale = getGuidanceSpeechLocale()) {
  const messages = {
    "ja-JP": "あきくかくがみつかりませんでした。こうどうでじゅんばんまちをせず、しゅういのあんぜんをかくにんして、そのままつうかしてください。べつのちゅうしゃじょうをごりようください。",
    "en-US": "No suitable parking space was found. Do not queue on the public road. Check your surroundings, safely continue past the entrance, and use another parking lot.",
    "en-GB": "No suitable parking space was found. Do not queue on the public road. Check your surroundings, safely continue past the entrance, and use another car park.",
    "zh-CN": "未找到合适的空车位。请勿在公共道路上排队等候。确认周围安全后继续通过，请使用其他停车场。",
    "ko-KR": "빈 주차 공간을 찾지 못했습니다. 공공 도로에서 줄을 서서 기다리지 마세요. 주변 안전을 확인하고 그대로 통과하여 다른 주차장을 이용해 주세요.",
    "es-ES": "No se encontró una plaza adecuada. No espere en la vía pública. Compruebe su entorno, continúe de forma segura y utilice otro aparcamiento.",
  };
  return messages[locale] ?? messages["en-US"];
}

function showFoundGuidance(facility,prepared,priority,{autoTriggered=false,fromRetry=false}={}) {
  spaceNumber.textContent = state.recommendedSpace.id;
  priorityBadge.textContent = (!state.resultLive && RANDOM_GUIDANCE_FACILITY_IDS.has(facility.id))
    ? `${getSpaceTypeLabel(state.requestedSpaceType)} / ${ui("ランダム", "Random")}`
    : `${getSpaceTypeLabel(state.requestedSpaceType)} / ${getPriorityLabel(priority)}`;

  if (prepared.isSimulation && !Number.isFinite(state.recommendedSpace.entranceDistanceMeters)) {
    spaceDescription.textContent = ui("デモ用の案内です。","Demo guidance.");
  } else if (prepared.isSimulation) {
    spaceDescription.textContent = ui(
      `入口まで約${Math.round(state.recommendedSpace.entranceDistanceMeters)}m · 参考`,
      `About ${Math.round(state.recommendedSpace.entranceDistanceMeters)} m to entrance · sample`,
    );
  } else if (!prepared.entrance) {
    spaceDescription.textContent = ui("入口までの距離を表示できません。", "Distance to the entrance is unavailable.");
  } else if (Number.isFinite(state.recommendedSpace.entranceDistanceMeters)) {
    spaceDescription.textContent = ui(
      `${prepared.entrance.name || "建物入口"}まで約${Math.round(state.recommendedSpace.entranceDistanceMeters)}m`,
      `About ${Math.round(state.recommendedSpace.entranceDistanceMeters)} m to ${prepared.entrance.name || "entrance"}`,
    );
  } else {
    spaceDescription.textContent = ui("区画の位置をもとに案内しています。", "Guidance uses the space location.");
  }

  updatedTime.textContent = new Intl.DateTimeFormat(isEnglish() ? "en-US" : "ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  renderParkingMap(prepared.spaces, state.recommendedSpace, prepared.layout);
  resultContent.hidden = false;
  state.searchOutcome = "found";
  updateSearchResultNotice();
  renderFacilities();
  updateParkingArrivalPanel();
  state.lastSearchWasAuto = autoTriggered;
  state.lastSearchWasRetry = fromRetry;

  if (!state.voiceEnabled) {
    const script = ["ja-JP","en-US","en-GB"].includes(getGuidanceSpeechLocale()) ? parkingScript() : null;
    publishGuidanceTranscript(script?.text || getCurrentGuidanceMessage(),
      ui("音声案内OFF・文章で確認", "Voice off – read guidance"));
  } else {
    speakCurrentGuidance();
  }

}

/** 空き区画検索を実行する。 */
async function runSpaceSearch(priorityOverride = null, options = {}) {
  const { autoTriggered = false, skipSafetyGuard = false, refreshSimulation = false,
    fromRetry = false, excludedSpaceUid = null } = options;
  // 通信を待つ前に依頼元を固定し、戻る操作・施設変更・再検索で無効化する。
  const requestId = ++state.searchRequestId;
  const facility = state.selectedFacility;
  await loadRemoteParkingLayouts();
  if (facility?.id) await window.ParkingLiveStatus?.refresh(facility.id);
  if (requestId !== state.searchRequestId || state.selectedFacility !== facility) {
    return { cancelled: true };
  }
  if (!skipSafetyGuard && window.parkingSafety && !window.parkingSafety.guardOperation()) {
    return { cancelled: true };
  }
  if (!state.selectedFacility) {
    showScreen("facility");
    return { cancelled: true };
  }

  saveSearchConditions();
  state.selectedPriority = priorityOverride ?? state.selectedPriority ?? "balanced";

  const matchingRadio = conditionForm.querySelector(
    `input[name="priority"][value="${state.selectedPriority}"]`,
  );
  if (matchingRadio) matchingRadio.checked = true;

  const priority = state.selectedPriority;
  cancelSpeech();
  state.searchOutcome = null;
  state.destinationLost=false;
  state.recommendedSpace = null;
  noSpaceContent.hidden = true;
  congestionNotice.hidden = true;

  if (state.currentScreen !== "result") {
    showScreen("result", { moveFocus: !autoTriggered });
  }
  resultContent.hidden = true;
  searchStatus.textContent = ui("空き区画を確認しています…", "Checking available spaces…");

  return new Promise((resolve) => {
    window.setTimeout(() => {
      if (requestId !== state.searchRequestId || state.selectedFacility !== facility) {
        resolve({ cancelled: true });
        return;
      }

      if (refreshSimulation) {
        demoDraws.delete(facility.id);
        state.demoParkingSpaces.delete(facility.id);
      }
      const prepared = prepareSpaces(facility);

      state.resultSimulation = prepared.isSimulation;
      state.resultLive = prepared.isLive === true;
      state.currentLayout = prepared.layout;
      state.currentSpaces = prepared.spaces;
      state.guideEntrance = prepared.entrance;
      const useRandomGuidance = !state.resultLive && RANDOM_GUIDANCE_FACILITY_IDS.has(facility.id);
      // 「ほかの車だった」区画は、この再探索で同じ番号を二度案内しない。
      const searchCandidates = prepared.spaces.filter(space =>
        space.uid !== excludedSpaceUid && (!isRecordedReplayFacility(facility)
          || (prepared.isLive && space.isMonitoringTarget===true && space.occupancyStatus==="available")));
      state.recommendedSpace = selectRecommendedSpace(
        searchCandidates,
        priority,
        state.requestedSpaceType,
        useRandomGuidance,
      );
      startArrivalCheck(facility, state.recommendedSpace, state.resultLive);

      if (!state.recommendedSpace) {
        state.searchOutcome = "not-found";
        state.lastSearchWasAuto = autoTriggered;
        state.lastSearchWasRetry = fromRetry;
        updateSearchResultNotice();
        renderFacilities();
        beginLiveUpdates(facility,{excludedSpaceUid});
        updateParkingArrivalPanel();
        if (!state.voiceEnabled) {
          const script = ["ja-JP","en-US","en-GB"].includes(getGuidanceSpeechLocale()) ? parkingScript() : null;
          publishGuidanceTranscript(script?.text || getCurrentGuidanceMessage(),
            ui("音声案内OFF・文章で確認", "Voice off – read guidance"));
        }
        if (state.voiceEnabled && !isRecordedReplayFacility(facility)) speakCurrentGuidance();
        resolve({ facility: facility.name, spaceId: null, priority, spaceType: state.requestedSpaceType });
        return;
      }

      showFoundGuidance(facility,prepared,priority,{autoTriggered,fromRetry});
      beginLiveUpdates(facility,{excludedSpaceUid});

      resolve({
        facility: facility.name,
        spaceId: state.recommendedSpace.id,
        priority,
        spaceType: state.requestedSpaceType,
        autoTriggered,
        simulation: prepared.isSimulation,
      });
    }, 350);
  });
}

/** 案内先の番号部分を読み上げ用に整える。 */
function getSpokenSpaceId(space, locale = getGuidanceSpeechLocale()) {
  if (!space) return "";
  const raw = space.sourceObject ? mapDisplay.spaceName(space.sourceObject) : mapDisplay.normalizeNumber(space.id);
  if (locale === "ja-JP" && typeof japaneseSpaceReading === "function") {
    return space.sourceObject?.spaceNumberReading || space.sourceObject?.nameReading || japaneseSpaceReading(raw);
  }
  if (/^en(?:-|$)/i.test(locale) && space.sourceObject) {
    // 日本語の「A列 12」を英語の音声へそのまま渡さない。
    const object = space.sourceObject;
    const number = mapDisplay.spaceNumber(object);
    const group = String(object.spaceGroup || "").normalize("NFKC")
      .trim().replace(/(?:区画|列)$/u, "");
    if (group) {
      const label = object.spaceGroupKind === "area" ? "Area" : "Row";
      return `${label} ${group}, space ${number}`;
    }
    return number;
  }
  return mapDisplay.normalizeNumber(raw);
}

/** SpeechSynthesisが提供する音声一覧を返す。 */
function getSpeechVoices() {
  if (!("speechSynthesis" in window)) return [];
  return window.speechSynthesis.getVoices?.() ?? [];
}

/**
 * Chromeでは音声一覧が初回表示直後に空のことがあるため、
 * voiceschanged または短い再試行で音声一覧の準備を待つ。
 */
async function waitForSpeechVoices(timeoutMs = 1800) {
  const initial = getSpeechVoices();
  if (initial.length) return initial;

  return new Promise((resolve) => {
    let finished = false;
    const started = Date.now();

    const finish = () => {
      if (finished) return;
      const voices = getSpeechVoices();
      if (voices.length || Date.now() - started >= timeoutMs) {
        finished = true;
        window.speechSynthesis?.removeEventListener?.("voiceschanged", onVoicesChanged);
        resolve(voices);
      }
    };

    const onVoicesChanged = () => finish();
    window.speechSynthesis?.addEventListener?.("voiceschanged", onVoicesChanged);

    const timer = window.setInterval(() => {
      finish();
      if (finished) window.clearInterval(timer);
    }, 120);

    window.setTimeout(() => {
      finish();
      window.clearInterval(timer);
    }, timeoutMs);
  });
}

/** 日本語では名称が「Google 日本語」の音声を直接最優先する。 */
function getJapaneseSpeechVoice(voices = getSpeechVoices()) {
  const directGoogle = voices.find((voice) =>
    /^(google\s*)?(日本語|japanese)$/i.test(String(voice.name).trim())
      || /google.*(日本語|japanese)/i.test(String(voice.name))
  );
  if (directGoogle) return directGoogle;

  const japanese = voices.filter(
    (voice) => String(voice.lang ?? "").toLowerCase().startsWith("ja"),
  );

  return japanese.find((voice) => /google/i.test(String(voice.name)))
    ?? japanese[0]
    ?? null;
}

/** 指定した言語・地域に一致するGoogle音声を最優先する。 */
function getGuidanceSpeechVoice(voices = getSpeechVoices()) {
  const locale = state.guidanceVoiceLanguage || "en-US";
  const normalizedLocale = locale.toLowerCase();
  const languagePrefix = normalizedLocale.split("-")[0];

  const localeSpecificPatterns = {
    "en-US": /google.*(us|united states).*english|google us english|google.*english.*us/i,
    "en-GB": /google.*(uk|united kingdom).*english|google uk english|google.*english.*uk/i,
    "zh-CN": /google.*(普通话|普通話|mandarin|chinese|中文|中国)/i,
    "ko-KR": /google.*(한국|한국어|korean|대한민국)/i,
    "es-ES": /google.*(español|spanish|españa|castellano)/i,
  };

  const namePattern = localeSpecificPatterns[locale];
  if (namePattern) {
    const byName = voices.find((voice) =>
      namePattern.test(String(voice.name))
        && String(voice.lang ?? "").toLowerCase().startsWith(languagePrefix)
    );
    if (byName) return byName;
  }

  const languageVoices = voices.filter(
    (voice) => String(voice.lang ?? "").toLowerCase().startsWith(languagePrefix),
  );

  return languageVoices.find((voice) =>
    String(voice.lang ?? "").toLowerCase() === normalizedLocale
      && /google/i.test(String(voice.name))
  )
    ?? languageVoices.find((voice) => /google/i.test(String(voice.name)))
    ?? languageVoices.find((voice) =>
      String(voice.lang ?? "").toLowerCase() === normalizedLocale
    )
    ?? languageVoices[0]
    ?? null;
}

/** OSが公開する品質属性・名称を優先。主観的な評判を品質保証に使わない。 */
function speechVoiceQuality(voice) {
  const name = String(voice.name || "");
  // 利用可能な音声のみ選ぶ。Google音声をOSに無いのに指定することはできない。
  // 高品質ローカルは遅延を小さくしやすく、Google名の音声は存在すれば優先候補にする。
  return (voice.localService ? 250 : 0)
    + (/premium|natural|neural|高品質/i.test(name) ? 300 : 0)
    + (/enhanced|拡張/i.test(name) ? 240 : 0)
    + (/google/i.test(name) ? 320 : 0)
    + (/samantha|daniel|ting.?ting|yuna|monica/i.test(name) ? 50 : 0);
}

/** 現在の表示言語と音声案内言語に対応する音声を返す。 */
function getSelectedSpeechVoice(voices = getSpeechVoices()) {
  const locale = getGuidanceSpeechLocale();
  const uri = getVoiceProfile().voiceURI;
  const chosen = voices.find((voice) => voice.voiceURI === uri
    && String(voice.lang).toLowerCase().split("-")[0] === locale.toLowerCase().split("-")[0]);
  if (chosen) return chosen;
  const language = locale.toLowerCase().split("-")[0];
  const matching = voices.filter(voice => String(voice.lang || "").toLowerCase().split("-")[0] === language);
  // 端末内の高品質音声 > 同じ言語のGoogle音声 > 端末標準音声。
  // 同一言語の別地域を選ぶ場合は優先度を下げ、アクセントの違いを抑える。
  const ranked = matching.sort((a, b) =>
    (speechVoiceQuality(b) + (String(b.lang).toLowerCase() === locale.toLowerCase() ? 150 : 0))
    - (speechVoiceQuality(a) + (String(a.lang).toLowerCase() === locale.toLowerCase() ? 150 : 0)));
  return ranked[0] ?? null;
}

/** 読み上げに使用するBCP 47言語タグを返す。 */
function getGuidanceSpeechLocale() {
  if (!isEnglish()) return "ja-JP";
  return state.guidanceVoiceLanguage || "en-US";
}

/** 音声案内言語に応じた読み上げ速度を返す。 */
function getGuidanceSpeechRate() {
  const rate = Number(getVoiceProfile().rate);
  return [0.8, 0.9, 1, 1.1].includes(rate) ? rate : (isEnglish() ? 0.9 : 1);
}

/** 端末音声の音量上限は1。端末や車載機の音量を変更する値ではない。 */
function getGuidanceSpeechVolume() {
  const volume = Number(getVoiceProfile().volume);
  return Number.isFinite(volume) ? Math.min(1, Math.max(0.1, volume)) : 1;
}

function getVoiceProfile() {
  const profile = state.voiceProfiles[getGuidanceSpeechLocale()];
  return profile && typeof profile === "object" && !Array.isArray(profile) ? profile : {};
}

/** 言語ごとに音声・速度・アプリ内音量を保存する。 */
function saveVoiceProfile() {
  state.voiceProfiles[getGuidanceSpeechLocale()] = {
    voiceURI: voiceSelect?.value || "",
    rate: Number(voiceRateSelect?.value) || getGuidanceSpeechRate(),
    volume: Number(voiceVolumeInput?.value || 100) / 100,
  };
  try { localStorage.setItem("parkingGuideVoiceProfiles", JSON.stringify(state.voiceProfiles)); } catch {}
}

/** ブラウザーが提供する実在音声のみ選べる。別言語の選択は混ぜない。 */
function updateVoiceControls() {
  const locale = getGuidanceSpeechLocale();
  const profile = getVoiceProfile();
  const voices = getSpeechVoices().filter((voice) => String(voice.lang).toLowerCase().split("-")[0]
    === locale.toLowerCase().split("-")[0]);
  if (voiceSelect) {
    const choices = [{ value: "", label: ui("自動（端末の音声）", "Automatic (device voice)") },
      ...voices.map((voice) => ({ value: voice.voiceURI, label: `${voice.name} (${voice.lang})${voice.localService ? ui(" · 端末内", " · On device") : ui(" · 通信利用", " · Online")}` }))];
    voiceSelect.replaceChildren(...choices.map((choice) => {
      const option = document.createElement("option");
      option.value = choice.value;
      option.textContent = choice.label;
      return option;
    }));
    voiceSelect.value = voices.some((voice) => voice.voiceURI === profile.voiceURI) ? profile.voiceURI : "";
    // VOICEVOX混雑時も端末音声を選択しておけるよう常時操作可能にする。
    voiceSelect.disabled = false;
  }
  if (voiceRateSelect) voiceRateSelect.value = String(getGuidanceSpeechRate());
  if (voiceVolumeInput) voiceVolumeInput.value = String(Math.round(getGuidanceSpeechVolume() * 100));
  if (voiceVolumeLabel) voiceVolumeLabel.textContent = `${Math.round(getGuidanceSpeechVolume() * 100)}%`;
}

/** 音声案内用の駐車区画種別ラベルを返す。 */
function getSpokenSpaceTypeLabel(type) {
  const locale = getGuidanceSpeechLocale();

  const labels = {
    "ja-JP": {
      standard: "普通車区画",
      compact: "軽・小型車区画",
      accessible: "車椅子使用者用区画",
      ev: "EV充電区画",
    },
    "en-US": {
      standard: "standard parking space",
      compact: "compact parking space",
      accessible: "accessible parking space",
      ev: "electric vehicle charging space",
    },
    "en-GB": {
      standard: "standard parking space",
      compact: "compact parking space",
      accessible: "accessible parking space",
      ev: "electric vehicle charging space",
    },
    "zh-CN": {
      standard: "普通车位",
      compact: "小型车车位",
      accessible: "无障碍车位",
      ev: "电动车充电车位",
    },
    "ko-KR": {
      standard: "일반 주차구역",
      compact: "경차 주차구역",
      accessible: "장애인 전용 주차구역",
      ev: "전기차 충전 주차구역",
    },
    "es-ES": {
      standard: "plaza de aparcamiento estándar",
      compact: "plaza para vehículo compacto",
      accessible: "plaza de aparcamiento accesible",
      ev: "plaza para vehículo eléctrico",
    },
  };

  return labels[locale]?.[type]
    ?? getSpaceTypeLabel(type);
}

/** 日本語固定 / English表示時の多言語音声選択を同期する。 */
function updateVoiceModeUi() {
  const english = isEnglish();

  if (englishVoiceRow) {
    englishVoiceRow.hidden = !english;
    englishVoiceRow.style.display = english ? "grid" : "none";
  }

  guidanceVoiceInputs.forEach((input) => {
    input.checked = input.value === state.guidanceVoiceLanguage;
  });

  if (voiceModeLabel) {
    voiceModeLabel.textContent = english
      ? ui("音声案内言語", "Voice guidance language")
      : state.cloudVoiceEnabled
        ? ui("日本語 / 保存済み音声＋端末音声", "Japanese / Prepared + device voice")
        : ui("日本語 / 端末音声", "Japanese / Device voice");
  }

  if (voiceOutputModeSelect) voiceOutputModeSelect.value = state.voiceOutputMode;
  // 事前生成は日本語VOICEVOXのみ対応。英語画面では操作を表示しない。
  if (voicePrepareButton) voicePrepareButton.hidden = english;
  if (voicePrepareNamesButton) voicePrepareNamesButton.hidden = english;
  if (voicePrepareCancelButton) voicePrepareCancelButton.hidden = english;
  if (voicePrepareStatus) voicePrepareStatus.hidden = english;
  if (cloudVoiceInput) cloudVoiceInput.checked = state.cloudVoiceEnabled;
  updateVoiceControls();
  updateVoiceOutputStatus();
  updateVoiceStatus();
}

/** 音声案内ロケールの表示名を返す。 */
function getGuidanceLanguageDisplayName(locale = getGuidanceSpeechLocale()) {
  const labels = {
    "ja-JP": "日本語",
    "en-US": "English (US)",
    "en-GB": "English (UK)",
    "zh-CN": "中文",
    "ko-KR": "한국어",
    "es-ES": "Español",
  };
  return labels[locale] ?? locale;
}

/** 選択言語の音声が端末に存在しない場合の表示文。 */
function getMissingVoiceMessage(locale = getGuidanceSpeechLocale()) {
  const languageName = getGuidanceLanguageDisplayName(locale);
  return ui(
    `${languageName}の音声がこの端末・ブラウザーにありません。端末の音声データを追加するか、対応ブラウザーで試してください。`,
    `A ${languageName} voice is not available on this device or browser. Install the language voice data or try a supported browser.`,
  );
}

/** 現在実際に使われる音声名を表示する。 */
function updateVoiceStatus(message = "", stateName = "") {
  if (!voiceStatus) return;

  if (message) {
    voiceStatus.textContent = message;
  } else if (state.cloudVoiceEnabled && getGuidanceSpeechLocale() === "ja-JP") {
    voiceStatus.textContent = ui(
      "音声: 保存済みVOICEVOXを優先し、未保存分は端末の音声を使用します。",
      "Voice: saved VOICEVOX clips first; device speech for missing clips.",
    );
  } else {
    const voice = getSelectedSpeechVoice();
    const expectedGoogle = voice && /google/i.test(voice.name);

    if (voice) {
      voiceStatus.textContent = expectedGoogle
        ? ui(
            `使用音声: ${voice.name}（${voice.lang}）`,
            `Voice: ${voice.name} (${voice.lang})`,
          )
        : ui(
            `使用音声: ${voice.name}（${voice.lang}）`,
            `Voice: ${voice.name} (${voice.lang})`,
          );
    } else {
      voiceStatus.textContent = getMissingVoiceMessage();
    }
  }

  voiceStatus.classList.toggle("is-active", stateName === "active");
  voiceStatus.classList.toggle("is-error", stateName === "error");
}

/** Safariでは録音を伴わない再生を既定にする。他アプリ内のブラウザーは区別する。 */
function getDefaultVoiceOutputMode() {
  const agent = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const safari = /AppleWebKit/.test(agent) && /Safari/.test(agent)
    && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|GSA|Android/.test(agent);
  /* Safariの通話向け設定で聞こえない報告を受けた既定値。実機の出力保証はしない。 */
  return safari ? "media" : "call-test";
}

function restoreVoiceOutputMode(savedV3, legacy) {
  const options = new Set(["mix", "priority", "media", "call-test", "system"]);
  if (options.has(savedV3)) return savedV3;
  if (legacy === "call-test") return getDefaultVoiceOutputMode();
  if (["priority", "media", "system"].includes(legacy)) return legacy;
  return getDefaultVoiceOutputMode();
}

/** 案内音声の再生優先度。音量や出力先の直接変更には使用できない。 */
const VOICE_AUDIO_SESSION_TYPES = Object.freeze({
  mix: "ambient",
  priority: "transient-solo",
  media: "playback",
  "call-test": "play-and-record",
  system: "auto",
});

/** 現在の再生方式と、このブラウザーの対応状況を表示する。 */
function updateVoiceOutputStatus(message = "", isError = false) {
  if (!voiceOutputStatus) return;
  let hasSession = false;
  try {
    hasSession = typeof navigator !== "undefined" && Boolean(navigator.audioSession);
  } catch {
    hasSession = false;
  }
  if (!message && hasSession && state.voiceOutputMode === "media") {
    message = ui(
      "メディア再生を使用します。Safariで通話向け音声が聞こえない場合の代替設定です。音楽が止まる場合があります。",
      "Using media playback, an alternative when communication audio is inaudible in Safari. Music may pause.",
    );
  }
  voiceOutputStatus.textContent = message || (hasSession
    ? (state.voiceOutputMode === "call-test"
      ? ui(
        "通話向け音声を自動案内・手動案内に使用します。実際の電話ではなく、マイクも使用しません。聞こえない場合は別の方式を選んでください。",
        "Communication-style audio is used for automatic and manual guidance. No phone call or microphone is used. Choose another mode if inaudible.",
      )
      : ui(
        "再生方式を選んで「音声を試す」で確認してください。実際の音量は接続先によって異なります。",
        "Select a mode and use Test voice. Actual loudness depends on the connected device.",
      ))
    : ui(
      "このブラウザーでは再生優先度の切り替えに対応していません。端末・車載機の音量と出力先をご確認ください。",
      "This browser does not support audio priority switching. Check the device and car audio output and volume.",
    ));
  voiceOutputStatus.classList.toggle("is-error", isError);
}

/** 対応環境のみ音声再生方式を指定し、未対応環境は標準の読み上げを維持する。 */
function configureVoiceAudioSession() {
  try {
    if (typeof navigator === "undefined" || !navigator.audioSession) return false;
    const type = VOICE_AUDIO_SESSION_TYPES[state.voiceOutputMode] ?? "ambient";
    navigator.audioSession.type = type;
    return navigator.audioSession.type === type;
  } catch {
    return false;
  }
}

/** 独占再生終了時に、他のアプリの音声と混ぜられる設定へ復帰する。 */
function releasePriorityAudioSession() {
  try {
    if (typeof navigator !== "undefined"
        && ["transient-solo", "play-and-record", "playback"].includes(navigator.audioSession?.type)) {
      navigator.audioSession.type = "ambient";
    }
  } catch {
    /* 未対応環境ではブラウザーに任せる。 */
  }
}

/** 音声合成とは別の短いテスト音で、接続先への出力状態を確かめる。 */
async function playVoiceOutputTestSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    updateVoiceOutputStatus(
      ui("このブラウザーではテスト音を再生できません。", "Output sound test is unavailable in this browser."),
      true,
    );
    return false;
  }

  cancelSpeech();
  configureVoiceAudioSession();
  let context = null;
  try {
    context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const startAt = context.currentTime;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, startAt);
    /* テスト音は急に鳴り始めないよう小さめの音量でフェードさせる。 */
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(0.12, startAt + 0.08);
    gain.gain.setValueAtTime(0.12, startAt + 1.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.95);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.addEventListener("ended", () => {
      void context.close().catch(() => {});
      releasePriorityAudioSession();
    }, { once: true });
    /* ユーザーのボタン操作に連動して AudioContext を起動する。 */
    const resumePromise = context.resume();
    oscillator.start();
    oscillator.stop(startAt + 2);
    await resumePromise;
    updateVoiceOutputStatus(ui(
      "約2秒のテスト音を再生します。聞こえない場合はiPhoneの再生先と車載機の入力を確認してください。",
      "Playing a two-second tone. If inaudible, check the iPhone output route and car audio source.",
    ));
    return true;
  } catch {
    if (context) void context.close().catch(() => {});
    releasePriorityAudioSession();
    updateVoiceOutputStatus(
      ui("テスト音を再生できませんでした。", "Could not play the output test sound."),
      true,
    );
    return false;
  }
}

/** 通話向け音声の間だけ、テスト音と同じ Web Audio 経路を準備する。 */
let activeSpeechAudioRoute = null;

/** 古い経路を停止し、音声が終わった後に無音の音源を残さない。 */
function stopSpeechAudioRoute() {
  const route = activeSpeechAudioRoute;
  activeSpeechAudioRoute = null;
  if (!route) return;
  for (const source of route.voiceSources || (route.voiceSource ? [route.voiceSource] : [])) {
    try { source.stop(); } catch { /* 終了済みの音声。 */ }
  }
  try { route.oscillator.stop(); } catch { /* 停止済みなら無視する。 */ }
  try { void Promise.resolve(route.context.close()).catch(() => {}); }
  catch { /* ブラウザー側の終了失敗は案内終了を妨げない。 */ }
}

/**
 * 通話向け設定のとき、短い接続確認音の準備と音声中の経路維持を行う。
 * 実際の発話は引き続き SpeechSynthesis が担当し、音量増幅はできない。
 */
function prepareSpeechAudioRoute(forAudioFile = false) {
  stopSpeechAudioRoute();
  if (!forAudioFile && state.voiceOutputMode !== "call-test") return false;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return false;

  let context = null;
  try {
    configureVoiceAudioSession();
    context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, now);
    gain.gain.setValueAtTime(0.00001, now);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    const route = { context, oscillator, gain };
    activeSpeechAudioRoute = route;
    /* 操作時に準備する。自動案内で起動が拒否されても音声合成は継続。 */
    const resumed = context.resume();
    if (resumed?.catch) {
      void resumed.catch(() => {
        if (activeSpeechAudioRoute === route) stopSpeechAudioRoute();
      });
    }
    return true;
  } catch {
    if (context) {
      try { void Promise.resolve(context.close()).catch(() => {}); } catch {}
    }
    activeSpeechAudioRoute = null;
    return false;
  }
}

/** 音声の直前に、接続先テスト音と同じ周波数の短いチャイムを鳴らす。 */
function cueSpeechAudioRoute() {
  const route = activeSpeechAudioRoute;
  if (!route) return;
  try {
    const now = route.context.currentTime;
    const gain = route.gain.gain;
    gain.cancelScheduledValues?.(now);
    gain.setValueAtTime(0.00001, now);
    gain.linearRampToValueAtTime(0.12, now + 0.035);
    gain.setValueAtTime(0.12, now + 0.13);
    gain.linearRampToValueAtTime(0.00001, now + 0.24);
  } catch {
    stopSpeechAudioRoute();
  }
}

/** 画面へ戻った際、ブラウザーが一時停止した読み上げだけを再開する。 */
function resumePausedSpeechOnReturn() {
  if (document.hidden || !state.voiceEnabled) return;
  // iPhoneで画面復帰時にWeb Audioだけが一時停止する場合にも復帰させる。
  if (activeSpeechAudioRoute?.context?.state === "suspended") {
    configureVoiceAudioSession();
    void activeSpeechAudioRoute.context.resume?.().catch?.(() => {});
  }
  if (window.speechSynthesis?.paused) {
    configureVoiceAudioSession();
    window.speechSynthesis.resume?.();
  }
}

let speechRequestId = 0;
let pendingCloudVoiceController = null;
// iOSのWeb SpeechがUtteranceを途中で解放しないよう参照を保持する。
let activeDeviceSpeechUtterance = null;

/** Web Speech と外部TTSを区別して外部サービスの状態を常に表示する。 */
function setCloudVoiceDiagnostic(message, isError = false) {
  if (!cloudVoiceDiagnostic) return;
  cloudVoiceDiagnostic.textContent = message;
  cloudVoiceDiagnostic.classList.toggle("is-error", isError);
  cloudVoiceDiagnostic.classList.toggle("is-active", !isError);
}

/** 外部サービスの技術的エラーを、個人情報を含めずに説明する。 */
function describeCloudVoiceError(error) {
  const code = String(error?.message ?? "");
  if (error?.name === "AbortError") return ui(
    "通信時間切れ（タイムアウト）", "Timed out",
  );
  if (error?.name === "TypeError") return ui(
    "通信エラー（ネットワーク・CORS制限の可能性）",
    "Network error (possibly CORS restrictions)",
  );
  if (code.includes("HTTP 429")) return ui(
    "音声サービスが混雑しています（HTTP 429）", "Voice service is busy (HTTP 429)",
  );
  if (/HTTP 5[0-9]{2}/.test(code)) return ui(
    "音声サービス側の障害（HTTP 5xx）", "Voice service error (HTTP 5xx)",
  );
  if (code.includes("Audio generation is taking too long")) return ui(
    "音声の生成が制限時間に間に合いませんでした",
    "Audio generation did not finish in time",
  );
  if (code.includes("Invalid audio response")) return ui(
    "外部サービスからの応答形式が予期したものと異なります",
    "Unexpected response format",
  );
  return ui(
    "音声の生成・ダウンロード・再生に失敗しました",
    "Voice synthesis, download, or playback failed",
  );
}

/** 再生中だけでなく、音声一覧を待っている読み上げも取り消す。 */
function cancelSpeech() {
  speechRequestId += 1;
  activeDeviceSpeechUtterance = null;
  pendingCloudVoiceController?.abort();
  pendingCloudVoiceController = null;
  window.speechSynthesis?.cancel?.();
  stopSpeechAudioRoute();
  releasePriorityAudioSession();
}

/**
 * 日本語の案内文を利用者の明示的な同意がある場合だけ音声ファイルへ変換する。
 * tts.quest のURLは必ず同社ドメインか確認し、外部から返された任意のURLへ接続しない。
 */
function isTrustedVoiceAudioUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && /^audio[0-9]+\.tts\.quest$/.test(url.hostname)
      && /^\/v1\/data\/[a-zA-Z0-9]+\/(?:audio\.(?:wav|mp3)|status\.json)$/.test(url.pathname);
  } catch {
    return false;
  }
}

/** 音声ファイルの最大振幅を測り、最大3倍まで補正する。端末音量は変更しない。 */
function getAudioFileGain(buffer) {
  if (!buffer.getChannelData || !buffer.numberOfChannels) return 1;
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    for (const sample of buffer.getChannelData(channel)) peak = Math.max(peak, Math.abs(sample));
  }
  return peak > 0 ? Math.min(3, 0.9 / peak) : 1;
}

/** 端末に事前保存された音声を優先し、未保存の場合のみ生成して保存する。 */
async function playCloudVoiceAudio(message, requestId, isPreview = false, parts = null, roles = null, onComplete = null) {
  const route = activeSpeechAudioRoute;
  if (!route || !route.context.decodeAudioData || !route.context.createBufferSource
      || !window.ParkingVoiceAudioCache) {
    setCloudVoiceDiagnostic(ui("保存音声の再生機能が利用できません。", "Saved audio playback is unavailable."), true);
    return false;
  }
  const controller = new AbortController();
  pendingCloudVoiceController?.abort();
  pendingCloudVoiceController = controller;
  try {
    setCloudVoiceDiagnostic(ui("保存済みの音声を確認しています。", "Checking saved audio."));
    const clips = [];
    let fromSavedParts = false;
    let playbackParts = parts;
    if (Array.isArray(parts) && parts.length > 0) {
      // 保存済み部品だけで構築する。1つでも不足するなら従来の全文合成へ戻す。
      // 案内の最中に大量の部品を生成して遅延させない。
      try {
        // 重複するエリア名・番号は1回だけ取得し、個々の音声は並列で取り出す。
        // 再生の順序は元のpartsで維持する（同じ駐車枠を2回案内する仕様）。
        // 既存の「A列12」の全文部品があればそれを優先する。
        // 欠けている駐車枠だけ「えー」「れつ」「じゅうに」などを組み立てる。
        // 施設名や注意文の独自の読みは分割しない。
        const requests = new Map();
        parts.forEach((piece, index) => {
          const role = roles?.[index] || "fixed";
          const key = role + "\u0000" + piece;
          if (!requests.has(key)) requests.set(key, { piece, role });
        });
        const savedOptions = { signal: controller.signal, cachedOnly: true, remote: true };
        async function fetchSpaceOrOriginal({ piece, role }) {
          try {
            return [{ text: piece, audio: await window.ParkingVoiceAudioCache.get(piece, savedOptions) }];
          } catch (error) {
            if (role !== "駐車枠" || controller.signal.aborted) throw error;
            const fragments = window.ParkingVoiceAssembler?.savedSpacePieces?.(piece) || [piece];
            if (fragments.length < 2) throw error;
            const audio = await Promise.all(fragments.map(fragment =>
              window.ParkingVoiceAudioCache.get(fragment, savedOptions)));
            return fragments.map((text, index) => ({ text, audio: audio[index] }));
          }
        }
        let preparationTimer = null;
        let saved;
        try {
          saved = await Promise.race([
            Promise.all([...requests].map(async ([key, request]) =>
              [key, await fetchSpaceOrOriginal(request)])),
            new Promise((_, reject) => {
              preparationTimer = setTimeout(() => {
                controller.abort();
                reject(new Error("Prepared audio retrieval timed out"));
              }, isPreview ? 2400 : 1700);
            }),
          ]);
        } finally {
          if (preparationTimer !== null) clearTimeout(preparationTimer);
        }
        const copies = new Map(saved);
        playbackParts = [];
        parts.forEach((piece, index) => {
          const segments = copies.get((roles?.[index] || "fixed") + "\u0000" + piece);
          for (const segment of segments) {
            clips.push(segment.audio);
            playbackParts.push(segment.text);
          }
        });
        fromSavedParts = true;
      } catch {
        clips.length = 0;
      }
    }
    if (!clips.length) {
      // 保存済み全文も念のため再利用。未保存なら通信せず端末音声へ。
      // 原則は部品の組み立て再生であり、読み上げのために新規生成しない。
      clips.push(await window.ParkingVoiceAudioCache.get(message, {
        signal: controller.signal, cachedOnly: true,
      }));
    }
    if (requestId !== speechRequestId || activeSpeechAudioRoute !== route) return true;
    // 全部準備できてから連続再生する。欠損時に文章が途中で途切れるのを防ぐ。
    // 逐次デコードすると、部品数に比例して案内開始が遅れる。
    // iPhoneなどのメモリを圧迫しないよう最大6部品ずつ並列デコードする。
    const buffers = [];
    for (let index = 0; index < clips.length; index += 6) {
      const section = await Promise.all(clips.slice(index, index + 6).map(clip =>
        route.context.decodeAudioData(clip.bytes.slice(0))));
      buffers.push(...section);
      if (requestId !== speechRequestId || activeSpeechAudioRoute !== route) return true;
    }
    if (requestId !== speechRequestId || activeSpeechAudioRoute !== route) return true;
    if (route.context.state && route.context.state !== "running") {
      throw new Error("Audio playback requires a user gesture");
    }
    const rate = getGuidanceSpeechRate();
    // iOSで短いMP3を個別予約再生すると先頭だけで終了する場合がある。
    // 全部品をひとつのAudioBufferへ連結し、1音源で最後まで再生する。
    const joined = fromSavedParts
      ? window.ParkingContinuousVoice?.join?.(route.context, buffers, playbackParts)
      : null;
    const playbackBuffers = joined ? [joined] : buffers;
    route.voiceSources = [];
    let cursor = route.context.currentTime + 0.03;
    // 出力方式を変更すると予約済み再生が中断する環境があるため開始前に設定。
    configureVoiceAudioSession();
    playbackBuffers.forEach((buffer, index) => {
      const source = route.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate?.setValueAtTime(rate, route.context.currentTime);
      const level = route.context.createGain();
      level.gain.setValueAtTime(getAudioFileGain(buffer) * getGuidanceSpeechVolume(), route.context.currentTime);
      source.connect(level);
      level.connect(route.context.destination);
      route.voiceSources.push(source);
      route.voiceSource = source;
      if (index === playbackBuffers.length - 1) {
        source.addEventListener("ended", () => {
          if (requestId !== speechRequestId || activeSpeechAudioRoute !== route) return;
          stopSpeechAudioRoute();
          releasePriorityAudioSession();
          updateVoiceStatus();
          // 音声ファイルの最後の部品が終わった場合だけ完了通知する。
          onComplete?.();
        }, { once: true });
      }
      source.start(cursor);
      // 「繰り返します」の後は聞き逃し防止のため長めに区切る。
      // 名前や番号の前後は途切れないようにする。
      const segment = playbackParts?.[index] || "";
      const pause = /繰り返します。|くりかえします。/.test(segment) ? 0.38
        : /[。！？]$/.test(segment) ? 0.18 : 0;
      cursor += buffer.duration / rate + (fromSavedParts && !joined ? pause : 0);
    });
    publishGuidanceTranscript("", fromSavedParts
      ? ui("保存済みの音声部品を再生中", "Playing saved audio components")
      : ui("保存済み音声を再生中", "Playing saved audio"));
    setCloudVoiceDiagnostic(fromSavedParts
      ? ui("事前生成した音声部品を組み立てて再生しています。", "Playing assembled prepared voice clips.")
      : clips[0]?.source === "saved"
        ? ui("保存済み音声を再生しています（通信不要）。", "Playing saved audio (no network required).")
        : ui("保存済みの案内音声を再生しています。", "Playing previously saved guidance."));
    updateVoiceStatus(ui("VOICEVOXの音声ファイルを再生しています。", "Playing VOICEVOX audio."), "active");
    return true;
  } catch (error) {
    if (requestId === speechRequestId) {
      // 部品未保存は正常な状態。赤いエラーとして扱わない。
      setCloudVoiceDiagnostic(ui(
        "音声部品がまだ保存されていないため、端末音声で続きを読み上げます。",
        "Some audio clips are not saved. Continuing with the device voice.",
      ), false);
    }
    return false;
  } finally {
    if (pendingCloudVoiceController === controller) pendingCloudVoiceController = null;
  }
}

/** 状態だけを表示し、読み上げる文章を画面へ複製しない。 */
let lastGuidanceMode = "";
function publishGuidanceTranscript(_message, mode = "") {
  if (mode) lastGuidanceMode = mode;
  for (const node of document.querySelectorAll?.(".guidance-audio-mode") || []) {
    node.textContent = lastGuidanceMode || ui("音声案内は待機中です。", "Voice guidance is ready.");
  }
}

/**
 * 固定文・店舗名・区画番号を組み立てた文章を、
 * 端末の同一音声で「意味のある文」ごとに順番に再生する。
 * 1部品ごとに音声合成しないため不自然な声の切れ目を減らす。
 * 外部のtts.questへは一切アクセスしない。
 */
function speakDeviceAssembledParts(message, parts, requestId, onComplete = null, onError = null) {
  const speech = window.speechSynthesis;
  if (!speech || !window.SpeechSynthesisUtterance) return false;
  const segmented = window.ParkingVoiceAssembler?.segments?.(parts)
    || [{ text: message, pauseAfterMs: 0 }];
  // iOSは1文終了後に別のspeechSynthesis.speakを開始すると無音になりやすい。
  // 一般的な案内台本(約200字)は、文間の句読点を残した1回の発話にする。
  const agent = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isIOS = /iPhone|iPad|iPod/.test(agent) && /AppleWebKit/.test(agent);
  const chunks = isIOS && message.length <= 360
    ? [{ text: message, pauseAfterMs: 0 }] : segmented;
  if (!chunks.length) return false;
  const locale = getGuidanceSpeechLocale();
  const candidates = getSpeechVoices();
  const selectedVoice = getSelectedSpeechVoice(candidates);
  const localVoice = [...candidates].sort((a,b)=>speechVoiceQuality(b)-speechVoiceQuality(a))
    .find(v => v.localService && String(v.lang || "").toLowerCase().split("-")[0] === locale.toLowerCase().split("-")[0]);
  let index = 0, usedLocalFallback = false;
  // SpeechSynthesisは手動cancelしても遅れてend/errorを発生させるため、requestIdで検証。
  function advance() {
    if (requestId !== speechRequestId || index >= chunks.length) return;
    const chunk = chunks[index];
    const utterance = new SpeechSynthesisUtterance(localeForSpeechMessage(chunk.text));
    activeDeviceSpeechUtterance = utterance;
    utterance.lang = locale;
    const selected = usedLocalFallback ? (localVoice || selectedVoice) : (selectedVoice || localVoice);
    if (selected) utterance.voice = selected;
    utterance.rate = getGuidanceSpeechRate();
    utterance.pitch = 1;
    utterance.volume = getGuidanceSpeechVolume();
    let started = false, settled = false;
    const watchdog = setTimeout(() => {
      if (started || settled || requestId !== speechRequestId) return;
      if (!usedLocalFallback && localVoice && localVoice !== selectedVoice) {
        settled = true;
        usedLocalFallback = true;
        speech.cancel();
        advance();
      } else {
        settled = true;
        speech.cancel();
        stopSpeechAudioRoute();
        releasePriorityAudioSession();
        updateVoiceStatus(ui("端末の音声を開始できません。画面の区画情報と現地の表示をご確認ください。", "Device speech did not start. Check the parking information and on-site signs."), "error");
        onError?.();
      }
    }, 5000);
    utterance.addEventListener("start", () => {
      started = true;
      clearTimeout(watchdog);
      if (requestId !== speechRequestId) return;
      publishGuidanceTranscript("", ui("音声で案内中（固定文と名称を組み立て）", "Speaking assembled guidance"));
      updateVoiceStatus(ui("端末の音声で案内しています。", "Speaking with device voice."), "active");
    });
    utterance.addEventListener("end", () => {
      clearTimeout(watchdog);
      if (settled || requestId !== speechRequestId) return;
      settled = true;
      if (activeDeviceSpeechUtterance === utterance) activeDeviceSpeechUtterance = null;
      index += 1;
      if (index < chunks.length) {
        // 文意が切れる位置だけに短い間を作り、番号を繰り返す前は長めに区切る。
        setTimeout(() => { if (requestId === speechRequestId) advance(); }, chunk.pauseAfterMs);
      } else {
        stopSpeechAudioRoute();
        releasePriorityAudioSession();
        updateVoiceStatus();
        publishGuidanceTranscript("", ui("案内の読み上げが完了しました。", "Guidance announcement finished."));
        onComplete?.();
      }
    });
    utterance.addEventListener("error", event => {
      clearTimeout(watchdog);
      if (settled || requestId !== speechRequestId) return;
      settled = true;
      if (activeDeviceSpeechUtterance === utterance) activeDeviceSpeechUtterance = null;
      if (!usedLocalFallback && localVoice && localVoice !== selectedVoice
          && !["canceled", "interrupted", "not-allowed"].includes(event.error)) {
        usedLocalFallback = true;
        advance();
      } else {
        stopSpeechAudioRoute();
        releasePriorityAudioSession();
        updateVoiceStatus(ui("端末の音声が中断されました。画面の案内をご確認ください。", "Device speech was interrupted. Follow the visible text."), "error");
        onError?.();
      }
    });
    try { speech.speak(utterance); }
    catch {
      clearTimeout(watchdog);
      settled = true;
      stopSpeechAudioRoute();
      releasePriorityAudioSession();
      updateVoiceStatus(ui("端末音声を開始できません。画面の案内をご確認ください。", "Device speech failed to start."), "error");
      onError?.();
    }
  }
  configureVoiceAudioSession();
  speech.cancel();
  advance();
  return true;
}

/** Web Speech APIで無料読み上げを行う。 */
function speakText(message, { preview = false, userGesture = false, parts = null, roles = null, onComplete = null, onError = null } = {}) {
  if (!message) return false;
  if (!preview) publishGuidanceTranscript(message, ui("読み上げの準備中", "Preparing guidance"));
  if (getGuidanceSpeechLocale() === "ja-JP" && typeof normalizeJapaneseSpeech === "function") {
    message = normalizeJapaneseSpeech(message);
    if (parts) parts = parts.map(value => normalizeJapaneseSpeech(value));
  }

  /* 日本語の音声ファイル方式は本人が選んだ場合にのみ外部へ文章を送信する。 */
  const tryAudioFile = state.cloudVoiceEnabled
    && getGuidanceSpeechLocale() === "ja-JP"
    && Boolean(window.AudioContext || window.webkitAudioContext);

  if (tryAudioFile) {
    cancelSpeech();
    prepareSpeechAudioRoute(true);
    const requestId = ++speechRequestId;
    window.speechSynthesis?.cancel?.();
    void playCloudVoiceAudio(message, requestId, preview, parts, roles, onComplete).then((played) => {
      if (played || requestId !== speechRequestId) return;
      stopSpeechAudioRoute();
      releasePriorityAudioSession();
      if ("speechSynthesis" in window && "SpeechSynthesisUtterance" in window) {
        updateVoiceStatus(ui("音声を端末で再生しています。", "Playing guidance with device speech."), "active");
        if (parts?.length) speakDeviceAssembledParts(message, parts, requestId, onComplete, onError);
        else void speakTextWhenVoicesReady(message, requestId, false, false, onComplete, onError);
      } else {
        updateVoiceStatus(ui(
          "このブラウザーで音声を再生できません。画面の区画情報と現地の表示をご確認ください。",
          "This browser cannot play speech. Check the parking information and on-site signs.",
        ), "error");
        onError?.();
      }
    });
    return true;
  }

  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    onError?.();
    return false;
  }
  /* 保存部品がなくてもPDF台本から組み立て、端末の声で一文ずつ再生。 */
  cancelSpeech();
  prepareSpeechAudioRoute();
  if (parts?.length) {
    speakDeviceAssembledParts(message, parts, ++speechRequestId, onComplete, onError);
  } else {
    void speakTextWhenVoicesReady(message, undefined, userGesture, false, onComplete, onError);
  }
  return true;
}

function localeForSpeechMessage(message) {
  return getGuidanceSpeechLocale() === "ja-JP" && typeof normalizeJapaneseSpeech === "function" ? normalizeJapaneseSpeech(message) : message;
}

/** 音声一覧の読み込みを待ってからGoogle音声を指定して読み上げる。 */
async function speakTextWhenVoicesReady(message, requestId = ++speechRequestId, userGesture = false, localRetry = false, onComplete = null, onError = null) {
  const initialVoices = getSpeechVoices();
  // iPhoneでは最初の音声をタップ操作内で要求する。音声一覧が未取得でもOS標準音声で開始する。
  const voices = initialVoices.length || userGesture ? initialVoices : await waitForSpeechVoices();
  if (requestId !== speechRequestId) return;
  /* 直接呼ばれた場合も準備する。準備に失敗しても従来の読み上げを行う。 */
  if (!activeSpeechAudioRoute) prepareSpeechAudioRoute();
  configureVoiceAudioSession();
  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(localeForSpeechMessage(message));
  const locale = getGuidanceSpeechLocale();
  const localVoices = [...voices].sort((a,b)=>speechVoiceQuality(b)-speechVoiceQuality(a));
  const localVoice = localVoices.find(v=>v.localService && String(v.lang).toLowerCase()===locale.toLowerCase())
    || localVoices.find(v=>v.localService && String(v.lang).split("-")[0]===locale.split("-")[0]);
  const voice = localRetry || window.navigator?.onLine === false ? localVoice : getSelectedSpeechVoice(voices);

  if (isEnglish() && !voice) {
    updateVoiceStatus(
      getMissingVoiceMessage(locale),
      "error",
    );
  }

  if (voice) {
    utterance.voice = voice;
    utterance.lang = locale;
  } else {
    utterance.lang = locale;
  }

  /* 速度設定は getGuidanceSpeechRate に集約する。 */
  utterance.rate = getGuidanceSpeechRate();
  utterance.pitch = 1;
  /* Web Speech API の音量上限は 1。端末の再生音量は利用者が調整する。 */
  utterance.volume = getGuidanceSpeechVolume();

  let started = false, settled = false;
  const startWatchdog = setTimeout(() => {
    if (started || settled || requestId !== speechRequestId) return;
    settled = true;
    if (!localRetry && localVoice && localVoice !== voice) {
      void speakTextWhenVoicesReady(message, requestId, false, true, onComplete, onError);
    } else {
      window.speechSynthesis.cancel();
      stopSpeechAudioRoute();
      releasePriorityAudioSession();
      updateVoiceStatus(ui("音声を開始できません。画面の区画情報と現地の表示をご確認ください。", "Voice did not start. Check the parking information and on-site signs."), "error");
      onError?.();
    }
  }, 6000);
  utterance.addEventListener("start", () => {
    if (settled || requestId !== speechRequestId) return;
    started = true;
    clearTimeout(startWatchdog);
    updateVoiceStatus(
      ui(
        `${voice?.name ?? "ブラウザー標準音声"}で読み上げています。`,
        `Speaking with ${voice?.name ?? "the browser default voice"}.`,
      ),
      "active",
    );
  });
  utterance.addEventListener("end", () => {
    clearTimeout(startWatchdog);
    if (settled || requestId !== speechRequestId) return;
    settled = true;
    stopSpeechAudioRoute();
    releasePriorityAudioSession();
    updateVoiceStatus();
    onComplete?.();
  });
  utterance.addEventListener("error", (event) => {
    clearTimeout(startWatchdog);
    if (settled || requestId !== speechRequestId) return;
    settled = true;
    if (!localRetry && localVoice && localVoice !== voice && !["canceled", "interrupted", "not-allowed"].includes(event.error)) {
      void speakTextWhenVoicesReady(message, requestId, false, true, onComplete, onError);
      return;
    }
    stopSpeechAudioRoute();
    releasePriorityAudioSession();
    updateVoiceStatus(
      ui("音声を再生できません。画面の区画情報と現地の表示をご確認ください。", "Voice unavailable. Check the parking information and on-site signs."),
      "error",
    );
    onError?.();
  });

  /* Web Audio のチャイムと端末音声の聞こえ方を同じ案内内で比較できる。 */
  cueSpeechAudioRoute();
  try {
    window.speechSynthesis.speak(utterance);
  } catch {
    if (settled || requestId !== speechRequestId) return;
    settled = true;
    clearTimeout(startWatchdog);
    stopSpeechAudioRoute();
    releasePriorityAudioSession();
    updateVoiceStatus(ui("音声を開始できません。画面の区画情報と現地の表示をご確認ください。", "Voice did not start. Check the parking information and on-site signs."), "error");
    onError?.();
  }
}

/** PDF台本の固定音声と店舗名・駐車枠番号を組み立てる。 */
function makePreparedScript(id, values = {}) {
  const bank = window.ParkingVoiceGuideScripts;
  if (!bank) return null;
  const locale = getGuidanceSpeechLocale();
  const result = bank.build(id, values, locale);
  const prefixes = [];
  if (getOperatingStatus()?.closingSoon && id !== "closing_soon")
    prefixes.push(...bank.build("closing_soon", {}, locale).parts);
  if (state.selectedFacility?.id === VOICE_TEST_FACILITY_ID &&
      ["start_single", "start_complex", "space_found", "space_none", "retry_found", "retry_none"].includes(id))
    prefixes.unshift(...bank.build("voice_test_notice", {}, locale).parts);
  const sourceParts = [...prefixes, ...result.parts];
  const parts = sourceParts.map(x => x.text);
  const roles = sourceParts.map(x => x.role);
  return { parts, roles, text: parts.join("") };
}
function speakPreparedScript(id, values = {}, options = {}) {
  if (!state.voiceEnabled) return false;
  const script = makePreparedScript(id, values);
  return script ? speakText(script.text, { ...options, parts: script.parts, roles: script.roles }) : false;
}
function startScript() {
  if (!window.ParkingVoiceGuideScripts || !state.selectedFacility) return null;
  const locale = getGuidanceSpeechLocale();
  const facility = getFacilitySpokenName(locale) || (locale === "ja-JP" ? "目的施設" : "the destination");
  const destination = (locale === "ja-JP" && state.selectedDestination?.nameReading)
    || state.selectedDestination?.name;
  const level = getFacilityOccupancy(state.selectedFacility).level;
  const messages = locale === "ja-JP" ? {
    open:"比較的空いています", busy:"混雑しています",
    full:"満車と判定されています", unknown:"空き状況を確認できていません",
    closed:"営業時間外です", rest:"休業しています",
  } : {
    open:"spaces are available", busy:"busy", full:"full",
    unknown:"availability is not confirmed", closed:"closed", rest:"closed today",
  };
  const occupancy = messages[level] || messages.unknown;
  return destination
    ? makePreparedScript("start_complex", { "目的施設名":facility, "目的店舗名":destination, "混雑状況":occupancy })
    : makePreparedScript("start_single", { "目的店舗名":facility, "混雑状況":occupancy });
}
function parkingScript() {
  const locale = getGuidanceSpeechLocale();
  if (state.searchOutcome === "not-found") {
    if (isRecordedReplayFacility(state.selectedFacility)) return null;
    const level = getFacilityOccupancy(state.selectedFacility).level;
    if (level === "rest" || level === "closed")
      return makePreparedScript(level === "rest" ? "rest" : "closed_unknown", {
        "施設名":getFacilitySpokenName(locale) || (locale === "ja-JP" ? "目的施設" : "the destination"),
      });
    if (level === "unknown") return makePreparedScript("recognition_unknown");
    return makePreparedScript(state.lastSearchWasRetry ? "retry_none" : "space_none");
  }
  if (!state.recommendedSpace) return null;
  return makePreparedScript(state.lastSearchWasRetry ? "retry_found" : "space_found", {
    "駐車枠":getSpokenSpaceId(state.recommendedSpace, locale),
  });
}

/**
 * 施設選択時、開始案内と接近・再探索案内の共通音声部品を先読みする。
 * 端末に保存済みなら通信しない。クラウドに完成済みなら取得してキャッシュする。
 * 音声を新規合成するAPIには接続しない。端末の通信を圧迫しないよう3件ずつ。
 */
let voicePreloadSequence = 0;
function preloadPreparedGuidanceClips() {
  if (!state.cloudVoiceEnabled || getGuidanceSpeechLocale() !== "ja-JP"
      || !state.selectedFacility || !window.ParkingVoiceAudioCache?.get) return;
  // 施設変更・店舗変更で前の処理を中止。端末の通信を占有しないよう3件ずつ取得する。
  const version = ++voicePreloadSequence;
  let scripts = [];
  let numberParts = [];
  let arrivalFixedParts = [];
  try {
    const bank = window.ParkingVoiceGuideScripts;
    scripts = [startScript(), makePreparedScript("approaching"),
      makePreparedScript("retry_started"), makePreparedScript("space_none"),
      makePreparedScript("retry_none")].filter(Boolean);
    // 結果画面に入る前に「案内する駐車枠」「繰り返します」「安全案内」も準備。
    for (const id of ["space_found", "retry_found"]) {
      const guide = bank?.build(id, { "駐車枠": "いち" });
      if (guide) arrivalFixedParts.push(
        ...guide.parts.filter(part => part.role === "fixed").map(part => part.text)
      );
    }
    const layout = getFacilityLayout(state.selectedFacility);
    if (layout?.objects?.length) {
      // ユーザーへ実際に案内する番号と同じ正規化規則を使用する。
      // 多数の区画がある施設では通信量を抑え、先頭48種類まで先読みする。
      numberParts = [...new Set(createLayoutParkingSpaces(layout, state.selectedFacility)
        .map(space => getSpokenSpaceId(space, "ja-JP")).filter(Boolean))].slice(0, 48);
    }
  } catch { return; }
  const normalize = part => typeof normalizeJapaneseSpeech === "function"
    ? normalizeJapaneseSpeech(part) : part;
  // 重要な到着案内の固定文を、最大48件の区画番号より先に準備する。
  // 言葉遣い・施設名・区画番号の読み自体には変更を加えない。
  const reusableNumberParts = numberParts.flatMap(part =>
    window.ParkingVoiceAssembler?.savedSpacePieces?.(normalize(part)) || [normalize(part)]);
  const parts = [...new Set([
    ...scripts.slice(0, 1).flatMap(script => script.parts),
    ...arrivalFixedParts,
    ...reusableNumberParts,
    ...numberParts,
    ...scripts.slice(1).flatMap(script => script.parts),
  ].map(normalize))].filter(Boolean);
  void (async () => {
    for (let i = 0; i < parts.length; i += 3) {
      if (version !== voicePreloadSequence || !state.cloudVoiceEnabled) break;
      await Promise.allSettled(parts.slice(i, i + 3).map(part =>
        window.ParkingVoiceAudioCache.get(part, { cachedOnly: true, remote: true })));
    }
  })();
}
/** 施設選択時に保存済み音声を先読み。外部TTSへ生成を依頼しない。 */
function preloadPreparedStoreName(name) {
  if (!state.cloudVoiceEnabled || getGuidanceSpeechLocale() !== "ja-JP" || !name) return;
  const message = typeof normalizeJapaneseSpeech === "function"
    ? normalizeJapaneseSpeech(String(name)) : String(name);
  void window.ParkingVoiceAudioCache?.get(message, {
    cachedOnly: true, remote: true,
  }).catch(() => { /* 未生成の場合は端末音声で案内する。 */ });
}
/** 自動案内開始時の安全メッセージを読み上げる。 */
function getAutomaticGuidanceStartMessage(locale = getGuidanceSpeechLocale()) {
  const facility = getFacilitySpokenName(locale) || ui("もくてきしせつ", "the destination");
  const messages = {
    "ja-JP": `${facility}にちかづくと、じどうであきくかくをさがします。そうさは、あんぜんなばしょにていしゃしてからおこなってください。`,
    "en-US": `The parking space search will start automatically when you approach ${facility}. Use the controls only after stopping in a safe place.`,
    "en-GB": `The parking space search will start automatically when you approach ${facility}. Use the controls only after stopping in a safe place.`,
    "zh-CN": `接近${facility}时，将自动开始搜索停车位。请在安全地点停车后再操作。`,
    "ko-KR": `${facility}에 가까워지면 주차 공간 검색을 자동으로 시작합니다. 조작은 안전한 곳에 정차한 후에 해 주세요.`,
    "es-ES": `La búsqueda de una plaza de aparcamiento comenzará automáticamente al acercarse a ${facility}. Utilice los controles solo después de detenerse en un lugar seguro.`,
  };
  return getClosingAnnouncement(locale) + (messages[locale] ?? messages["en-US"]);
}

function speakAutomaticGuidanceStartMessage({ userGesture = false } = {}) {
  const locale = getGuidanceSpeechLocale();
  const script = locale === "ja-JP" || /^en(?:-|$)/i.test(locale) ? startScript() : null;
  // ナビ開始時点では施設から離れている可能性がある。交通規制はまだ読まない。
  const spoken = script
    ? speakText(script.text, { userGesture, parts:script.parts, roles:script.roles })
    : speakText(getAutomaticGuidanceStartMessage(), { userGesture });
  if(spoken)lastClosingAnnouncementKey=getClosingAnnouncementKey();
  return spoken;
}

/** 再探索や手動探索では、実際には検知していない「接近」を読み上げない。 */
function getCurrentGuidanceMessage(locale = getGuidanceSpeechLocale()) {
  return getClosingAnnouncement(locale) + getParkingGuidanceMessage(locale);
}
function getParkingGuidanceMessage(locale = getGuidanceSpeechLocale(), options = {}) {
  // 録画用の注意は画面に残す。音声は他の施設と同じ駐車案内のみ読み上げる。
  // 音声テスト専用施設のシナリオ注意は従来どおり維持する。
  const voiceTestWarnings = {
    "ja-JP": "これはおんせいあんないのてすとです。あきくかくはもぎでーたです。",
    "en-US": "This is a voice guidance test using simulated parking spaces. ",
    "en-GB": "This is a voice guidance test using simulated parking spaces. ",
    "zh-CN": "这是使用模拟车位的语音引导测试。",
    "ko-KR": "이것은 가상 주차 공간을 이용한 음성 안내 테스트입니다. ",
    "es-ES": "Esta es una prueba de guía por voz con plazas simuladas. ",
  };
  const specialNotice = state.selectedFacility?.id === VOICE_TEST_FACILITY_ID
    ? (voiceTestWarnings[locale] || voiceTestWarnings["en-US"]) : "";
  if (state.searchOutcome === "not-found" && !options.space) {
    if (isRecordedReplayFacility(state.selectedFacility)) {
      const waiting={
        "ja-JP":"録画の判定結果を待っています。案内できる空き区画が確認されると案内します。",
        "en-US":"Waiting for recorded results. Guidance will begin when a suitable space is confirmed.",
        "en-GB":"Waiting for recorded results. Guidance will begin when a suitable space is confirmed.",
        "zh-CN":"正在等待录像检测结果。确认合适的空车位后将开始引导。",
        "ko-KR":"녹화 영상의 판정 결과를 기다리고 있습니다. 빈 주차 공간이 확인되면 안내를 시작합니다.",
        "es-ES":"Esperando los resultados de la grabación. La guía comenzará cuando se confirme una plaza disponible."
      };
      return waiting[locale] || waiting["en-US"];
    }
    const full = summarizeOccupancy(state.currentSpaces, state.resultSimulation).level === "full";
    const fullMessages = {"ja-JP":"とうろくでーたでは、まんしゃです。", "en-US":"The saved data shows a full parking lot. ", "en-GB":"The saved data shows a full car park. ", "zh-CN":"已保存的数据显示停车场已满。", "ko-KR":"저장된 데이터상 주차장이 만차입니다. ", "es-ES":"Los datos guardados indican que el aparcamiento está lleno. "};
    return specialNotice + (full ? fullMessages[locale] ?? fullMessages["en-US"] : "") + getNoSpaceGuidanceMessage(locale);
  }
  if (!state.recommendedSpace && !options.space) return "";
  const number = getSpokenSpaceId(options.space ?? state.recommendedSpace, locale);
  const facility = getFacilitySpokenName(locale);
  const occupancy = summarizeOccupancy(options.spaces ?? state.currentSpaces, options.simulation ?? state.resultSimulation);
  const crowded = occupancy.level === "busy";
  const remaining = typeof japaneseNumber === "function" ? japaneseNumber(occupancy.available) : occupancy.available;
  const approaching = (options.autoTriggered ?? state.lastSearchWasAuto) && facility;
  const messages = {
    "ja-JP": `${approaching ? `${facility}にせっきんしました。` : facility ? `${facility}のごあんないです。` : ""}${crowded ? `こんざつしています。あきは、のこり${remaining}くかくです。` : ""}ごあんないするくかくは、${number}ばんです。くりかえします。${number}ばんです。しゅういのあんぜんと、げんちのひょうじをかくにんしてください。くかくがみつからないばあいは、こうどうでまつことなく、あんぜんにつうかしてください。`,
    "en-US": `${approaching ? `You are approaching ${facility}. ` : facility ? `Parking guidance for ${facility}. ` : ""}Your recommended parking space is ${number}. I repeat, ${number}. Check your surroundings and on-site signs before parking. If no space can be found, do not queue on the public road; safely continue past the entrance.`,
    "en-GB": `${approaching ? `You are approaching ${facility}. ` : facility ? `Parking guidance for ${facility}. ` : ""}Your recommended parking space is ${number}. I repeat, ${number}. Check your surroundings and on-site signs before parking. If no space can be found, do not queue on the public road; safely continue past the entrance.`,
    "zh-CN": `${approaching ? `已接近${facility}。` : facility ? `为您提供${facility}的停车位指引。` : ""}推荐的停车位是${number}号。重复一遍，${number}号。请确认周围安全及现场标识后停车。若找不到车位，请勿在公共道路排队等候，确认安全后继续通过。`,
    "ko-KR": `${approaching ? `${facility}에 가까워졌습니다. ` : facility ? `${facility}의 주차 공간을 안내합니다. ` : ""}안내할 주차 공간은 ${number}번입니다. 다시 말씀드립니다. ${number}번입니다. 주변의 안전과 현장 표지판을 확인한 후 주차해 주세요. 주차 공간이 없으면 공공 도로에서 기다리지 말고 안전하게 통과해 주세요.`,
    "es-ES": `${approaching ? `Se está acercando a ${facility}. ` : facility ? `Guía de aparcamiento para ${facility}. ` : ""}La plaza recomendada es la número ${number}. Repito, número ${number}. Compruebe la seguridad de su entorno y las señales antes de aparcar. Si no encuentra una plaza, no espere en la vía pública; continúe de forma segura.`,
  };
  const crowdMessages = {"en-US": `The parking lot is busy. Only ${occupancy.available} spaces remain. `, "en-GB": `The car park is busy. Only ${occupancy.available} spaces remain. `, "zh-CN": `停车场拥挤，仅剩${occupancy.available}个空车位。`, "ko-KR": `주차장이 혼잡합니다. 빈 공간은 ${occupancy.available}개입니다. `, "es-ES": `El aparcamiento está concurrido. Solo quedan ${occupancy.available} plazas. `};
  return specialNotice + (crowded && locale !== "ja-JP" ? crowdMessages[locale] ?? crowdMessages["en-US"] : "") + (messages[locale] ?? messages["en-US"]);
}

/** 交通規制を「この先」と案内する前に、少なくとも施設へ接近していることを確認する。 */
function isNearSelectedFacilityForSafety() {
  if (!state.selectedFacility) return false;
  if (state.lastSearchWasAuto === true) return true; // 自動探索の距離判定通過
  if (!state.userLocation) return false; // デモ上の参考距離を実際の接近と誤認しない
  const distance = getFacilityDistance(state.selectedFacility);
  return Number.isFinite(distance) && distance <= AUTO_GUIDANCE_DISTANCE_KM;
}

/** 施設接近時だけ交通規制を案内し、続けて通常の駐車枠案内を行う。 */
function speakCurrentGuidance() {
  const locale = getGuidanceSpeechLocale();
  const script = ["ja-JP","en-US","en-GB"].includes(locale) ? parkingScript() : null;
  const warnings = state.voiceEnabled && isNearSelectedFacilityForSafety()
    ? [...(window.ParkingTrafficSafety?.takeStaticWarnings?.("approach") || []),
       ...(window.ParkingTrafficSafety?.takeStaticWarnings?.("onsite") || [])] : [];
  const spokenWarnings = locale === "ja-JP" ? warnings : warnings.map(message => message.trim() + " ");
  const prefix = spokenWarnings.join("");
  const spoken = script
    ? speakText(prefix + script.text, { parts:[...spokenWarnings, ...script.parts],
        roles:[...spokenWarnings.map(() => "fixed"), ...script.roles] })
    : speakText(prefix + getCurrentGuidanceMessage());
  if(spoken)lastClosingAnnouncementKey=getClosingAnnouncementKey();
  return spoken;
}

/* =========================================================
   研究用：読み上げ終了を合図に画面を進める音声テスト
   ========================================================= */
const voiceTestLaunch = document.querySelector("#voice-test-launch");
const normalConditionActions = document.querySelector("#normal-condition-actions");
const voiceTestCategory = document.querySelector("#voice-test-category");
const voiceTestCount = document.querySelector("#voice-test-count");
const voiceTestProgress = document.querySelector("#voice-test-progress");
const voiceTestTitle = document.querySelector("#voice-test-title");
const voiceTestGroup = document.querySelector("#voice-test-group");
const voiceTestTranscript = document.querySelector("#voice-test-transcript");
const voiceTestStatus = document.querySelector("#voice-test-status");
const voiceTestPauseButton = document.querySelector("#voice-test-pause");
const voiceTestPreviousButton = document.querySelector("#voice-test-prev");
const voiceTestCompleteCount = document.querySelector("#voice-test-complete-count");

/** 選択施設だけにテストメニューを表示し、言語別の対応件数を示す。 */
function updateVoiceTestEntry() {
  const active = state.selectedFacility?.id === VOICE_TEST_FACILITY_ID;
  if (voiceTestLaunch) voiceTestLaunch.hidden = !active;
  if (normalConditionActions) normalConditionActions.hidden = active;
  if (!active || !window.ParkingVoiceTestScenarios) return;
  const groups = window.ParkingVoiceTestScenarios.groups;
  const locale = getGuidanceSpeechLocale();
  const value = voiceTestCategory?.value || "all";
  if (voiceTestCategory) {
    voiceTestCategory.replaceChildren(...groups.map(group =>
      new Option(isEnglish() ? group.en : group.ja, group.id)));
    voiceTestCategory.value = groups.some(group => group.id === value) ? value : "all";
  }
  const count = window.ParkingVoiceTestScenarios.scenarios(locale, voiceTestCategory?.value || "all").length;
  if (voiceTestCount) voiceTestCount.textContent = ui(
    "この条件では" + count + "種類の音声を順番にテストします。",
    count + " announcements will be tested in sequence.",
  );
}

/** 案内文と読み上げ番号は既存の管理者マップ・台本を再利用する。 */
function voiceTestScript(item) {
  const bank = window.ParkingVoiceTestScenarios;
  if (!bank) throw new Error("音声テストの台本を読み込めません。");
  const layout = getFacilityLayout(state.selectedFacility);
  const spaces = layout ? createLayoutParkingSpaces(layout, state.selectedFacility) : [];
  // 画面付きデモでは、画面に強調表示した区画と同じ番号を読み上げる。
  const space = (state.voiceTestRun && state.recommendedSpace)
    || spaces.find(candidate => candidate.spaceType === "standard") || spaces[0];
  const locale = getGuidanceSpeechLocale();
  const spokenSpace = space ? getSpokenSpaceId(space, locale) : (locale === "ja-JP" ? "ご" : "5");
  return bank.build(item, {
    facility: locale === "ja-JP" ? getFacilitySpokenName(locale) || "テスト施設" : "Test facility",
    space: spokenSpace,
    destination: locale === "ja-JP" ? "サンプル店舗" : "Sample store",
  }, locale);
}

/** 音声の開始失敗や中断時は自動で次へ移らない。 */
function voiceTestPlaybackError(run, index, token) {
  if (run !== state.voiceTestRun || state.currentScreen !== "voice-test"
      || run.index !== index || run.token !== token) return;
  run.paused = true;
  if (voiceTestStatus) voiceTestStatus.textContent = ui(
    "音声を再生できませんでした。「再開」または「次へスキップ」を押してください。",
    "Voice playback failed. Tap Resume or Skip to next.",
  );
  if (voiceTestPauseButton) voiceTestPauseButton.textContent = ui("再開", "Resume");
}

/** 最後の音声部品または最後のWeb Speech文の完了通知でのみ進める。 */
function voiceTestPlaybackComplete(run, index, token) {
  if (run !== state.voiceTestRun || state.currentScreen !== "voice-test"
      || run.index !== index || run.token !== token || run.paused) return;
  run.index += 1;
  if (run.index >= run.scenarios.length) {
    if (voiceTestCompleteCount) voiceTestCompleteCount.textContent = ui(
      run.scenarios.length + "種類の音声案内テストを終了しました。",
      "Finished " + run.scenarios.length + " voice announcements.",
    );
    showScreen("voice-test-complete");
    return;
  }
  renderVoiceTestStep();
  if (document.hidden) {
    // 背景タブでは自動発話が禁止される端末がある。
    run.paused = true;
    if (voiceTestStatus) voiceTestStatus.textContent = ui(
      "次の画面へ進みました。画面を開き「再開」を押してください。",
      "Moved to the next step. Return and tap Resume.",
    );
    if (voiceTestPauseButton) voiceTestPauseButton.textContent = ui("再開", "Resume");
  } else {
    playVoiceTestStep();
  }
}

/** MP3と端末音声を同一の完了イベントへ接続する。 */
function playVoiceTestStep() {
  const run = state.voiceTestRun;
  if (!run || state.currentScreen !== "voice-test" || !run.scenarios[run.index]) return false;
  if (!state.voiceEnabled || !voiceEnabledInput?.checked) {
    run.paused = true;
    if (voiceTestStatus) voiceTestStatus.textContent = ui(
      "音声案内がOFFです。設定へ戻って音声案内をONにしてください。",
      "Voice guidance is off. Enable it in the settings.",
    );
    if (voiceTestPauseButton) voiceTestPauseButton.textContent = ui("再開", "Resume");
    return false;
  }
  run.paused = false;
  run.token += 1;
  const token = run.token;
  const index = run.index;
  if (voiceTestPauseButton) voiceTestPauseButton.textContent = ui("一時停止", "Pause");
  if (voiceTestStatus) voiceTestStatus.textContent = ui(
    "読み上げ中です。終了すると自動的に次の案内画面へ移ります。",
    "Speaking now. The next step opens when playback finishes.",
  );
  let script;
  try {
    script = voiceTestScript(run.scenarios[index]);
  } catch {
    voiceTestPlaybackError(run, index, token);
    return false;
  }
  const spoken = speakText(script.text, {
    userGesture: true, parts: script.parts, roles: script.roles,
    onComplete: () => voiceTestPlaybackComplete(run, index, token),
    onError: () => voiceTestPlaybackError(run, index, token),
  });
  if (!spoken) voiceTestPlaybackError(run, index, token);
  return Boolean(spoken);
}

/** 1件ずつ見出し・文章・進行度を切り替え、次の画面として表示する。 */
function renderVoiceTestStep() {
  const run = state.voiceTestRun;
  if (!run || !run.scenarios[run.index]) return;
  const item = run.scenarios[run.index];
  const group = window.ParkingVoiceTestScenarios.groups.find(entry => entry.id === item.group);
  const script = voiceTestScript(item);
  voiceTestTitle.textContent = isEnglish() ? item.en : item.ja;
  voiceTestProgress.textContent = ui(
    "音声テスト " + (run.index + 1) + " / " + run.scenarios.length,
    "Voice test " + (run.index + 1) + " of " + run.scenarios.length,
  );
  voiceTestGroup.textContent = group ? (isEnglish() ? group.en : group.ja) : "";
  // 読み上げ文章はどの画面にも表示しない。
  voiceTestStatus.textContent = ui("音声を準備しています。", "Preparing voice playback.");
  voiceTestPreviousButton.disabled = run.index === 0;
  if (voiceTestPauseButton) voiceTestPauseButton.textContent = ui(
    run.paused ? "再開" : "一時停止", run.paused ? "Resume" : "Pause",
  );
  window.scrollTo?.({ top:0, behavior:"auto" });
  voiceTestTitle.focus?.();
}

/** 必ずボタン操作から第1案内を開始する。実カメラ・位置情報は開始しない。 */
/** 音声テストは共通の実画面デモへ委譲する。 */
function startVoiceTest() {
  return window.ParkingVoiceScreenDemo?.start?.() === true;
}

/** 戻る・スキップ・繰り返しは旧発話の終了通知を無効化する。 */
function moveVoiceTestStep(delta) {
  const run = state.voiceTestRun;
  if (!run || state.currentScreen !== "voice-test") return;
  cancelSpeech();
  run.token += 1;
  run.index = Math.min(run.scenarios.length, Math.max(0, run.index + delta));
  if (run.index >= run.scenarios.length) {
    if (voiceTestCompleteCount) voiceTestCompleteCount.textContent = ui(
      run.scenarios.length + "種類の音声テストを終了しました。",
      "Finished " + run.scenarios.length + " announcements.",
    );
    showScreen("voice-test-complete");
    return;
  }
  run.paused = false;
  renderVoiceTestStep();
  playVoiceTestStep();
}

voiceTestCategory?.addEventListener("change", updateVoiceTestEntry);
document.querySelector("#voice-test-start")?.addEventListener("click", startVoiceTest);
voiceTestPauseButton?.addEventListener("click", () => {
  const run = state.voiceTestRun;
  if (!run || state.currentScreen !== "voice-test") return;
  if (run.paused) {
    playVoiceTestStep(); // 音声の途中で切らず、現在の1件を最初からやり直す。
  } else {
    run.paused = true;
    run.token += 1;
    cancelSpeech();
    voiceTestPauseButton.textContent = ui("再開", "Resume");
    voiceTestStatus.textContent = ui(
      "一時停止しました。再開時はこの音声の最初から読み上げます。",
      "Paused. Resume restarts this announcement from the beginning.",
    );
  }
});
document.querySelector("#voice-test-retry")?.addEventListener("click", () => {
  if (!state.voiceTestRun || state.currentScreen !== "voice-test") return;
  cancelSpeech();
  playVoiceTestStep();
});
voiceTestPreviousButton?.addEventListener("click", () => moveVoiceTestStep(-1));
document.querySelector("#voice-test-next")?.addEventListener("click", () => moveVoiceTestStep(1));
document.querySelector("#voice-test-back")?.addEventListener("click", () => {
  cancelSpeech();
  state.voiceTestRun = null;
  showScreen("condition");
  updateVoiceTestEntry();
});
document.querySelector("#voice-test-repeat")?.addEventListener("click", startVoiceTest);
document.querySelector("#voice-test-finish")?.addEventListener("click", () => {
  state.voiceTestRun = null;
  showScreen("condition");
  updateVoiceTestEntry();
});

/** 現在設定の音声案内言語で短い試聴を行う。 */
function getVoicePreviewMessage(locale = getGuidanceSpeechLocale()) {
  const messages = {
    "ja-JP": "おんせいのてすとです。ちゅうしゃくかく、びー、ごばんです。",
    "en-US": "Voice output test. Parking space number five. Please change the playback mode while parked if you cannot hear this.",
    "en-GB": "Voice output test. Parking space number five. Please change the playback mode while parked if you cannot hear this.",
    "zh-CN": "语音导航测试。停车位5号。",
    "ko-KR": "음성 안내 테스트입니다. 주차 구역 5번입니다.",
    "es-ES": "Prueba de guía por voz. Plaza de aparcamiento número cinco.",
  };

  return messages[locale] ?? messages["en-US"];
}

/** 試聴も通常案内と同じ経路で再生する。 */
function previewSelectedVoice() {
  speakText(getVoicePreviewMessage(), { preview: true });
}

/** 登録された施設と複合施設内の店舗名を事前保存するための一覧。 */
function catalogVoiceNames(facilityOnly = null) {
  const facilities = facilityOnly ? [facilityOnly] : FACILITIES;
  const names = [];
  for (const facility of facilities) {
    if (!facility) continue;
    names.push(facility.nameReading
      || window.PARKING_SPEECH_READINGS?.[facility.id]
      || facility.name);
    // 管理者アプリで登録した複合施設の店舗名も含む。
    for (const destination of getFacilityDestinations(facility)) {
      names.push(destination.nameReading || destination.name);
    }
  }
  return names.filter(Boolean);
}

let voicePreparationController = null;
async function prepareVoicePieces(allFacilityNames = false) {
  if (!voicePrepareStatus || !window.ParkingVoiceAudioCache || !window.ParkingVoiceGuideScripts) return;
  if (!state.cloudVoiceEnabled || getGuidanceSpeechLocale() !== "ja-JP") {
    voicePrepareStatus.textContent = ui(
      "最初に日本語の音声ファイル方式を有効にしてください。",
      "Enable Japanese audio-file mode first.",
    );
    return;
  }
  if (!allFacilityNames && !state.selectedFacility) {
    voicePrepareStatus.textContent = ui("先に施設を選択してください。", "Select a facility first.");
    return;
  }
  if (voicePreparationController) return;
  const cooldown = window.ParkingVoiceAudioCache?.status?.().cooldownSeconds || 0;
  if (cooldown > 0) {
    voicePrepareStatus.textContent = ui(
      "外部サービスが混雑中です。大量生成を停止しています。約"
        + Math.ceil(cooldown / 60) + "分後に再試行できます。保存済み音声は引き続き使用できます。",
      "External service is rate-limited. Batch generation is paused. Retry in about "
        + Math.ceil(cooldown / 60) + " minutes. Saved clips still work.",
    );
    return;
  }
  const facility = state.selectedFacility;
  const controller = new AbortController();
  voicePreparationController = controller;
  if (voicePrepareButton) voicePrepareButton.disabled = true;
  if (voicePrepareNamesButton) voicePrepareNamesButton.disabled = true;
  if (voicePrepareCancelButton) voicePrepareCancelButton.hidden = false;
  try {
    // 外部音声の生成は、利用者がこのボタンを押した場合にのみ実行する。
    await loadRemoteParkingLayouts();
    const items = allFacilityNames
      ? catalogVoiceNames()
      : [...window.ParkingVoiceGuideScripts.catalogFixed(), ...catalogVoiceNames(facility)];
    if (!allFacilityNames) {
      // 既存の管理レイアウトから確認できる全区画番号を準備する。
      // 現在空いている区画だけに限らず、状態変化・再探索に対応する。
      const prepared = prepareSpaces(facility);
      items.push(...prepared.spaces.map(space => getSpokenSpaceId(space, "ja-JP")));
      // 「空」「混」「満」「休」「閉」「未確認」の差し替え部品。
      items.push("比較的空いています", "混雑しています", "満車と判定されています",
        "休業しています", "営業時間外です", "空き状況を確認できていません");
      // 選択先が複合施設の場合も含めて開始文の部品を先に揃える。
      if (state.selectedFacility === facility) {
        const start = startScript();
        if (start) items.push(...start.parts);
      }
    }
    const normalize = text => typeof normalizeJapaneseSpeech === "function"
      ? normalizeJapaneseSpeech(text) : text;
    const unique = [...new Set(items.filter(Boolean).map(normalize))];
    const result = await window.ParkingVoiceAudioCache.prepare(unique, progress => {
      voicePrepareStatus.textContent = ui(
        "保存準備：" + progress.done + "/" + progress.total + " 件（次回へ " + (progress.deferred || 0) + " 件、失敗 " + progress.failed + " 件）。",
        "Saving " + progress.done + "/" + progress.total + " (failed " + progress.failed + ").",
      );
    }, controller.signal);
    const done = result.saved + result.created + result.failed;
    voicePrepareStatus.textContent = controller.signal.aborted
      ? ui("事前生成を停止しました。保存済みの音声は残ります。", "Preparation stopped; existing clips remain saved.")
      : ui(
          "準備結果：" + done + "/" + result.total + " 件。新規 " + result.created
          + " 件、保存済み " + result.saved + " 件、失敗 " + result.failed
          + " 件、未処理 " + (result.deferred || 0) + " 件。未処理は同じボタンから次の8件を生成できます。",
          "Result: " + done + "/" + result.total + ". New " + result.created
          + ", saved " + result.saved + ", failed " + result.failed
          + ", deferred " + (result.deferred || 0) + ". Run again to prepare up to 8 more clips.",
        );
  } catch (error) {
    voicePrepareStatus.textContent = ui(
      "音声を準備できませんでした。通信状況をご確認ください。",
      "Preparation failed. Check your connection.",
    );
  } finally {
    if (voicePreparationController === controller) voicePreparationController = null;
    if (voicePrepareButton) voicePrepareButton.disabled = false;
    if (voicePrepareNamesButton) voicePrepareNamesButton.disabled = false;
    if (voicePrepareCancelButton) voicePrepareCancelButton.hidden = true;
  }
}
function prepareSelectedFacilityVoice() { return prepareVoicePieces(false); }

function updateVoiceAvailability() {
  const supported =
    "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

  [voiceGuideButton, voicePreviewButton].forEach((button) => {
    if (!button) return;
    button.disabled = !supported;
  });

  if (voiceEnabledInput) voiceEnabledInput.disabled = !supported;
  guidanceVoiceInputs.forEach((input) => { input.disabled = !supported; });
  if (voiceOutputTestButton) {
    voiceOutputTestButton.disabled = !(window.AudioContext || window.webkitAudioContext);
  }

  if (supported) {
    updateVoiceModeUi();
  } else {
    updateVoiceStatus(
      ui(
        "このブラウザーは音声読み上げに対応していません。",
        "This browser does not support speech synthesis.",
      ),
      "error",
    );
  }
}

/* =========================================================
   表示設定
   ========================================================= */

/** 文字サイズを切り替え、端末内に保存する。 */
function applyTextSizeLabel() {
  const useLarge = document.documentElement.dataset.fontSize === "large";
  textSizeButton.setAttribute("aria-pressed", String(useLarge));
  textSizeButton.textContent = useLarge
    ? ui("標準文字", "Standard text")
    : ui("文字を大きく", "Larger text");
}

function toggleTextSize() {
  const useLarge = document.documentElement.dataset.fontSize !== "large";
  document.documentElement.dataset.fontSize = useLarge ? "large" : "normal";
  applyTextSizeLabel();

  try {
    localStorage.setItem("parkingGuideFontSize", useLarge ? "large" : "normal");
  } catch {
    /* 保存できない環境でも表示変更は続ける。 */
  }
}

/** 保存済みの文字サイズを復元する。 */
function restoreTextSize() {
  let savedSize = "normal";
  try {
    savedSize = localStorage.getItem("parkingGuideFontSize") ?? "normal";
  } catch {
    savedSize = "normal";
  }

  const useLarge = savedSize === "large";
  document.documentElement.dataset.fontSize = useLarge ? "large" : "normal";
  applyTextSizeLabel();
}

/** テーマを反映し、ブラウザー上部の色も合わせる。 */
function applyTheme(theme) {
  const normalizedTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = normalizedTheme;
  const dark = normalizedTheme === "dark";
  themeButton.setAttribute("aria-pressed", String(dark));
  themeButton.textContent = dark
    ? ui("ライトモード", "Light mode")
    : ui("ダークモード", "Dark mode");
  themeColorMeta?.setAttribute("content", dark ? "#17191d" : "#ffffff");
}

/** ライト・ダークを切り替える。 */
function toggleTheme() {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  try {
    localStorage.setItem("parkingGuideTheme", nextTheme);
  } catch {
    /* 保存できない環境でも現在の表示は維持する。 */
  }
}

/** 保存値がない場合はOS設定を使う。 */
function restoreTheme() {
  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem("parkingGuideTheme");
  } catch {
    savedTheme = null;
  }
  const preferredTheme = savedTheme === "light" || savedTheme === "dark"
    ? savedTheme
    : window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  applyTheme(preferredTheme);
}

/** 自動案内を終了して位置監視・音声を止め、最初の画面へ戻る。 */
function endGuidance() {
  state.autoProximityArmed = false;
  state.proximitySearchRunning = false;
  state.autoTriggeredFacilityId = null;
  cancelSpeech();
  window.parkingSafety?.stop?.(
    ui("案内を終了しました。位置情報の取得を停止しました。", "Guidance ended. Location tracking stopped."),
  );
  resetApplication();
}

/** 最初の画面へ戻り、検索結果を初期化する。 */
function resetApplication() {
  cancelSpeech();
  window.parkingSafety?.resetConfirmation?.();
  // 出庫時は今回の駐車番号・マップの端末内記録も消去する。
  try { localStorage.removeItem(PARKED_SESSION_KEY); } catch {}
  if (resultMapSlot && parkingMapSection) resultMapSlot.append(parkingMapSection);
  state.searchRequestId += 1;
  state.parkedSpace = null;
  state.selectedFacility = null;
  state.selectedDestination = null;
  state.voiceTestRun = null;
  state.selectedPriority = "balanced";
  state.requestedSpaceType = "standard";
  state.voiceEnabled = voiceEnabledInput?.checked !== false;
  state.autoProximityArmed = false;
  state.autoTriggeredFacilityId = null;
  state.proximitySearchRunning = false;
  state.pendingPrivateTestCalibration = false;
  state.recommendedSpace = null;
  state.arrivalCheck = null;
  state.parkedSpace = null;
  state.searchOutcome = null;
  state.resultLive = false;
  state.currentSpaces = [];
  state.currentLayout = null;
  state.guideEntrance = null;
  state.searchSequence = 0;
  conditionForm.reset();
  showScreen("facility");
}

/* =========================================================
   操作イベント
   ========================================================= */

facilityList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-facility-id]");
  if (!button) {
    return;
  }

  const facility = FACILITIES.find((item) => item.id === button.dataset.facilityId);
  if (!facility) {
    return;
  }

  state.selectedFacility = facility;
  state.arrivalCheck = null;
  state.parkedSpace = null;
  state.pendingPrivateTestCalibration = false;
  state.searchOutcome = null;
  state.resultLive = false;
  state.currentSpaces = [];
  state.currentLayout = null;
  state.searchRequestId += 1;
  state.autoProximityArmed = false;
  state.autoTriggeredFacilityId = null;
  state.proximitySearchRunning = false;
  state.recommendedSpace = null;
  state.selectedDestination = null;
  selectedFacilityName.textContent = shortName(facility);
  updateScopeNotice();
  preloadPreparedStoreName(getFacilitySpokenName("ja-JP") || facility.name);
  preloadPreparedGuidanceClips();
  updateDestinationPanel();
  updateRandomGuidanceNote();
  updatePrivateTestLocationPanel();
  updateVoiceTestEntry();
  void ensureFacilityCoordinate(facility);
  showScreen("condition");
});

textSizeButton.addEventListener("click", toggleTextSize);
themeButton.addEventListener("click", toggleTheme);
languageButton.addEventListener("click", () => {
  cancelSpeech();
  applyLanguage(isEnglish() ? "ja" : "en");
  if (state.currentScreen === "voice-test") {
    state.voiceTestRun = null;
    showScreen("condition");
  }
  updateVoiceTestEntry();
});
destinationSelect?.addEventListener("change", () => {
  saveSelectedDestination();
  updateDestinationCards();
  updateWaitingScreen();
});
voiceGuideButton?.addEventListener("click", () => {
  speakCurrentGuidance();
});
voicePreviewButton?.addEventListener("click", previewSelectedVoice);
document.querySelectorAll?.(".guidance-audio-replay").forEach(button => {
  button.addEventListener("click", () => {
    if (window.parkingSafety && !window.parkingSafety.guardOperation()) return;
    if (!state.voiceEnabled) {
      publishGuidanceTranscript("", ui("音声案内がOFFです。設定を有効にしてください。", "Enable voice guidance in settings."));
      return;
    }
    if (state.currentScreen === "waiting") speakAutomaticGuidanceStartMessage({ userGesture: true });
    else if (state.currentScreen === "result") speakCurrentGuidance();
  });
});
voicePrepareButton?.addEventListener("click", () => { void prepareSelectedFacilityVoice(); });
voicePrepareNamesButton?.addEventListener("click", () => { void prepareVoicePieces(true); });
voicePrepareCancelButton?.addEventListener("click", () => voicePreparationController?.abort());
[voiceSelect, voiceRateSelect, voiceVolumeInput].forEach((control) => {
  control?.addEventListener("change", () => {
    cancelSpeech();
    saveVoiceProfile();
    updateVoiceControls();
    previewSelectedVoice();
  });
});
voiceVolumeInput?.addEventListener("input", () => {
  if (voiceVolumeLabel) voiceVolumeLabel.textContent = `${voiceVolumeInput.value}%`;
});
cloudVoiceInput?.addEventListener("change", () => {
  cancelSpeech();
  state.cloudVoiceEnabled = cloudVoiceInput.checked;
  setCloudVoiceDiagnostic(state.cloudVoiceEnabled
    ? ui("保存済み音声部品を優先します。未生成の音声は端末音声を使います。", "Using prepared audio when available, otherwise device speech.")
    : ui("音声ファイル方式はオフです。", "Audio-file mode is off."));
  try {
    localStorage.setItem("parkingGuideCloudVoiceEnabled", String(state.cloudVoiceEnabled));
  } catch {
    /* 保存できないときも現在の画面では選択した方式を使う。 */
  }
  updateVoiceModeUi();
  if (state.cloudVoiceEnabled) {
    previewSelectedVoice();
  } else {
    updateVoiceStatus();
  }
});
voiceOutputTestButton?.addEventListener("click", () => { void playVoiceOutputTestSound(); });
voiceOutputModeSelect?.addEventListener("change", () => {
  const selected = voiceOutputModeSelect.value;
  cancelSpeech();
  state.voiceOutputMode = Object.hasOwn(VOICE_AUDIO_SESSION_TYPES, selected) ? selected : getDefaultVoiceOutputMode();
  updateVoiceOutputStatus();
  try {
    localStorage.setItem("parkingGuideVoiceOutputModeV3", state.voiceOutputMode);
  } catch {
    /* 保存できない場合も現在の選択は有効とする。 */
  }
  previewSelectedVoice();
});
voiceEnabledInput?.addEventListener("change", () => {
  state.voiceEnabled = voiceEnabledInput.checked;
  if (!state.voiceEnabled) cancelSpeech();
});
guidanceVoiceInputs.forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) return;

    const selectedLanguage = input.value;
    state.guidanceVoiceLanguage =
      ["en-US", "en-GB", "zh-CN", "ko-KR", "es-ES"].includes(selectedLanguage)
        ? selectedLanguage
        : "en-US";
    cancelSpeech();
    updateVoiceModeUi();

    /* 選択した言語に音声が付いていることをその場で確認できるよう自動試聴する。 */
    previewSelectedVoice();

    try {
      localStorage.setItem(
        "parkingGuideGuidanceVoiceLanguage",
        state.guidanceVoiceLanguage,
      );
    } catch {
      /* 保存できない環境でも現在の選択は利用する。 */
    }
  });
});

savePrivateTestLocationButton?.addEventListener("click", () => {
  if (!isPrivateTestFacility(state.selectedFacility)) return;

  if (state.userLocation && savePrivateTestCoordinate(state.userLocation)) {
    state.pendingPrivateTestCalibration = false;
    updatePrivateTestLocationPanel();
    updateProximityStatus();
    updateFacilityDistances();
    return;
  }

  state.pendingPrivateTestCalibration = true;
  window.parkingSafety?.start?.();
  updatePrivateTestLocationPanel();
});

clearPrivateTestLocationButton?.addEventListener("click", () => {
  clearPrivateTestCoordinate();
  state.pendingPrivateTestCalibration = false;
  state.autoTriggeredFacilityId = null;
  updatePrivateTestLocationPanel();
  updateProximityStatus();
  updateFacilityDistances();
});
filterForm.addEventListener("submit", event => event.preventDefault());
facilityQuery.addEventListener("input",renderFacilities);
areaToggle.addEventListener("click",()=>{
  areaFilters.hidden=!areaFilters.hidden;
  areaToggle.setAttribute("aria-expanded",String(!areaFilters.hidden));
});

prefectureFilter.addEventListener("change", () => {
  state.filters.prefecture = prefectureFilter.value;
  state.filters.municipality = "";
  initializeFilters();
  renderFacilities();
});

municipalityFilter?.addEventListener("change", () => {
  state.filters.municipality = municipalityFilter.value;
  renderFacilities();
});

categoryFilter.addEventListener("change", () => {
  state.filters.category = categoryFilter.value;
  renderFacilities();
});

resetFiltersButton.addEventListener("click", () => {
  facilityQuery.value="";
  state.filters = { prefecture: "", municipality: "", category: "" };
  state.sortByDistance = false;
  initializeFilters();
  renderFacilities();
});

sortDistanceButton.addEventListener("click", () => {
  state.sortByDistance = !state.sortByDistance;
  if(state.sortByDistance && !state.userLocation)window.parkingSafety?.start?.();
  renderFacilities();
});

window.addEventListener("parking:locationchange", (event) => {
  const firstFix = Boolean(state.userLocation) !== Boolean(event.detail.location);
  state.userLocation = event.detail.location;
  if(firstFix && state.sortByDistance && state.currentScreen==="facility")renderFacilities();

  if (state.pendingPrivateTestCalibration && state.userLocation
      && isPrivateTestFacility(state.selectedFacility)) {
    if (savePrivateTestCoordinate(state.userLocation)) {
      state.pendingPrivateTestCalibration = false;
      updatePrivateTestLocationPanel();
      updateProximityStatus();
    }
  }

  updateFacilityDistances();
  if (state.currentScreen === "waiting") {
    updateWaitingScreen();
  }
  void checkAutomaticProximitySearch();
});

conditionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveSearchConditions();
  if (state.selectedFacility?.id === VOICE_TEST_FACILITY_ID) {
    startVoiceTest();
    return;
  }

  if (getFacilityDestinations().length > 0
      && !state.selectedDestination) {
    destinationSelect.reportValidity();
    destinationSelect.focus();
    return;
  }

  const facility = state.selectedFacility;
  state.autoProximityArmed = true;
  state.autoTriggeredFacilityId = null;
  state.searchOutcome = null;
  state.recommendedSpace = null;

  /* Safariではユーザー操作から離れて音声を開始すると無音になる場合がある。
   * 待機画面と最初の案内音声を先に開始し、外部の住所・位置検索は後から進める。 */
  window.parkingSafety?.start?.();
  updateWaitingScreen();
  updateProximityStatus();
  showScreen("waiting");
  const waitScript = getGuidanceSpeechLocale() === "ja-JP" ? startScript() : null;
  publishGuidanceTranscript(waitScript?.text || getAutomaticGuidanceStartMessage(),
    state.voiceEnabled ? ui("目的地への接近を待機中", "Waiting for arrival at destination")
      : ui("音声案内OFF・文章で確認", "Voice off – read guidance"));
  const requestId = state.searchRequestId;
  if (state.voiceEnabled) {
    speakAutomaticGuidanceStartMessage({ userGesture: true });
  }
  await ensureFacilityCoordinate(facility);
  if (requestId !== state.searchRequestId || state.selectedFacility !== facility) return;
  void checkAutomaticProximitySearch();
});

searchNowButton?.addEventListener("click", () => {
  saveSearchConditions();
  if (state.selectedFacility?.id === VOICE_TEST_FACILITY_ID) {
    startVoiceTest();
    return;
  }
  if (getFacilityDestinations().length > 0
      && !state.selectedDestination) {
    destinationSelect.reportValidity();
    destinationSelect.focus();
    return;
  }
  void runSpaceSearch();
});

retryButton.addEventListener("click", () => {
  state.searchSequence += 1;
  void runSpaceSearch(null, { refreshSimulation: true, fromRetry: true });
});

endGuidanceButton?.addEventListener("click", () => {
  const announce = state.voiceEnabled && getGuidanceSpeechLocale() === "ja-JP";
  endGuidance();
  if (announce) speakPreparedScript("guidance_ended", {}, { userGesture: true });
});
document.querySelector("#no-space-retry")?.addEventListener("click", () => {
  state.searchSequence += 1;
  void runSpaceSearch(null, { refreshSimulation: true, fromRetry: true });
});
document.querySelector("#no-space-other")?.addEventListener("click", endGuidance);

document.querySelectorAll("[data-back]").forEach((button) => {
  button.addEventListener("click", () => showScreen(button.dataset.back));
});

document.querySelectorAll("[data-go-home]").forEach((element) => {
  element.addEventListener("click", (event) => {
    event.preventDefault();
    // 駐車中は誤タップで記録を消さず、出庫ボタンでのみホームへ戻る。
    if (state.currentScreen === "parked" && state.parkedSpace) return;
    resetApplication();
  });
});

window.addEventListener("popstate", (event) => {
  if (window.parkingSafety && !window.parkingSafety.guardOperation()) {
    window.history.pushState({ screen: state.currentScreen }, "", `#${state.currentScreen}`);
    return;
  }

  const requestedScreen = event.state?.screen;
  // 駐車中は出庫操作まで区画とマップを保持し、戻る履歴で検索へ戻さない。
  if (state.currentScreen === "parked" && state.parkedSpace) {
    window.history.pushState({ screen: "parked" }, "", "#parked");
    return;
  }
  const canOpenScreen =
    requestedScreen === "facility" ||
    (requestedScreen === "condition" && state.selectedFacility) ||
    (requestedScreen === "waiting" && state.selectedFacility && state.autoProximityArmed) ||
    (requestedScreen === "result" && state.searchOutcome) ||
    (requestedScreen === "parked" && state.parkedSpace) ||
    (requestedScreen === "voice-test" && state.selectedFacility?.isVoiceTest && state.voiceTestRun) ||
    (requestedScreen === "voice-test-complete" && state.selectedFacility?.isVoiceTest && state.voiceTestRun);

  showScreen(canOpenScreen ? requestedScreen : "facility", { addHistory: false });
});

/* =========================================================
   初期表示
   ========================================================= */

void loadRemoteParkingLayouts();
restoreTheme();
restoreTextSize();
restoreLanguage();
updateVoiceAvailability();
/* 画面へ戻ったときだけ、中断状態にある音声を再開する。 */
document.addEventListener?.("visibilitychange", resumePausedSpeechOnReturn);
if ("speechSynthesis" in window) {
  window.speechSynthesis.addEventListener?.("voiceschanged", () => {
    updateVoiceModeUi();
  });
}
initializeFilters();
// アプリが閉じられても、出庫操作までは保存した駐車位置へ戻れるようにする。
const restoredParking = restoreParkedSession();
window.history.replaceState(
  { screen: restoredParking ? "parked" : "facility" },
  "", restoredParking ? "#parked" : "#facility",
);
if (!restoredParking) showScreen("facility", { addHistory: false, moveFocus: false });

// 営業時間の境界を越えた一覧を、操作なしでも更新する。
setInterval(() => { if (state.currentScreen === "facility") renderFacilities(); }, 60000);
let facilityLiveRefreshBusy=false;
async function refreshFacilityLiveCards(){
  if(facilityLiveRefreshBusy||document.hidden||state.currentScreen!=="facility"||!window.ParkingLiveStatus)return;
  facilityLiveRefreshBusy=true;
  try{
    await Promise.all(["home-test-001",VIDEO_REPLAY_FACILITY_ID,NIKKO_REPLAY_FACILITY_ID]
      .filter(id=>FACILITIES.some(f=>f.id===id))
      .map(id=>window.ParkingLiveStatus.refresh(id)));
    if(state.currentScreen==="facility")renderFacilities();
  }finally{facilityLiveRefreshBusy=false;}
}
setInterval(()=>{void refreshFacilityLiveCards();},3000);


// 待機・案内中の時刻変化も確認する。
setInterval(announceClosingTimeIfNeeded,30000);

/** 交通案内コンポーネントには必要最小限の状態と既存の音声出力だけ公開する。 */
window.ParkingTrafficSafetyContext = () => ({
  facility: state.selectedFacility,
  destinationId: state.selectedDestination?.id || "",
  screen: state.currentScreen,
  voiceEnabled: state.voiceEnabled && !state.voiceTestRun,
  locale: getGuidanceSpeechLocale(),
  speaking: Boolean(activeSpeechAudioRoute || activeDeviceSpeechUtterance || window.speechSynthesis?.speaking),
  speak: message => (state.voiceEnabled && !state.voiceTestRun ? speakText(message) : false),
});
