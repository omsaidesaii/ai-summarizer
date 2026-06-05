// ── Lightweight Markdown → HTML renderer ──────────────────────────────────────
function renderMarkdown(md) {
  if (!md) return '';
  let html = md
    // Escape HTML
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    // Headings
    .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    // Horizontal rules
    .replace(/^---+$/gm, '<hr>')
    // Bold + italic
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    // Bold
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    // Italic
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Inline code
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // Links
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    // Unordered lists: lines starting with - or *
    .replace(/^[\s]*[-*] (.+)$/gm, '<li>$1</li>')
    // Paragraphs: blank lines
    .replace(/\n{2,}/g, '\n\n');

  // Wrap consecutive <li> in <ul>
  html = html.replace(/((<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');

  // Remaining lines → paragraphs
  html = html
    .split('\n\n')
    .map(block => {
      const trimmed = block.trim();
      if (!trimmed) return '';
      if (/^<(h[1-6]|ul|ol|hr|blockquote|pre|table)/.test(trimmed)) return trimmed;
      return `<p>${trimmed.replace(/\n/g, '<br>')}</p>`;
    })
    .join('\n');

  return html;
}

// ── Settings link ─────────────────────────────────────────────────────────────
document.getElementById('open-settings').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// ── Copy button ───────────────────────────────────────────────────────────────
document.getElementById('copy-btn').addEventListener('click', async () => {
  const resultDiv = document.getElementById('result');
  const textToCopy = resultDiv.innerText; // innerText preserves visible text only

  const placeholder = resultDiv.querySelector('.placeholder-text');
  if (placeholder || !textToCopy.trim()
      || textToCopy.includes('Gemini error:')
      || textToCopy.includes("Couldn't extract text")) {
    const btn = document.getElementById('copy-btn');
    btn.textContent = 'Nothing to copy';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
    return;
  }

  try {
    await navigator.clipboard.writeText(textToCopy);
    const btn = document.getElementById('copy-btn');
    btn.textContent = 'Copied!';
    btn.style.color = '#16a34a';
    setTimeout(() => { btn.textContent = 'Copy'; btn.style.color = ''; }, 1400);
  } catch (err) {
    console.error('Copy failed:', err);
  }
});

// ── Summarize ─────────────────────────────────────────────────────────────────
document.getElementById('summarize').addEventListener('click', async () => {
  const resultDiv = document.getElementById('result');
  const summarizeBtn = document.getElementById('summarize');
  const summaryType = document.querySelector('input[name="type"]:checked').value;

  // Show loader
  resultDiv.innerHTML = '<div class="loader"></div>';
  summarizeBtn.disabled = true;

  chrome.storage.sync.get(['geminiApiKey'], async ({ geminiApiKey }) => {
    if (!geminiApiKey) {
      resultDiv.innerHTML = '<span class="placeholder-text">No API key set. Open settings to add one.</span>';
      summarizeBtn.disabled = false;
      return;
    }

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab || !tab.id) {
        resultDiv.innerHTML = '<span class="placeholder-text">Could not access current tab.</span>';
        summarizeBtn.disabled = false;
        return;
      }

      if (!isValidTabForExtension(tab.url)) {
        resultDiv.innerHTML = '<span class="placeholder-text">Cannot summarize this page (restricted URL).</span>';
        summarizeBtn.disabled = false;
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: 'GET_ARTICLE_TEXT' }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('Message send error:', chrome.runtime.lastError);
          injectContentScriptAndRetry(tab, resultDiv, summaryType, geminiApiKey, summarizeBtn);
          return;
        }

        const text = response?.text;
        if (!text) {
          resultDiv.innerHTML = '<span class="placeholder-text">Couldn\'t extract text from this page.</span>';
          summarizeBtn.disabled = false;
          return;
        }

        getGeminiSummary(text, summaryType, geminiApiKey)
          .then(summary => {
            resultDiv.innerHTML = renderMarkdown(summary);
          })
          .catch(error => {
            console.error('Gemini API Error:', error);
            const msg = error.message || (typeof error === 'string' ? error : 'Unknown error');
            resultDiv.innerHTML = `<p style="color:#dc2626">Gemini error: ${msg}</p>`;
          })
          .finally(() => { summarizeBtn.disabled = false; });
      });
    } catch (error) {
      console.error('Popup error:', error);
      resultDiv.innerHTML = `<p style="color:#dc2626">Error: ${error.message}</p>`;
      summarizeBtn.disabled = false;
    }
  });
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function isValidTabForExtension(url) {
  if (!url) return false;
  const blocked = ['chrome://', 'chrome-extension://', 'edge://', 'about:', 'data:', 'file://'];
  return !blocked.some(p => url.startsWith(p));
}

async function injectContentScriptAndRetry(tab, resultDiv, summaryType, geminiApiKey, summarizeBtn) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js']
    });

    setTimeout(() => {
      chrome.tabs.sendMessage(tab.id, { type: 'GET_ARTICLE_TEXT' }, (response) => {
        if (chrome.runtime.lastError) {
          resultDiv.innerHTML = '<span class="placeholder-text">Failed to communicate with page. Try refreshing.</span>';
          summarizeBtn.disabled = false;
          return;
        }
        const text = response?.text;
        if (!text) {
          resultDiv.innerHTML = '<span class="placeholder-text">Couldn\'t extract text from this page.</span>';
          summarizeBtn.disabled = false;
          return;
        }
        getGeminiSummary(text, summaryType, geminiApiKey)
          .then(summary => { resultDiv.innerHTML = renderMarkdown(summary); })
          .catch(err => {
            resultDiv.innerHTML = `<p style="color:#dc2626">Gemini error: ${err.message || err}</p>`;
          })
          .finally(() => { summarizeBtn.disabled = false; });
      });
    }, 500);
  } catch (error) {
    console.error('Script injection error:', error);
    resultDiv.innerHTML = '<span class="placeholder-text">Failed to access page. Try refreshing the tab.</span>';
    summarizeBtn.disabled = false;
  }
}

// ── Gemini API ────────────────────────────────────────────────────────────────
async function getAvailableModels(apiKey) {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
    );
    const data = await res.json();
    return data.models || [];
  } catch (error) {
    console.error('Error fetching models:', error);
    return [];
  }
}

async function getGeminiSummary(rawText, type, apiKey) {
  const max = 20000;
  const text = rawText.length > max ? rawText.slice(0, max) + '...' : rawText;

  const promptMap = {
    brief:    `Summarize in 2-3 sentences:\n\n${text}`,
    detailed: `Give a detailed summary with key points:\n\n${text}`,
    bullets:  `Summarize in 5-7 bullet points (start each with "-"):\n\n${text}`,
  };
  const prompt = promptMap[type] || promptMap.brief;

  const modelNames = ['gemini-3.5-flash', 'gemini-3-flash', 'gemini-2.5-flash'];
  let lastError = null;

  for (const modelName of modelNames) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2 },
          }),
        }
      );

      if (!res.ok) {
        const errorData = await res.json();
        lastError = new Error(errorData?.error?.message || `HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      if (!data.candidates?.length) {
        lastError = new Error(`No response from ${modelName}`);
        continue;
      }

      const summary = data.candidates[0]?.content?.parts?.[0]?.text;
      if (!summary) {
        lastError = new Error(`Empty response from ${modelName}`);
        continue;
      }

      return summary;
    } catch (error) {
      lastError = error;
      continue;
    }
  }

  throw lastError || new Error('All Gemini models failed');
}
