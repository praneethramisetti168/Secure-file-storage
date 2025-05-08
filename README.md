# Secure File Vault

A secure file storage and sharing application with client-side encryption, built using Node.js, Express, and MongoDB.

## Features

### Security
- Client-side AES-GCM encryption
- Secure password-based key derivation (PBKDF2)
- Unique salt for each file
- Chunk-based encryption for large files
- No server-side decryption capability

### File Management
- Upload and encrypt files
- Download and decrypt files
- Automatic file type detection
- Support for all file types
- File expiration system
- Download tracking
- Share encrypted files via links

### User Experience
- Modern, responsive UI
- Drag-and-drop file upload
- Progress indicators for encryption/decryption
- Password strength validation
- File history and management
- Detailed error messages

## Technical Details

### Encryption Process
1. Files are split into 1MB chunks
2. Each file gets a unique 16-byte salt
3. Password is used with PBKDF2 to derive encryption key
4. Each chunk is encrypted with AES-GCM using:
   - 256-bit key
   - 12-byte IV (unique per chunk)
   - Authentication tag for integrity

### Security Features
- All encryption/decryption happens in the browser
- Server never sees unencrypted data
- Encrypted files are stored with:
  - Original filename (for reference)
  - Original MIME type
  - Encryption status
  - File metadata

### File Structure
Encrypted files contain:
- 16-byte salt (start of file)
- Encrypted chunks, each containing:
  - 12-byte IV
  - Encrypted data
  - Authentication tag

## Setup

### Prerequisites
- Node.js (v14 or higher)
- MongoDB
- Modern web browser with Web Crypto API support

### Installation
1. Clone the repository
```bash
git clone [repository-url]
cd secure-file-storage
```

2. Install dependencies
```bash
npm install
```

3. Configure environment variables
```bash
cp .env.example .env
# Edit .env with your settings
```

4. Start the server
```bash
npm start
```

### Environment Variables
- `PORT`: Server port (default: 3000)
- `MONGODB_URI`: MongoDB connection string
- `FILE_EXPIRY_DAYS`: Days until file links expire (default: 7)

## Usage

1. **Upload & Encrypt**
   - Select or drag-and-drop a file
   - Enter an encryption password (min 10 characters)
   - Click "Encrypt & Upload"
   - Share the generated link

2. **Download & Decrypt**
   - Click the download link
   - Enter the correct password
   - File is decrypted in the browser
   - Original file is saved to your device

## Security Considerations

- Use strong passwords (minimum 10 characters)
- Keep encryption passwords secure
- Links expire after the configured time
- Files are encrypted even in storage
- No password recovery - lost passwords cannot decrypt files

## Technical Stack

- **Frontend**:
  - HTML5/CSS3/JavaScript
  - Web Crypto API
  - Tailwind CSS
  - Font Awesome icons

- **Backend**:
  - Node.js
  - Express
  - MongoDB
  - Multer (file handling)

## License

[Your chosen license]

## Contributing

[Your contribution guidelines]

## Support

[Your support information] 