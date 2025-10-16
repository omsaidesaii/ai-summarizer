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

document.getElementById ('summarize').addEventListener ('click', () => {
  const resultDiv = document.getElementById ('result');
  const summaryType = document.getElementById ('summary-type').value;

  resultDiv.innerHTML = '<div class="loader"></div>';

  //get user api
  chrome.storage.sync.get (['geminiApiKey'], ({geminiApiKey}) => {
    if (!geminiApiKey) {
      resultDiv.textContent = 'No API key set. Click the gear icon to add one ';
      return;
    }
    //ask content.js for page text
    chrome.tabs.query ({active: true, currentWindow: true}, ([tab]) => {
      chrome.tabs.sendMessage (
        tab.id,
        {type: 'GET_ARTICLE_TEXT'},
        async (response) => {
          const text = response?.text;
          if (!text) {
            resultDiv.textContent = "Couldn't extract text from this page";
            return;
          }

          //send text to gemini
          try {
            const summary = await getGeminiSummary (
              text,
              summaryType,
              geminiApiKey
            );
            resultDiv.textContent = summary;
          } catch (error) {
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
          }
        }
      );
    });
  });
});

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
    'gemini-1.0-pro',
    'gemini-1.5-pro', 
    'gemini-1.5-flash',
    'gemini-2.0-flash',
    'gemini-pro'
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
