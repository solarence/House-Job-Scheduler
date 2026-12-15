const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8182;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

if (!fs.existsSync(PHOTO_DIR)) {
    fs.mkdirSync(PHOTO_DIR, { recursive: true });
}

if (!fs.existsSync(DATA_FILE)) {
    const initialData = {
        lastCodeNum: 1,
        programs: [
            {
                id: 'prog-demo-1',
                code: '0001',
                location: 'kitchen',
                item: 'the trash can',
                description: 'Put out',
                frequency: 'Weekly',
                timeToComplete: '5 mins'
            }
        ],
        jobs: []
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
}

function readDB() {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function writeDB(data) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const CODE_RE = /^[a-z]*\d{4}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]+$/;
const PHOTO_STAGES = ['before', 'after'];

function codeNumber(code) {
    const n = parseInt(String(code || '').replace(/^[a-z]*/i, ''), 10);
    return Number.isFinite(n) ? n : 0;
}

function photoFile(jobId, stage) {
    return path.join(PHOTO_DIR, `${jobId}-${stage}.jpg`);
}

function allocateNextCode(db) {
    const maxExisting = (db.programs || []).reduce((max, p) => {
        const n = codeNumber(p.code);
        return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    const currentLast = typeof db.lastCodeNum === 'number' ? db.lastCodeNum : maxExisting;
    const nextNum = Math.max(currentLast, maxExisting) + 1;
    db.lastCodeNum = nextNum;
    return String(nextNum).padStart(4, '0');
}

app.get('/api/data', (req, res) => {
    res.json(readDB());
});

app.post('/api/programs', (req, res) => {
    const db = readDB();
    const { location, item, description, frequency, timeToComplete, code,
            recurrenceStartDate, recurrenceDay, customJob } = req.body;
    const normalizedCode = typeof code === 'string' ? code.toLowerCase() : '';
    const assignedCode = CODE_RE.test(normalizedCode) ? normalizedCode : allocateNextCode(db);
    if (codeNumber(assignedCode) > (db.lastCodeNum || 0)) {
        db.lastCodeNum = codeNumber(assignedCode);
    }

    const newProgram = {
        id: 'prog-' + Date.now(),
        code: assignedCode,
        location: location || 'General',
        item: item || 'Item',
        description: description || 'Task',
        frequency: frequency || 'Once only',
        timeToComplete: typeof timeToComplete === 'string' ? timeToComplete : '10 mins',
        recurrenceStartDate: DATE_RE.test(recurrenceStartDate || '') ? recurrenceStartDate : null,
        recurrenceDay: Number.isInteger(recurrenceDay) && recurrenceDay >= 0 && recurrenceDay <= 6 ? recurrenceDay : null,
        recurrenceLastGenerated: null,
        customJob: !!customJob
    };

    db.programs.push(newProgram);
    writeDB(db);
    res.json(newProgram);
});

app.put('/api/programs/:id', (req, res) => {
    const db = readDB();
    const index = db.programs.findIndex(p => p.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'Program not found' });

    const allowed = ['location', 'item', 'description', 'frequency', 'timeToComplete',
                     'recurrenceStartDate', 'recurrenceDay', 'recurrenceLastGenerated'];
    const changes = {};
    for (const key of allowed) {
        if (req.body && Object.prototype.hasOwnProperty.call(req.body, key)) changes[key] = req.body[key];
    }

    db.programs[index] = { ...db.programs[index], ...changes };
    writeDB(db);
    res.json(db.programs[index]);
});

app.delete('/api/programs/:id', (req, res) => {
    const db = readDB();
    db.programs = db.programs.filter(p => p.id !== req.params.id);
    writeDB(db);
    res.json({ success: true });
});

app.post('/api/jobs/schedule', (req, res) => {
    const db = readDB();
    const { programId, code, location, item, description, frequency, timeToComplete, status, scheduledFor, recurring } = req.body;

    let prog = null;
    if (programId) {
        prog = db.programs.find(p => p.id === programId) || null;
    }
    if (!prog && code) {
        prog = db.programs.find(p => p.code === code) || null;
    }

    const jobData = prog || {
        code: code || (db.programs[0] ? db.programs[0].code : '0001'),
        location: location || 'General',
        item: item || 'Item',
        description: description || (code ? `Job ${code}` : 'Task'),
        frequency: frequency || 'Once only',
        timeToComplete: timeToComplete || '10 mins'
    };

    if (!jobData.description) {
        return res.status(400).json({ error: 'Invalid job data' });
    }

    const initialStatus = ['pending', 'scheduled', 'tomorrow'].includes(status) ? status : 'pending';
    const initialScheduledFor = DATE_RE.test(scheduledFor || '') ? scheduledFor : null;

    // Recurring jobs are generated by whichever browser opens the app first, so guard
    // against two browsers creating the same job for the same program and date.
    if (prog && initialScheduledFor && (recurring || initialStatus === 'tomorrow')) {
        const duplicate = db.jobs.find(j => j.programId === prog.id && j.scheduledFor === initialScheduledFor && j.status !== 'cancelled');
        if (duplicate) return res.json(duplicate);
    }

    const newJob = {
        id: 'job-' + Date.now(),
        code: jobData.code || null,
        programId: prog ? prog.id : (programId || null),
        location: jobData.location,
        item: jobData.item,
        description: jobData.description,
        frequency: jobData.frequency || 'Once only',
        timeToComplete: jobData.timeToComplete || '',
        submittedDate: new Date().toISOString(),
        status: initialStatus,
        completionPercentage: 0,
        scheduledFor: initialScheduledFor,
        cancelReason: null,
        pauseReason: null,
        resumeDate: null,
        history: []
    };

    db.jobs.unshift(newJob);
    writeDB(db);
    res.json(newJob);
});

app.put('/api/jobs/:id', (req, res) => {
    const db = readDB();
    const jobIndex = db.jobs.findIndex(j => j.id === req.params.id);
    if (jobIndex === -1) return res.status(404).json({ error: 'Job not found' });

    const updates = req.body;
    db.jobs[jobIndex] = { ...db.jobs[jobIndex], ...updates };
    writeDB(db);
    res.json(db.jobs[jobIndex]);
});

app.delete('/api/jobs/:id', (req, res) => {
    const db = readDB();
    db.jobs = db.jobs.filter(j => j.id !== req.params.id);
    writeDB(db);

    if (SAFE_ID_RE.test(req.params.id)) {
        for (const stage of PHOTO_STAGES) {
            try { fs.unlinkSync(photoFile(req.params.id, stage)); } catch (e) { /* no photo saved */ }
        }
    }
    res.json({ success: true });
});

// Before / after job photos (stored as JPEG files in the persistent data folder)
app.put('/api/jobs/:id/photo/:stage', express.raw({ type: 'image/*', limit: '8mb' }), (req, res) => {
    const { id, stage } = req.params;
    if (!SAFE_ID_RE.test(id) || !PHOTO_STAGES.includes(stage)) {
        return res.status(400).json({ error: 'Invalid photo request' });
    }

    const db = readDB();
    const jobIndex = db.jobs.findIndex(j => j.id === id);
    if (jobIndex === -1) return res.status(404).json({ error: 'Job not found' });

    const buf = req.body;
    const isJpeg = Buffer.isBuffer(buf) && buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
    if (!isJpeg) return res.status(400).json({ error: 'Photo must be a JPEG image' });

    fs.writeFileSync(photoFile(id, stage), buf);
    db.jobs[jobIndex][`${stage}PhotoSaved`] = true;
    db.jobs[jobIndex][`${stage}PhotoAt`] = new Date().toISOString();
    writeDB(db);
    res.json(db.jobs[jobIndex]);
});

app.get('/api/jobs/:id/photo/:stage', (req, res) => {
    const { id, stage } = req.params;
    if (!SAFE_ID_RE.test(id) || !PHOTO_STAGES.includes(stage)) {
        return res.status(400).json({ error: 'Invalid photo request' });
    }
    const file = photoFile(id, stage);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Photo not found' });

    res.set({
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600'
    });
    res.sendFile(file);
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});