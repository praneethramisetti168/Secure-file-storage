const express = require('express');
const cors = require('cors');
const multer = require('multer');
const axios = require('axios');
const admin = require('firebase-admin');
const sgMail = require('@sendgrid/mail');
require('dotenv').config();
// const FileDownload = require('./models/FileDownload'); // MongoDB model (commented out)
const app = express();

// Initialize Firebase Admin
const serviceAccount = require('./ServiceAccountKey.json');
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    storageBucket: 'file-storage-3d883.firebasestorage.app'
});
const bucket = admin.storage().bucket();

// Initialize SendGrid (only if a valid API key is provided)
const sendgridKey = process.env.SENDGRID_API_KEY;
const sendgridEnabled = !!sendgridKey && sendgridKey.startsWith('SG.');
if (sendgridEnabled) {
    sgMail.setApiKey(sendgridKey);
} else {
    console.warn('SendGrid disabled: missing or invalid SENDGRID_API_KEY (expected to start with "SG.").');
}


// CORS configuration
const allowedOrigins = [
    'https://file-storage-3d883.web.app',
    'https://file-storage-3d883.firebaseapp.com',
    'http://localhost:3000'
];

const corsOptions = {
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: false
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));
app.use(express.json());
app.use(express.static('public'));

// Debug Logging Middleware
app.use((req, res, next) => {
    console.log(`[REQUEST] ${req.method} ${req.path}`);
    next();
});

// In-memory store for verification codes
const verificationCodes = {}; // { path: { code, userEmail, expiresAt } }

// Configure multer for memory storage
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 100 * 1024 * 1024 // 100MB limit
    }
});

// In-memory file store (for testing only)
const files = {}; // { shareableLink: { ...fileData } }

// Utility function to generate a random shareable link
function generateShareableLink() {
    return Math.random().toString(36).substring(2, 10) + Date.now();
}

// Clean filename utility
function cleanFileName(fileName) {
    while (fileName.toLowerCase().includes('.encrypted')) {
        fileName = fileName.replace(/\.encrypted/i, '');
    }
    return fileName;
}

// Upload endpoint (legacy - use /api/proxy/upload instead)
app.post('/api/upload', upload.single('file'), async (req, res) => {
    return res.status(400).json({
        error: 'This endpoint is deprecated. Please use /api/proxy/upload for Firebase Storage uploads.'
    });
});

// Firebase Storage Upload Endpoint (Proxy)
app.post('/api/proxy/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

        const idToken = req.headers.authorization?.split('Bearer ')[1];
        if (!idToken) return res.status(401).json({ error: 'No ID token provided' });

        const fileName = req.body.fileName;
        if (!fileName) return res.status(400).json({ error: 'Missing fileName' });

        let decoded;
        try {
            decoded = await admin.auth().verifyIdToken(idToken);
        } catch (verifyError) {
            console.error('Invalid ID token:', verifyError.message);
            return res.status(401).json({ error: 'Invalid ID token' });
        }

        const userId = req.body.userId || decoded.uid;
        if (!userId) return res.status(400).json({ error: 'Missing userId' });
        if (userId !== decoded.uid) {
            return res.status(403).json({ error: 'User mismatch' });
        }

        const storagePath = `users/${userId}/${fileName}`;
        const file = bucket.file(storagePath);

        await file.save(req.file.buffer, {
            resumable: false,
            metadata: {
                contentType: req.file.mimetype,
                metadata: {
                    uploadedBy: userId,
                    originalName: cleanFileName(fileName)
                }
            }
        });

        const [metadata] = await file.getMetadata();

        const proxyDownloadUrl = `${req.protocol}://${req.get('host')}/api/proxy/download?path=${encodeURIComponent(storagePath)}`;
        const shareUrl = `${req.protocol}://${req.get('host')}/share.html?path=${encodeURIComponent(storagePath)}`;

        res.status(200).json({
            message: 'File uploaded successfully to Firebase Storage',
            downloadUrl: proxyDownloadUrl,
            shareUrl: shareUrl,
            fileId: storagePath,
            originalMetadata: metadata
        });

    } catch (error) {
        console.error('Storage upload failed:', error);
        if (error.code === 412 || (error.response && error.response.status === 412)) {
            return res.status(412).json({ error: 'Firebase Storage permissions not configured. Please re-link your Firebase bucket in the Firebase Console.' });
        }
        if (error.code === 403 || (error.response && error.response.status === 403)) {
            return res.status(403).json({ error: 'Google Cloud billing account is disabled. Please re-enable billing in the GCP Console.' });
        }
        res.status(500).json({ error: 'Upload failed', details: error.message });
    }
});

// Firebase Storage Download Endpoint
app.get('/api/proxy/download', async (req, res) => {
    try {
        const storagePath = req.query.path;
        if (!storagePath) return res.status(400).send('Missing path');

        const file = bucket.file(storagePath);
        const [metadata] = await file.getMetadata();
        const fileName = storagePath.split('/').pop() || 'download';
        const contentType = metadata.contentType || 'application/octet-stream';

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

        file.createReadStream()
            .on('error', (streamError) => {
                console.error('Storage download stream failed:', streamError.message);
                if (!res.headersSent) {
                    res.status(500).send('Download failed');
                }
            })
            .pipe(res);

    } catch (error) {
        if (error.code === 404) {
            return res.status(404).send('File not found');
        }
        if (error.code === 412 || (error.response && error.response.status === 412)) {
            return res.status(412).send('Firebase Storage permissions not configured. Please re-link your bucket in the Firebase Console.');
        }
        if (error.code === 403 || (error.response && error.response.status === 403)) {
            return res.status(403).send('Google Cloud billing account is disabled. Please re-enable billing in the GCP Console.');
        }
        console.error('Storage Download failed:', error.message);
        res.status(500).send('Download failed');
    }
});

// Firebase Storage File Info Endpoint (must be BEFORE /:userId to avoid route conflict)
app.get('/api/proxy/files/info', async (req, res) => {
    try {
        const storagePath = req.query.path;
        if (!storagePath) return res.status(400).json({ error: 'Missing path' });

        const file = bucket.file(storagePath);
        const [metadata] = await file.getMetadata();
        const fileName = storagePath.split('/').pop() || 'file';
        const originalName = metadata.metadata?.originalName || fileName;

        res.json({
            name: originalName,
            size: metadata.size,
            timeCreated: metadata.timeCreated
        });

    } catch (error) {
        if (error.code === 404) {
            return res.status(404).json({ error: 'File not found' });
        }
        if (error.code === 412 || (error.response && error.response.status === 412)) {
            return res.status(412).json({ error: 'Firebase Storage permissions not configured. Please re-link your bucket in the Firebase Console.' });
        }
        if (error.code === 403 || (error.response && error.response.status === 403)) {
            return res.status(403).json({ error: 'Google Cloud billing account is disabled. Please re-enable billing in the GCP Console.' });
        }
        console.error('File info failed:', error.message);
        res.status(500).json({ error: 'Failed to get file info' });
    }
});

// Firebase Storage List Files Endpoint
app.get('/api/proxy/files/:userId', async (req, res) => {
    try {
        const userId = req.params.userId;
        const prefix = `users/${userId}/`;

        console.log(`Listing storage files for: ${userId}`);

        const [storageFiles] = await bucket.getFiles({ prefix });
        if (!storageFiles.length) return res.json([]);

        const mappedItems = await Promise.all(
            storageFiles
                .filter(file => file.name && !file.name.endsWith('/'))
                .map(async (file) => {
                    const [metadata] = await file.getMetadata();
                    return {
                        name: file.name,
                        size: metadata.size,
                        timeCreated: metadata.timeCreated,
                        downloadUrl: `${req.protocol}://${req.get('host')}/api/proxy/download?path=${encodeURIComponent(file.name)}`,
                        customMetadata: metadata.metadata || {}
                    };
                })
        );

        res.json(mappedItems);

    } catch (error) {
        if (error.code === 412 || (error.response && error.response.status === 412)) {
            return res.status(412).json({ error: 'Firebase Storage permissions not configured. Please re-link your bucket in the Firebase Console.' });
        }
        if (error.code === 403 || (error.response && error.response.status === 403)) {
            return res.status(403).json({ error: 'Google Cloud billing account is disabled. Please re-enable billing in the GCP Console.' });
        }
        console.error('Storage List failed:', error.message);
        res.status(500).json({ error: 'List failed', details: error.message });
    }
});

// Download endpoint
app.get('/download/:shareableLink', async (req, res) => {
    try {
        const file = files[req.params.shareableLink];
        if (!file || file.status !== 'active' || file.expiryDate < new Date()) {
            return res.status(404).json({ error: 'File not found or link expired' });
        }

        // Update download count
        file.downloadCount += 1;

        // Set response headers
        res.setHeader('Content-Type', file.mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
        res.setHeader('X-File-Encrypted', file.isEncrypted ? 'true' : 'false');
        res.setHeader('X-Original-Filename', file.originalFileName);
        res.setHeader('X-Original-Type', file.originalMimeType || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');

        // Send file
        res.send(file.fileData);
    } catch (error) {
        console.error('Error downloading file:', error);
        res.status(500).json({
            error: 'Failed to download file',
            details: error.message
        });
    }
});

// Get user's files (in-memory)
app.get('/api/files/:userId', async (req, res) => {
    try {
        const userFiles = Object.values(files)
            .filter(file => file.userId === req.params.userId && file.status === 'active')
            .sort((a, b) => b.uploadDate - a.uploadDate);

        res.json(userFiles.map(file => ({
            fileName: file.originalFileName,
            fileSize: file.fileSize,
            downloadCount: file.downloadCount,
            uploadDate: file.uploadDate,
            expiryDate: file.expiryDate,
            downloadUrl: `${req.protocol}://${req.get('host')}/download/${file.shareableLink}`,
            status: file.status
        })));
    } catch (error) {
        console.error('Error getting user files:', error);
        res.status(500).json({
            error: 'Failed to get user files',
            details: error.message
        });
    }
});

// Request access endpoint for MFA
app.post('/api/request-access', async (req, res) => {
    try {
        const { email, path } = req.body;
        if (!email || !path) return res.status(400).json({ error: 'Email and path required' });

        // Extract userId from path (users/userId/file)
        const pathParts = path.split('/');
        if (pathParts.length < 2 || pathParts[0] !== 'users') {
            return res.status(400).json({ error: 'Invalid path' });
        }
        const userId = pathParts[1];

        // Get admin (uploader) email
        const userRecord = await admin.auth().getUser(userId);
        const adminEmail = userRecord.email;
        if (!adminEmail) return res.status(404).json({ error: 'Admin email not found' });

        // Generate code
        const code = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

        // Store code
        verificationCodes[path] = { code, userEmail: email, expiresAt };

        // Send email to admin using SendGrid (if enabled)
        if (sendgridEnabled) {
            try {
                const msg = {
                    to: adminEmail,
                    from: 'praneethramisetti9@gmail.com', // Verified sender in SendGrid
                    subject: 'File Access Request',
                    text: `Verification code for file access: ${code}. User ${email} is requesting access to ${path}`
                };
                await sgMail.send(msg);
            } catch (emailError) {
                console.error('Error sending email to admin:', emailError);
                // Fallback to logging
                console.log(`ADMIN CODE for ${adminEmail}: ${code} (User ${email} requesting access to ${path})`);
            }
        } else {
            console.log(`ADMIN CODE for ${adminEmail}: ${code} (User ${email} requesting access to ${path})`);
        }

        res.json({ message: 'Access request sent to admin. Please contact the file owner for the verification code.' });
    } catch (error) {
        console.error('Error requesting access:', error);
        res.status(500).json({ error: 'Failed to request access' });
    }
});

// Verify code endpoint
app.post('/api/verify-code', (req, res) => {
    try {
        const { code, path } = req.body;
        if (!code || !path) return res.status(400).json({ error: 'Code and path required' });

        const stored = verificationCodes[path];
        if (!stored || stored.code !== code || Date.now() > stored.expiresAt) {
            return res.status(400).json({ error: 'Invalid or expired code' });
        }

        // Code is valid, remove it
        delete verificationCodes[path];

        res.json({ valid: true });
    } catch (error) {
        console.error('Error verifying code:', error);
        res.status(500).json({ error: 'Failed to verify code' });
    }
});

// The following endpoints are commented out because they require MongoDB
/*
app.get('/api/test-db', async (req, res) => { ... });
app.post('/api/track-download', async (req, res) => { ... });
app.get('/api/download-history/:userId', async (req, res) => { ... });
app.get('/api/file/:shareableLink', async (req, res) => { ... });
*/

const PORT = process.env.PORT || 3000;

// Global Error Handler
app.use((err, req, res, next) => {
    console.error('[SERVER ERROR]', err);
    res.status(500).json({ error: 'Internal Server Error', details: err.message });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
