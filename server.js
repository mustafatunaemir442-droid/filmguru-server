const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = './.data/guru_db.json'; // Glitch/Render için geçici saklama yolu

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));

// Başlangıç Veritabanı
let database = { 
    shares: [], 
    activities: [], // Arkadaş aktiviteleri burada tutulacak
    stats: { total_users: 0, top_movies: {} } 
};

// Veritabanını Yükle (Varsa)
if (fs.existsSync(DB_FILE)) {
    try { database = JSON.parse(fs.readFileSync(DB_FILE)); } catch(e) { console.log("DB sıfırdan başlıyor."); }
}

function saveDB() {
    // Render ücretsiz planda burası restart atınca silinir, ama çalışırken tutar.
    try {
        if (!fs.existsSync('./.data')) fs.mkdirSync('./.data');
        fs.writeFileSync(DB_FILE, JSON.stringify(database, null, 2));
    } catch(e) { console.log("Kayıt hatası (Normal):", e.message); }
}

// --- API ---

// 1. Veri Paylaş & Aktivite Oluştur
app.post('/api/share', (req, res) => {
    const { lists, nickname, actionType } = req.body; 
    // actionType: 'csv_upload', 'rating', 'sync' vb.

    let shortCode;
    // Benzersiz kod üret
    do { shortCode = Math.floor(1000 + Math.random() * 9000).toString(); } 
    while(database.shares.find(s => s.id === shortCode));
    
    const newShare = {
        id: shortCode,
        nickname: nickname || 'Anonim Guru',
        data: lists,
        date: new Date().toISOString()
    };

    database.shares.push(newShare);
    database.stats.total_users++;

    // İstatistikleri Güncelle
    if(lists.hafiza) {
        lists.hafiza.forEach(slug => {
            if(!database.stats.top_movies[slug]) database.stats.top_movies[slug] = 0;
            database.stats.top_movies[slug]++;
        });
    }

    // Aktivite Ekle (Feed)
    const activity = {
        user: nickname,
        type: actionType || 'sync', // 'csv', 'rate', 'sync'
        count: lists.hafiza ? lists.hafiza.length : 0,
        time: new Date().toISOString(),
        code: shortCode
    };
    // Son 50 aktiviteyi tut
    database.activities.unshift(activity);
    if(database.activities.length > 50) database.activities.pop();

    saveDB();
    res.json({ success: true, code: shortCode });
});

// 2. Veri Çek
app.get('/api/get/:code', (req, res) => {
    const code = req.params.code;
    const found = database.shares.find(s => s.id === code);
    if (found) {
        res.json({ success: true, data: found.data, nickname: found.nickname });
    } else {
        res.status(404).json({ success: false, message: "Kod bulunamadı." });
    }
});

// 3. Aktivite Akışı (Feed)
app.get('/api/activity', (req, res) => {
    res.json(database.activities);
});

// 4. Admin Verileri
app.get('/api/admin/stats', (req, res) => {
    const sortedMovies = Object.entries(database.stats.top_movies)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20);

    res.json({
        server_status: "active",
        total_shares: database.shares.length,
        last_activities: database.activities.slice(0, 10),
        top_movies: sortedMovies
    });
});

app.listen(PORT, () => { console.log(`Server Aktif: ${PORT}`); });
