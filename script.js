// Service Worker
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});

// --- Elementos ---
const els = {
    upload: document.getElementById('uploadInput'),
    canvas: document.getElementById('mainCanvas'),
    wrapper: document.getElementById('canvasWrapper'),
    viewport: document.getElementById('viewport'),
    placeholder: document.getElementById('placeholderText'),
    status: document.getElementById('statusIndicator'),
    
    // Controles
    btnPan: document.getElementById('btnModePan'),
    btnEdit: document.getElementById('btnModeEdit'),
    
    // Resultados
    modal: document.getElementById('resultsModal'),
    gallery: document.getElementById('gallery'),
    count: document.getElementById('countDisplay'),
    btnExtract: document.getElementById('btnExtract'),
    btnDlAll: document.getElementById('btnDownloadAll')
};

const ctx = els.canvas.getContext('2d');
let sourceImg = new Image();
let extractedBlobs = [];

// --- ESTADO DA APLICAÇÃO ---
const state = {
    mode: 'pan', // 'pan' (Mover Tela) ou 'edit' (Mover Grade)
    
    // Viewport (Transformações)
    scale: 1,
    panX: 0,
    panY: 0,
    
    // Grade (Dados lógicos)
    gridX: 0,
    gridY: 0,
    cellW: 32,
    cellH: 32,
    cols: 4,
    rows: 4
};

// --- INPUTS ---
const inputs = {
    cols: document.getElementById('cols'),
    rows: document.getElementById('rows'),
    cellWidth: document.getElementById('cellWidth'),
    cellHeight: document.getElementById('cellHeight')
};

function init() {
    // Configura inputs
    Object.keys(inputs).forEach(key => {
        inputs[key].addEventListener('input', (e) => {
            let val = parseInt(e.target.value) || 1;
            
            if(key === 'cols') state.cols = val;
            if(key === 'rows') state.rows = val;
            if(key === 'cellWidth') { state.cellW = val; document.getElementById('val-cellWidth').innerText = val; }
            if(key === 'cellHeight') { state.cellH = val; document.getElementById('val-cellHeight').innerText = val; }
            
            draw();
        });
    });

    els.upload.addEventListener('change', loadFile);
    
    // Alternar Modos
    els.btnPan.addEventListener('click', () => setMode('pan'));
    els.btnEdit.addEventListener('click', () => setMode('edit'));
    
    // Ações Finais
    els.btnExtract.addEventListener('click', extract);
    els.btnDlAll.addEventListener('click', downloadZip);

    // Inicia lógica de toque
    setupTouchLogic();
}

function setMode(mode) {
    state.mode = mode;
    
    // Atualiza Visual dos Botões
    if (mode === 'pan') {
        highlightBtn(els.btnPan, els.btnEdit);
        els.viewport.style.cursor = 'grab';
        showToast("✋ Modo Mover Tela");
    } else {
        highlightBtn(els.btnEdit, els.btnPan);
        els.viewport.style.cursor = 'crosshair';
        showToast("🎯 Modo Ajustar Grade");
    }
}

function highlightBtn(active, inactive) {
    active.className = "p-3 rounded-full bg-blue-500 text-white shadow-lg ring-2 ring-blue-300 transition-transform active:scale-90";
    inactive.className = "p-3 rounded-full bg-slate-700 text-slate-300 hover:text-white transition-transform active:scale-90";
}

function loadFile(e) {
    const file = e.target.files[0];
    if(!file) return;
    
    const reader = new FileReader();
    reader.onload = (evt) => {
        sourceImg = new Image();
        sourceImg.onload = () => {
            // Configurações Iniciais
            els.canvas.width = sourceImg.width;
            els.canvas.height = sourceImg.height;
            els.placeholder.style.display = 'none';
            
            // Centralizar Imagem
            const vw = els.viewport.clientWidth;
            const vh = els.viewport.clientHeight;
            state.scale = Math.min(vw / sourceImg.width, vh / sourceImg.height, 1) * 0.9; // Zoom inicial fit
            state.panX = (vw - (sourceImg.width * state.scale)) / 2;
            state.panY = (vh - (sourceImg.height * state.scale)) / 2;
            
            // Reset Grade
            state.gridX = 0;
            state.gridY = 0;
            
            // Tenta adivinhar tamanho sprite
            const guess = Math.max(16, Math.floor(sourceImg.width / 4));
            state.cellW = guess;
            state.cellH = guess;
            
            inputs.cellWidth.value = guess;
            inputs.cellHeight.value = guess;
            document.getElementById('val-cellWidth').innerText = guess;
            document.getElementById('val-cellHeight').innerText = guess;
            
            updateView();
            draw();
        };
        sourceImg.src = evt.target.result;
    };
    reader.readAsDataURL(file);
}

// --- LÓGICA DE TOQUE E ZOOM (CORE) ---
function setupTouchLogic() {
    let isDragging = false;
    let startX = 0, startY = 0;
    
    // Valores iniciais antes do arrasto
    let initialPanX = 0, initialPanY = 0;
    let initialGridX = 0, initialGridY = 0;
    
    // Pinch Zoom
    let initialPinchDist = 0;
    let initialScale = 1;

    const viewport = els.viewport;

    // --- EVENTS ---
    
    viewport.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
            // INICIOU PINCH (ZOOM)
            isDragging = false; // Cancela arrasto normal
            initialPinchDist = getDist(e.touches);
            initialScale = state.scale;
        } else if (e.touches.length === 1) {
            // INICIOU ARRASTO (PAN ou GRID)
            isDragging = true;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
            
            initialPanX = state.panX;
            initialPanY = state.panY;
            initialGridX = state.gridX;
            initialGridY = state.gridY;
        }
    }, {passive: false});

    viewport.addEventListener('touchmove', (e) => {
        e.preventDefault(); // Impede scroll do navegador
        
        if (e.touches.length === 2) {
            // MOVIMENTO PINCH
            const currentDist = getDist(e.touches);
            const scaleFactor = currentDist / initialPinchDist;
            
            // Aplica novo zoom
            let newScale = initialScale * scaleFactor;
            // Limites
            if(newScale < 0.1) newScale = 0.1;
            if(newScale > 10) newScale = 10;
            
            state.scale = newScale;
            updateView();
            showToast(`Zoom: ${Math.round(state.scale * 100)}%`);
            
        } else if (isDragging && e.touches.length === 1) {
            // MOVIMENTO ARRASTO
            const dx = e.touches[0].clientX - startX;
            const dy = e.touches[0].clientY - startY;

            if (state.mode === 'pan') {
                // Move a imagem inteira
                state.panX = initialPanX + dx;
                state.panY = initialPanY + dy;
                updateView();
            } else {
                // Move a grade (CORREÇÃO MATEMÁTICA AQUI)
                // O movimento na tela (dx) deve ser dividido pelo zoom (scale)
                // para corresponder aos pixels reais da imagem.
                state.gridX = Math.round(initialGridX + (dx / state.scale));
                state.gridY = Math.round(initialGridY + (dy / state.scale));
                draw();
            }
        }
    }, {passive: false});

    viewport.addEventListener('touchend', () => {
        isDragging = false;
    });
    
    // Suporte Mouse (apenas básico, foco é mobile)
    viewport.addEventListener('mousedown', (e) => {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        initialPanX = state.panX; initialPanY = state.panY;
        initialGridX = state.gridX; initialGridY = state.gridY;
    });
    window.addEventListener('mousemove', (e) => {
        if(!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if(state.mode === 'pan') {
            state.panX = initialPanX + dx; state.panY = initialPanY + dy;
            updateView();
        } else {
            state.gridX = Math.round(initialGridX + (dx / state.scale));
            state.gridY = Math.round(initialGridY + (dy / state.scale));
            draw();
        }
    });
    window.addEventListener('mouseup', () => isDragging = false);
    
    // Zoom com Roda do Mouse
    viewport.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        state.scale *= factor;
        updateView();
    }, {passive: false});
}

// Auxiliar: Distância entre dois dedos
function getDist(touches) {
    return Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY
    );
}

// Atualiza CSS Transform (Performance pura)
function updateView() {
    els.wrapper.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.scale})`;
}

// Desenha no Canvas
function draw() {
    if(!sourceImg.src) return;
    ctx.clearRect(0,0, els.canvas.width, els.canvas.height);
    ctx.drawImage(sourceImg, 0, 0);
    
    // Desenha Grade
    ctx.beginPath();
    for(let r=0; r < state.rows; r++) {
        for(let c=0; c < state.cols; c++) {
            const x = state.gridX + (c * state.cellW);
            const y = state.gridY + (r * state.cellH);
            ctx.rect(x, y, state.cellW, state.cellH);
        }
    }
    
    // Estilo Neon Grosso (Visibilidade Máxima)
    ctx.lineWidth = 2 / state.scale; // Mantém linha fina mesmo com zoom
    if(ctx.lineWidth < 1) ctx.lineWidth = 1;
    
    ctx.strokeStyle = '#00ff00';
    ctx.setLineDash([4, 2]);
    ctx.stroke();
    
    // Caixa Bounding Box (Fundo Sombra)
    const totalW = state.cols * state.cellW;
    const totalH = state.rows * state.cellH;
    ctx.fillStyle = 'rgba(0, 255, 0, 0.1)';
    ctx.fillRect(state.gridX, state.gridY, totalW, totalH);
}

// UI Helpers
function showToast(msg) {
    els.status.innerText = msg;
    els.status.style.opacity = '1';
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => els.status.style.opacity = '0', 2000);
}

// --- EXTRAÇÃO ---
function extract() {
    if(!sourceImg.src) return;
    
    els.gallery.innerHTML = '';
    extractedBlobs = [];
    
    const tempC = document.createElement('canvas');
    const tCtx = tempC.getContext('2d');
    tempC.width = state.cellW;
    tempC.height = state.cellH;
    
    let count = 0;
    
    for(let r=0; r < state.rows; r++) {
        for(let c=0; c < state.cols; c++) {
            const x = state.gridX + (c * state.cellW);
            const y = state.gridY + (r * state.cellH);
            
            tCtx.clearRect(0,0, state.cellW, state.cellH);
            tCtx.drawImage(sourceImg, x, y, state.cellW, state.cellH, 0, 0, state.cellW, state.cellH);
            
            const dataUrl = tempC.toDataURL('image/png');
            const fname = `sprite_${r}_${c}.png`;
            extractedBlobs.push({name: fname, data: dataUrl.split(',')[1]});
            
            // Preview
            const item = document.createElement('div');
            item.className = "bg-white border rounded p-1 flex items-center justify-center aspect-square shadow-sm";
            item.innerHTML = `<img src="${dataUrl}" class="max-w-full max-h-full pixelated">`;
            els.gallery.appendChild(item);
            count++;
        }
    }
    
    els.count.innerText = count;
    els.modal.classList.remove('hidden');
}

function closeResults() {
    els.modal.classList.add('hidden');
}

function downloadZip() {
    if(extractedBlobs.length === 0) return;
    const zip = new JSZip();
    extractedBlobs.forEach(b => zip.file(b.name, b.data, {base64: true}));
    zip.generateAsync({type:"blob"}).then(c => saveAs(c, "sprites.zip"));
}

window.closeResults = closeResults;
init();
