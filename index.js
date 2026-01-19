/*
 * FILM GURU - OMEGA SERVER (v34.0)
 * Enterprise Grade - Anti-Crash - Persistent Storage
 * Bu dosya package.json ayarlarina uygun olarak 'index.js' olarak adlandirilmalidir.
 */

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = './.data/guru_db.json'; // Render kalici disk yolu

// --- MIDDLEWARE CONFIGURATION ---
app.use(cors());
app.use(bodyParser.json({ limit: '50mb' })); // Avatar yüklemeleri için limit artırıldı
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// --- DATABASE STATE ---
let database = { 
    shares: [],      // Kullanıcı profilleri ve arkadaş kodları
    activities: [],  // Canlı akış ve loglar
    stats: { total_users: 0, top_movies: {} } 
};

// --- INITIALIZATION ---
function initDB() {
    // Klasör kontrolü
    if (!fs.existsSync('./.data')) {
        try { fs.mkdirSync('./.data'); } catch(e) { console.warn("Dir creation failed:", e.message); }
    }

    // Veritabanı dosyasını yükle
    if (fs.existsSync(DB_FILE)) {
        try {
            const raw = fs.readFileSync(DB_FILE);
            database = JSON.parse(raw);
            console.log("✅ Database loaded successfully.");
        } catch (e) {
            console.error("⚠️ Database corrupt, starting fresh:", e.message);
            // Bozuk dosyayı yedekle
            if(fs.existsSync(DB_FILE)) fs.renameSync(DB_FILE, DB_FILE + '.bak');
        }
    } else {
        console.log("🆕 New database initialized.");
    }
}

// --- PERSISTENCE ---
function saveDB() {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify(database, null, 2));
    } catch (e) {
        console.error("❌ Save Error:", e.message);
    }
}

// Veritabanını Başlat
initDB();

// --- API ENDPOINTS ---

/**
 * ROOT CHECK
 * Sunucunun çalışıp çalışmadığını kontrol eder.
 */
app.get('/', (req, res) => {
    res.status(200).send('Film Guru: OMEGA Server Active 🟢');
});

/**
 * SHARE / SYNC / ACTIVITY ENDPOINT
 * Tüm veri paylaşımı, arkadaş ekleme ve aktivite kayıtları buradan geçer.
 */
app.post('/api/share', (req, res) => {
    try {
        const { nickname, lists, actionType, extra } = req.body;

        // Validasyon
        if (!nickname || typeof nickname !== 'string') {
            return res.status(400).json({ success: false, message: "Invalid nickname." });
        }

        // Kısa Kod Üret (veya var olanı al)
        let shortCode = Math.floor(1000 + Math.random() * 9000).toString();
        
        // Mevcut kullanıcıyı bul
        const userIndex = database.shares.findIndex(s => s.nickname === nickname);
        
        // Kullanıcı Veri Objesi
        const userData = {
            id: userIndex > -1 ? database.shares[userIndex].id : shortCode,
            nickname: nickname,
            data: lists || {},
            extra: extra || null, // Profil verisi (Avatar, Rank, İstatistikler)
            last_seen: new Date().toISOString()
        };

        // Güncelle veya Ekle
        if (userIndex > -1) {
            database.shares[userIndex] = { ...database.shares[userIndex], ...userData };
            shortCode = database.shares[userIndex].id; // Orijinal kodu koru
        } else {
            database.shares.push(userData);
            database.stats.total_users++;
        }

        // Film İstatistiklerini Topla
        if (lists && Array.isArray(lists.hafiza)) {
            lists.hafiza.forEach(slug => {
                if (slug && typeof slug === 'string') {
                    if (!database.stats.top_movies[slug]) database.stats.top_movies[slug] = 0;
                    database.stats.top_movies[slug]++;
                }
            });
        }

        // Aktivite Kaydı (Feed için)
        // sync dışındaki işlemleri (rate, chat, dm, csv) kaydet
        if (actionType && actionType !== 'sync') {
            const activity = {
                id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                user: nickname,
                type: actionType,
                extra: extra, // Mesaj içeriği, film adı vb.
                time: new Date().toISOString()
            };
            
            database.activities.unshift(activity);
            
            // Hafızayı korumak için son 250 aktiviteyi tut
            if (database.activities.length > 250) {
                database.activities = database.activities.slice(0, 250);
            }
        }

        saveDB();
        res.json({ success: true, code: shortCode });

    } catch (e) {
        console.error("API/Share Error:", e);
        res.status(500).json({ success: false, message: "Internal Server Error" });
    }
});

/**
 * GET USER DATA
 * Arkadaş ekleme işlemi için kullanıcı verilerini çeker.
 */
app.get('/api/get/:code', (req, res) => {
    try {
        const code = req.params.code;
        if (!code) return res.status(400).json({ success: false });

        const found = database.shares.find(s => s.id === code);
        
        if (found) {
            res.json({ 
                success: true, 
                nickname: found.nickname, 
                data: found.data,
                extra: found.extra // Profil detaylarını da gönderir
            });
        } else {
            res.status(404).json({ success: false, message: "Code not found." });
        }
    } catch (e) {
        console.error("API/Get Error:", e);
        res.status(500).json({ success: false });
    }
});

/**
 * GET ACTIVITY FEED
 * Admin paneli ve uygulama içi akış (Network) tarafından kullanılır.
 */
app.get('/api/activity', (req, res) => {
    res.json(database.activities || []);
});

/**
 * ADMIN STATS
 * Yönetim paneli için özet istatistikler.
 */
app.get('/api/admin/stats', (req, res) => {
    try {
        const topMovies = Object.entries(database.stats.top_movies || {})
            .sort((a, b) => b[1] - a[1])
            .slice(0, 20);
        
        res.json({
            status: "OK",
            total_users: database.shares.length,
            total_activities: database.activities.length,
            top_movies: topMovies,
            server_time: new Date().toLocaleTimeString()
        });
    } catch (e) {
        res.status(500).json({ error: "Stats Error" });
    }
});

// --- GLOBAL ERROR HANDLERS (Anti-Crash) ---
// Sunucunun beklenmedik hatalarda kapanmasını önler
process.on('uncaughtException', (err) => {
    console.error('CRITICAL ERROR (Uncaught):', err);
    // Sunucuyu kapatma, çalışmaya devam et
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Sunucuyu Başlat
app.listen(PORT, () => {
    console.log(`Film Guru OMEGA Server listening on port ${PORT}`);
});