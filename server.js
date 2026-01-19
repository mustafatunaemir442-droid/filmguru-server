const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = './.data/guru_db.json'; // Render/Glitch için kalıcı klasör yolu

// --- MIDDLEWARE ---
app.use(cors());
// Resimler (Avatar) base64 olarak geldiği için limiti yüksek tutuyoruz
app.use(bodyParser.json({ limit: '50mb' })); 
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// --- VERİTABANI YÖNETİMİ ---
let database = { 
    shares: [],      // Arkadaş kodları ve profiller
    activities: [],  // Canlı akış ve mesajlar
    stats: { total_users: 0, top_movies: {} } 
};

// Veritabanını Başlat/Yükle
function initDB() {
    if (!fs.existsSync('./.data')) {
        try { fs.mkdirSync('./.data'); } catch(e) { console.log("Klasör oluşturma uyarısı:", e.message); }
    }

    if (fs.existsSync(DB_FILE)) {
        try {
            const raw = fs.readFileSync(DB_FILE);
            database = JSON.parse(raw);
            console.log("✅ Veritabanı başarıyla yüklendi.");
        } catch (e) {
            console.error("⚠️ Veritabanı okuma hatası, sıfırdan başlanıyor:", e.message);
            // Dosya bozuksa yedeğini alıp sıfırla
            if(fs.existsSync(DB_FILE)) fs.renameSync(DB_FILE, DB_FILE + '.bak');
        }
    }
}

// Veritabanını Kaydet (Hata Toleranslı)
function saveDB() {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify(database, null, 2));
    } catch (e) {
        console.error("❌ Kayıt Hatası:", e.message);
    }
}

// Başlangıçta çalıştır
initDB();

// --- API YOLLARI ---

// 1. Kök Dizin (Sunucu ayakta mı?)
app.get('/', (req, res) => {
    res.send('Film Guru: NOIR OMEGA Server Aktif 🟢');
});

// 2. Veri Paylaşma (POST)
// Hem arkadaş kodu oluşturur, hem de aktivite/mesaj kaydeder.
app.post('/api/share', (req, res) => {
    try {
        const { nickname, lists, actionType, extra } = req.body;

        // Validasyon
        if (!nickname) return res.status(400).json({ success: false, message: "İsim eksik." });

        // 4 Haneli Kod Üret (Benzersiz)
        let shortCode;
        let attempts = 0;
        do {
            shortCode = Math.floor(1000 + Math.random() * 9000).toString();
            attempts++;
        } while (database.shares.find(s => s.id === shortCode) && attempts < 50);

        // PAYLAŞIM KAYDI (Sync & Profil)
        const newShare = {
            id: shortCode,
            nickname: nickname || 'Anonim',
            data: lists || {}, // Hafıza listesi
            extra: extra || null, // Profil verisi (Avatar, Rank vb.)
            date: new Date().toISOString()
        };

        // Eğer bu bir 'sync' işlemiyse shares listesine ekle
        if (actionType === 'sync' || actionType === 'csv') {
            // Eski kayıtları temizle (aynı isim varsa güncellemek yerine yeni ekliyoruz, 
            // ama kod şişmesin diye çok eski kayıtları silebiliriz. Şimdilik basit push.)
            database.shares.push(newShare);
            
            // İstatistik güncelle
            database.stats.total_users++;
            if (lists && lists.hafiza) {
                lists.hafiza.forEach(slug => {
                    if (!database.stats.top_movies[slug]) database.stats.top_movies[slug] = 0;
                    database.stats.top_movies[slug]++;
                });
            }
        }

        // AKTİVİTE KAYDI (Feed & Chat & DM)
        // actionType: 'rate', 'csv', 'chat', 'dm', 'sync'
        const activity = {
            id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
            user: nickname,
            type: actionType || 'sync',
            extra: extra, // Mesaj içeriği veya film adı burada
            time: new Date().toISOString()
        };

        // Aktiviteyi başa ekle (En yeni en üstte)
        database.activities.unshift(activity);

        // LİMİT KONTROLÜ (Crash Önleyici)
        // Dizi çok uzarsa sunucuyu yavaşlatır. Son 200 olayı tutuyoruz.
        if (database.activities.length > 200) {
            database.activities = database.activities.slice(0, 200);
        }

        saveDB();
        
        console.log(`[LOG] ${nickname} -> ${actionType} (${shortCode})`);
        res.json({ success: true, code: shortCode });

    } catch (e) {
        console.error("POST /share Hatası:", e);
        res.status(500).json({ success: false, message: "Sunucu hatası." });
    }
});

// 3. Veri Çekme (GET)
// Arkadaş eklerken kullanılır
app.get('/api/get/:code', (req, res) => {
    try {
        const code = req.params.code;
        // En son eklenen aynı koda sahip veriyi bul (Güncel olması için reverse aramaya gerek yok, find ilkini bulur.
        // Ama biz en güncel veriyi istiyorsak array'i tersten taramalıyız ya da filter kullanmalıyız.)
        // Basit çözüm: find ile bul.
        const found = database.shares.slice().reverse().find(s => s.id === code);
        
        if (found) {
            res.json({ 
                success: true, 
                nickname: found.nickname,
                data: found.data,
                extra: found.extra // Avatar, rank vb.
            });
        } else {
            res.status(404).json({ success: false, message: "Kod bulunamadı." });
        }
    } catch (e) {
        console.error("GET /code Hatası:", e);
        res.status(500).json({ success: false, message: "Sunucu hatası." });
    }
});

// 4. Aktivite Akışı (GET)
// Sohbet ve Feed için
app.get('/api/activity', (req, res) => {
    try {
        res.json(database.activities);
    } catch (e) {
        res.json([]); // Hata olursa boş dizi dön, uygulama çökmesin
    }
});

// 5. Admin İstatistikleri (GET)
app.get('/api/admin/stats', (req, res) => {
    try {
        const sortedMovies = Object.entries(database.stats.top_movies)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 20);

        res.json({
            status: "OK",
            uptime: process.uptime(),
            total_shares: database.shares.length,
            total_activities: database.activities.length,
            top_movies: sortedMovies
        });
    } catch (e) {
        res.status(500).send("Stats Error");
    }
});

// --- GLOBAL HATA YAKALAYICI (Nihai Crash Önleyici) ---
process.on('uncaughtException', (err) => {
    console.error('CRITICAL ERROR (Uncaught):', err);
    // Sunucuyu kapatmıyoruz, loglayıp devam ediyoruz.
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Sunucuyu Başlat
app.listen(PORT, () => {
    console.log(`=========================================`);
    console.log(`🎬 Film Guru Server v32 (OMEGA) Hazır!`);
    console.log(`🌍 Port: ${PORT}`);
    console.log(`🛡️  Anti-Crash Kalkanı: Aktif`);
    console.log(`=========================================`);
});
