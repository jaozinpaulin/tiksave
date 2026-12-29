const fs = require('fs');
const path = require('path');
const os = require('os');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');

ffmpeg.setFfmpegPath(ffmpegInstaller.path);

function cleanup(files) {
    for (const file of files) {
        try {
            if (file && fs.existsSync(file)) fs.unlinkSync(file);
        } catch (_) { }
    }
}

function normalizeUrl(raw) {
    const u = typeof raw === 'string' ? raw : raw?.url;
    if (!u) return null;
    if (u.startsWith('http')) return u;
    return `https://www.tikwm.com${u.startsWith('/') ? '' : '/'}${u}`;
}

function isLikelyInvalidPayload(buffer) {
    const head = buffer.slice(0, 120).toString('utf8').trim().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{"code"');
}

async function downloadBuffer(url, timeout = 30000) {
    const resp = await axios({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        timeout,
        maxRedirects: 5,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Referer': 'https://www.tikwm.com/'
        }
    });
    const buf = Buffer.from(resp.data);
    if (!buf.length || isLikelyInvalidPayload(buf)) {
        throw new Error('Resposta inválida ao baixar mídia.');
    }
    return buf;
}

function probeAudioDuration(audioPath) {
    return new Promise((resolve) => {
        ffmpeg.ffprobe(audioPath, (err, metadata) => {
            if (err) return resolve(null);
            const dur = Number(metadata?.format?.duration);
            resolve(Number.isFinite(dur) && dur > 0 ? dur : null);
        });
    });
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });

    const { images, audioUrl, filename, timeOption, audioDurationHint } = req.body || {};
    const resolvedAudioUrl = normalizeUrl(audioUrl);

    if (!Array.isArray(images) || images.length === 0 || !resolvedAudioUrl) {
        return res.status(400).json({ error: 'Imagens e áudio são obrigatórios.' });
    }

    const limitedImages = images.slice(0, 20);
    const tmpDir = os.tmpdir();
    const sessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const audioPath = path.join(tmpDir, `aud_${sessionId}.mp3`);
    const outputPath = path.join(tmpDir, `out_${sessionId}.mp4`);
    const listPath = path.join(tmpDir, `list_${sessionId}.txt`);
    const rawImages = [];
    const normImages = [];

    try {
        const audioBuf = await downloadBuffer(resolvedAudioUrl, 35000);
        fs.writeFileSync(audioPath, audioBuf);

        const imgResults = await Promise.allSettled(
            limitedImages.map(async (rawItem, idx) => {
                const url = normalizeUrl(rawItem);
                if (!url) return null;
                const buf = await downloadBuffer(url, 25000);
                const rawPath = path.join(tmpDir, `raw_${sessionId}_${idx}.img`);
                fs.writeFileSync(rawPath, buf);
                rawImages.push(rawPath);
                return { idx, rawPath };
            })
        );

        const downloaded = imgResults
            .filter((r) => r.status === 'fulfilled' && r.value)
            .map((r) => r.value)
            .sort((a, b) => a.idx - b.idx);

        if (downloaded.length === 0) {
            return res.status(502).json({ error: 'Falha ao baixar as imagens do carrossel.' });
        }

        for (const item of downloaded) {
            const normPath = path.join(tmpDir, `norm_${sessionId}_${item.idx}.jpg`);
            try {
                await new Promise((resolve, reject) => {
                    ffmpeg(item.rawPath)
                        .outputOptions([
                            '-frames:v 1',
                            '-vf scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black',
                            '-q:v 3'
                        ])
                        .save(normPath)
                        .on('end', resolve)
                        .on('error', reject);
                });
                normImages.push(normPath);
            } catch (_) { }
        }

        if (normImages.length === 0) {
            return res.status(422).json({ error: 'Nenhuma imagem pôde ser decodificada para vídeo.' });
        }

        const probedDuration = await probeAudioDuration(audioPath);
        const fallbackHint = Number(audioDurationHint);
        const totalAudioSec =
            probedDuration || (Number.isFinite(fallbackHint) && fallbackHint > 0 ? fallbackHint : 30);

        let targetDuration = totalAudioSec;
        if (timeOption !== 'audio_max' && timeOption !== 'auto') {
            const parsedTotal = parseFloat(timeOption);
            if (Number.isFinite(parsedTotal) && parsedTotal > 0) {
                targetDuration = Math.min(parsedTotal, totalAudioSec);
            }
        }

        const timePerImage = Math.max(
            0.5,
            Number((targetDuration / normImages.length).toFixed(2))
        );

        let listContent = '';
        for (const img of normImages) {
            const safePath = img.replace(/\\/g, '/').replace(/'/g, "'\\''");
            listContent += `file '${safePath}'\n`;
            listContent += `duration ${timePerImage}\n`;
        }
        const lastSafe = normImages[normImages.length - 1].replace(/\\/g, '/').replace(/'/g, "'\\''");
        listContent += `file '${lastSafe}'\n`;
        fs.writeFileSync(listPath, listContent, 'utf8');

        await new Promise((resolve, reject) => {
            ffmpeg()
                .input(listPath)
                .inputOptions(['-f concat', '-safe 0'])
                .input(audioPath)
                .outputOptions([
                    '-c:v libx264',
                    '-preset ultrafast',
                    '-tune stillimage',
                    '-crf 27',
                    '-pix_fmt yuv420p',
                    '-c:a aac',
                    '-b:a 128k',
                    '-ar 44100',
                    '-ac 2',
                    '-movflags +faststart',
                    '-t',
                    String(targetDuration.toFixed(2)),
                    '-shortest'
                ])
                .save(outputPath)
                .on('end', resolve)
                .on('error', reject);
        });

        const stat = fs.statSync(outputPath);
        if (!stat.size) throw new Error('Vídeo final vazio.');

        const safeName = filename
            ? filename.replace(/[^a-zA-Z0-9._-]/g, '_')
            : `tiktok_slideshow_${sessionId}.mp4`;

        res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Content-Length': stat.size,
            'Content-Disposition': `attachment; filename="${safeName}"`
        });

        const stream = fs.createReadStream(outputPath);
        stream.pipe(res);

        res.on('finish', () => {
            cleanup([audioPath, outputPath, listPath, ...rawImages, ...normImages]);
        });
    } catch (error) {
        console.error('Erro em /api/merge:', error.message);
        cleanup([audioPath, outputPath, listPath, ...rawImages, ...normImages]);
        if (!res.headersSent) {
            res.status(500).json({
                error: 'Não foi possível mesclar o áudio com as fotos.'
            });
        }
    }
};