// State & constants
let hfApiKey = localStorage.getItem('hf_api_key') || '';
let hfChatHistory = [];
let supabase;
let sessionId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
const HF_MODEL = 'openai/gpt-oss-120b';
const HF_API_BASE = 'https://router.huggingface.co/v1/chat/completions';
const FLUX_MODEL = 'black-forest-labs/FLUX.1-schnell';
const FLUX_API_URL = `https://router.huggingface.co/hf-inference/models/${FLUX_MODEL}`;

document.addEventListener('DOMContentLoaded', async () => {
    if (hfApiKey) {
        document.getElementById('hf-api-key').value = hfApiKey;
    }

    try {
        const envRes = await fetch('.env');
        const envText = await envRes.text();
        const env = {};
        envText.split('\n').forEach(line => {
            const match = line.match(/^([^=]+)=(.*)$/);
            if (match) env[match[1].trim()] = match[2].trim();
        });
        
        if (env.SUPABASE_URL && env.SUPABASE_ANON_KEY && window.supabase) {
            supabase = window.supabase.createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
            console.log("Supabase connected!");
        }
    } catch (e) {
        console.log("Could not load .env file. Please ensure it's served via local server.");
    }

    marked.setOptions({ breaks: true, gfm: true });

    // Sidebar navigation
    const navItems = document.querySelectorAll('.nav-item');
    const viewContainers = document.querySelectorAll('.view-container');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(nav => nav.classList.remove('active'));
            item.classList.add('active');

            const targetId = item.getAttribute('data-target');
            viewContainers.forEach(view => {
                if (view.id === targetId) {
                    view.classList.remove('hidden');
                    view.classList.add('active');
                } else {
                    view.classList.add('hidden');
                    view.classList.remove('active');
                }
            });
        });
    });

    // Save API Key
    const saveKeyBtn = document.getElementById('save-hf-key');
    const keyInput = document.getElementById('hf-api-key');

    saveKeyBtn.addEventListener('click', () => {
        const key = keyInput.value.trim();
        hfApiKey = key;
        localStorage.setItem('hf_api_key', key);
        showNotification('API Key saved successfully! 🔐', 'success');
    });

    // HF Chat
    const hfUserInput = document.getElementById('hf-user-input');
    const hfSendBtn = document.getElementById('hf-send-btn');
    const clearChatBtn = document.getElementById('clear-hf-chat');
    const hfMessages = document.getElementById('hf-messages');

    hfUserInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendHfMessage();
        }
    });

    hfUserInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = (this.scrollHeight) + 'px';
        if (this.value === '') {
            this.style.height = 'auto';
        }
    });

    hfSendBtn.addEventListener('click', () => {
        sendHfMessage();
        hfUserInput.focus();
    });

    clearChatBtn.addEventListener('click', () => {
        hfChatHistory = [];
        hfMessages.innerHTML = '';
        appendMessage('assistant', '🗑️ Chat cleared!');
    });

    // Image Generation
    const imgGenerateBtn = document.getElementById('img-generate-btn');
    const imgPrompt = document.getElementById('img-prompt');

    imgGenerateBtn.addEventListener('click', generateImage);
    imgPrompt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            generateImage();
        }
    });
});

async function sendHfMessage() {
    const inputEl = document.getElementById('hf-user-input');
    const text = inputEl.value.trim();
    
    if (!text) return;
    if (!hfApiKey) {
        showNotification('Please enter your HF API Token in the sidebar.', 'error');
        return;
    }

    appendMessage('user', text);
    inputEl.value = '';
    inputEl.style.height = 'auto';

    hfChatHistory.push({ role: 'user', content: text });

    // Save to supabase
    if (supabase) {
        supabase.from('chat_messages').insert([
            { session_id: sessionId, role: 'user', content: text }
        ]).then(({error}) => { if(error) console.error("Error saving message:", error); });
    }

    const loadingId = 'loading-' + Date.now();
    const hfMessages = document.getElementById('hf-messages');
    
    const loadingMessage = document.createElement('div');
    loadingMessage.className = 'message assistant';
    loadingMessage.id = loadingId;
    loadingMessage.innerHTML = `
        <div class="message-content typing">
            <span></span><span></span><span></span>
        </div>
    `;
    hfMessages.appendChild(loadingMessage);
    scrollToBottom();

    try {
        const reply = await callHfApi(hfChatHistory);
        document.getElementById(loadingId).remove();
        
        appendMessage('assistant', reply, true);
        hfChatHistory.push({ role: 'assistant', content: reply });
        
        // Save to supabase
        if (supabase) {
            supabase.from('chat_messages').insert([
                { session_id: sessionId, role: 'assistant', content: reply }
            ]).then(({error}) => { if(error) console.error("Error saving message:", error); });
        }
        
    } catch (error) {
        document.getElementById(loadingId).remove();
        appendMessage('assistant', `❌ Error: ${error.message}`);
        showNotification(error.message, 'error');
    }
}

function appendMessage(role, text, isMarkdown = false) {
    const hfMessages = document.getElementById('hf-messages');
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;
    
    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    
    if (isMarkdown && role === 'assistant') {
        contentDiv.innerHTML = marked.parse(text);
        contentDiv.querySelectorAll('pre code').forEach((block) => {
            Prism.highlightElement(block);
        });
    } else {
        contentDiv.textContent = text;
    }
    
    messageDiv.appendChild(contentDiv);
    hfMessages.appendChild(messageDiv);
    scrollToBottom();
}

function scrollToBottom() {
    const hfMessages = document.getElementById('hf-messages');
    hfMessages.scrollTop = hfMessages.scrollHeight;
}

async function callHfApi(history) {
    const res = await fetch(HF_API_BASE, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${hfApiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: HF_MODEL,
            messages: [{ role: 'system', content: 'You are a helpful, smart AI assistant running on Hugging Face.' }, ...history],
            max_tokens: 2048,
            temperature: 0.7,
            stream: false
        })
    });

    if (!res.ok) {
        let errorMsg = `HTTP Error ${res.status}`;
        try {
            const errorJson = await res.json();
            if (errorJson.error) {
                errorMsg = errorJson.error.message || errorJson.error;
            }
        } catch (e) {}
        throw new Error(errorMsg);
    }

    const data = await res.json();
    return data.choices[0].message.content;
}

async function generateImage() {
    const promptInput = document.getElementById('img-prompt');
    const prompt = promptInput.value.trim();
    const steps = document.getElementById('img-steps').value;
    const seed = document.getElementById('img-seed').value;
    
    if (!prompt) {
        showNotification('Please enter a prompt to generate an image.', 'error');
        return;
    }
    
    if (!hfApiKey) {
        showNotification('Please enter your HF API Token in the sidebar.', 'error');
        return;
    }

    setImgLoading(true);

    try {
        const body = {
            inputs: prompt,
            parameters: {
                num_inference_steps: parseInt(steps)
            }
        };

        if (seed) {
            body.parameters.seed = parseInt(seed);
        }

        const res = await fetch(FLUX_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${hfApiKey}`,
                'Content-Type': 'application/json',
                'Accept': 'image/png'
            },
            body: JSON.stringify(body)
        });

        if (!res.ok) {
            let errorMsg = `HTTP Error ${res.status}`;
            try {
                const errorData = await res.text();
                errorMsg = errorData || errorMsg;
            } catch (e) {}
            throw new Error(errorMsg);
        }

        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);

        const imgOutput = document.getElementById('img-output');
        imgOutput.innerHTML = '';
        imgOutput.className = 'img-output-result';

        const img = document.createElement('img');
        img.className = 'generated-image';
        img.src = objectUrl;
        imgOutput.appendChild(img);

        const imgDownload = document.getElementById('img-download');
        imgDownload.href = objectUrl;
        imgDownload.download = `flux-${Date.now()}.png`;

        document.getElementById('img-actions').classList.remove('hidden');
        showNotification('Image generated! 🎨', 'success');
        
    } catch (error) {
        const imgOutput = document.getElementById('img-output');
        imgOutput.innerHTML = `
            <div style="color: #ef4444; text-align: center;">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin-bottom: 1rem;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                <p>Failed to generate image: ${error.message}</p>
            </div>
        `;
        showNotification(error.message, 'error');
    } finally {
        setImgLoading(false);
    }
}

function setImgLoading(isLoading) {
    const btn = document.getElementById('img-generate-btn');
    const imgOutput = document.getElementById('img-output');
    const imgActions = document.getElementById('img-actions');

    if (isLoading) {
        btn.disabled = true;
        btn.innerHTML = '<span class="btn-spinner"></span> Generating...';
        
        imgOutput.className = 'img-output-placeholder';
        imgOutput.innerHTML = `
            <div class="flux-loader">
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
            </div>
            <p>Generating with FLUX.1-schnell...</p>
        `;
        imgActions.classList.add('hidden');
    } else {
        btn.disabled = false;
        btn.innerHTML = `<svg class="btn-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg> Generate Image`;
    }
}

function showNotification(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icon = type === 'success' 
        ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`
        : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;

    toast.innerHTML = `${icon} <span>${message}</span>`;
    document.body.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('fade-out');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 3000);
}
