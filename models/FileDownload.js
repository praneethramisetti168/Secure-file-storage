// const mongoose = require('mongoose');
// const crypto = require('crypto');

// // MongoDB connection options
// const options = {
//     useNewUrlParser: true,
//     useUnifiedTopology: true,
//     serverSelectionTimeoutMS: 5000,
//     socketTimeoutMS: 45000,
// };

// // MongoDB connection string
// const MONGODB_URI = 'mongodb://127.0.0.1:27017/secure-file-storage';

// // MongoDB connection
// mongoose.connect(MONGODB_URI, options)
//     .then(() => {
//         console.log('Successfully connected to MongoDB at:', MONGODB_URI);
//     })
//     .catch((err) => {
//         console.error('MongoDB connection error:', err);
//         console.log('Please make sure MongoDB is installed and running on your system.');
//         console.log('You can download MongoDB from: https://www.mongodb.com/try/download/community');
//         process.exit(1); // Exit if cannot connect to database
//     });

// // Handle connection events
// mongoose.connection.on('error', (err) => {
//     console.error('MongoDB connection error:', err);
// });

// mongoose.connection.on('disconnected', () => {
//     console.log('MongoDB disconnected');
// });

// // File Download Schema
// const fileDownloadSchema = new mongoose.Schema({
//     userId: {
//         type: String,
//         required: true,
//         index: true // Add index for better query performance
//     },
//     fileName: {
//         type: String,
//         required: true
//     },
//     originalFileName: {
//         type: String,
//         required: true
//     },
//     fileData: {
//         type: Buffer,
//         required: true
//     },
//     mimeType: {
//         type: String,
//         required: true
//     },
//     fileSize: {
//         type: Number,
//         required: true
//     },
//     downloadIP: {
//         type: String
//     },
//     shareableLink: {
//         type: String,
//         unique: true,
//         default: () => crypto.randomBytes(32).toString('hex')
//     },
//     downloadCount: {
//         type: Number,
//         default: 0
//     },
//     isEncrypted: {
//         type: Boolean,
//         default: true
//     },
//     uploadDate: {
//         type: Date,
//         default: Date.now,
//         index: true // Add index for better query performance
//     },
//     expiryDate: {
//         type: Date,
//         default: () => new Date(+new Date() + 7*24*60*60*1000) // 7 days from now
//     },
//     status: {
//         type: String,
//         enum: ['active', 'expired', 'deleted'],
//         default: 'active'
//     }
// });

// // Add indexes
// fileDownloadSchema.index({ userId: 1, uploadDate: -1 });
// fileDownloadSchema.index({ shareableLink: 1 });

// // Method to generate download URL
// fileDownloadSchema.methods.getDownloadUrl = function(baseUrl) {
//     return `${baseUrl}/download/${this.shareableLink}`;
// };

// // Pre-save middleware to check file size
// fileDownloadSchema.pre('save', function(next) {
//     if (this.fileData && this.fileData.length > 100 * 1024 * 1024) { // 100MB limit
//         next(new Error('File size exceeds 100MB limit'));
//     } else {
//         next();
//     }
// });

// const FileDownload = mongoose.model('FileDownload', fileDownloadSchema);

// module.exports = FileDownload; 
