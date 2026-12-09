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

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).send('Use POST.');

    const { images, audioUrl, filename, timeOption } = req.body || {};

    if (!Array.isArray(images) || images.length === 0 || !audioUrl) {
        return res.status(400).send('Imagens e áudio são obrigatórios.');
    }

    const tmpDir = os.tmpdir();
    const sessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const audioPath = path.join(tmpDir, `aud_${sessionId}.mp3`);
    const outputPath = path.join(tmpDir, `out_${sessionId}.mp4`);
    const listPath = path.join(tmpDir, `list_${sessionId}.txt`);
    const downloadedImages = new Array(images.length).fill(null);

    try {
        const audPromise = axios({
            method: 'GET',
            url: audioUrl,
            responseType: 'stream',
            timeout: 30000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://www.tikwm.com/'
            }
        }).then((resp) => new Promise((resolve, reject) => {
            const writer = fs.createWriteStream(audioPath);
            resp.data.pipe(writer);
            writer.on('finish', resolve);
            writer.on('error', reject);
        }));

        const imgPromises = images.map((rawItem, index) => {
            const imgUrl = typeof rawItem === 'string' ? rawItem : rawItem?.url;
            if (!imgUrl) return Promise.resolve();

            const imgPath = path.join(tmpDir, `img_${sessionId}_${index}.jpg`);
            return axios({
                method: 'GET',
                url: imgUrl,
                responseType: 'stream',
                timeout: 30000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Referer': 'https://www.tikwm.com/'
                }
            }).then((resp) => new Promise((resolve, reject) => {
                const writer = fs.createWriteStream(imgPath);
                resp.data.pipe(writer);
                writer.on('finish', () => {
                    downloadedImages[index] = imgPath;
                    resolve();
                });
                writer.on('error', reject);
            }));
        });

        await Promise.all([audPromise, ...imgPromises]);

        const validImages = downloadedImages.filter(Boolean);
        if (validImages.length === 0) {
            throw new Error('Falha ao baixar imagens.');
        }

        let timePerImage = 3;
        if (timeOption === 'auto') {
            timePerImage = Math.max(1, Number((30 / validImages.length).toFixed(2)));
        } else {
            const parsed = parseFloat(timeOption);
            timePerImage = Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
        }

        let listContent = '';
        for (const img of validImages) {
            const safePath = img.replace(/\\/g, '/').replace(/'/g, "'\\''");
            listContent += `file '${safePath}'\n`;
            listContent += `duration ${timePerImage}\n`;
        }
        const lastSafePath = validImages[validImages.length - 1].replace(/\\/g, '/').replace(/'/g, "'\\''");
        listContent += `file '${lastSafePath}'\n`;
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
                    '-crf 28',
                    '-pix_fmt yuv420p',
                    '-c:a aac',
                    '-b:a 128k',
                    '-shortest',
                    '-vf scale=trunc(iw/2)*2:trunc(ih/2)*2'
                ])
                .save(outputPath)
                .on('end', resolve)
                .on('error', reject);
        });

        const stat = fs.statSync(outputPath);
        const safeName = filename
            ? filename.replace(/[^a-zA-Z0-9._-]/g, '_')
            : `tiktok_slideshow_${sessionId}.mp4`;

        res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Content-Length': stat.size,
            'Content-Disposition': `attachment; filename="${safeName}"`
        });

        const readStream = fs.createReadStream(outputPath);
        readStream.pipe(res);

        res.on('finish', () => {
            cleanup([audioPath, outputPath, listPath, ...validImages]);
        });
    } catch (error) {
        console.error('Erro em /api/merge:', error);
        if (!res.headersSent) res.status(500).send('Erro ao processar ficheiros.');
        cleanup([audioPath, outputPath, listPath, ...downloadedImages]);
    }
};