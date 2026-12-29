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

function probeMedia(filePath) {
    return new Promise((resolve) => {
        ffmpeg.ffprobe(filePath, (err, metadata) => {
            if (err || !metadata) return resolve(null);
            resolve(metadata);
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
    const audioPath = path.join(tmpDir, `aud_${sessionId}.bin`);
    const outputPath = path.join(tmpDir, `out_${sessionId}.mp4`);
    const rawImages = [];
    const normImages = [];

    try {
        const audioBuf = await downloadBuffer(resolvedAudioUrl, 35000);
        fs.writeFileSync(audioPath, audioBuf);

        const audioMeta = await probeMedia(audioPath);
        if (audioMeta) {
            const hasAudio = Array.isArray(audioMeta.streams)
                && audioMeta.streams.some((s) => s.codec_type === 'audio');
            if (!hasAudio) {
                cleanup([audioPath]);
                return res.status(422).json({
                    error: 'O áudio baixado não possui faixa válida para mesclar.'
                });
            }
        }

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
            cleanup([audioPath, ...rawImages]);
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
            cleanup([audioPath, ...rawImages]);
            return res.status(422).json({ error: 'Nenhuma imagem pôde ser decodificada para vídeo.' });
        }

        const probedDuration = Number(audioMeta?.format?.duration);
        const fallbackHint = Number(audioDurationHint);
        const totalAudioSec = (Number.isFinite(probedDuration) && probedDuration > 0)
            ? probedDuration
            : (Number.isFinite(fallbackHint) && fallbackHint > 0 ? fallbackHint : 30);

        let targetDuration = totalAudioSec;
        if (timeOption !== 'audio_max' && timeOption !== 'auto') {
            const parsedTotal = parseFloat(timeOption);
            if (Number.isFinite(parsedTotal) && parsedTotal > 0) {
                targetDuration = Math.min(parsedTotal, totalAudioSec);
            }
        }

        const timePerImage = Math.max(0.5, targetDuration / normImages.length);
        const fps = 24;

        await new Promise((resolve, reject) => {
            const cmd = ffmpeg();

            for (const img of normImages) {
                cmd.input(img).inputOptions(['-loop 1', '-t', timePerImage.toFixed(3)]);
            }
            cmd.input(audioPath);

            const filterParts = [];
            const concatInputs = [];

            normImages.forEach((_, i) => {
                filterParts.push(
                    `[${i}:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${fps},format=yuv420p[v${i}]`
                );
                concatInputs.push(`[v${i}]`);
            });

            const audioIdx = normImages.length;
            filterParts.push(
                `${concatInputs.join('')}concat=n=${normImages.length}:v=1:a=0[vout]`
            );

            const outputOpts = [
                '-map', '[vout]',
                '-map', `${audioIdx}:a:0`,
                '-c:v', 'libx264',
                '-preset', 'ultrafast',
                '-crf', '27',
                '-pix_fmt', 'yuv420p',
                '-c:a', 'aac',
                '-b:a', '128k',
                '-ar', '44100',
                '-ac', '2',
                '-movflags', '+faststart',
                '-shortest'
            ];

            if (targetDuration < totalAudioSec - 0.1) {
                outputOpts.push('-t', targetDuration.toFixed(2));
            }

            cmd.complexFilter(filterParts)
                .outputOptions(outputOpts)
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
            cleanup([audioPath, outputPath, ...rawImages, ...normImages]);
        });
    } catch (error) {
        console.error('Erro em /api/merge:', error.message);
        cleanup([audioPath, outputPath, ...rawImages, ...normImages]);
        if (!res.headersSent) {
            res.status(500).json({
                error: 'Não foi possível mesclar o áudio com as fotos.'
            });
        }
    }
};