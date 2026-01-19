/*
 * FILM GURU - OMEGA SERVER (v34.0)
 * Robust, Defensive, Persistent.
 */

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = './.data/guru_db.json'; // Render persistent storage path

// --- MIDDLEWARE CONFIGURATION ---
app.use(cors());
app.use(bodyParser.json({ limit: '50mb' })); // High limit for avatars/images
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// --- DATABASE STATE ---
let database = { 
    shares: [],      // Stores user profiles and friend codes
    activities: [],  // Stores live feed events
    stats: { total_users: 0, top_movies: {} } 
};

// --- INITIALIZATION ---
function initDB() {
    // Ensure directory exists
    if (!fs.existsSync('./.data')) {
        try { fs.mkdirSync('./.data'); } catch(e) { console.warn("Dir creation failed:", e.message); }
    }

    // Load DB file
    if (fs.existsSync(DB_FILE)) {
        try {
            const raw = fs.readFileSync(DB_FILE);
            database = JSON.parse(raw);
            console.log("✅ Database loaded successfully.");
        } catch (e) {
            console.error("⚠️ Database corrupt, starting fresh:", e.message);
            // Backup corrupt file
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

// Start DB
initDB();

// --- API ENDPOINTS ---

/**
 * ROOT CHECK
 */
app.get('/', (req, res) => {
    res.status(200).send('Film Guru: OMEGA Server Active 🟢');
});

/**
 * SHARE / SYNC / ACTIVITY ENDPOINT
 * Handles almost all client interactions to minimize requests.
 */
app.post('/api/share', (req, res) => {
    try {
        const { nickname, lists, actionType, extra } = req.body;

        // Validation
        if (!nickname || typeof nickname !== 'string') {
            return res.status(400).json({ success: false, message: "Invalid nickname." });
        }

        // Generate or Retrieve Short Code
        let shortCode = Math.floor(1000 + Math.random() * 9000).toString();
        
        // Find existing user index
        const userIndex = database.shares.findIndex(s => s.nickname === nickname);
        
        // Construct User Data Object
        const userData = {
            id: userIndex > -1 ? database.shares[userIndex].id : shortCode,
            nickname: nickname,
            data: lists || {},
            extra: extra || null, // Stores profile JSON string
            last_seen: new Date().toISOString()
        };

        // Update or Push User Data
        if (userIndex > -1) {
            database.shares[userIndex] = { ...database.shares[userIndex], ...userData };
            shortCode = database.shares[userIndex].id; // Maintain original code
        } else {
            database.shares.push(userData);
            database.stats.total_users++;
        }

        // Movie Stats Aggregation
        if (lists && Array.isArray(lists.hafiza)) {
            lists.hafiza.forEach(slug => {
                if (slug && typeof slug === 'string') {
                    if (!database.stats.top_movies[slug]) database.stats.top_movies[slug] = 0;
                    database.stats.top_movies[slug]++;
                }
            });
        }

        // Activity Logging (Feed)
        if (actionType && actionType !== 'sync') {
            const activity = {
                id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                user: nickname,
                type: actionType,
                extra: extra, // Could be message text or movie title
                time: new Date().toISOString()
            };
            
            database.activities.unshift(activity);
            
            // Cap activity log to prevent memory overflow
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
 * Used for adding friends via code.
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
                extra: found.extra 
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
 * Used by Admin panel and Lounge view.
 */
app.get('/api/activity', (req, res) => {
    res.json(database.activities || []);
});

/**
 * ADMIN STATS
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
process.on('uncaughtException', (err) => {
    console.error('CRITICAL ERROR (Uncaught):', err);
    // Keep server running
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Start Server
app.listen(PORT, () => {
    console.log(`Film Guru OMEGA Server listening on port ${PORT}`);
});
