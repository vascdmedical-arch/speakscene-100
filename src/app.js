import { CATEGORIES, SCENES, getCategoryMeta } from './scenes.js';
import { AudioIOManager } from './audio.js?v=9';
import { GeminiLiveCoachClient, imageElementToJpegBase64 } from './liveClient.js?v=9';
import { generateQrSvg } from './qrcode.js?v=9';
import { decryptApiKeyFromVault, encryptApiKeyToVault } from './vault.js?v=9';

const PUBLIC_PAGES_URL = 'https://vascdmedical-arch.github.io/speakscene-100/';

const STORAGE_KEYS = {
  settings: 'speakscene100_settings_v1',
  completed: 'speakscene100_completed_v1',
  lastScene: 'speakscene100_last_scene_v1',
};

const state = {
  currentSceneId: 3, // Start on an AI-illustrated scene (#003 Rainy Crosswalk)
  aiImagesMap: {},
  completedIds: new Set(),
  settings: {
    apiKey: '',
    model: 'auto',
    voiceName: 'Kore',
    coachMode: 'bilingual',
    speechSpeed: 0.8,
  },
  isConnected: false,
  isConnecting: false,
  isMuted: false,
  hintVisible: true,
  inlineChatVisible: true,
  feedbackCards: [],
  transcripts: [],
  timeline: [],
  activeUserBubbleIdx: null,
  activeAiBubbleIdx: null,
  activeTimelineUserIdx: null,
  activeTimelineAiIdx: null,
  autoScrollInline: true,
  autoScrollTimeline: true,
  autoScrollTranscript: true,
  galleryCategory: 'all',
  galleryLevel: 'all',
  galleryStatus: 'all',
  gallerySearch: '',
  isGeneratingImage: false,
  encryptedVault: null,
  pendingStartAfterUnlock: false,
};

// DOM references
const el = {
  progressText: document.getElementById('progressText'),
  openGalleryBtn: document.getElementById('openGalleryBtn'),
  openMobileBtn: document.getElementById('openMobileBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  mobileModal: document.getElementById('mobileModal'),
  closeMobileBtn: document.getElementById('closeMobileBtn'),
  includeKeyCheckbox: document.getElementById('includeKeyCheckbox'),
  mobileQrWrap: document.getElementById('mobileQrWrap'),
  mobileQrStatus: document.getElementById('mobileQrStatus'),
  mobileUrlText: document.getElementById('mobileUrlText'),
  copyMobileUrlBtn: document.getElementById('copyMobileUrlBtn'),
  sceneNumberBadge: document.getElementById('sceneNumberBadge'),
  sceneCategoryBadge: document.getElementById('sceneCategoryBadge'),
  sceneLevelBadge: document.getElementById('sceneLevelBadge'),
  prevSceneBtn: document.getElementById('prevSceneBtn'),
  randomSceneBtn: document.getElementById('randomSceneBtn'),
  nextSceneBtn: document.getElementById('nextSceneBtn'),
  toggleDoneBtn: document.getElementById('toggleDoneBtn'),
  sceneTitleJa: document.getElementById('sceneTitleJa'),
  sceneTitleEn: document.getElementById('sceneTitleEn'),
  imageFrame: document.getElementById('imageFrame'),
  sceneImage: document.getElementById('sceneImage'),
  liveBadge: document.getElementById('liveBadge'),
  zoomImageBtn: document.getElementById('zoomImageBtn'),
  inlineChatScroll: document.getElementById('inlineChatScroll'),
  inlineScrollBottomBtn: document.getElementById('inlineScrollBottomBtn'),
  toggleInlineChatBtn: document.getElementById('toggleInlineChatBtn'),
  toggleHintBtn: document.getElementById('toggleHintBtn'),
  hintBody: document.getElementById('hintBody'),
  starterQuestion: document.getElementById('starterQuestion'),
  keywordChips: document.getElementById('keywordChips'),
  connectBtn: document.getElementById('connectBtn'),
  connectBtnLabel: document.getElementById('connectBtnLabel'),
  muteBtn: document.getElementById('muteBtn'),
  sendTurnEndBtn: document.getElementById('sendTurnEndBtn'),
  connectionDot: document.getElementById('connectionDot'),
  connectionStatusText: document.getElementById('connectionStatusText'),
  micMeter: document.getElementById('micMeter'),
  aiMeter: document.getElementById('aiMeter'),
  speedValueBadge: document.getElementById('speedValueBadge'),
  speedSlider: document.getElementById('speedSlider'),
  speedPills: Array.from(document.querySelectorAll('.speed-pill')),
  quickChips: Array.from(document.querySelectorAll('.quick-chip')),
  textForm: document.getElementById('textForm'),
  textInput: document.getElementById('textInput'),
  sendTextBtn: document.getElementById('sendTextBtn'),
  tabBtns: Array.from(document.querySelectorAll('.tab-btn')),
  timelinePanel: document.getElementById('timelinePanel'),
  timelineList: document.getElementById('timelineList'),
  timelineCountBadge: document.getElementById('timelineCountBadge'),
  timelineJumpBtn: document.getElementById('timelineJumpBtn'),
  feedbackPanel: document.getElementById('feedbackPanel'),
  transcriptPanel: document.getElementById('transcriptPanel'),
  transcriptJumpBtn: document.getElementById('transcriptJumpBtn'),
  feedbackList: document.getElementById('feedbackList'),
  feedbackCountBadge: document.getElementById('feedbackCountBadge'),
  transcriptList: document.getElementById('transcriptList'),
  galleryModal: document.getElementById('galleryModal'),
  closeGalleryBtn: document.getElementById('closeGalleryBtn'),
  categoryPills: document.getElementById('categoryPills'),
  sceneSearchInput: document.getElementById('sceneSearchInput'),
  levelFilterSelect: document.getElementById('levelFilterSelect'),
  statusFilterSelect: document.getElementById('statusFilterSelect'),
  galleryGrid: document.getElementById('galleryGrid'),
  settingsModal: document.getElementById('settingsModal'),
  unlockModal: document.getElementById('unlockModal'),
  closeUnlockBtn: document.getElementById('closeUnlockBtn'),
  unlockForm: document.getElementById('unlockForm'),
  passcodeInput: document.getElementById('passcodeInput'),
  switchToManualKeyBtn: document.getElementById('switchToManualKeyBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  cancelSettingsBtn: document.getElementById('cancelSettingsBtn'),
  settingsForm: document.getElementById('settingsForm'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  modelSelect: document.getElementById('modelSelect'),
  voiceSelect: document.getElementById('voiceSelect'),
  coachModeSelect: document.getElementById('coachModeSelect'),
  localVaultBuilderGroup: document.getElementById('localVaultBuilderGroup'),
  vaultPassInput: document.getElementById('vaultPassInput'),
  saveVaultBtn: document.getElementById('saveVaultBtn'),
  vaultSaveStatus: document.getElementById('vaultSaveStatus'),
  lightboxModal: document.getElementById('lightboxModal'),
  closeLightboxBtn: document.getElementById('closeLightboxBtn'),
  lightboxImage: document.getElementById('lightboxImage'),
  lightboxCaption: document.getElementById('lightboxCaption'),
  toast: document.getElementById('toast'),
};

// Inject "Generate AI Illustration" button on image frame for SVG scenes
const genAiImgBtn = document.createElement('button');
genAiImgBtn.className = 'btn btn-secondary';
genAiImgBtn.type = 'button';
genAiImgBtn.style.cssText =
  'position:absolute;bottom:12px;left:12px;padding:6px 12px;font-size:0.78rem;background:rgba(15,23,42,0.82);backdrop-filter:blur(6px);';
genAiImgBtn.textContent = '✨ このシーンをAIイラスト化';
genAiImgBtn.hidden = true;
el.imageFrame.appendChild(genAiImgBtn);

let toastTimer = null;
function showToast(msg, duration = 3000) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, duration);
}

function getCurrentScene() {
  return SCENES.find((s) => s.id === state.currentSceneId) || SCENES[0];
}

function getSceneImageSrc(scene) {
  if (state.aiImagesMap[scene.paddedId]) {
    return state.aiImagesMap[scene.paddedId];
  }
  return `assets/scenes/scene_${scene.paddedId}.svg`;
}

function hasAiImage(scene) {
  return Boolean(state.aiImagesMap[scene.paddedId]);
}

function loadPersistedState() {
  try {
    const savedSettings = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || '{}');
    state.settings = { ...state.settings, ...savedSettings };
  } catch {
    // ignore
  }
  try {
    const savedDone = JSON.parse(localStorage.getItem(STORAGE_KEYS.completed) || '[]');
    state.completedIds = new Set(savedDone);
  } catch {
    // ignore
  }
  const savedScene = Number(localStorage.getItem(STORAGE_KEYS.lastScene));
  if (savedScene >= 1 && savedScene <= SCENES.length) {
    state.currentSceneId = savedScene;
  }
}

function saveCompleted() {
  localStorage.setItem(STORAGE_KEYS.completed, JSON.stringify(Array.from(state.completedIds)));
  el.progressText.textContent = `${state.completedIds.size} / ${SCENES.length} 完了`;
}

function saveSettings() {
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(state.settings));
}

// IndexedDB helper for persisting user-generated AI images on static hosting (GitHub Pages)
function openImageCacheDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('speakscene100_images_v1', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadCachedAiImagesFromIDB() {
  try {
    const db = await openImageCacheDB();
    return await new Promise((resolve) => {
      const tx = db.transaction('images', 'readonly');
      const store = tx.objectStore('images');
      const out = {};
      const req = store.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          out[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => resolve({});
    });
  } catch {
    return {};
  }
}

async function saveAiImageToIDB(paddedId, dataUrl) {
  try {
    const db = await openImageCacheDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('images', 'readwrite');
      tx.objectStore('images').put(dataUrl, paddedId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

async function fetchServerMetadata() {
  let loaded = false;
  // 1. Try local server.py dynamic endpoint first
  try {
    const res = await fetch('api/scene-images');
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = await res.json();
        state.aiImagesMap = { ...(data.aiImages || {}) };
        loaded = true;
      }
    }
  } catch {
    // static hosting fallback
  }

  // 2. Fallback to static manifest.json for GitHub Pages / static hosts
  if (!loaded) {
    try {
      const res = await fetch('assets/scenes/manifest.json');
      if (res.ok) {
        const data = await res.json();
        state.aiImagesMap = { ...(data.aiImages || {}) };
      }
    } catch {
      // ignore
    }
  }

  // 3. Merge any AI images generated in-browser and saved in IndexedDB
  const cached = await loadCachedAiImagesFromIDB();
  state.aiImagesMap = { ...state.aiImagesMap, ...cached };

  // 4. Check for encrypted passcode vault (assets/vault.json)
  try {
    const vRes = await fetch(`assets/vault.json?t=${Date.now()}`);
    if (vRes.ok) {
      const ct = vRes.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const vData = await vRes.json();
        if (vData && vData.ct && vData.salt && vData.iv) {
          state.encryptedVault = vData;
        }
      }
    }
  } catch {
    // no vault yet
  }

  if (!state.settings.apiKey && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    try {
      const res = await fetch('api/env-key');
      if (res.ok) {
        const data = await res.json();
        if (data.apiKey) {
          state.settings.apiKey = data.apiKey;
        }
      }
    } catch {
      // ignore
    }
  }
}

function renderScene() {
  const scene = getCurrentScene();
  const cat = getCategoryMeta(scene.category);

  el.sceneNumberBadge.textContent = `#${scene.paddedId}`;
  el.sceneCategoryBadge.textContent = `${cat.icon} ${cat.label}`;
  el.sceneLevelBadge.textContent = `CEFR ${scene.level}`;
  el.sceneTitleJa.textContent = scene.titleJa;
  el.sceneTitleEn.textContent = scene.titleEn;

  el.sceneImage.src = getSceneImageSrc(scene);
  el.sceneImage.alt = `${scene.titleJa} (${scene.titleEn})`;
  genAiImgBtn.hidden = hasAiImage(scene);

  el.starterQuestion.textContent = `Q. ${scene.starterQuestion}`;
  el.keywordChips.innerHTML = '';
  for (const kw of scene.keywords) {
    const span = document.createElement('span');
    span.className = 'keyword-chip';
    span.textContent = kw;
    el.keywordChips.appendChild(span);
  }

  const isDone = state.completedIds.has(scene.id);
  el.toggleDoneBtn.textContent = isDone ? '✓ 完了済み' : '✓ 完了にする';
  el.toggleDoneBtn.classList.toggle('is-done', isDone);

  localStorage.setItem(STORAGE_KEYS.lastScene, String(scene.id));
  el.progressText.textContent = `${state.completedIds.size} / ${SCENES.length} 完了`;
}

function nowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isNearBottom(container, threshold = 64) {
  if (!container) return true;
  return container.scrollHeight - container.scrollTop - container.clientHeight <= threshold;
}

function createFeedbackOrHelpElement(item) {
  if (item._kind === 'phrase_help') {
    const div = document.createElement('article');
    div.className = 'phrase-help-card';

    const header = document.createElement('div');
    header.className = 'ph-header';
    header.innerHTML = `<span class="ph-badge">💡 お助け表現フレーズ</span><span class="msg-time">${item._time || ''}</span>`;
    div.appendChild(header);

    if (item.situation) {
      const sit = document.createElement('div');
      sit.className = 'ph-situation';
      sit.textContent = item.situation;
      div.appendChild(sit);
    }

    const list = document.createElement('div');
    list.className = 'ph-list';
    for (const p of item.phrases || []) {
      const row = document.createElement('div');
      row.className = 'ph-item';
      const en = document.createElement('div');
      en.className = 'ph-en';
      en.textContent = p.english || '';
      row.appendChild(en);

      if (p.japanese) {
        const ja = document.createElement('div');
        ja.className = 'ph-ja';
        ja.textContent = p.japanese;
        row.appendChild(ja);
      }
      if (p.pronunciation) {
        const pr = document.createElement('div');
        pr.className = 'ph-pron';
        pr.textContent = `🗣️ ${p.pronunciation}`;
        row.appendChild(pr);
      }
      list.appendChild(row);
    }
    div.appendChild(list);

    if (item.try_saying) {
      const tryBox = document.createElement('div');
      tryBox.className = 'ph-try';
      tryBox.textContent = `🎙️ まず言ってみよう: "${item.try_saying}"`;
      div.appendChild(tryBox);
    }
    return div;
  }

  const card = item;
  const expScore = Math.max(0, Math.min(100, Math.round(Number(card.score_expression) || 0)));
  const pronScore = Math.max(0, Math.min(100, Math.round(Number(card.score_pronunciation) || 0)));

  const div = document.createElement('article');
  div.className = 'feedback-card';
  div.innerHTML = `
    <div class="fc-scores">
      <div class="score-box">
        <div class="score-head"><span>表現・文法</span><span class="score-val">${expScore}点</span></div>
        <div class="score-bar"><div class="score-bar-fill" style="width:${expScore}%;background:#10b981"></div></div>
      </div>
      <div class="score-box">
        <div class="score-head"><span>発音・流暢さ</span><span class="score-val">${pronScore}点</span></div>
        <div class="score-bar"><div class="score-bar-fill" style="width:${pronScore}%;background:#f59e0b"></div></div>
      </div>
    </div>
    <div class="fc-block">
      <div class="fc-label">あなたの発話</div>
      <div class="fc-utterance"></div>
    </div>
    <div class="fc-block">
      <div class="fc-label">✨ より自然な英語表現</div>
      <div class="fc-natural"></div>
    </div>
    <div class="fc-block">
      <div class="fc-label">📘 文法・語彙のポイント</div>
      <div class="fc-grammar"></div>
    </div>
    <div class="fc-block">
      <div class="fc-label">🗣️ 発音・イントネーション添削</div>
      <div class="fc-pron"></div>
    </div>
    ${card.encouragement ? '<div class="fc-encourage"></div>' : ''}
  `;

  div.querySelector('.fc-utterance').textContent = card.user_utterance || '';
  div.querySelector('.fc-natural').textContent = card.natural_expression || '';
  div.querySelector('.fc-grammar').textContent = card.grammar_tip || '';
  div.querySelector('.fc-pron').textContent = card.pronunciation_tip || '';
  if (card.encouragement) {
    div.querySelector('.fc-encourage').textContent = `🌟 ${card.encouragement}`;
  }
  return div;
}

function createBubbleElement(item) {
  const div = document.createElement('div');
  div.className = `msg-bubble ${item.role === 'user' ? 'msg-user' : 'msg-ai'}`;
  const roleSpan = document.createElement('span');
  roleSpan.className = 'msg-role';
  const nameSpan = document.createElement('span');
  nameSpan.textContent = item.role === 'user' ? '🎙️ あなた' : '🧑‍🏫 Gemini コーチ';
  const timeSpan = document.createElement('span');
  timeSpan.className = 'msg-time';
  timeSpan.textContent = item.time || '';
  roleSpan.appendChild(nameSpan);
  roleSpan.appendChild(timeSpan);
  const textNode = document.createTextNode(item.text);
  div.appendChild(roleSpan);
  div.appendChild(textNode);
  return div;
}

function renderTimeline() {
  if (el.timelineCountBadge) {
    el.timelineCountBadge.textContent = String(state.timeline.length);
  }
  if (!el.timelineList) return;

  if (state.timeline.length === 0) {
    el.timelineList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">💬</div>
        <h3>リアルタイム会話＆添削タイムライン</h3>
        <p>
          「Gemini Live で練習を開始」を押すと、<strong>コーチとの会話のやり取り</strong>と<strong>添削・お助けカード</strong>がここに時系列で流れます。<br />
          いつでも上下にスクロールして前の英語やアドバイスを読み返せます。
        </p>
        <div class="tip-box">
          🎧 <strong>おすすめ：</strong>イヤホン・ヘッドホンを使うと、自分の声とコーチの声が干渉せず、対話形式のキャッチボールが快適です。
        </div>
      </div>`;
    if (el.timelineJumpBtn) el.timelineJumpBtn.hidden = true;
    return;
  }

  el.timelineList.innerHTML = '';
  for (const entry of state.timeline) {
    if (entry._entryType === 'msg') {
      el.timelineList.appendChild(createBubbleElement(entry));
    } else {
      el.timelineList.appendChild(createFeedbackOrHelpElement(entry));
    }
  }

  if (state.autoScrollTimeline && el.timelinePanel) {
    el.timelinePanel.scrollTop = el.timelinePanel.scrollHeight;
    if (el.timelineJumpBtn) el.timelineJumpBtn.hidden = true;
  } else if (el.timelineJumpBtn) {
    el.timelineJumpBtn.hidden = false;
  }
}

function renderFeedbackCards() {
  el.feedbackCountBadge.textContent = String(state.feedbackCards.length);
  if (state.feedbackCards.length === 0) {
    el.feedbackList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🎯</div>
        <h3>添削＆お助けカード一覧</h3>
        <p>会話の中で届いた「表現・発音添削カード」と「お助け表現フレーズ」だけがここにまとまります。</p>
      </div>`;
    return;
  }

  el.feedbackList.innerHTML = '';
  for (const item of [...state.feedbackCards].reverse()) {
    el.feedbackList.appendChild(createFeedbackOrHelpElement(item));
  }
}

function renderTranscripts() {
  // 1. Right-hand Transcript-only panel
  if (state.transcripts.length === 0) {
    el.transcriptList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🗣️</div>
        <h3>リアルタイム会話ログ</h3>
        <p>セッションを開始すると、あなたの発話と Gemini コーチの返答がここに流れ、自由にスクロールして確認できます。</p>
      </div>`;
    if (el.transcriptJumpBtn) el.transcriptJumpBtn.hidden = true;
  } else {
    el.transcriptList.innerHTML = '';
    for (const item of state.transcripts) {
      el.transcriptList.appendChild(createBubbleElement(item));
    }
    if (state.autoScrollTranscript && el.transcriptPanel) {
      el.transcriptPanel.scrollTop = el.transcriptPanel.scrollHeight;
      if (el.transcriptJumpBtn) el.transcriptJumpBtn.hidden = true;
    } else if (el.transcriptJumpBtn) {
      el.transcriptJumpBtn.hidden = false;
    }
  }

  // 2. Inline scrollable chat box right under the scene image
  if (el.inlineChatScroll) {
    if (state.transcripts.length === 0) {
      el.inlineChatScroll.innerHTML = `
        <div class="inline-chat-placeholder">
          セッションを開始すると、ここにもコーチとあなたの会話がリアルタイムで流れ、指やマウスで上下にスクロールして読み返せます。
        </div>`;
      if (el.inlineScrollBottomBtn) el.inlineScrollBottomBtn.hidden = true;
    } else {
      el.inlineChatScroll.innerHTML = '';
      for (const item of state.transcripts) {
        el.inlineChatScroll.appendChild(createBubbleElement(item));
      }
      if (state.autoScrollInline) {
        el.inlineChatScroll.scrollTop = el.inlineChatScroll.scrollHeight;
        if (el.inlineScrollBottomBtn) el.inlineScrollBottomBtn.hidden = true;
      } else if (el.inlineScrollBottomBtn) {
        el.inlineScrollBottomBtn.hidden = false;
      }
    }
  }
}

function appendTranscript(role, deltaText) {
  if (!deltaText) return;
  const key = role === 'user' ? 'activeUserBubbleIdx' : 'activeAiBubbleIdx';
  const tlKey = role === 'user' ? 'activeTimelineUserIdx' : 'activeTimelineAiIdx';
  const tStr = nowTimeStr();

  if (state[key] === null || state.transcripts[state[key]]?.role !== role) {
    state.transcripts.push({ role, text: deltaText, time: tStr });
    state[key] = state.transcripts.length - 1;
  } else {
    state.transcripts[state[key]].text += deltaText;
  }

  if (state[tlKey] === null || state.timeline[state[tlKey]]?.role !== role || state.timeline[state[tlKey]]?._entryType !== 'msg') {
    state.timeline.push({ _entryType: 'msg', role, text: deltaText, time: tStr });
    state[tlKey] = state.timeline.length - 1;
  } else {
    state.timeline[state[tlKey]].text += deltaText;
  }

  renderTranscripts();
  renderTimeline();
}

function updateConnectionUI(status, detail = '') {
  state.isConnecting = status === 'connecting';
  state.isConnected = status === 'connected';

  el.connectionDot.className = 'status-dot ' + (
    status === 'connected' ? 'dot-live' : status === 'connecting' ? 'dot-connecting' : 'dot-idle'
  );

  if (status === 'connecting') {
    el.connectionStatusText.textContent = 'Gemini Live に接続中...';
    el.connectBtn.disabled = true;
    el.connectBtnLabel.textContent = '接続中...';
  } else if (status === 'connected') {
    const activeModel = detail || state.settings.model;
    el.connectionStatusText.textContent = `接続中 (${activeModel}) — 英語で画像を説明してみてください！`;
    el.connectBtn.disabled = false;
    el.connectBtn.classList.remove('btn-primary');
    el.connectBtn.classList.add('btn-danger');
    el.connectBtnLabel.textContent = 'セッションを終了';
    el.liveBadge.hidden = false;
  } else {
    el.connectionStatusText.textContent = detail
      ? `切断されました (${detail})`
      : '待機中（画像を選んで開始してください）';
    el.connectBtn.disabled = false;
    el.connectBtn.classList.remove('btn-danger');
    el.connectBtn.classList.add('btn-primary');
    el.connectBtnLabel.textContent = 'Gemini Live で練習を開始';
    el.liveBadge.hidden = true;
  }

  const active = state.isConnected;
  el.muteBtn.disabled = !active;
  el.sendTurnEndBtn.disabled = !active;
  el.textInput.disabled = !active;
  el.sendTextBtn.disabled = !active;
  el.quickChips.forEach((btn) => {
    btn.disabled = !active;
  });
}

// Audio & Live Client Instances
const audioManager = new AudioIOManager({
  onPcmChunk: (base64Pcm) => {
    liveClient.sendAudioChunk(base64Pcm);
  },
  onMicLevel: (level) => {
    el.micMeter.style.width = `${Math.round(level * 100)}%`;
  },
  onAiLevel: (level) => {
    el.aiMeter.style.width = `${Math.round(level * 100)}%`;
  },
});

const liveClient = new GeminiLiveCoachClient({
  onStatusChange: (status, reason) => {
    updateConnectionUI(status, reason);
    if (status === 'disconnected') {
      audioManager.stopAll();
    }
  },
  onAudioChunk: (base64Pcm24k) => {
    audioManager.playPcm24kBase64(base64Pcm24k);
  },
  onInputTranscript: (text) => {
    state.activeAiBubbleIdx = null;
    state.activeTimelineAiIdx = null;
    appendTranscript('user', text);
  },
  onOutputTranscript: (text) => {
    state.activeUserBubbleIdx = null;
    state.activeTimelineUserIdx = null;
    appendTranscript('ai', text);
  },
  onTurnComplete: () => {
    audioManager.flushPlayback();
    state.activeUserBubbleIdx = null;
    state.activeAiBubbleIdx = null;
    state.activeTimelineUserIdx = null;
    state.activeTimelineAiIdx = null;
  },
  onInterrupted: () => {
    audioManager.clearPlaybackQueue();
    state.activeAiBubbleIdx = null;
    state.activeTimelineAiIdx = null;
  },
  onFeedbackCard: (card) => {
    const entry = { ...card, _kind: 'feedback', _entryType: 'card', _time: nowTimeStr() };
    state.feedbackCards.push(entry);
    state.timeline.push(entry);
    state.activeTimelineAiIdx = null;
    renderFeedbackCards();
    renderTimeline();
    showToast('✨ 新しい表現・発音添削カードが届きました');
  },
  onPhraseHelp: (help) => {
    const entry = { ...help, _kind: 'phrase_help', _entryType: 'card', _time: nowTimeStr() };
    state.feedbackCards.push(entry);
    state.timeline.push(entry);
    state.activeTimelineAiIdx = null;
    renderFeedbackCards();
    renderTimeline();
    showToast('💡 お助け表現フレーズが届きました');
  },
  onError: (msg) => {
    showToast(`エラー: ${msg}`, 5000);
  },
});

function openUnlockModal(autoStartAfter = false) {
  state.pendingStartAfterUnlock = autoStartAfter;
  if (el.passcodeInput) el.passcodeInput.value = '';
  if (el.unlockModal) {
    el.unlockModal.hidden = false;
    setTimeout(() => el.passcodeInput?.focus(), 60);
  }
}

async function startSession() {
  if (!state.settings.apiKey) {
    if (state.encryptedVault) {
      openUnlockModal(true);
      return;
    }
    showToast('まず設定から Gemini API キーを入力してください');
    openSettingsModal();
    return;
  }

  try {
    state.feedbackCards = [];
    state.transcripts = [];
    state.timeline = [];
    state.activeUserBubbleIdx = null;
    state.activeAiBubbleIdx = null;
    state.activeTimelineUserIdx = null;
    state.activeTimelineAiIdx = null;
    state.autoScrollInline = true;
    state.autoScrollTimeline = true;
    state.autoScrollTranscript = true;
    renderFeedbackCards();
    renderTranscripts();
    renderTimeline();

    updateConnectionUI('connecting');
    audioManager.ensurePlayContext();
    await audioManager.startMic();

    const scene = getCurrentScene();
    audioManager.setPlaybackSpeed(state.settings.speechSpeed || 0.8);
    await liveClient.connect({
      apiKey: state.settings.apiKey,
      scene,
      voiceName: state.settings.voiceName,
      coachMode: state.settings.coachMode,
      model: state.settings.model,
      speechSpeed: state.settings.speechSpeed || 0.8,
    });

    // Send the current scene image frame so Gemini Live actually sees the picture
    try {
      const base64Jpeg = await imageElementToJpegBase64(el.sceneImage, 1024);
      liveClient.sendImageFrame(base64Jpeg);
    } catch (err) {
      console.warn('Could not encode scene image:', err);
    }

    // Prompt the coach to open the session warmly in Japanese
    const openPrompt =
      state.settings.coachMode === 'strict'
        ? `I just showed you the picture for Scene #${scene.paddedId} ("${scene.titleEn}"). Please greet me briefly and invite me to describe what I see in English.`
        : `シーン #${scene.paddedId}「${scene.titleJa} (${scene.titleEn})」の画像を表示しました。まずは日本語で短く挨拶し、「この画像に何が写っているか英語で自由に説明してみてください。表現に迷ったら日本語で聞いてくださいね！」と日本語で優しく案内してください。`;
    liveClient.sendText(openPrompt);
  } catch (err) {
    console.error(err);
    await audioManager.stopAll();
    updateConnectionUI('disconnected', err.message || '接続に失敗しました');
    showToast(err.message || '接続に失敗しました', 6000);
  }
}

async function stopSession() {
  liveClient.disconnect();
  await audioManager.stopAll();
  state.isMuted = false;
  el.muteBtn.textContent = '🎤 マイク ON';
  updateConnectionUI('disconnected');
}

function selectScene(sceneId) {
  if (state.isConnected) {
    stopSession();
  }
  state.currentSceneId = sceneId;
  state.feedbackCards = [];
  state.transcripts = [];
  state.timeline = [];
  state.activeUserBubbleIdx = null;
  state.activeAiBubbleIdx = null;
  state.activeTimelineUserIdx = null;
  state.activeTimelineAiIdx = null;
  renderScene();
  renderFeedbackCards();
  renderTranscripts();
  renderTimeline();
}

// On-demand AI Image Generation for current scene using user's Gemini API key
async function generateAiImageForCurrentScene() {
  if (state.isGeneratingImage) return;
  if (!state.settings.apiKey) {
    showToast('AI画像を生成するには、まず設定で Gemini API キーを入力してください');
    openSettingsModal();
    return;
  }

  const scene = getCurrentScene();
  state.isGeneratingImage = true;
  genAiImgBtn.disabled = true;
  genAiImgBtn.textContent = '⏳ AIイラスト生成中...';

  try {
    const { GoogleGenAI } = await import('https://esm.sh/@google/genai@latest');
    const ai = new GoogleGenAI({ apiKey: state.settings.apiKey.trim() });
    const prompt = `16:9 widescreen warm vivid editorial illustration for English picture description practice. NO text, NO labels, NO letters, NO watermarks. Scene: ${scene.imagePrompt}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-nano-banana-2.1',
      input: prompt,
      response_modalities: ['image'],
      generation_config: {
        image_config: { aspect_ratio: '16:9' },
      },
    });

    const imgObj = interaction?.output_image;
    const base64Data = imgObj?.data;
    if (!base64Data) {
      throw new Error('画像データが返されませんでした。');
    }

    // Persist to local disk via server.py if running locally, otherwise persist in IndexedDB (GitHub Pages)
    let savedToServer = false;
    try {
      const saveRes = await fetch('api/save-scene-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paddedId: scene.paddedId, base64: base64Data }),
      });
      if (saveRes.ok) {
        const ct = saveRes.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const saved = await saveRes.json();
          state.aiImagesMap[scene.paddedId] = `${saved.path}?t=${Date.now()}`;
          savedToServer = true;
        }
      }
    } catch {
      // static host
    }

    if (!savedToServer) {
      const dataUrl = `data:image/jpeg;base64,${base64Data}`;
      state.aiImagesMap[scene.paddedId] = dataUrl;
      await saveAiImageToIDB(scene.paddedId, dataUrl);
    }

    renderScene();
    showToast(`✨ シーン #${scene.paddedId} の高精細AIイラストを保存しました！`);
  } catch (err) {
    console.error(err);
    showToast(`AI画像生成エラー: ${err.message || err}`, 5000);
  } finally {
    state.isGeneratingImage = false;
    genAiImgBtn.disabled = false;
    genAiImgBtn.textContent = '✨ このシーンをAIイラスト化';
  }
}

// Gallery rendering
function renderCategoryPills() {
  el.categoryPills.innerHTML = '';
  for (const cat of CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-pill ${state.galleryCategory === cat.id ? 'active' : ''}`;
    btn.textContent = `${cat.icon} ${cat.label}`;
    btn.addEventListener('click', () => {
      state.galleryCategory = cat.id;
      renderCategoryPills();
      renderGalleryGrid();
    });
    el.categoryPills.appendChild(btn);
  }
}

function renderGalleryGrid() {
  const q = state.gallerySearch.trim().toLowerCase();
  const filtered = SCENES.filter((s) => {
    if (state.galleryCategory !== 'all' && s.category !== state.galleryCategory) return false;
    if (state.galleryLevel !== 'all' && s.level !== state.galleryLevel) return false;
    const done = state.completedIds.has(s.id);
    if (state.galleryStatus === 'done' && !done) return false;
    if (state.galleryStatus === 'todo' && done) return false;
    if (q) {
      const hay = `${s.paddedId} ${s.titleJa} ${s.titleEn} ${s.keywords.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  el.galleryGrid.innerHTML = '';
  if (filtered.length === 0) {
    el.galleryGrid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:#94a3b8;padding:32px;">条件に一致するシーンがありません。</p>';
    return;
  }

  for (const scene of filtered) {
    const isDone = state.completedIds.has(scene.id);
    const isAi = hasAiImage(scene);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `scene-card ${scene.id === state.currentSceneId ? 'is-active' : ''}`;
    card.innerHTML = `
      <div class="scene-thumb-wrap">
        <img src="${getSceneImageSrc(scene)}" alt="${scene.titleJa}" loading="lazy" />
        <span class="thumb-num">#${scene.paddedId}${isAi ? ' ✨AI' : ''}</span>
        ${isDone ? '<span class="thumb-done">✓ 完了</span>' : ''}
      </div>
      <div class="scene-card-body">
        <p class="scene-card-title">${scene.titleJa}</p>
        <p class="scene-card-sub"><span>${scene.titleEn}</span><span>${scene.level}</span></p>
      </div>
    `;
    card.addEventListener('click', () => {
      selectScene(scene.id);
      el.galleryModal.hidden = true;
    });
    el.galleryGrid.appendChild(card);
  }
}

function openSettingsModal() {
  el.apiKeyInput.value = state.settings.apiKey || '';
  const validModels = ['auto', 'gemini-4-live', 'gemini-3.8-live'];
  el.modelSelect.value = validModels.includes(state.settings.model) ? state.settings.model : 'auto';
  el.voiceSelect.value = state.settings.voiceName || 'Kore';
  el.coachModeSelect.value = state.settings.coachMode || 'bilingual';
  if (el.localVaultBuilderGroup) {
    const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
    el.localVaultBuilderGroup.hidden = !isLocal;
  }
  el.settingsModal.hidden = false;
}

// Event bindings
el.connectBtn.addEventListener('click', () => {
  if (state.isConnected) {
    stopSession();
  } else {
    startSession();
  }
});

el.muteBtn.addEventListener('click', () => {
  state.isMuted = !state.isMuted;
  audioManager.setMuted(state.isMuted);
  el.muteBtn.textContent = state.isMuted ? '🔇 マイク OFF' : '🎤 マイク ON';
  if (state.isMuted) {
    liveClient.sendAudioStreamEnd();
  }
});

el.sendTurnEndBtn.addEventListener('click', () => {
  liveClient.sendAudioStreamEnd();
  showToast('話し終わりを送信しました');
});

el.quickChips.forEach((btn) => {
  btn.addEventListener('click', () => {
    const prompt = btn.dataset.prompt;
    if (prompt && state.isConnected) {
      appendTranscript('user', `[リクエスト] ${btn.textContent.trim()}`);
      state.activeUserBubbleIdx = null;
      state.activeTimelineUserIdx = null;
      liveClient.sendText(prompt);
    }
  });
});

el.textForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = el.textInput.value.trim();
  if (!txt || !state.isConnected) return;
  appendTranscript('user', txt);
  state.activeUserBubbleIdx = null;
  state.activeTimelineUserIdx = null;
  liveClient.sendText(txt);
  el.textInput.value = '';
});

el.prevSceneBtn.addEventListener('click', () => {
  const prev = state.currentSceneId <= 1 ? SCENES.length : state.currentSceneId - 1;
  selectScene(prev);
});

el.nextSceneBtn.addEventListener('click', () => {
  const next = state.currentSceneId >= SCENES.length ? 1 : state.currentSceneId + 1;
  selectScene(next);
});

el.randomSceneBtn.addEventListener('click', () => {
  const rand = Math.floor(Math.random() * SCENES.length) + 1;
  selectScene(rand);
});

el.toggleDoneBtn.addEventListener('click', () => {
  if (state.completedIds.has(state.currentSceneId)) {
    state.completedIds.delete(state.currentSceneId);
  } else {
    state.completedIds.add(state.currentSceneId);
  }
  saveCompleted();
  renderScene();
});

el.toggleHintBtn.addEventListener('click', () => {
  state.hintVisible = !state.hintVisible;
  el.hintBody.hidden = !state.hintVisible;
  el.toggleHintBtn.textContent = state.hintVisible ? '隠す' : 'ヒントを見る';
});

if (el.toggleInlineChatBtn) {
  el.toggleInlineChatBtn.addEventListener('click', () => {
    state.inlineChatVisible = !state.inlineChatVisible;
    el.inlineChatScroll.hidden = !state.inlineChatVisible;
    if (!state.inlineChatVisible && el.inlineScrollBottomBtn) {
      el.inlineScrollBottomBtn.hidden = true;
    }
    el.toggleInlineChatBtn.textContent = state.inlineChatVisible ? '隠す' : '表示';
  });
}

if (el.inlineChatScroll) {
  el.inlineChatScroll.addEventListener('scroll', () => {
    state.autoScrollInline = isNearBottom(el.inlineChatScroll, 36);
    if (state.autoScrollInline && el.inlineScrollBottomBtn) {
      el.inlineScrollBottomBtn.hidden = true;
    }
  });
}
if (el.inlineScrollBottomBtn) {
  el.inlineScrollBottomBtn.addEventListener('click', () => {
    state.autoScrollInline = true;
    el.inlineChatScroll.scrollTop = el.inlineChatScroll.scrollHeight;
    el.inlineScrollBottomBtn.hidden = true;
  });
}

if (el.timelinePanel) {
  el.timelinePanel.addEventListener('scroll', () => {
    state.autoScrollTimeline = isNearBottom(el.timelinePanel, 64);
    if (state.autoScrollTimeline && el.timelineJumpBtn) {
      el.timelineJumpBtn.hidden = true;
    }
  });
}
if (el.timelineJumpBtn) {
  el.timelineJumpBtn.addEventListener('click', () => {
    state.autoScrollTimeline = true;
    el.timelinePanel.scrollTop = el.timelinePanel.scrollHeight;
    el.timelineJumpBtn.hidden = true;
  });
}

if (el.transcriptPanel) {
  el.transcriptPanel.addEventListener('scroll', () => {
    state.autoScrollTranscript = isNearBottom(el.transcriptPanel, 64);
    if (state.autoScrollTranscript && el.transcriptJumpBtn) {
      el.transcriptJumpBtn.hidden = true;
    }
  });
}
if (el.transcriptJumpBtn) {
  el.transcriptJumpBtn.addEventListener('click', () => {
    state.autoScrollTranscript = true;
    el.transcriptPanel.scrollTop = el.transcriptPanel.scrollHeight;
    el.transcriptJumpBtn.hidden = true;
  });
}

el.tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    el.tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
    if (el.timelinePanel) el.timelinePanel.classList.toggle('active', tab === 'timeline');
    el.feedbackPanel.classList.toggle('active', tab === 'feedback');
    el.transcriptPanel.classList.toggle('active', tab === 'transcript');
  });
});

genAiImgBtn.addEventListener('click', generateAiImageForCurrentScene);

el.openGalleryBtn.addEventListener('click', () => {
  renderCategoryPills();
  renderGalleryGrid();
  el.galleryModal.hidden = false;
});
el.closeGalleryBtn.addEventListener('click', () => {
  el.galleryModal.hidden = true;
});
el.sceneSearchInput.addEventListener('input', (e) => {
  state.gallerySearch = e.target.value;
  renderGalleryGrid();
});
el.levelFilterSelect.addEventListener('change', (e) => {
  state.galleryLevel = e.target.value;
  renderGalleryGrid();
});
el.statusFilterSelect.addEventListener('change', (e) => {
  state.galleryStatus = e.target.value;
  renderGalleryGrid();
});

function formatSpeedLabel(spd) {
  const s = Number(spd);
  if (s <= 0.72) return `${s.toFixed(2)}x 超ゆっくり`;
  if (s <= 0.84) return `${s.toFixed(2)}x ゆっくり`;
  if (s <= 0.94) return `${s.toFixed(2)}x ややゆっくり`;
  if (s <= 1.04) return `${s.toFixed(2)}x 標準`;
  return `${s.toFixed(2)}x 速め`;
}

function applySpeechSpeed(newSpeed, notifyToast = false) {
  const spd = Math.max(0.65, Math.min(1.15, Math.round(Number(newSpeed) * 20) / 20));
  state.settings.speechSpeed = spd;
  saveSettings();
  audioManager.setPlaybackSpeed(spd);

  if (el.speedSlider) el.speedSlider.value = String(spd);
  if (el.speedValueBadge) el.speedValueBadge.textContent = formatSpeedLabel(spd);
  el.speedPills.forEach((pill) => {
    pill.classList.toggle('active', Math.abs(Number(pill.dataset.speed) - spd) < 0.02);
  });

  if (notifyToast) {
    showToast(`🐢 英語スピードを ${formatSpeedLabel(spd)} に変更しました`);
  }
}

el.speedPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    applySpeechSpeed(Number(pill.dataset.speed), true);
  });
});

if (el.speedSlider) {
  el.speedSlider.addEventListener('input', (e) => {
    applySpeechSpeed(Number(e.target.value), false);
  });
}

function consumeUrlHashApiKey() {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length < 4) return false;
  try {
    const params = new URLSearchParams(rawHash.slice(1));
    const importedKey = (params.get('k') || params.get('key') || '').trim();
    if (importedKey) {
      state.settings.apiKey = importedKey;
      saveSettings();
      // Immediately scrub key from address bar so it isn't visible over the shoulder
      history.replaceState(null, '', window.location.pathname + window.location.search);
      return true;
    }
  } catch {
    // ignore malformed hash
  }
  return false;
}

function getShareBaseUrl() {
  if (location.hostname.endsWith('.github.io')) {
    return `${location.origin}${location.pathname}`;
  }
  return PUBLIC_PAGES_URL;
}

function updateMobileShareModal() {
  const baseUrl = getShareBaseUrl();
  const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
  const includeKey = Boolean(el.includeKeyCheckbox?.checked && hasKey);

  if (el.includeKeyCheckbox) {
    el.includeKeyCheckbox.disabled = !hasKey;
  }

  const shareUrl = includeKey
    ? `${baseUrl}#k=${encodeURIComponent(state.settings.apiKey.trim())}`
    : baseUrl;

  // Mask key visually in the displayed text box while copying the real URL on button click
  el.mobileUrlText.dataset.realUrl = shareUrl;
  el.mobileUrlText.textContent = includeKey
    ? `${baseUrl}#k=${state.settings.apiKey.trim().slice(0, 6)}...（APIキー自動セット付）`
    : baseUrl;

  if (el.mobileQrStatus) {
    if (!hasKey) {
      el.mobileQrStatus.style.color = '#fcd34d';
      el.mobileQrStatus.textContent =
        '⚠️ 先にこの端末の「⚙️ 設定」でAPIキーを保存すると、他のスマホへ入力不要で引き継げるQRコードになります';
    } else if (includeKey) {
      el.mobileQrStatus.style.color = '#6ee7b7';
      el.mobileQrStatus.textContent = '✅ APIキー自動セットON — 他のスマホで読み取るだけで入力なしで使えます';
    } else {
      el.mobileQrStatus.style.color = '#94a3b8';
      el.mobileQrStatus.textContent = 'ℹ️ APIキーを含めない通常の公開URLです';
    }
  }

  if (el.mobileQrWrap) {
    try {
      el.mobileQrWrap.innerHTML = generateQrSvg(shareUrl, 210);
    } catch (err) {
      el.mobileQrWrap.textContent = err.message || 'QR生成エラー';
    }
  }
}

el.openMobileBtn.addEventListener('click', () => {
  if (el.includeKeyCheckbox) {
    el.includeKeyCheckbox.checked = Boolean(state.settings.apiKey);
  }
  updateMobileShareModal();
  el.mobileModal.hidden = false;
});
if (el.includeKeyCheckbox) {
  el.includeKeyCheckbox.addEventListener('change', updateMobileShareModal);
}
el.closeMobileBtn.addEventListener('click', () => {
  el.mobileModal.hidden = true;
});
el.mobileModal.addEventListener('click', (e) => {
  if (e.target === el.mobileModal) el.mobileModal.hidden = true;
});
el.copyMobileUrlBtn.addEventListener('click', async () => {
  const url = el.mobileUrlText.dataset.realUrl || el.mobileUrlText.textContent;
  try {
    await navigator.clipboard.writeText(url);
    showToast(
      el.includeKeyCheckbox?.checked && state.settings.apiKey
        ? '🔑 APIキー自動セット付きURLをコピーしました（ブックマークや自分宛メモに保存できます）'
        : '公開URLをコピーしました'
    );
  } catch {
    showToast('コピーできませんでした');
  }
});

if (el.closeUnlockBtn) {
  el.closeUnlockBtn.addEventListener('click', () => {
    el.unlockModal.hidden = true;
    state.pendingStartAfterUnlock = false;
  });
}
if (el.switchToManualKeyBtn) {
  el.switchToManualKeyBtn.addEventListener('click', () => {
    el.unlockModal.hidden = true;
    state.pendingStartAfterUnlock = false;
    openSettingsModal();
  });
}
if (el.unlockForm) {
  el.unlockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pass = el.passcodeInput?.value || '';
    try {
      const apiKey = await decryptApiKeyFromVault(state.encryptedVault, pass);
      state.settings.apiKey = apiKey;
      saveSettings();
      el.unlockModal.hidden = true;
      showToast('🔓 ロックを解除しました！次回以降はこの端末で入力不要です', 4000);
      if (state.pendingStartAfterUnlock) {
        state.pendingStartAfterUnlock = false;
        startSession();
      }
    } catch (err) {
      showToast(err.message || 'パスワードが正しくありません', 3500);
      el.passcodeInput?.select();
    }
  });
}

if (el.saveVaultBtn) {
  el.saveVaultBtn.addEventListener('click', async () => {
    const keyToEncrypt = (el.apiKeyInput?.value || state.settings.apiKey || '').trim();
    const pass = (el.vaultPassInput?.value || '').trim();
    if (!keyToEncrypt) {
      if (el.vaultSaveStatus) el.vaultSaveStatus.textContent = '⚠️ 上の欄に Gemini API キーを入力してください。';
      showToast('APIキーが未入力です');
      return;
    }
    if (!pass) {
      if (el.vaultSaveStatus) el.vaultSaveStatus.textContent = '⚠️ パスワードを入力してください。';
      return;
    }
    try {
      const vault = await encryptApiKeyToVault(keyToEncrypt, pass);
      const res = await fetch('/api/save-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vault),
      });
      if (res.ok) {
        state.encryptedVault = vault;
        if (el.vaultSaveStatus) el.vaultSaveStatus.textContent = '✅ 暗号化ファイル (vault.json) を作成しました！';
        showToast('🔐 パスワード暗号化ファイルを保存しました！');
      } else {
        if (el.vaultSaveStatus) el.vaultSaveStatus.textContent = `⚠️ 保存エラー (HTTP ${res.status})`;
      }
    } catch (err) {
      if (el.vaultSaveStatus) el.vaultSaveStatus.textContent = `⚠️ ${err.message}`;
    }
  });
}

el.openSettingsBtn.addEventListener('click', openSettingsModal);
el.closeSettingsBtn.addEventListener('click', () => {
  el.settingsModal.hidden = true;
});
el.cancelSettingsBtn.addEventListener('click', () => {
  el.settingsModal.hidden = true;
});
el.settingsForm.addEventListener('submit', (e) => {
  e.preventDefault();
  state.settings.apiKey = el.apiKeyInput.value.trim();
  state.settings.model = el.modelSelect.value;
  state.settings.voiceName = el.voiceSelect.value;
  state.settings.coachMode = el.coachModeSelect.value;
  saveSettings();
  el.settingsModal.hidden = true;
  showToast('設定を保存しました');
});

el.zoomImageBtn.addEventListener('click', () => {
  const scene = getCurrentScene();
  el.lightboxImage.src = getSceneImageSrc(scene);
  el.lightboxCaption.textContent = `#${scene.paddedId} ${scene.titleJa} — ${scene.titleEn}`;
  el.lightboxModal.hidden = false;
});
el.closeLightboxBtn.addEventListener('click', () => {
  el.lightboxModal.hidden = true;
});
el.lightboxModal.addEventListener('click', (e) => {
  if (e.target === el.lightboxModal) el.lightboxModal.hidden = true;
});

// Boot
async function init() {
  loadPersistedState();
  const importedFromQr = consumeUrlHashApiKey();
  applySpeechSpeed(state.settings.speechSpeed || 0.8, false);
  await fetchServerMetadata();
  renderScene();
  renderFeedbackCards();
  renderTranscripts();
  renderTimeline();
  if (importedFromQr) {
    showToast('🔑 APIキーを自動で引き継ぎました！すぐ練習を開始できます', 4500);
  } else if (!state.settings.apiKey && state.encryptedVault) {
    // Prompt passcode modal right away on a new phone so user just types 2272 / PW2272!
    openUnlockModal(false);
  }
}

init();
