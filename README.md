# 🔐 Secure File Storage & Sharing on Cloud

A full-stack web application for **end-to-end encrypted file storage and secure sharing** built on Firebase. Files are encrypted **client-side** using AES-256-GCM before ever leaving the browser, ensuring even the server never sees your plaintext data.

🌐 **Live Demo**: [https://file-storage-3d883.web.app](https://file-storage-3d883.web.app)

---

## 📋 Table of Contents

- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [Architecture](#-architecture)
- [How Encryption Works](#-how-encryption-works)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [API Reference](#-api-reference)
- [Firebase Configuration](#-firebase-configuration)
- [Deployment](#-deployment)
- [Security](#-security)

---

## ✨ Features

### 🔐 Authentication
- **Google Sign-In** via Firebase Auth (OAuth 2.0)
- **Phone Number OTP** login with reCAPTCHA verification
- **TOTP Multi-Factor Authentication** (Google Authenticator / Authy) with QR code setup
- **Auto logout** after 5 minutes of inactivity

### 📁 File Management
- **Client-side AES-256-GCM encryption** — files are encrypted in the browser before upload
- **PBKDF2 key derivation** with random 16-byte salt (100,000 iterations, SHA-256)
- **Chunked encryption** — large files split into 1MB chunks, each encrypted with a unique IV
- Upload encrypted files to **Firebase Storage** (up to 100MB)
- View and manage all your uploaded encrypted files
- Download and decrypt files directly in the browser

### 🔗 Secure Sharing
- Generate **shareable links** for any encrypted file
- **Email verification gate** — recipient must verify with a 6-digit code before downloading
- Code sent to the file owner's email via **SendGrid**
- Verification codes expire after **10 minutes**
- Share links via **Gmail** or **WhatsApp** directly from the dashboard

### 🛡️ Security
- Zero-knowledge architecture — server never handles plaintext files
- User-scoped Firebase Storage rules — only owners can write to their folder
- Firebase ID token verification on every upload
- CORS configured for specific allowed origins only
- Global error handler with specific Firebase 412 / 403 error messages

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | HTML5, Vanilla CSS, Vanilla JavaScript |
| **Backend** | Node.js, Express.js 5 |
| **Authentication** | Firebase Auth (Google, Phone, TOTP MFA) |
| **Storage** | Firebase Storage (Google Cloud Storage) |
| **Database** | Cloud Firestore |
| **Email** | SendGrid (`@sendgrid/mail`) |
| **Encryption** | Web Crypto API — AES-256-GCM + PBKDF2 |
| **File Upload** | Multer (memory storage, 100MB limit) |
| **Hosting** | Firebase Hosting |
| **Backend Hosting** | Google Cloud Run |
| **Fonts & Icons** | Google Fonts (Inter), Font Awesome 6 |

---

## 🏗 Architecture

```
┌──────────────────────────────────────────────────────┐
│                     Browser                          │
│                                                      │
│  ┌─────────────┐    AES-256-GCM     ┌─────────────┐ │
│  │  Plain File │ ────────────────▶  │ Encrypted   │ │
│  │             │   (PBKDF2 key)     │   Blob      │ │
│  └─────────────┘                   └──────┬──────┘ │
└─────────────────────────────────────────────────────-┘
                                            │ HTTPS POST
                                            ▼
┌──────────────────────────────────────────────────────┐
│              Node.js / Express Backend               │
│                                                      │
│   • Verifies Firebase ID Token                       │
│   • Validates userId matches token                   │
│   • Proxies encrypted blob → Firebase Storage        │
│   • Sends email via SendGrid (MFA file sharing)      │
└──────────────────────────┬───────────────────────────┘
                           │
          ┌────────────────┴────────────────┐
          ▼                                 ▼
┌──────────────────┐              ┌──────────────────┐
│  Firebase Storage│              │  Firebase Auth   │
│  (Encrypted      │              │  (Google / Phone │
│   files only)    │              │   / TOTP MFA)    │
└──────────────────┘              └──────────────────┘
```

---

## 🔑 How Encryption Works

All encryption/decryption happens **entirely in the browser** using the native [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API).

### Encryption (Upload)
1. User selects a file and enters a password (min 10 characters)
2. A random **16-byte salt** is generated
3. **PBKDF2** derives an AES-256-GCM key from the password + salt (100,000 iterations)
4. The file is split into **1MB chunks**
5. Each chunk is encrypted with a unique **12-byte random IV**
6. Chunks are framed: `[4-byte length][12-byte IV][ciphertext]`
7. Final binary layout: `[16-byte salt][framed chunk 1][framed chunk 2]...`
8. The encrypted blob is uploaded to Firebase Storage via the backend proxy

### Decryption (Download)
1. The encrypted blob is downloaded from Firebase Storage
2. Salt is extracted from the first 16 bytes
3. PBKDF2 re-derives the key using the user's password + extracted salt
4. Each framed chunk is parsed and decrypted using its embedded IV
5. Decrypted chunks are combined and offered as a file download

> ⚠️ **If you lose your password, the file cannot be recovered.** There is no server-side key escrow.

---

## 📁 Project Structure

```
secure-file-storage/
│
├── public/                     # Frontend (Firebase Hosting)
│   ├── index.html              # Landing page
│   ├── auth.html               # Login page (Google, Phone OTP, TOTP MFA)
│   ├── auth.css                # Auth page styles
│   ├── dashboard.html          # Main dashboard (upload, file list)
│   ├── dashboard.css           # Dashboard styles
│   ├── share.html              # Shared file access page (email verification)
│   ├── script.js               # Core: encryption, upload, download, decrypt logic
│   ├── config.js               # API base URL resolver (local vs production)
│   └── style.css               # Global styles
│
├── models/
│   └── FileDownload.js         # Mongoose schema (commented out — not used in prod)
│
├── functions/
│   └── index.js                # Firebase Cloud Functions (scaffolded, unused)
│
├── server.js                   # Express backend (proxy, auth, email, MFA codes)
├── package.json                # Backend dependencies
├── firebase.json               # Firebase project configuration
├── firestore.rules             # Firestore security rules
├── storage.rules               # Firebase Storage security rules
├── firestore.indexes.json      # Firestore indexes
├── database.rules.json         # Firebase Realtime Database rules
├── apphosting.yaml             # Cloud Run configuration
├── cors.json                   # CORS config for Firebase Storage bucket
└── .gitignore                  # Excludes secrets, uploads, logs, node_modules
```

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) v18+
- [Firebase CLI](https://firebase.google.com/docs/cli) (`npm install -g firebase-tools`)
- A Firebase project with **Auth**, **Storage**, and **Firestore** enabled
- A [SendGrid](https://sendgrid.com/) account with a verified sender email

### 1. Clone the repository

```bash
git clone https://github.com/praneethramisetti168/Secure-file-storage.git
cd Secure-file-storage
```

### 2. Install dependencies

```bash
npm install
```

### 3. Set up environment variables

Create a `.env` file in the project root:

```env
SENDGRID_API_KEY=SG.your_actual_sendgrid_api_key
PORT=3000
```

### 4. Add Firebase Service Account

Download your Firebase service account key from:
**Firebase Console → Project Settings → Service Accounts → Generate new private key**

Save it as `ServiceAccountKey.json` in the project root.

> ⚠️ **Never commit this file.** It is already in `.gitignore`.

### 5. Run locally

```bash
node server.js
```

The app will be available at **[http://localhost:3000](http://localhost:3000)**

---

## 🔧 Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `SENDGRID_API_KEY` | SendGrid API key (must start with `SG.`) | Yes |
| `PORT` | Port for the Express server | No (default: 3000) |

---

## 📡 API Reference

All API endpoints are served by the Express backend (`server.js`).

### File Upload
```
POST /api/proxy/upload
Authorization: Bearer <Firebase ID Token>
Content-Type: multipart/form-data

Fields:
  file       - Encrypted file blob
  fileName   - Filename (e.g. "document.pdf.encrypted")
  userId     - Firebase user UID

Response: { message, downloadUrl, shareUrl, fileId, originalMetadata }
```

### List User Files
```
GET /api/proxy/files/:userId

Response: [ { name, size, timeCreated, downloadUrl, customMetadata } ]
```

### Get File Info
```
GET /api/proxy/files/info?path=<storage_path>

Response: { name, size, timeCreated }
```

### Download File
```
GET /api/proxy/download?path=<storage_path>

Response: Binary file stream
```

### Request File Access (MFA Sharing)
```
POST /api/request-access
Body: { email, path }

Sends a 6-digit code to the file owner's email.
Response: { message }
```

### Verify Access Code
```
POST /api/verify-code
Body: { code, path }

Response: { valid: true }
```

---

## 🔥 Firebase Configuration

### Storage Rules
Users can only write to their own folder. Public read is enabled for shareable links.

```javascript
match /users/{userId}/{fileName} {
  allow read: if true;
  allow write: if request.auth != null
              && request.auth.uid == userId
              && request.resource.size < 100 * 1024 * 1024; // 100MB
  allow delete: if request.auth != null && request.auth.uid == userId;
}
```

### Firestore Rules
Authenticated users can read and write their own data.

```javascript
match /{document=**} {
  allow read, write: if request.auth != null;
}
```

### Allowed CORS Origins
```
https://file-storage-3d883.web.app
https://file-storage-3d883.firebaseapp.com
http://localhost:3000
```

---

## 🚢 Deployment

### Frontend — Firebase Hosting

```bash
firebase deploy --only hosting
```

### Storage & Firestore Rules

```bash
firebase deploy --only "storage,firestore:rules"
```

### Backend — Google Cloud Run

```bash
gcloud run deploy secure-file-storage-backend \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated
```

The backend URL is pre-configured in `public/config.js`:
```
https://secure-file-storage-backend-336346895906.asia-south1.run.app
```

---

## 🔒 Security

| Measure | Details |
|---------|---------|
| **Client-side encryption** | AES-256-GCM — server never sees plaintext |
| **Key derivation** | PBKDF2, 100,000 iterations, SHA-256, unique salt per file |
| **Auth verification** | Firebase ID token verified server-side on every upload |
| **User isolation** | Storage rules enforce `uid == userId` — no cross-user access |
| **MFA support** | TOTP (Google Authenticator) for login; email OTP for file sharing |
| **Auto logout** | Session expires after 5 minutes of inactivity |
| **CORS** | Restricted to specific allowed origins |
| **Secrets** | `.env` and `ServiceAccountKey.json` excluded from git |

---

## 📸 Pages

| Page | URL | Description |
|------|-----|-------------|
| Landing | `/` | App introduction and login button |
| Login | `/auth.html` | Google, Phone OTP, TOTP MFA login |
| Dashboard | `/dashboard.html` | Upload, encrypt, manage files |
| Share | `/share.html?path=...` | Email-verified file download for recipients |

---

## 👤 Author

**Praneeth Ramisetti**
- GitHub: [@praneethramisetti168](https://github.com/praneethramisetti168)

---

## 📄 License

This project is licensed under the **ISC License**.