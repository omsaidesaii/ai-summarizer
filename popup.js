// Copy button functionality
document.getElementById('copy-btn').addEventListener('click', async () => {
  const resultDiv = document.getElementById('result');
  const textToCopy = resultDiv.textContent;
  
  if (!textToCopy || textToCopy === 'Select a type and click summarize' || textToCopy.includes('Gemini error:') || textToCopy.includes("Couldn't extract text")) {
    // Show a brief message that there's nothing to copy
    const originalText = resultDiv.textContent;
    resultDiv.textContent = 'Nothing to copy!';
    setTimeout(() => {
      resultDiv.textContent = originalText;
    }, 1500);
    return;
  }
  
  try {
    await navigator.clipboard.writeText(textToCopy);
    // Show success message
    const originalText = resultDiv.textContent;
    resultDiv.textContent = '✅ Copied to clipboard!';
    setTimeout(() => {
      resultDiv.textContent = originalText;
    }, 1500);
  } catch (error) {
    console.error('Failed to copy:', error);
    // Fallback for older browsers
    const textArea = document.createElement('textarea');
    textArea.value = textToCopy;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
      const originalText = resultDiv.textContent;
      resultDiv.textContent = '✅ Copied to clipboard!';
      setTimeout(() => {
        resultDiv.textContent = originalText;
      }, 1500);
    } catch (fallbackError) {
      const originalText = resultDiv.textContent;
      resultDiv.textContent = '❌ Copy failed';
      setTimeout(() => {
        resultDiv.textContent = originalText;
      }, 1500);
    }
    document.body.removeChild(textArea);
  }
});

document.getElementById ('summarize').addEventListener ('click', async () => {
  const resultDiv = document.getElementById ('result');
  const summaryType = document.getElementById ('summary-type').value;

  resultDiv.innerHTML = '<div class="loader"></div>';

  // Get user API key
  chrome.storage.sync.get (['geminiApiKey'], async ({geminiApiKey}) => {
    if (!geminiApiKey) {
      resultDiv.textContent = 'No API key set. Click the gear icon to add one';
      return;
    }

    // Get active tab
    try {
      const [tab] = await chrome.tabs.query ({active: true, currentWindow: true});
      
      // Validate tab
      if (!tab || !tab.id) {
        resultDiv.textContent = 'Could not access current tab';
        return;
      }

      // Skip restricted pages
      if (!isValidTabForExtension(tab.url)) {
        resultDiv.textContent = 'Cannot summarize this page (restricted URL)';
        return;
      }

      // Send message with proper error handling
      chrome.tabs.sendMessage (
        tab.id,
        {type: 'GET_ARTICLE_TEXT'},
        (response) => {
          // Check for runtime errors
          if (chrome.runtime.lastError) {
            console.error('Message send error:', chrome.runtime.lastError);
            
            // Inject content script if it failed
            injectContentScriptAndRetry(tab, resultDiv, summaryType, geminiApiKey);
            return;
          }

          // Handle response
          const text = response?.text;
          if (!text) {
            resultDiv.textContent = "Couldn't extract text from this page";
            return;
          }

          // Send to Gemini
          getGeminiSummary(text, summaryType, geminiApiKey)
            .then(summary => {
              resultDiv.textContent = summary;
            })
            .catch(error => {
              console.error('Gemini API Error:', error);
              let errorMessage = 'Gemini error: ';
              if (error.message) {
                errorMessage += error.message;
              } else if (typeof error === 'string') {
                errorMessage += error;
              } else {
                errorMessage += 'Unknown error occurred';
              }
              resultDiv.textContent = errorMessage;
            });
        }
      );
    } catch (error) {
      console.error('Popup error:', error);
      resultDiv.textContent = 'Error: ' + error.message;
    }
  });
});

// Helper function to validate tab URLs
function isValidTabForExtension(url) {
  if (!url) return false;
  const invalidPatterns = [
    'chrome://',
    'chrome-extension://',
    'edge://',
    'about:',
    'data:',
    'file://'
  ];
  return !invalidPatterns.some(pattern => url.startsWith(pattern));
}

// Helper function to inject content script and retry
async function injectContentScriptAndRetry(tab, resultDiv, summaryType, geminiApiKey) {
  try {
    // Inject content script
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js']
    });

    // Small delay for script to initialize
    setTimeout(() => {
      chrome.tabs.sendMessage (
        tab.id,
        {type: 'GET_ARTICLE_TEXT'},
        (response) => {
          if (chrome.runtime.lastError) {
            resultDiv.textContent = 'Failed to communicate with page. Try refreshing.';
            return;
          }

          const text = response?.text;
          if (!text) {
            resultDiv.textContent = "Couldn't extract text from this page";
            return;
          }

          getGeminiSummary(text, summaryType, geminiApiKey)
            .then(summary => {
              resultDiv.textContent = summary;
            })
            .catch(error => {
              resultDiv.textContent = 'Gemini error: ' + (error.message || error);
            });
        }
      );
    }, 500);
  } catch (error) {
    console.error('Script injection error:', error);
    resultDiv.textContent = 'Failed to access page. Try refreshing the tab.';
  }
}

// Function to get available models (for debugging)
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

async function getGeminiSummary (rawText, type, apiKey) {
  const max = 20000;
  const text = rawText.length > max ? rawText.slice (0, max) + '...' : rawText;

  const promptMap = {
    brief: `Summarize in 2-3 sentences:\n\n${text}`,
    detailed: `Give a detailed summary:\n\n${text}`,
    bullets: `Summarize in 5-7 bullet points (start each line with "-"):\n\n${text}`,
  };
  const prompt = promptMap[type] || promptMap.brief;

  // Try different model names in order of preference
  const modelNames = [
    'gemini-3.5-flash',
    'gemini-3-flash',
    'gemini-2.5-flash'
  ];

  let lastError = null;
  
  for (const modelName of modelNames) {
    try {
      const res = await fetch (
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify ({
            contents: [{parts: [{text: prompt}]}],
            generationConfig: {temperature: 0.2},
          }),
        }
      );
      
      if(!res.ok){
        const errorData = await res.json();
        const errorMessage = errorData?.error?.message || `HTTP ${res.status}: ${res.statusText}`;
        lastError = new Error(`API request failed with ${modelName}: ${errorMessage}`);
        continue; // Try next model
      }

      const data = await res.json();
      
      if (!data.candidates || data.candidates.length === 0) {
        lastError = new Error(`No response generated from ${modelName}`);
        continue; // Try next model
      }
      
      const summary = data.candidates[0]?.content?.parts?.[0]?.text;
      if (!summary) {
        lastError = new Error(`Empty response from ${modelName}`);
        continue; // Try next model
      }
      
      return summary; // Success!
    } catch (error) {
      lastError = error;
      continue; // Try next model
    }
  }
  
  // If we get here, all models failed
  throw lastError || new Error('All Gemini models failed');
}
