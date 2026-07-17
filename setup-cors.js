const admin = require('firebase-admin');
const { Storage } = require('@google-cloud/storage');

// Initialize Firebase Admin with your service account
const serviceAccount = require('./ServiceAccountKey.json');
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  storageBucket: 'file-storage-3d883.appspot.com'
});

// Create a new storage instance
const storage = new Storage({
  credentials: serviceAccount,
  projectId: 'file-storage-3d883'
});

const bucketName = 'file-storage-3d883.appspot.com';
const bucket = storage.bucket(bucketName);

async function setCorsConfiguration() {
  try {
    await bucket.setCorsConfiguration([
      {
        origin: ['http://localhost:3000', 'http://localhost:5000', 'http://localhost:5500', 'https://file-storage-3d883.web.app'],
        method: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        responseHeader: ['Content-Type', 'Authorization', 'Content-Length', 'User-Agent', 'x-goog-*', 'x-goog-resumable'],
        maxAgeSeconds: 3600
      }
    ]);
    console.log('CORS configuration updated successfully');
  } catch (error) {
    console.error('Error updating CORS configuration:', error);
  }
}

// Run the CORS configuration update
setCorsConfiguration(); 