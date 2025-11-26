// Content Script - 負責語音朗讀與控制條顯示

// 全域變數
let synth = window.speechSynthesis;
let currentUtterance = null;
let isPaused = false;
let controlBar = null;
let textSegments = [];
let currentSegmentIndex = 0;
let currentVoiceType = '';
let highlightedRange = null; // 儲存被高亮的範圍
let savedSelectionRect = null; // 儲存選取範圍的位置，用於控制條定位
let settings = {
  rate: 1.0,    // 語速
  pitch: 1.0,   // 音高
  volume: 1.0   // 音量
};

// 從 storage 載入設定
function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(['rate', 'pitch', 'volume'], (result) => {
      if (result.rate !== undefined) settings.rate = result.rate;
      if (result.pitch !== undefined) settings.pitch = result.pitch;
      if (result.volume !== undefined) settings.volume = result.volume;
      resolve();
    });
  });
}

// 監聽來自 background script 的訊息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'speak') {
    handleSpeak(message.text, message.voiceType);
  }
});

// 處理朗讀請求
async function handleSpeak(text, voiceType) {
  // 檢查瀏覽器是否支援 Web Speech API
  if (!synth) {
    alert('很抱歉，您的瀏覽器不支援語音朗讀功能。\n請使用 Chrome、Edge 或其他支援 Web Speech API 的瀏覽器。');
    return;
  }

  // 如果正在朗讀，先停止
  stopSpeaking();

  // 載入最新設定
  await loadSettings();

  // 儲存當前語音類型
  currentVoiceType = voiceType;

  // 儲存選取範圍的位置（在清除選取之前）
  saveSelectionPosition();

  // 將選取的文字加上淡紫色高亮
  addHighlight();

  // 將長文本分段（每段最多 300 字元）
  textSegments = splitTextIntoSegments(text, 300);
  currentSegmentIndex = 0;

  // 顯示控制條
  showControlBar(voiceType);

  // 開始朗讀第一段
  speakSegment(currentSegmentIndex);
}

// 將文本分段
function splitTextIntoSegments(text, maxLength) {
  const segments = [];
  let currentPos = 0;

  while (currentPos < text.length) {
    let endPos = currentPos + maxLength;

    // 如果還沒到結尾，嘗試在句子邊界分段
    if (endPos < text.length) {
      // 尋找最近的句子結束符號
      const sentenceEnd = text.lastIndexOf('.', endPos);
      const questionEnd = text.lastIndexOf('?', endPos);
      const exclamationEnd = text.lastIndexOf('!', endPos);
      const commaEnd = text.lastIndexOf(',', endPos);

      const maxEnd = Math.max(sentenceEnd, questionEnd, exclamationEnd, commaEnd);

      if (maxEnd > currentPos) {
        endPos = maxEnd + 1;
      }
    }

    segments.push(text.substring(currentPos, endPos).trim());
    currentPos = endPos;
  }

  return segments;
}

// 朗讀指定段落
function speakSegment(index) {
  if (index >= textSegments.length) {
    // 所有段落朗讀完畢
    stopSpeaking();
    return;
  }

  const text = textSegments[index];

  // 建立 utterance
  const utterance = new SpeechSynthesisUtterance(text);

  // 設定參數
  utterance.rate = settings.rate;
  utterance.pitch = settings.pitch;
  utterance.volume = settings.volume;

  // 選擇合適的語音
  const voice = selectVoice(currentVoiceType);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = currentVoiceType;
  } else {
    console.warn(`找不到 ${currentVoiceType} 語音，使用預設語音`);
    utterance.lang = currentVoiceType;
  }

  // 當此段朗讀完成時，自動朗讀下一段
  utterance.onend = () => {
    currentSegmentIndex++;
    if (currentSegmentIndex < textSegments.length) {
      // 延遲 100ms 再朗讀下一段，避免過於急促
      setTimeout(() => speakSegment(currentSegmentIndex), 100);
    } else {
      // 全部朗讀完畢
      stopSpeaking();
    }
  };

  // 錯誤處理
  utterance.onerror = (event) => {
    console.error('語音朗讀錯誤:', event);

    // 如果錯誤不是因為取消，嘗試重試一次
    if (event.error !== 'canceled' && event.error !== 'interrupted') {
      console.log('嘗試重試...');
      setTimeout(() => {
        synth.cancel();
        synth.speak(utterance);
      }, 100);
    }
  };

  currentUtterance = utterance;
  isPaused = false;

  // 開始朗讀
  synth.speak(utterance);

  // 更新控制條狀態
  updateControlBarState();
}

// 選擇合適的語音
function selectVoice(voiceType) {
  const voices = synth.getVoices();

  if (voices.length === 0) {
    console.warn('語音清單尚未載入');
    return null;
  }

  // 嘗試精確匹配
  let voice = voices.find(v => v.lang === voiceType);

  // 如果找不到，嘗試部分匹配
  if (!voice) {
    voice = voices.find(v => v.lang.startsWith(voiceType));
  }

  // 如果還找不到，嘗試名稱匹配
  if (!voice) {
    const searchTerms = {
      'en-US': ['United States', 'US', 'American'],
      'en-GB': ['United Kingdom', 'UK', 'British', 'GB']
    };

    const terms = searchTerms[voiceType] || [];
    voice = voices.find(v =>
      terms.some(term => v.name.includes(term))
    );
  }

  // 最後降級到任何英語語音
  if (!voice) {
    voice = voices.find(v => v.lang.startsWith('en'));
    console.warn(`找不到 ${voiceType} 語音，降級使用: ${voice?.name || '預設'}`);
  }

  return voice;
}

// 顯示控制條
function showControlBar(voiceType) {
  // 如果已存在控制條，先移除
  if (controlBar) {
    controlBar.remove();
  }

  // 建立控制條元素
  controlBar = document.createElement('div');
  controlBar.id = 'tts-control-bar';
  controlBar.innerHTML = `
    <div class="tts-control-content">
      <span class="tts-voice-label">${voiceType === 'en-US' ? 'US' : 'UK'}</span>
      <button class="tts-btn tts-pause-btn" title="暫停">⏸️</button>
      <button class="tts-btn tts-cancel-btn" title="取消">✖️</button>
    </div>
  `;

  // 綁定事件
  const pauseBtn = controlBar.querySelector('.tts-pause-btn');
  const cancelBtn = controlBar.querySelector('.tts-cancel-btn');

  pauseBtn.addEventListener('click', togglePause);
  cancelBtn.addEventListener('click', stopSpeaking);

  // 加入到頁面
  document.body.appendChild(controlBar);

  // 等待下一個渲染幀，確保控制條已經渲染後再定位
  requestAnimationFrame(() => {
    positionControlBar();
  });
}

// 儲存選取範圍的位置
function saveSelectionPosition() {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;

  const range = selection.getRangeAt(0);
  savedSelectionRect = range.getBoundingClientRect();
}

// 定位控制條（智慧定位，避免擋到選取文字）
function positionControlBar() {
  if (!controlBar) return;

  // 優先使用儲存的位置，如果沒有才嘗試從選取取得
  let rect = savedSelectionRect;

  if (!rect) {
    const selection = window.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    rect = range.getBoundingClientRect();
  }

  // 取得控制條的實際高度
  const controlBarHeight = controlBar.offsetHeight || 50;
  const margin = 10;

  // 計算水平位置（置中）
  const left = rect.left + window.scrollX + (rect.width / 2);

  // 計算垂直位置：**強制**顯示在選取文字下方
  // 只有在下方完全沒空間時才顯示在上方
  let top;
  const spaceBelow = window.innerHeight - rect.bottom;
  const spaceAbove = rect.top;

  console.log('定位資訊:', {
    spaceBelow,
    spaceAbove,
    controlBarHeight,
    rectTop: rect.top,
    rectBottom: rect.bottom
  });

  // 優先顯示在下方（除非下方完全放不下）
  if (spaceBelow >= 60 || spaceBelow >= spaceAbove) {
    // 下方有足夠空間，或下方空間比上方多，顯示在下方
    top = rect.bottom + window.scrollY + margin;
    console.log('→ 顯示在下方');
  } else {
    // 只有下方真的放不下時，才顯示在上方
    top = rect.top + window.scrollY - controlBarHeight - margin;
    console.log('→ 顯示在上方');
  }

  controlBar.style.top = `${top}px`;
  controlBar.style.left = `${left}px`;

  console.log('最終位置:', { top, left });
}

// 加入淡紫色高亮到選取的文字
function addHighlight() {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;

  try {
    const range = selection.getRangeAt(0);

    // 建立高亮用的 span 元素
    const highlightSpan = document.createElement('span');
    highlightSpan.className = 'tts-highlight';
    highlightSpan.setAttribute('data-tts-highlight', 'true');

    // 將選取的內容包裹在 span 中
    range.surroundContents(highlightSpan);

    // 儲存高亮的元素以便之後移除
    highlightedRange = highlightSpan;

    // 清除選取（避免藍色和紫色同時顯示）
    selection.removeAllRanges();

  } catch (error) {
    // 如果選取範圍跨越多個元素，surroundContents 會失敗
    // 這種情況下使用更複雜的方法
    console.log('選取範圍較複雜，使用替代方法');
    addHighlightComplex();
  }
}

// 處理複雜選取範圍的高亮（跨越多個元素）
function addHighlightComplex() {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;

  try {
    const range = selection.getRangeAt(0);
    const fragment = range.extractContents();

    const highlightSpan = document.createElement('span');
    highlightSpan.className = 'tts-highlight';
    highlightSpan.setAttribute('data-tts-highlight', 'true');
    highlightSpan.appendChild(fragment);

    range.insertNode(highlightSpan);

    highlightedRange = highlightSpan;
    selection.removeAllRanges();

  } catch (error) {
    console.error('無法加入高亮:', error);
  }
}

// 移除高亮
function removeHighlight() {
  if (!highlightedRange) return;

  try {
    // 找到所有高亮元素
    const highlights = document.querySelectorAll('[data-tts-highlight="true"]');

    highlights.forEach(highlight => {
      // 將高亮元素的內容移到父元素，然後移除高亮元素
      const parent = highlight.parentNode;
      while (highlight.firstChild) {
        parent.insertBefore(highlight.firstChild, highlight);
      }
      parent.removeChild(highlight);
    });

    highlightedRange = null;

  } catch (error) {
    console.error('移除高亮時發生錯誤:', error);
  }
}

// 切換暫停/繼續
function togglePause() {
  if (!currentUtterance) return;

  if (isPaused) {
    synth.resume();
    isPaused = false;
  } else {
    synth.pause();
    isPaused = true;
  }

  updateControlBarState();
}

// 更新控制條狀態
function updateControlBarState() {
  if (!controlBar) return;

  const pauseBtn = controlBar.querySelector('.tts-pause-btn');
  if (isPaused) {
    pauseBtn.textContent = '▶️';
    pauseBtn.title = '繼續';
  } else {
    pauseBtn.textContent = '⏸️';
    pauseBtn.title = '暫停';
  }
}

// 停止朗讀
function stopSpeaking() {
  synth.cancel();
  currentUtterance = null;
  isPaused = false;
  textSegments = [];
  currentSegmentIndex = 0;

  // 移除高亮
  removeHighlight();

  // 清除儲存的位置
  savedSelectionRect = null;

  // 移除控制條
  if (controlBar) {
    controlBar.remove();
    controlBar = null;
  }
}

// 當語音清單載入完成時的處理
if (synth) {
  // 確保語音清單已載入（某些瀏覽器需要時間）
  if (synth.getVoices().length === 0) {
    synth.addEventListener('voiceschanged', () => {
      console.log('語音清單已載入:', synth.getVoices().length, '個語音');
    });
  }
}

// 初始化：載入設定
loadSettings();
