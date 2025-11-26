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
let floatingToolbar = null; // 浮動工具列元素
let selectionTimeout = null; // 選取延遲計時器
let enableFloatingToolbar = true; // 是否啟用浮動工具列（預設啟用）
let savedTextSegments = []; // 儲存預先提取的文字片段
let settings = {
  rate: 1.0,    // 語速
  pitch: 1.0,   // 音高
  volume: 1.0   // 音量
};

// 從 storage 載入設定
function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(['rate', 'pitch', 'volume', 'enableFloatingToolbar'], (result) => {
      if (result.rate !== undefined) settings.rate = result.rate;
      if (result.pitch !== undefined) settings.pitch = result.pitch;
      if (result.volume !== undefined) settings.volume = result.volume;
      if (result.enableFloatingToolbar !== undefined) {
        enableFloatingToolbar = result.enableFloatingToolbar;
      } else {
        enableFloatingToolbar = true; // 預設啟用
      }
      resolve();
    });
  });
}

// 監聽來自 background script 的訊息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'speak') {
    handleSpeak(message.voiceType);
  }
});

// 從選取範圍中提取文字，並根據 HTML 結構智慧分段
function extractTextFromSelection() {
  const selection = window.getSelection();
  if (!selection.rangeCount) {
    return [];
  }

  const range = selection.getRangeAt(0);
  const container = range.cloneContents(); // 複製選取的內容

  // 將 DOM 結構轉換為分段的文字陣列
  const segments = [];

  // 遞迴遍歷節點並提取文字
  function traverseNode(node, currentText = '') {
    // 如果是文字節點，直接加入文字
    if (node.nodeType === Node.TEXT_NODE) {
      return currentText + node.textContent;
    }

    // 如果是元素節點，檢查是否需要分段
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tagName = node.tagName.toLowerCase();

      // 這些元素之前需要結束當前段落
      const blockElements = ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'article', 'section'];
      const isBlockStart = blockElements.includes(tagName);

      // 如果是塊級元素且當前有累積的文字，先儲存當前段落
      if (isBlockStart && currentText.trim()) {
        segments.push(currentText.trim());
        currentText = '';
      }

      // 處理 <br> 標籤（換行）
      if (tagName === 'br') {
        if (currentText.trim()) {
          segments.push(currentText.trim());
          currentText = '';
        }
        return currentText;
      }

      // 遞迴處理子節點
      for (const child of node.childNodes) {
        currentText = traverseNode(child, currentText);
      }

      // 這些元素之後需要結束段落
      if (isBlockStart && currentText.trim()) {
        segments.push(currentText.trim());
        currentText = '';
      }
    }

    return currentText;
  }

  // 開始遍歷
  let remainingText = '';
  for (const child of container.childNodes) {
    remainingText = traverseNode(child, remainingText);
  }

  // 如果還有剩餘的文字，加入最後一段
  if (remainingText.trim()) {
    segments.push(remainingText.trim());
  }

  // 過濾掉空段落
  return segments.filter(seg => seg.length > 0);
}

// 處理朗讀請求
async function handleSpeak(voiceType) {
  // 隱藏浮動工具列（如果存在）
  hideFloatingToolbar();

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

  // 先從 DOM 中提取文字並根據 HTML 結構智慧分段（必須在清除選取之前）
  const initialSegments = extractTextFromSelection();

  // 儲存選取範圍的位置（在清除選取之前）
  saveSelectionPosition();

  // 將選取的文字加上淡紫色高亮（這會清除選取）
  addHighlight();

  // 檢查是否有文字
  if (initialSegments.length === 0) {
    alert('請先選取要朗讀的文字');
    return;
  }

  // 對每個段落檢查長度，如果太長則進一步分割
  textSegments = [];
  for (const segment of initialSegments) {
    if (segment.length <= 300) {
      textSegments.push(segment);
    } else {
      // 如果段落太長，用標點符號分割
      const subSegments = splitLongLine(segment, 300);
      textSegments.push(...subSegments);
    }
  }

  currentSegmentIndex = 0;

  // 顯示控制條
  showControlBar(voiceType);

  // 開始朗讀第一段
  speakSegment(currentSegmentIndex);
}

// 處理朗讀請求（使用預先提取的文字片段）
async function handleSpeakWithSegments(voiceType, preExtractedSegments) {
  // 隱藏浮動工具列（如果存在）
  hideFloatingToolbar();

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

  // 將選取的文字加上淡紫色高亮（這會清除選取）
  addHighlight();

  // 檢查是否有文字
  if (preExtractedSegments.length === 0) {
    alert('請先選取要朗讀的文字');
    return;
  }

  // 直接使用預先提取的文字片段
  textSegments = preExtractedSegments;
  currentSegmentIndex = 0;

  // 顯示控制條
  showControlBar(voiceType);

  // 開始朗讀第一段
  speakSegment(currentSegmentIndex);
}

// 將文本分段
function splitTextIntoSegments(text, maxLength) {
  const segments = [];

  // 先按換行符號分段（處理條列項目、段落等）
  const lines = text.split('\n');

  for (const line of lines) {
    const trimmedLine = line.trim();

    // 跳過空行
    if (!trimmedLine) {
      continue;
    }

    // 如果這一行不超過最大長度，直接加入
    if (trimmedLine.length <= maxLength) {
      segments.push(trimmedLine);
    } else {
      // 如果這一行太長，需要進一步分段
      const subSegments = splitLongLine(trimmedLine, maxLength);
      segments.push(...subSegments);
    }
  }

  return segments;
}

// 將過長的單行文字按標點符號分段
function splitLongLine(text, maxLength) {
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

    // 嘗試簡單的包裹方式
    try {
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
      // 使用遍歷文字節點的方法
      console.log('選取範圍較複雜，使用文字節點遍歷方法');
      addHighlightByTextNodes(range);
      selection.removeAllRanges();
    }

  } catch (error) {
    console.error('無法加入高亮:', error);
  }
}

// 處理複雜選取範圍的高亮（遍歷文字節點，不破壞 DOM 結構）
function addHighlightByTextNodes(range) {
  // 收集範圍內的所有文字節點
  const textNodes = [];
  const walker = document.createTreeWalker(
    range.commonAncestorContainer,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode: function(node) {
        // 檢查節點是否在選取範圍內
        const nodeRange = document.createRange();
        nodeRange.selectNodeContents(node);

        // 如果節點與選取範圍有交集，就接受它
        if (range.compareBoundaryPoints(Range.END_TO_START, nodeRange) < 0 &&
            range.compareBoundaryPoints(Range.START_TO_END, nodeRange) > 0) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_REJECT;
      }
    }
  );

  let node;
  while (node = walker.nextNode()) {
    textNodes.push(node);
  }

  // 對每個文字節點進行高亮
  const highlightedNodes = [];

  for (const textNode of textNodes) {
    try {
      // 計算這個文字節點中被選取的部分
      const nodeRange = document.createRange();
      nodeRange.selectNodeContents(textNode);

      // 確定實際被選取的起始和結束位置
      let startOffset = 0;
      let endOffset = textNode.length;

      // 如果是第一個節點，使用選取範圍的起始偏移
      if (textNode === range.startContainer) {
        startOffset = range.startOffset;
      } else if (textNode.parentNode === range.startContainer) {
        // 檢查是否在起始容器之前
        const position = range.startContainer.compareDocumentPosition(textNode);
        if (position & Node.DOCUMENT_POSITION_PRECEDING) {
          continue; // 跳過在範圍之前的節點
        }
      }

      // 如果是最後一個節點，使用選取範圍的結束偏移
      if (textNode === range.endContainer) {
        endOffset = range.endOffset;
      } else if (textNode.parentNode === range.endContainer) {
        // 檢查是否在結束容器之後
        const position = range.endContainer.compareDocumentPosition(textNode);
        if (position & Node.DOCUMENT_POSITION_FOLLOWING) {
          continue; // 跳過在範圍之後的節點
        }
      }

      // 如果整個節點都被選取
      if (startOffset === 0 && endOffset === textNode.length) {
        // 用 span 包裹整個文字節點
        const highlightSpan = document.createElement('span');
        highlightSpan.className = 'tts-highlight';
        highlightSpan.setAttribute('data-tts-highlight', 'true');

        const parent = textNode.parentNode;
        parent.insertBefore(highlightSpan, textNode);
        highlightSpan.appendChild(textNode);

        highlightedNodes.push(highlightSpan);
      } else {
        // 只有部分被選取，需要分割文字節點
        const selectedText = textNode.textContent.substring(startOffset, endOffset);

        // 創建三個節點：前、中（高亮）、後
        const beforeText = textNode.textContent.substring(0, startOffset);
        const afterText = textNode.textContent.substring(endOffset);

        const parent = textNode.parentNode;
        const highlightSpan = document.createElement('span');
        highlightSpan.className = 'tts-highlight';
        highlightSpan.setAttribute('data-tts-highlight', 'true');
        highlightSpan.textContent = selectedText;

        // 替換原始節點
        if (beforeText) {
          parent.insertBefore(document.createTextNode(beforeText), textNode);
        }
        parent.insertBefore(highlightSpan, textNode);
        if (afterText) {
          parent.insertBefore(document.createTextNode(afterText), textNode);
        }
        parent.removeChild(textNode);

        highlightedNodes.push(highlightSpan);
      }
    } catch (error) {
      console.error('處理文字節點時發生錯誤:', error);
    }
  }

  // 儲存所有高亮節點的引用（用於後續移除）
  if (highlightedNodes.length > 0) {
    highlightedRange = highlightedNodes;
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
      if (!parent) return; // 如果已經被移除，跳過

      while (highlight.firstChild) {
        parent.insertBefore(highlight.firstChild, highlight);
      }
      parent.removeChild(highlight);

      // 合併相鄰的文字節點（清理）
      parent.normalize();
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

  // 確保浮動工具列被移除
  hideFloatingToolbar();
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

// ==================== 浮動工具列功能 ====================

// 處理滑鼠放開事件
function handleMouseUp(event) {
  // 如果功能未啟用，直接返回
  if (!enableFloatingToolbar) {
    return;
  }

  // 清除之前的延遲計時器
  if (selectionTimeout) {
    clearTimeout(selectionTimeout);
    selectionTimeout = null;
  }

  // 延遲 300ms 顯示工具列
  selectionTimeout = setTimeout(() => {
    const selection = window.getSelection();
    const selectedText = selection.toString().trim();

    // 如果有選取文字，顯示浮動工具列
    if (selectedText.length > 0) {
      showFloatingToolbar(selection);
    } else {
      hideFloatingToolbar();
    }
  }, 300);
}

// 處理選取變更事件
function handleSelectionChange() {
  // 如果功能未啟用，直接返回
  if (!enableFloatingToolbar) {
    return;
  }

  // 如果正在等待顯示工具列，取消計時器
  if (selectionTimeout) {
    clearTimeout(selectionTimeout);
    selectionTimeout = null;
  }

  // 檢查是否還有選取
  const selection = window.getSelection();
  const selectedText = selection.toString().trim();

  // 如果沒有選取文字，隱藏工具列
  if (selectedText.length === 0) {
    hideFloatingToolbar();
  }
}

// 顯示浮動工具列
function showFloatingToolbar(selection) {
  // 如果正在朗讀，不顯示工具列
  if (currentUtterance) {
    return;
  }

  // 如果已存在工具列，先移除
  hideFloatingToolbar();

  // *** 關鍵：先提取文字並儲存，避免點擊按鈕時選取已被清除 ***
  const initialSegments = extractTextFromSelection();

  // 如果沒有文字，不顯示工具列
  if (initialSegments.length === 0) {
    return;
  }

  // 對每個段落檢查長度，如果太長則進一步分割
  savedTextSegments = [];
  for (const segment of initialSegments) {
    if (segment.length <= 300) {
      savedTextSegments.push(segment);
    } else {
      const subSegments = splitLongLine(segment, 300);
      savedTextSegments.push(...subSegments);
    }
  }

  // 取得選取範圍的位置
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();

  // 建立浮動工具列元素
  floatingToolbar = document.createElement('div');
  floatingToolbar.id = 'tts-floating-toolbar';
  floatingToolbar.className = 'tts-floating-toolbar';
  floatingToolbar.innerHTML = `
    <button class="tts-floating-btn tts-us-btn" data-voice="en-US" title="美式英語朗讀">
      <span class="tts-flag">🇺🇸</span>
      <span class="tts-label">US</span>
    </button>
    <button class="tts-floating-btn tts-uk-btn" data-voice="en-GB" title="英式英語朗讀">
      <span class="tts-flag">🇬🇧</span>
      <span class="tts-label">UK</span>
    </button>
  `;

  // 綁定按鈕點擊事件 - 使用儲存的文字片段
  const usBtn = floatingToolbar.querySelector('.tts-us-btn');
  const ukBtn = floatingToolbar.querySelector('.tts-uk-btn');

  usBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    handleSpeakWithSegments('en-US', savedTextSegments);
  });

  ukBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    handleSpeakWithSegments('en-GB', savedTextSegments);
  });

  // 加入到頁面
  document.body.appendChild(floatingToolbar);

  // 等待下一個渲染幀，確保工具列已經渲染後再定位
  requestAnimationFrame(() => {
    positionFloatingToolbar(rect);
  });
}

// 定位浮動工具列
function positionFloatingToolbar(rect) {
  if (!floatingToolbar) return;

  // 取得工具列的實際高度
  const toolbarHeight = floatingToolbar.offsetHeight || 50;
  const margin = 8;

  // 計算水平位置（置中）
  const left = rect.left + window.scrollX + (rect.width / 2);

  // 計算垂直位置：優先顯示在選取文字上方
  let top;
  const spaceAbove = rect.top;
  const spaceBelow = window.innerHeight - rect.bottom;

  // 優先顯示在上方（與控制條的下方相反，避免重疊）
  if (spaceAbove >= toolbarHeight + margin || spaceAbove >= spaceBelow) {
    // 上方有足夠空間，顯示在上方
    top = rect.top + window.scrollY - toolbarHeight - margin;
  } else {
    // 上方空間不足，顯示在下方
    top = rect.bottom + window.scrollY + margin;
  }

  floatingToolbar.style.top = `${top}px`;
  floatingToolbar.style.left = `${left}px`;
}

// 隱藏浮動工具列
function hideFloatingToolbar() {
  if (floatingToolbar) {
    floatingToolbar.remove();
    floatingToolbar = null;
  }
  // 清空儲存的文字片段
  savedTextSegments = [];
}

// 監聽 storage 變更事件，即時更新設定
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'sync') {
    // 更新語速、音高、音量
    if (changes.rate) settings.rate = changes.rate.newValue;
    if (changes.pitch) settings.pitch = changes.pitch.newValue;
    if (changes.volume) settings.volume = changes.volume.newValue;

    // 更新浮動工具列開關狀態
    if (changes.enableFloatingToolbar) {
      enableFloatingToolbar = changes.enableFloatingToolbar.newValue;
      console.log(`浮動工具列已${enableFloatingToolbar ? '啟用' : '停用'}`);

      // 如果被關閉，立即隱藏工具列
      if (!enableFloatingToolbar) {
        hideFloatingToolbar();
      }
    }
  }
});

// 監聽滑鼠放開和選取變更事件
document.addEventListener('mouseup', handleMouseUp);
document.addEventListener('selectionchange', handleSelectionChange);

// 初始化：載入設定
loadSettings();
