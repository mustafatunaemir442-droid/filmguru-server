const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');

const app = express();
const PORT = 3000; // Sunucu portu
const DB_FILE = './guru_db.json'; // Veritabanı dosyası

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' })); // Büyük veriler için limit

// Veritabanını Oku/Oluştur
let database = { shares: [], stats: { total_users: 0, top_movies: {} } };
if (fs.existsSync(DB_FILE)) {
    try {
        database = JSON.parse(fs.readFileSync(DB_FILE));
    } catch(e) { console.log("DB okuma hatası, yeni başlıyor."); }
}

// Veritabanını Kaydet
function saveDB() {
    fs.writeFileSync(DB_FILE, JSON.stringify(database, null, 2));
}

// --- API YOLLARI ---

// 1. Veri Yükleme (Kullanıcılar buraya veri atar)
app.post('/api/share', (req, res) => {
    const { lists, nickname } = req.body;
    
    // 4 Haneli Rastgele Kod Üret
    let shortCode;
    do {
        shortCode = Math.floor(1000 + Math.random() * 9000).toString();
    } while(database.shares.find(s => s.id === shortCode));
    
    const newShare = {
        id: shortCode,
        nickname: nickname || 'Anonim',
        data: lists,
        date: new Date().toISOString()
    };

    database.shares.push(newShare);
    database.stats.total_users++;

    // İstatistik Topla (En popüler filmler)
    if(lists.hafiza) {
        lists.hafiza.forEach(slug => {
            if(!database.stats.top_movies[slug]) database.stats.top_movies[slug] = 0;
            database.stats.top_movies[slug]++;
        });
    }

    saveDB();
    console.log(`Yeni Veri: ${nickname} (${shortCode})`);
    res.json({ success: true, code: shortCode });
});

// 2. Veri Çekme (Kullanıcılar kodu girince buradan alır)
app.get('/api/get/:code', (req, res) => {
    const code = req.params.code;
    const found = database.shares.find(s => s.id === code);
    
    if (found) {
        res.json({ success: true, data: found.data, nickname: found.nickname });
    } else {
        res.status(404).json({ success: false, message: "Kod bulunamadı." });
    }
});

// 3. Admin Paneli Verisi (Sadece sen göreceksin)
app.get('/api/admin/stats', (req, res) => {
    // En popüler 20 filmi sırala
    const sortedMovies = Object.entries(database.stats.top_movies)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20);

    res.json({
        total_shares: database.shares.length,
        last_uploads: database.shares.slice(-10).reverse(),
        top_movies: sortedMovies
    });
});

// Sunucuyu Başlat
app.listen(PORT, () => {
    console.log(`Film Guru Server Çalışıyor: http://localhost:${PORT}`);
});