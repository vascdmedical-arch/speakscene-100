/**
 * Direct WebSocket Client for Gemini Multimodal Live API (v1beta BidiGenerateContent)
 * - Zero external SDK breakage risk
 * - Auto-discovers bidiGenerateContent-capable models available for the user's API key
 * - Graceful config/model fallback & full WebSocket CloseEvent diagnostics
 */

const RECORD_FEEDBACK_DECLARATION = {
  name: 'record_feedback',
  description:
    'Record structured English expression and pronunciation feedback for the learner after they describe the image or answer a question.',
  parameters: {
    type: 'OBJECT',
    properties: {
      user_utterance: {
        type: 'STRING',
        description: 'What the learner actually said in English.',
      },
      natural_expression: {
        type: 'STRING',
        description: 'A more natural, idiomatic English way to express the same idea.',
      },
      grammar_tip: {
        type: 'STRING',
        description: '文法・語彙・言い換えのポイント解説（必ずわかりやすい日本語で記述）。',
      },
      pronunciation_tip: {
        type: 'STRING',
        description:
          '実際の発話を聞いて気になった発音・アクセント・音のつながり（R/L, TH, 母音, 強勢など）の具体的なアドバイス（必ずわかりやすい日本語で記述）。',
      },
      score_expression: {
        type: 'NUMBER',
        description: 'Expression & grammar score from 1 to 100.',
      },
      score_pronunciation: {
        type: 'NUMBER',
        description: 'Pronunciation & delivery clarity score from 1 to 100.',
      },
      encouragement: {
        type: 'STRING',
        description: '短い励ましコメントや次に試すポイント（必ず日本語で記述）。',
      },
    },
    required: [
      'user_utterance',
      'natural_expression',
      'grammar_tip',
      'pronunciation_tip',
      'score_expression',
      'score_pronunciation',
    ],
  },
};

const SUGGEST_PHRASES_DECLARATION = {
  name: 'suggest_phrases',
  description:
    'Display helpful English phrases, Japanese meanings, and pronunciation tips on screen whenever the learner is stuck, asks how to say something, or requests expression hints.',
  parameters: {
    type: 'OBJECT',
    properties: {
      situation: {
        type: 'STRING',
        description: '表現したい場面やポイントの短い説明（日本語）。',
      },
      phrases: {
        type: 'ARRAY',
        description: '2 to 3 ready-to-use English phrases from easy to natural.',
        items: {
          type: 'OBJECT',
          properties: {
            english: { type: 'STRING', description: 'The English phrase or short sentence.' },
            japanese: { type: 'STRING', description: '自然な日本語訳。' },
            pronunciation: { type: 'STRING', description: '発音や強勢のコツ（わかりやすい日本語で記述）。' },
          },
          required: ['english', 'japanese'],
        },
      },
      try_saying: {
        type: 'STRING',
        description: 'One short model sentence the learner can try saying out loud right now.',
      },
    },
    required: ['situation', 'phrases', 'try_saying'],
  },
};

function buildSystemInstruction(scene, coachMode, speechSpeed = 0.8) {
  const modeGuidance =
    coachMode === 'strict'
      ? 'LANGUAGE RULE: Conduct the session 100% in natural English (only use Japanese if the learner explicitly asks in Japanese).'
      : coachMode === 'gentle_en'
        ? 'LANGUAGE RULE: Speak simple English for short reactions, and ALWAYS use Japanese when giving instructions, grammar/pronunciation explanations, or asking questions so the learner never gets lost.'
        : 'LANGUAGE RULE (MANDATORY JAPANESE GUIDANCE): 学習者への指示、進行の案内、褒め言葉、文法・表現の解説、発音のアドバイス、および次の質問（「次は〇〇について英語で言ってみましょうか？」など）は、すべて【必ず自然な日本語】で話してください。英語を話すのは「お手本の英語フレーズ」「言い換えの例文」「リピート練習用の英文」を読み上げるときだけにしてください。英語でまくしたてて質問や指示をすることは禁止です。';

  const paceGuidance =
    speechSpeed <= 0.76
      ? 'ENGLISH SPEAKING PACE (VERY SLOW & CLEAR): お手本の英語フレーズを発音するときは、通常のネイティブの約65%の超ゆっくりしたスピードで、1語ずつハッキリ区切って発音してください。'
      : speechSpeed <= 0.92
        ? 'ENGLISH SPEAKING PACE (SLOW & CLEAR): お手本の英語フレーズを発音するときは、通常のネイティブの約80%の落ち着いたゆっくりしたスピードで、明瞭に発音してください。'
        : 'ENGLISH SPEAKING PACE: Speak model English phrases clearly at a natural conversational pace.';

  return `あなたは日本人英語学習者のための、温かく丁寧な英会話・発音コーチです。画像描写トレーニングを対話形式で行います。

現在のシーン情報:
- タイトル: ${scene.titleJa} (${scene.titleEn})
- 目標レベル: CEFR ${scene.level}
- 使えるキーワード: ${scene.keywords.join(', ')}
- 描写のテーマ: ${scene.starterQuestion}

${modeGuidance}

${paceGuidance}

対話コーチングのルール:
1. ビデオ入力として送られる実際のシーン画像をよく見て、写っている人物・動作・背景・雰囲気を把握してください。
2. セッション開始時は、日本語で温かく短く挨拶し、「この画像に何が写っているか、思いつく英語で説明してみてください。単語や短い文でもOKです。表現がわからないときは日本語で聞いてくださいね！」と案内してください。
3. 一方的に長く話さず、テンポの良い対話（キャッチボール）にしてください：
   - 学習者が英語で話したら、まず日本語で「いいですね！〇〇がしっかり伝わっていますよ」と具体的に褒めます。
   - 次に日本語で「より自然に言うなら、こんな表現が使えます」と紹介し、お手本の英文を【ゆっくりクリアな英語】で発音します。
   - さらに学習者の実際の音声を聞いて、発音（R/L, TH, V/F, 母音、アクセントの位置、単語のつながり等）の良かった点と改善ポイントを1つ【日本語でわかりやすく】アドバイスし、「では一緒にもう一度英語で言ってみましょう！」とリピートを促します。
   - リピートできたら日本語で褒め、「次は画像の〇〇の部分について、英語で説明してみませんか？」と【日本語で】次の質問やテーマを振って会話を広げてください。
4. 表現お助けルール（学習者が言葉に詰まったとき・日本語で質問したとき）:
   - 学習者が「なんて言えばいいかわからない」「〇〇って英語でどう言うの？」と聞いたり、お助けボタンを押したときは、日本語で優しく解説しながら、この画像でそのまま使える英語フレーズを2〜3個（やさしい表現〜自然な表現）【ゆっくりした英語＋日本語の意味・発音のコツ】で教えてください。
   - そして必ず \`suggest_phrases\` ツールを呼び出して、画面にお助け表現カードを表示してください。
5. 学習者が英語を話したとき（最初の説明やリピート練習）は、毎回必ず \`record_feedback\` ツールを呼び出して、画面に添削カード（日本語での文法・発音解説つき）を表示してください。
6. 1回の発話はコンパクト（15〜20秒程度）にまとめ、学習者がたくさん英語を声に出せるようにリードしてください。`;
}

export async function imageElementToJpegBase64(imgEl, maxWidth = 1024) {
  const w = imgEl.naturalWidth || imgEl.width || 1024;
  const h = imgEl.naturalHeight || imgEl.height || 576;
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  return dataUrl.split(',')[1];
}

function normalizeModelName(m) {
  const clean = m.trim();
  return clean.startsWith('models/') ? clean : `models/${clean}`;
}

function shortModelName(m) {
  return m.replace(/^models\//, '');
}

function rankLiveModel(name) {
  const s = shortModelName(name).toLowerCase();
  // Exclude specialized transcribe-only or translate-only models from voice coach default
  if (s.includes('transcribe') || s.includes('translate')) return 10;
  if (s === 'gemini-4-live') return 100;
  if (s.startsWith('gemini-4') && s.includes('live')) return 95;
  if (s === 'gemini-3.8-live') return 90;
  if (s.startsWith('gemini-3.8') && s.includes('live')) return 85;
  if (s.includes('native-audio')) return 80;
  if (s.includes('flash-live') || s.includes('live')) return 75;
  return 50;
}

/**
 * Query Google AI Studio REST API to verify the API key and discover available Live (bidiGenerateContent) models.
 */
export async function discoverLiveModels(apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(url);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      detail = errJson?.error?.message || detail;
    } catch {
      // ignore
    }
    throw new Error(`APIキー確認エラー: ${detail}`);
  }
  const data = await res.json();
  const allModels = data.models || [];
  const bidiModels = allModels
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('bidiGenerateContent'))
    .map((m) => m.name)
    .sort((a, b) => rankLiveModel(b) - rankLiveModel(a));

  return bidiModels;
}

export class GeminiLiveCoachClient {
  constructor({
    onStatusChange,
    onAudioChunk,
    onInputTranscript,
    onOutputTranscript,
    onTurnComplete,
    onInterrupted,
    onFeedbackCard,
    onPhraseHelp,
    onError,
  }) {
    this.onStatusChange = onStatusChange;
    this.onAudioChunk = onAudioChunk;
    this.onInputTranscript = onInputTranscript;
    this.onOutputTranscript = onOutputTranscript;
    this.onTurnComplete = onTurnComplete;
    this.onInterrupted = onInterrupted;
    this.onFeedbackCard = onFeedbackCard;
    this.onPhraseHelp = onPhraseHelp;
    this.onError = onError;

    this.ws = null;
    this.isConnected = false;
    this.isSetupComplete = false;
    this.activeModel = '';
    this._manualClose = false;
  }

  async connect({ apiKey, scene, voiceName = 'Kore', coachMode = 'bilingual', model = 'auto', speechSpeed = 0.8 }) {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      throw new Error('Gemini API キーを設定してください。');
    }

    this.disconnect(true);
    this._manualClose = false;
    this.onStatusChange?.('connecting');

    // 1. Discover valid bidiGenerateContent models for this API key
    let discovered = [];
    try {
      discovered = await discoverLiveModels(cleanKey);
      console.log('[GeminiLive] Available bidiGenerateContent models:', discovered);
    } catch (err) {
      // If REST check failed with auth error (400/403), surface immediately
      if (String(err.message).includes('API key') || String(err.message).includes('APIキー')) {
        throw err;
      }
      console.warn('[GeminiLive] Model discovery skipped:', err);
    }

    // Build ordered candidate models list
    const candidates = [];
    const pushUnique = (m) => {
      if (!m) return;
      const norm = normalizeModelName(m);
      if (!candidates.includes(norm)) candidates.push(norm);
    };

    if (model && model !== 'auto') {
      // If user explicitly picked a model, prefer it first ONLY if discovered list is empty or includes it;
      // otherwise try user choice first and still fall back to discovered models!
      pushUnique(model);
    }
    for (const dm of discovered) {
      // Skip pure transcribe/translate models unless nothing else exists
      if (rankLiveModel(dm) >= 40) pushUnique(dm);
    }
    // Well-known fallback IDs in case ListModels didn't list preview aliases
    pushUnique('gemini-4-live');
    pushUnique('gemini-3.8-live');
    pushUnique('gemini-2.5-flash-native-audio-preview-12-2025');
    pushUnique('gemini-2.5-flash-native-audio-preview-09-2025');

    const systemText = buildSystemInstruction(scene, coachMode, speechSpeed);
    let lastError = null;

    // 2. Try candidates (first with full coaching config, then minimal audio config if 1007 schema mismatch)
    for (const candidateModel of candidates.slice(0, 5)) {
      const attempts = [
        this._buildSetupPayload(candidateModel, systemText, voiceName, true),
        this._buildSetupPayload(candidateModel, systemText, voiceName, false),
      ];

      for (let i = 0; i < attempts.length; i++) {
        if (this._manualClose) return;
        const setupPayload = attempts[i];
        try {
          await this._tryOpenSocket(cleanKey, candidateModel, setupPayload);
          this.activeModel = shortModelName(candidateModel);
          this.onStatusChange?.('connected', this.activeModel);
          return;
        } catch (err) {
          lastError = err;
          const msg = String(err?.message || '');
          console.warn(`[GeminiLive] Attempt failed (${candidateModel}, full=${i === 0}):`, msg);
          // If model itself was not found / not supported (1008 / not found), skip minimal retry for same model
          if (msg.includes('1008') || msg.toLowerCase().includes('not found') || msg.toLowerCase().includes('not supported')) {
            break;
          }
          // If quota / auth error, don't spam retries
          if (msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('permission')) {
            throw err;
          }
        }
      }
    }

    throw lastError || new Error('利用可能な Gemini Live モデルへの接続に失敗しました。');
  }

  _buildSetupPayload(modelName, systemText, voiceName, fullFeatures) {
    const setup = {
      model: modelName,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
      systemInstruction: {
        parts: [{ text: systemText }],
      },
    };

    if (fullFeatures) {
      setup.inputAudioTranscription = {};
      setup.outputAudioTranscription = {};
      setup.tools = [
        {
          functionDeclarations: [RECORD_FEEDBACK_DECLARATION, SUGGEST_PHRASES_DECLARATION],
        },
      ];
    }

    return { setup };
  }

  _tryOpenSocket(apiKey, modelName, setupPayload) {
    return new Promise((resolve, reject) => {
      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
      const ws = new WebSocket(wsUrl);
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch { /* ignore */ }
          reject(new Error(`接続タイムアウト (${shortModelName(modelName)})`));
        }
      }, 12000);

      ws.onopen = () => {
        console.log(`[GeminiLive] Socket open -> sending setup for ${modelName}`);
        ws.send(JSON.stringify(setupPayload));
      };

      ws.onmessage = async (event) => {
        let rawText = '';
        try {
          if (typeof event.data === 'string') {
            rawText = event.data;
          } else if (event.data instanceof Blob) {
            rawText = await event.data.text();
          } else if (event.data instanceof ArrayBuffer) {
            rawText = new TextDecoder().decode(event.data);
          }
          const message = JSON.parse(rawText);

          if (!settled && message.setupComplete !== undefined) {
            settled = true;
            clearTimeout(timer);
            this.ws = ws;
            this.isConnected = true;
            this.isSetupComplete = true;
            console.log(`[GeminiLive] setupComplete with ${modelName}`);
            resolve();
            return;
          }

          if (this.ws === ws) {
            this._handleMessage(message);
          }
        } catch (parseErr) {
          console.warn('[GeminiLive] Failed to parse message:', parseErr);
        }
      };

      ws.onerror = (err) => {
        console.error('[GeminiLive] WebSocket error event:', err);
      };

      ws.onclose = (event) => {
        clearTimeout(timer);
        const code = event?.code ?? '';
        const reason = event?.reason || '';
        const detail = reason ? `code ${code}: ${reason}` : `code ${code}`;

        if (!settled) {
          settled = true;
          reject(new Error(`${shortModelName(modelName)} 接続拒否 (${detail})`));
          return;
        }

        if (this.ws === ws) {
          this.ws = null;
          this.isConnected = false;
          this.isSetupComplete = false;
          if (!this._manualClose) {
            this.onStatusChange?.('disconnected', detail);
          }
        }
      };
    });
  }

  _sendJson(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isSetupComplete) return;
    this.ws.send(JSON.stringify(obj));
  }

  _handleMessage(message) {
    const content = message?.serverContent;
    if (content) {
      if (content.interrupted) {
        this.onInterrupted?.();
      }

      if (content.modelTurn?.parts) {
        for (const part of content.modelTurn.parts) {
          if (part.inlineData?.data) {
            this.onAudioChunk?.(part.inlineData.data);
          }
        }
      }

      if (content.inputTranscription?.text) {
        this.onInputTranscript?.(content.inputTranscription.text);
      }

      if (content.outputTranscription?.text) {
        this.onOutputTranscript?.(content.outputTranscription.text);
      }

      if (content.turnComplete) {
        this.onTurnComplete?.();
      }
    }

    const calls = message?.toolCall?.functionCalls;
    if (Array.isArray(calls) && calls.length > 0) {
      const responses = [];
      for (const call of calls) {
        if (call.name === 'record_feedback') {
          this.onFeedbackCard?.(call.args || {});
          responses.push({
            id: call.id,
            name: call.name,
            response: { result: 'displayed_to_learner' },
          });
        } else if (call.name === 'suggest_phrases') {
          this.onPhraseHelp?.(call.args || {});
          responses.push({
            id: call.id,
            name: call.name,
            response: { result: 'phrases_displayed_to_learner' },
          });
        }
      }
      if (responses.length > 0) {
        this._sendJson({
          toolResponse: {
            functionResponses: responses,
          },
        });
      }
    }
  }

  sendAudioChunk(base64Pcm16k) {
    this._sendJson({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: base64Pcm16k,
        },
      },
    });
  }

  sendAudioStreamEnd() {
    this._sendJson({
      realtimeInput: {
        audioStreamEnd: true,
      },
    });
  }

  sendImageFrame(base64Jpeg) {
    this._sendJson({
      realtimeInput: {
        video: {
          mimeType: 'image/jpeg',
          data: base64Jpeg,
        },
      },
    });
  }

  sendText(text) {
    if (!text || !text.trim()) return;
    // Use clientContent turnComplete=true so every Live model reliably speaks back immediately
    this._sendJson({
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [{ text: text.trim() }],
          },
        ],
        turnComplete: true,
      },
    });
  }

  disconnect(silent = false) {
    this._manualClose = true;
    this.isConnected = false;
    this.isSetupComplete = false;
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close();
      } catch {
        // ignore
      }
    }
    if (!silent) {
      this.onStatusChange?.('disconnected');
    }
  }
}
