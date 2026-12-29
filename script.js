const translations = {
    pt: {
        label: 'PT-BR',
        hero_title: "TikTok sem marca d'água",
        hero_subtitle: 'Vídeo, MP3 e slides em um clique.',
        input_placeholder: 'Cole o link do TikTok...',
        btn_paste: 'Colar',
        btn_download: 'Buscar',
        loading_title: 'Extraindo mídia...',
        error_title: 'Link indisponível ou privado.',
        btn_mp4: 'Baixar MP4',
        btn_mp3: 'Baixar MP3',
        merge_audio_max: (fmt) => `Áudio completo (${fmt})`,
        merge_total_opt: (sec) => `${sec}s total`,
        btn_merge: 'Gerar MP4',
        merge_busy: 'Mesclando...',
        merge_step_fetch: 'Baixando mídia...',
        merge_step_encode: 'Mesclando áudio e fotos...',
        merge_step_save: 'Finalizando MP4...',
        merge_fail: 'Falha ao mesclar áudio e fotos.',
        audio_max: (fmt) => `Áudio máx: ${fmt}`,
        merge_hint_total: (fmtFinal, perImg, count, clamped) =>
            clamped
                ? `Ajustado p/ máx. ${fmtFinal} · ~${perImg}s/foto (${count} sel.)`
                : `Vídeo ${fmtFinal} · ~${perImg}s/foto (${count} sel.)`,
        btn_slide: 'Foto',
        btn_download_all: 'Baixar todas',
        toast_started: 'Download iniciado'
    },
    en: {
        label: 'EN',
        hero_title: 'Watermark-free TikTok',
        hero_subtitle: 'Video, MP3, and slides in one click.',
        input_placeholder: 'Paste TikTok link...',
        btn_paste: 'Paste',
        btn_download: 'Fetch',
        loading_title: 'Fetching media...',
        error_title: 'Unavailable or private link.',
        btn_mp4: 'Download MP4',
        btn_mp3: 'Download MP3',
        merge_audio_max: (fmt) => `Full audio (${fmt})`,
        merge_total_opt: (sec) => `${sec}s total`,
        btn_merge: 'Create MP4',
        merge_busy: 'Merging...',
        merge_step_fetch: 'Fetching media...',
        merge_step_encode: 'Merging audio and photos...',
        merge_step_save: 'Finalizing MP4...',
        merge_fail: 'Could not merge audio and photos.',
        audio_max: (fmt) => `Max audio: ${fmt}`,
        merge_hint_total: (fmtFinal, perImg, count, clamped) =>
            clamped
                ? `Capped at max ${fmtFinal} · ~${perImg}s/photo (${count} sel.)`
                : `Video ${fmtFinal} · ~${perImg}s/photo (${count} sel.)`,
        btn_slide: 'Photo',
        btn_download_all: 'Download all',
        toast_started: 'Download started'
    }
};

function formatSeconds(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return null;
    const total = Math.round(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function probeAudioDurationFromUrl(url) {
    return new Promise((resolve) => {
        if (!url) return resolve(null);
        const audio = new Audio();
        audio.preload = 'metadata';
        const timer = setTimeout(() => {
            audio.src = '';
            resolve(null);
        }, 4500);
        audio.onloadedmetadata = () => {
            clearTimeout(timer);
            const d = Number(audio.duration);
            audio.src = '';
            resolve(Number.isFinite(d) && d > 0 ? d : null);
        };
        audio.onerror = () => {
            clearTimeout(timer);
            resolve(null);
        };
        audio.src = url;
    });
}

function detectLanguage() {
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q && translations[q]) return q;
    const saved = localStorage.getItem('tikdownload_lang');
    if (saved && translations[saved]) return saved;
    return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'pt';
}

let currentLanguage = detectLanguage();

function applyLanguage(lang) {
    currentLanguage = translations[lang] ? lang : 'pt';
    localStorage.setItem('tikdownload_lang', currentLanguage);
    document.documentElement.lang = currentLanguage;

    const t = translations[currentLanguage];
    const lbl = document.getElementById('currentLangLabel');
    if (lbl) lbl.textContent = t.label;

    document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (typeof t[key] === 'string') el.textContent = t[key];
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
        const key = el.getAttribute('data-i18n-placeholder');
        if (typeof t[key] === 'string') el.setAttribute('placeholder', t[key]);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    applyLanguage(currentLanguage);

    const langBtn = document.getElementById('langDropdownBtn');
    const langMenu = document.getElementById('langDropdownMenu');

    langBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        langMenu.classList.toggle('hidden');
    });
    document.addEventListener('click', () => langMenu.classList.add('hidden'));

    document.querySelectorAll('.lang-item').forEach((item) => {
        item.addEventListener('click', () => {
            applyLanguage(item.getAttribute('data-lang'));
            langMenu.classList.add('hidden');
        });
    });

    const downloadForm = document.getElementById('downloadForm');
    const tiktokUrlInput = document.getElementById('tiktokUrl');
    const clearBtn = document.getElementById('clearBtn');
    const pasteBtn = document.getElementById('pasteBtn');
    const submitBtn = document.getElementById('submitBtn');
    const loadingState = document.getElementById('loading');
    const errorState = document.getElementById('errorMessage');
    const resultSection = document.getElementById('result');

    const videoCover = document.getElementById('videoCover');
    const videoPlayer = document.getElementById('videoPlayer');
    const authorName = document.getElementById('authorName');
    const videoTitle = document.getElementById('videoTitle');
    const audioDurationBadge = document.getElementById('audioDurationBadge');
    const audioDurationText = document.getElementById('audioDurationText');
    const btnMp4 = document.getElementById('btnMp4');
    const btnMp3 = document.getElementById('btnMp3');
    const mergePanel = document.getElementById('mergePanel');
    const mergeAudioHint = document.getElementById('mergeAudioHint');
    const mergeTimeSelect = document.getElementById('mergeTimeSelect');
    const btnMerge = document.getElementById('btnMerge');
    const btnMergeTitle = document.getElementById('btnMergeTitle');
    const mergeProgressBox = document.getElementById('mergeProgressBox');
    const mergeProgressLabel = document.getElementById('mergeProgressLabel');
    const mergeProgressPct = document.getElementById('mergeProgressPct');
    const mergeProgressBar = document.getElementById('mergeProgressBar');
    const carouselItems = document.getElementById('carouselItems');
    const toast = document.getElementById('toastNotification');

    let currentAudioDuration = null;

    tiktokUrlInput.addEventListener('input', () => {
        clearBtn.classList.toggle('hidden', !tiktokUrlInput.value);
    });

    clearBtn.addEventListener('click', () => {
        tiktokUrlInput.value = '';
        clearBtn.classList.add('hidden');
        tiktokUrlInput.focus();
    });

    pasteBtn.addEventListener('click', async () => {
        try {
            tiktokUrlInput.value = await navigator.clipboard.readText();
            clearBtn.classList.remove('hidden');
        } catch (_) {
            tiktokUrlInput.focus();
        }
    });

    function showToast(key = 'toast_started') {
        const t = translations[currentLanguage];
        toast.querySelector('span').textContent = t[key] || key;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2800);
    }

    function setMergeProgress(pct, label) {
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        mergeProgressBox.classList.remove('hidden');
        mergeProgressBar.style.width = `${clamped}%`;
        mergeProgressPct.textContent = `${clamped}%`;
        if (label) mergeProgressLabel.textContent = label;
    }

    function resetMergeProgress() {
        mergeProgressBox.classList.add('hidden');
        mergeProgressBar.style.width = '0%';
        mergeProgressPct.textContent = '0%';
    }

    async function executeDownload(url, filename, type = 'video') {
        showToast('toast_started');
        const fullUrl = url.startsWith('http')
            ? url
            : `https://www.tikwm.com${url.startsWith('/') ? '' : '/'}${url}`;

        try {
            const proxyUrl = `/api/file-download?type=${encodeURIComponent(type)}&filename=${encodeURIComponent(filename)}&mediaUrl=${encodeURIComponent(fullUrl)}`;
            const resp = await fetch(proxyUrl);
            if (resp.ok) {
                const blob = await resp.blob();
                if (blob.size > 200) {
                    const blobUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = blobUrl;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => {
                        a.remove();
                        URL.revokeObjectURL(blobUrl);
                    }, 2500);
                    return;
                }
            }
        } catch (_) { }

        window.open(fullUrl, '_blank', 'noopener,noreferrer');
    }

    async function executeMergeDownload(imagesArray, audioUrl, filename, timeOption) {
        const t = translations[currentLanguage];
        const prevText = btnMergeTitle.textContent;
        btnMerge.disabled = true;
        btnMergeTitle.textContent = t.merge_busy;

        let pct = 8;
        setMergeProgress(pct, t.merge_step_fetch);

        const timer = setInterval(() => {
            if (pct < 35) {
                pct += 4;
                setMergeProgress(pct, t.merge_step_fetch);
            } else if (pct < 88) {
                pct += 2;
                setMergeProgress(pct, t.merge_step_encode);
            }
        }, 650);

        try {
            const resp = await fetch('/api/merge', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    images: imagesArray,
                    audioUrl,
                    filename,
                    timeOption,
                    audioDurationHint: currentAudioDuration
                })
            });

            clearInterval(timer);

            if (!resp.ok) {
                const errData = await resp.json().catch(() => ({}));
                throw new Error(errData.error || t.merge_fail);
            }

            setMergeProgress(96, t.merge_step_save);
            const blob = await resp.blob();
            setMergeProgress(100, t.merge_step_save);

            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                a.remove();
                URL.revokeObjectURL(blobUrl);
                resetMergeProgress();
            }, 2500);

            showToast('toast_started');
        } catch (err) {
            clearInterval(timer);
            resetMergeProgress();
            alert(err.message || t.merge_fail);
        } finally {
            btnMerge.disabled = false;
            btnMergeTitle.textContent = prevText;
        }
    }

    async function downloadAllImages(images) {
        showToast('toast_started');
        for (let i = 0; i < images.length; i++) {
            const url = typeof images[i] === 'string' ? images[i] : images[i].url;
            await executeDownload(url, `tiktok_photo_${i + 1}.jpg`, 'image');
            if (i < images.length - 1) await new Promise((r) => setTimeout(r, 500));
        }
    }

    downloadForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const url = tiktokUrlInput.value.trim();
        if (!url) return;

        videoPlayer.pause();
        videoPlayer.src = '';
        videoPlayer.classList.add('hidden');
        videoCover.classList.remove('hidden');

        errorState.classList.add('hidden');
        resultSection.classList.add('hidden');
        audioDurationBadge.classList.add('hidden');
        mergePanel.classList.add('hidden');
        resetMergeProgress();
        loadingState.classList.remove('hidden');
        submitBtn.disabled = true;

        try {
            const resp = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`);
            const json = await resp.json();
            if (json.code !== 0 || !json.data) throw new Error('API error');

            const item = json.data;
            const t = translations[currentLanguage];

            authorName.textContent = item.author
                ? `@${item.author.unique_id || item.author.nickname || item.author}`
                : '@tiktok';
            videoTitle.textContent = item.title || '';

            const musicUrl = item.music || item.music_info?.play;
            const hintDur = Number(item.music_info?.duration);
            currentAudioDuration = Number.isFinite(hintDur) && hintDur > 0 ? hintDur : null;

            if (musicUrl) {
                const probed = await probeAudioDurationFromUrl(musicUrl);
                if (probed) currentAudioDuration = probed;
                if (currentAudioDuration) {
                    audioDurationText.textContent = t.audio_max(formatSeconds(currentAudioDuration));
                    audioDurationBadge.classList.remove('hidden');
                }
            }

            const isCarousel = Array.isArray(item.images) && item.images.length > 0;
            carouselItems.innerHTML = '';

            if (!isCarousel) {
                const videoUrl = item.play || item.wmplay;
                videoCover.classList.add('hidden');
                videoPlayer.classList.remove('hidden');
                videoPlayer.src = videoUrl;
                videoPlayer.load();
                videoPlayer.onerror = () => {
                    videoPlayer.classList.add('hidden');
                    videoCover.classList.remove('hidden');
                    videoCover.src = item.cover || '';
                };

                btnMp4.classList.remove('hidden');
                btnMp4.onclick = () => executeDownload(videoUrl, `tiktok_${Date.now()}.mp4`, 'video');
            } else {
                videoCover.src = item.images[0];
                btnMp4.classList.add('hidden');

                let selectedImages = [...item.images];

                const refreshMergeUI = () => {
                    const count = selectedImages.length;
                    btnMergeTitle.textContent = `${t.btn_merge} (${count})`;

                    const totalAudioSec = currentAudioDuration || 30;
                    const fmtAudio = formatSeconds(totalAudioSec) || '0:30';
                    const opt = mergeTimeSelect.value;

                    const maxOption = mergeTimeSelect.querySelector('option[value="audio_max"]');
                    if (maxOption) maxOption.textContent = t.merge_audio_max(fmtAudio);

                    mergeTimeSelect.querySelectorAll('option[data-total-sec]').forEach((optionEl) => {
                        const sec = Number(optionEl.getAttribute('data-total-sec'));
                        optionEl.textContent = t.merge_total_opt(sec);
                    });

                    let targetSec = totalAudioSec;
                    let clamped = false;

                    if (opt !== 'audio_max') {
                        const chosen = Math.max(1, Number(opt) || totalAudioSec);
                        clamped = chosen > totalAudioSec;
                        targetSec = Math.min(chosen, totalAudioSec);
                    }

                    const safeCount = Math.max(1, count);
                    const perImg = Math.max(0.5, targetSec / safeCount).toFixed(1);
                    const fmtFinal = formatSeconds(targetSec) || fmtAudio;

                    mergeAudioHint.textContent = t.merge_hint_total(fmtFinal, perImg, count, clamped);
                };

                if (musicUrl) {
                    mergePanel.classList.remove('hidden');
                    mergeTimeSelect.onchange = refreshMergeUI;
                    refreshMergeUI();

                    btnMerge.onclick = () => {
                        if (!selectedImages.length) return;
                        executeMergeDownload(
                            selectedImages,
                            musicUrl,
                            `tiktok_slides_${Date.now()}.mp4`,
                            mergeTimeSelect.value
                        );
                    };
                }

                const topBar = document.createElement('div');
                topBar.className = 'carousel-top-bar';
                topBar.innerHTML = `
                    <button type="button" class="btn-download-all" id="btnDownloadAll">
                        <i class="ph ph-folder-arrow-down"></i>
                        <span>${t.btn_download_all} (${item.images.length})</span>
                    </button>
                `;
                topBar.querySelector('#btnDownloadAll').onclick = () => downloadAllImages(item.images);
                carouselItems.appendChild(topBar);

                const grid = document.createElement('div');
                grid.className = 'carousel-grid';

                item.images.forEach((photoUrl, idx) => {
                    const card = document.createElement('div');
                    card.className = 'carousel-card is-selected';
                    card.innerHTML = `
                        <div class="carousel-preview">
                            <img src="${photoUrl}" alt="${t.btn_slide} ${idx + 1}" loading="lazy">
                            <span class="carousel-badge">#${idx + 1}</span>
                            <div class="check-indicator"><i class="ph ph-check-bold"></i></div>
                        </div>
                        <button type="button" class="carousel-btn">
                            <i class="ph ph-download-simple"></i>
                            <span>${t.btn_slide} ${idx + 1}</span>
                        </button>
                    `;

                    card.querySelector('.carousel-preview').onclick = () => {
                        const active = card.classList.toggle('is-selected');
                        if (active) {
                            if (!selectedImages.includes(photoUrl)) selectedImages.push(photoUrl);
                        } else {
                            selectedImages = selectedImages.filter((u) => u !== photoUrl);
                        }
                        selectedImages.sort((a, b) => item.images.indexOf(a) - item.images.indexOf(b));
                        refreshMergeUI();
                    };

                    card.querySelector('.carousel-btn').onclick = () =>
                        executeDownload(photoUrl, `tiktok_photo_${idx + 1}.jpg`, 'image');

                    grid.appendChild(card);
                });

                carouselItems.appendChild(grid);
            }

            if (musicUrl) {
                btnMp3.classList.remove('hidden');
                btnMp3.onclick = () => executeDownload(musicUrl, `tiktok_audio_${Date.now()}.mp3`, 'mp3');
            } else {
                btnMp3.classList.add('hidden');
            }

            resultSection.classList.remove('hidden');
            resultSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch (_) {
            errorState.classList.remove('hidden');
        } finally {
            loadingState.classList.add('hidden');
            submitBtn.disabled = false;
        }
    });
});