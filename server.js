const express = require('express');
const cors = require('cors');
const multer = require('multer');
const FileDownload = require('./models/FileDownload');
const app = express();

// CORS configuration
const corsOptions = {
    origin: '*', // Allow all origins during development
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
};

// Middleware
app.use(cors(corsOptions));
app.use(express.json());

// Configure multer for memory storage
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 100 * 1024 * 1024 // 100MB limit
    }
});

// Test endpoint to verify MongoDB connection and data storage
app.get('/api/test-db', async (req, res) => {
    try {
        // Create a test record with all required fields
        const testRecord = new FileDownload({
            userId: 'test-user-' + Date.now(),
            fileName: 'test-file.txt',
            originalFileName: 'test-file.txt',
            fileSize: 1024,
            downloadIP: '127.0.0.1',
            mimeType: 'text/plain',
            fileData: Buffer.from('Test file content'),
            isEncrypted: false
        });

        // Save the test record
        const savedRecord = await testRecord.save();
        console.log('Test record saved:', savedRecord);

        // Retrieve the record
        const retrievedRecord = await FileDownload.findById(savedRecord._id);
        console.log('Test record retrieved:', retrievedRecord);

        // Delete the test record
        await FileDownload.deleteOne({ _id: savedRecord._id });
        console.log('Test record deleted');

        res.json({
            success: true,
            message: 'MongoDB test successful',
            savedRecord,
            retrievedRecord
        });
    } catch (error) {
        console.error('MongoDB test failed:', error);
        res.status(500).json({
            success: false,
            error: error.message,
            stack: error.stack
        });
    }
});

// Track file download
app.post('/api/track-download', async (req, res) => {
    try {
        console.log('Received download tracking request:', req.body);
        
        const {
            userId,
            fileName,
            originalFileName,
            fileSize,
            downloadIP
        } = req.body;

        // Validate required fields
        if (!userId || !fileName || !originalFileName || !fileSize) {
            console.error('Missing required fields:', { userId, fileName, originalFileName, fileSize });
            return res.status(400).json({ error: 'Missing required fields' });
        }

        console.log('Creating new download record...');
        const downloadRecord = new FileDownload({
            userId,
            fileName,
            originalFileName,
            fileSize,
            downloadIP
        });

        console.log('Saving download record to MongoDB...');
        const savedRecord = await downloadRecord.save();
        console.log('Download record saved successfully:', savedRecord);
        
        res.status(200).json({ 
            message: 'Download tracked successfully',
            record: savedRecord
        });
    } catch (error) {
        console.error('Error tracking download:', error);
        res.status(500).json({ 
            error: 'Failed to track download',
            details: error.message
        });
    }
});

// Get user's download history
app.get('/api/download-history/:userId', async (req, res) => {
    try {
        console.log('Fetching download history for user:', req.params.userId);
        
        const downloads = await FileDownload.find({ userId: req.params.userId })
            .sort({ downloadDate: -1 });
            
        console.log(`Found ${downloads.length} downloads for user`);
        res.status(200).json(downloads);
    } catch (error) {
        console.error('Error fetching download history:', error);
        res.status(500).json({ 
            error: 'Failed to fetch download history',
            details: error.message
        });
    }
});

// Add this function to clean filenames
function cleanFileName(fileName) {
    // Remove any existing .encrypted extensions
    while (fileName.toLowerCase().includes('.encrypted')) {
        fileName = fileName.replace(/\.encrypted/i, '');
    }
    return fileName;
}

// Upload endpoint
app.post('/api/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            console.error('No file in request');
            return res.status(400).json({ error: 'No file uploaded' });
        }

        console.log('File upload details:', {
            originalname: req.file.originalname,
            mimetype: req.file.mimetype,
            size: req.file.size,
            encoding: req.file.encoding,
            buffer_length: req.file.buffer.length
        });

        if (!req.body.userId) {
            console.error('No userId provided');
            return res.status(400).json({ error: 'No userId provided' });
        }

        try {
            // Clean the filename
            const cleanedFileName = cleanFileName(req.file.originalname);
            
            const fileDownload = new FileDownload({
                userId: req.body.userId,
                fileName: cleanedFileName + '.encrypted',
                originalFileName: cleanedFileName,
                fileData: req.file.buffer,
                mimeType: 'application/octet-stream',
                originalMimeType: req.file.mimetype,
                fileSize: req.file.size,
                downloadIP: req.ip,
                isEncrypted: true
            });

            console.log('Created FileDownload object:', {
                fileName: fileDownload.fileName,
                originalFileName: fileDownload.originalFileName,
                fileSize: fileDownload.fileSize,
                mimeType: fileDownload.mimeType,
                isEncrypted: fileDownload.isEncrypted
            });

            const savedFile = await fileDownload.save();
            console.log('File saved successfully with ID:', savedFile._id);

            const downloadUrl = fileDownload.getDownloadUrl(req.protocol + '://' + req.get('host'));
            console.log('Generated download URL:', downloadUrl);

            res.status(200).json({
                message: 'File uploaded successfully',
                downloadUrl,
                fileId: savedFile._id,
                expiryDate: savedFile.expiryDate,
                isEncrypted: true
            });
        } catch (dbError) {
            console.error('Database error:', dbError);
            throw dbError;
        }
    } catch (error) {
        console.error('Error uploading file:', error);
        res.status(500).json({
            error: 'Failed to upload file',
            details: error.message
        });
    }
});

// Download endpoint
app.get('/download/:shareableLink', async (req, res) => {
    try {
        const file = await FileDownload.findOne({ 
            shareableLink: req.params.shareableLink,
            status: 'active',
            expiryDate: { $gt: new Date() }
        });

        if (!file) {
            return res.status(404).json({ error: 'File not found or link expired' });
        }

        // Update download count
        file.downloadCount += 1;
        await file.save();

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

// Get file info
app.get('/api/file/:shareableLink', async (req, res) => {
    try {
        const file = await FileDownload.findOne({ 
            shareableLink: req.params.shareableLink,
            status: 'active'
        }).select('-fileData'); // Exclude file data from response

        if (!file) {
            return res.status(404).json({ error: 'File not found' });
        }

        res.json({
            fileName: file.originalFileName,
            fileSize: file.fileSize,
            downloadCount: file.downloadCount,
            uploadDate: file.uploadDate,
            expiryDate: file.expiryDate,
            status: file.status
        });
    } catch (error) {
        console.error('Error getting file info:', error);
        res.status(500).json({
            error: 'Failed to get file info',
            details: error.message
        });
    }
});

// Get user's files
app.get('/api/files/:userId', async (req, res) => {
    try {
        const files = await FileDownload.find({ 
            userId: req.params.userId,
            status: 'active'
        }).select('-fileData').sort({ uploadDate: -1 });

        res.json(files.map(file => ({
            fileName: file.originalFileName,
            fileSize: file.fileSize,
            downloadCount: file.downloadCount,
            uploadDate: file.uploadDate,
            expiryDate: file.expiryDate,
            downloadUrl: file.getDownloadUrl(req.protocol + '://' + req.get('host')),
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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
