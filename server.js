require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(__dirname));

app.get('/api/health', (req, res) => {
    res.status(200).json({ ok: true, uptime: process.uptime() });
});

app.get('/api/file-download', require('./api/file-download'));
app.post('/api/merge', require('./api/merge'));

app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Rota de API não encontrada.' });
    }
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((err, req, res, next) => {
    console.error('Erro não tratado no Express:', err.message);
    if (res.headersSent) return next(err);
    res.status(500).json({ error: 'Erro interno no servidor.' });
});

const server = app.listen(PORT, () => {
    console.log(`Servidor rodando em: http://localhost:${PORT}`);
});

server.requestTimeout = 120000;
server.headersTimeout = 125000;

module.exports = app;