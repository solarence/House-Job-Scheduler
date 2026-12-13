const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8182;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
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

function allocateNextCode(db) {
    const maxExisting = (db.programs || []).reduce((max, p) => {
        const n = parseInt(p.code, 10);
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
    const { location, item, description, frequency, timeToComplete, code } = req.body;
    const assignedCode = code && /^\d{4}$/.test(code) ? code : allocateNextCode(db);
    if (parseInt(assignedCode, 10) > (db.lastCodeNum || 0)) {
        db.lastCodeNum = parseInt(assignedCode, 10);
    }

    const newProgram = {
        id: 'prog-' + Date.now(),
        code: assignedCode,
        location: location || 'General',
        item: item || 'Item',
        description: description || 'Task',
        frequency: frequency || 'Once only',
        timeToComplete: timeToComplete || '10 mins'
    };

    db.programs.push(newProgram);
    writeDB(db);
    res.json(newProgram);
});

app.delete('/api/programs/:id', (req, res) => {
    const db = readDB();
    db.programs = db.programs.filter(p => p.id !== req.params.id);
    writeDB(db);
    res.json({ success: true });
});

app.post('/api/jobs/schedule', (req, res) => {
    const db = readDB();
    const { programId, code, location, item, description, frequency, timeToComplete } = req.body;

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
        status: 'pending',
        completionPercentage: 0,
        scheduledFor: null,
        cancelReason: null,
        pauseReason: null,
        resumeDate: null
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
    res.json({ success: true });
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});