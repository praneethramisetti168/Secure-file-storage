let selectedFile = null;
const apiUrl = window.apiUrl ? window.apiUrl : (path) => path;

// File selection
document.getElementById("fileInput").addEventListener("change", (e) => {
    selectedFile = e.target.files[0];
    if (selectedFile) {
        console.log(`Processing file: ${selectedFile.name}, Size: ${selectedFile.size} bytes`);
    }
});

// Generate a random salt
function generateSalt() {
    const salt = new Uint8Array(16);
    window.crypto.getRandomValues(salt);
    console.log("Generated random salt:", Array.from(salt));
    return salt;
}

// Derive key using PBKDF2
async function deriveKey(password, salt) {
    console.log("Deriving key with PBKDF2...");
    const encoder = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
        'raw',
        encoder.encode(password),
        'PBKDF2',
        false,
        ['deriveBits', 'deriveKey']
    );
    const key = await window.crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt: salt,
            iterations: 100000,
            hash: 'SHA-256'
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
    console.log("Key derived with PBKDF2 and salt:", Array.from(salt));
    return key;
}

// Encrypt a chunk using AES-GCM
async function encryptChunk(chunk, key, index) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    console.log(`Encrypting chunk ${index + 1}: IV size: ${iv.length}, Chunk size: ${chunk.byteLength}`);
    const encrypted = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        chunk
    );
    const result = new Uint8Array(iv.length + encrypted.byteLength);
    result.set(iv, 0);
    result.set(new Uint8Array(encrypted), iv.length);
    console.log(`Encrypted chunk ${index + 1}: Total size: ${result.length}`);
    return result;
}

// Decrypt a chunk using AES-GCM
async function decryptChunk(encryptedChunk, key, index) {
    if (encryptedChunk.length <= 12) throw new Error("Invalid chunk: too small");
    const iv = encryptedChunk.slice(0, 12);
    const data = encryptedChunk.slice(12);
    console.log(`Decrypting chunk ${index + 1}: IV size: ${iv.length}, Data size: ${data.length}`);
    const decrypted = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        data
    );
    console.log(`Successfully decrypted chunk ${index + 1}: Size: ${decrypted.byteLength}`);
    return decrypted;
}

// Encrypt file and upload to Firebase Storage
async function encryptFile() {
    try {
        const user = window.auth.currentUser;
        if (!user) {
            alert("Please login first!");
            window.location.href = "auth.html";
            return;
        }
        const password = document.getElementById("password").value;
        if (!selectedFile || password.length < 10) {
            alert("Please choose a file and enter a password (min 10 characters).");
            return;
        }
        console.log(`Processing file: ${selectedFile.name}, Size: ${selectedFile.size} bytes`);
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Encrypting file...";
        downloadLink.classList.remove("hidden");

        // Generate salt and derive key
        const salt = generateSalt();
        const key = await deriveKey(password, salt);

        // Read file as array buffer
        const arrayBuffer = await selectedFile.arrayBuffer();
        console.log("Read file as array buffer, size:", arrayBuffer.byteLength);

        // Split into chunks of 1MB
        const chunkSize = 1024 * 1024;
        const chunks = [];
        for (let i = 0; i < arrayBuffer.byteLength; i += chunkSize) {
            const chunk = arrayBuffer.slice(i, i + chunkSize);
            chunks.push(chunk);
            console.log(`Processing chunk ${chunks.length}: Size: ${chunk.byteLength} bytes`);
        }
        console.log(`Total chunks: ${chunks.length}`);

        // Encrypt each chunk, prefixing each with a 4-byte length header (ciphertext length), followed by 12-byte IV + ciphertext
        const encryptedChunks = [];
        const lengthHeaders = [];
        for (let i = 0; i < chunks.length; i++) {
            const encryptedChunk = await encryptChunk(chunks[i], key, i); // returns Uint8Array(12 + ciphertextLen)
            encryptedChunks.push(encryptedChunk);
            const cipherLen = encryptedChunk.length; // includes IV+ciphertext
            const header = new Uint8Array(4);
            const view = new DataView(header.buffer);
            view.setUint32(0, cipherLen, false); // big-endian length of (IV+ciphertext)
            lengthHeaders.push(header);
            const progress = Math.round(((i + 1) / chunks.length) * 100);
            downloadLink.textContent = `Encrypting: ${progress}%`;
        }

        // Combine salt + [ (len|IV|ciphertext) ... ]
        const totalLength = salt.length + lengthHeaders.reduce((a, h) => a + h.length, 0) + encryptedChunks.reduce((acc, chunk) => acc + chunk.length, 0);
        const combinedData = new Uint8Array(totalLength);
        combinedData.set(salt, 0);
        let offset = salt.length;
        for (let i = 0; i < encryptedChunks.length; i++) {
            combinedData.set(lengthHeaders[i], offset); // 4-byte length
            offset += lengthHeaders[i].length;
            combinedData.set(encryptedChunks[i], offset); // IV + ciphertext
            offset += encryptedChunks[i].length;
        }
        console.log("All chunks combined with salt, total size:", combinedData.length);

        // Create blob from encrypted data
        const blob = new Blob([combinedData], { type: 'application/octet-stream' });
        console.log("Created encrypted blob, size:", blob.size);

        // Upload to Firebase Storage
        await uploadToFirebase(blob, selectedFile.name);

        // Create local download link for verification
        const url = URL.createObjectURL(blob);
        downloadLink.href = url;
        downloadLink.download = selectedFile.name + ".encrypted";
        downloadLink.textContent = "Download Encrypted File";
        downloadLink.style.display = "block";
        downloadLink.onclick = () => setTimeout(() => URL.revokeObjectURL(url), 1000);

        // Refresh file list
        await displayUserFiles();
    } catch (error) {
        console.error('Error in encryption process:', error);
        alert('Error encrypting file: ' + error.message);
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Error occurred";
        downloadLink.classList.remove("hidden");
    }
}

// Upload encrypted file via Proxy to Firebase Storage
async function uploadToFirebase(encryptedBlob, fileName) {
    try {
        const user = window.auth.currentUser;
        if (!user) {
            alert("Please login first!");
            window.location.href = "auth.html";
            return;
        }
        console.log('Starting proxy upload process...');
        console.log('File size:', encryptedBlob.size, 'bytes');

        // Get ID Token
        const idToken = await user.getIdToken();

        const uploadData = new FormData();
        // Append fields BEFORE file for Multer compatibility
        uploadData.append('fileName', fileName + '.encrypted');
        uploadData.append('userId', user.uid);
        uploadData.append('file', encryptedBlob, fileName + '.encrypted');

        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Uploading via Proxy...";
        downloadLink.classList.remove("hidden");

        const response = await fetch(apiUrl('/api/proxy/upload'), {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${idToken}`
            },
            body: uploadData
        });

        if (!response.ok) {
            const errorText = await response.text();
            let message = 'Upload failed';
            try {
                const errorData = JSON.parse(errorText);
                message = errorData.error || message;
            } catch (parseError) {
                if (errorText.trim()) message = errorText;
            }
            throw new Error(message);
        }

        const data = await response.json();
        console.log('Upload successful:', data);

        const filePath = data.fileId || `users/${user.uid}/${fileName}.encrypted`;
        const shareUrl = `${window.location.origin}/share.html?path=${encodeURIComponent(filePath)}`;
        showShareLink(shareUrl);
        alert(`File uploaded successfully!\nShareable link: ${shareUrl}`);

        // Refresh file list
        await displayUserFiles();

    } catch (error) {
        console.error('Error uploading file:', error);
        alert('Error uploading file: ' + error.message);
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Upload failed";
        downloadLink.style.color = "#f87171"; // red
    }
}

// Decrypt file selected from user's computer
async function decryptFile() {
    try {
        const user = window.auth.currentUser;
        if (!user) {
            alert("Please login first!");
            window.location.href = "auth.html";
            return;
        }
        if (!selectedFile) {
            alert("Please choose a file to decrypt!");
            return;
        }
        const originalFileName = getCleanFileName(selectedFile.name);
        console.log(`File to decrypt: ${originalFileName}, Size: ${selectedFile.size} bytes`);
        const password = document.getElementById("password").value;
        if (password.length < 10) {
            alert("Please enter the encryption password (min 10 characters)");
            return;
        }
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Reading encrypted file...";
        downloadLink.classList.remove("hidden");

        // Read the encrypted file
        const arrayBuffer = await selectedFile.arrayBuffer();
        if (!isValidEncryptedFile(arrayBuffer)) {
            throw new Error("Invalid encrypted file format. Please select a properly encrypted file.");
        }
        console.log("Read encrypted file, size:", arrayBuffer.byteLength);

        const salt = new Uint8Array(arrayBuffer.slice(0, 16));
        const encryptedData = new Uint8Array(arrayBuffer.slice(16));
        console.log("Extracted salt and encrypted data:", { salt: Array.from(salt), encryptedSize: encryptedData.length });

        const key = await deriveKey(password, salt);

        // Parse framed chunks: [4-byte length][12-byte IV + ciphertext]
        const chunks = [];
        let offset = 0;
        const dataView = new DataView(encryptedData.buffer, encryptedData.byteOffset, encryptedData.byteLength);
        while (offset + 4 <= encryptedData.length) {
            const len = dataView.getUint32(offset, false); // big-endian
            offset += 4;
            if (len < 12 || offset + len > encryptedData.length) {
                throw new Error("Invalid encrypted data format (bad chunk length)");
            }
            const chunk = encryptedData.slice(offset, offset + len);
            chunks.push(chunk);
            console.log(`Decrypting chunk ${chunks.length}: Size: ${chunk.length} bytes`);
            offset += len;
        }
        if (chunks.length === 0) throw new Error("No chunks found in encrypted data");
        console.log(`Total chunks to decrypt: ${chunks.length}`);

        // Decrypt chunks
        const decryptedChunks = [];
        for (let i = 0; i < chunks.length; i++) {
            downloadLink.textContent = `Decrypting: ${Math.round(((i + 1) / chunks.length) * 100)}%`;
            const decryptedChunk = await decryptChunk(chunks[i], key, i);
            decryptedChunks.push(new Uint8Array(decryptedChunk));
        }

        // Combine decrypted chunks
        const totalSize = decryptedChunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
        const combinedData = new Uint8Array(totalSize);
        let position = 0;
        for (const chunk of decryptedChunks) {
            combinedData.set(chunk, position);
            position += chunk.byteLength;
        }
        console.log("Preparing decrypted file:", { name: originalFileName, size: combinedData.length });

        // Create and download the decrypted file
        const decryptedBlob = new Blob([combinedData], { type: getMimeType(originalFileName.split('.').pop().toLowerCase()) });
        const url = URL.createObjectURL(decryptedBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = originalFileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        downloadLink.textContent = "File decrypted and downloaded successfully!";
        downloadLink.classList.remove("text-red-500");
    } catch (error) {
        console.error("Decryption failed:", error);
        alert("Decryption failed: " + error.message);
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Decryption failed";
        downloadLink.classList.add("text-red-500");
        downloadLink.style.cursor = "not-allowed";
    }
}

// Download and decrypt file from Firebase Storage
async function downloadAndDecrypt(downloadUrl, originalFileName) {
    try {
        const password = document.getElementById("password").value;
        if (password.length < 10) {
            alert("Please enter the encryption password (min 10 characters)");
            return;
        }
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Downloading encrypted file...";
        downloadLink.classList.remove("hidden");

        // Download the encrypted file
        const response = await fetch(downloadUrl);
        if (!response.ok) throw new Error(`Failed to download file: ${response.status} ${response.statusText}`);
        const encryptedBlob = await response.blob();
        const arrayBuffer = await encryptedBlob.arrayBuffer();
        if (arrayBuffer.byteLength < 16) throw new Error("Invalid encrypted file: file is too small");

        // Extract salt and encrypted data
        const salt = new Uint8Array(arrayBuffer.slice(0, 16));
        const encryptedData = new Uint8Array(arrayBuffer.slice(16));
        console.log("Downloaded encrypted file, size:", arrayBuffer.byteLength);
        console.log("Extracted salt and encrypted data:", { salt: Array.from(salt), encryptedSize: encryptedData.length });

        const key = await deriveKey(password, salt);

        // Parse framed chunks: [4-byte length][12-byte IV + ciphertext]
        const chunks = [];
        let offset = 0;
        const dataView = new DataView(encryptedData.buffer, encryptedData.byteOffset, encryptedData.byteLength);
        while (offset + 4 <= encryptedData.length) {
            const len = dataView.getUint32(offset, false);
            offset += 4;
            if (len < 12 || offset + len > encryptedData.length) {
                throw new Error("Invalid encrypted data format (bad chunk length)");
            }
            const chunk = encryptedData.slice(offset, offset + len);
            chunks.push(chunk);
            console.log(`Decrypting chunk ${chunks.length}: Size: ${chunk.length} bytes`);
            offset += len;
        }
        if (chunks.length === 0) throw new Error("No chunks found in encrypted data");
        console.log(`Total chunks to decrypt: ${chunks.length}`);

        // Decrypt chunks
        const decryptedChunks = [];
        for (let i = 0; i < chunks.length; i++) {
            downloadLink.textContent = `Decrypting: ${Math.round(((i + 1) / chunks.length) * 100)}%`;
            const decryptedChunk = await decryptChunk(chunks[i], key, i);
            decryptedChunks.push(new Uint8Array(decryptedChunk));
        }

        // Combine decrypted chunks
        const totalSize = decryptedChunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
        const combinedData = new Uint8Array(totalSize);
        let position = 0;
        for (const chunk of decryptedChunks) {
            combinedData.set(chunk, position);
            position += chunk.byteLength;
        }
        console.log("Preparing decrypted file:", { name: originalFileName, size: combinedData.length });

        // Create and download the decrypted file
        const finalFileName = cleanFileName(originalFileName);
        const decryptedBlob = new Blob([combinedData], { type: getMimeType(finalFileName.split('.').pop().toLowerCase()) });
        const url = URL.createObjectURL(decryptedBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = finalFileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        downloadLink.textContent = "File decrypted and downloaded successfully!";
        downloadLink.classList.remove("text-red-500");
    } catch (error) {
        console.error('Error downloading and decrypting:', error);
        alert('Error: ' + error.message);
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Download failed";
        downloadLink.classList.add("text-red-500");
    }
}

// List user's files from Firebase Storage via Proxy
async function displayUserFiles() {
    try {
        const user = window.auth.currentUser;
        if (!user) return;

        const response = await fetch(apiUrl(`/api/proxy/files/${user.uid}`));
        if (!response.ok) throw new Error("Failed to list files");

        const files = await response.json();
        const filesContainer = document.getElementById('filesContainer');

        if (!files.length) {
            filesContainer.innerHTML = `
                <div class="text-center text-gray-400 py-8">
                    <i class="fas fa-folder-open text-4xl mb-4"></i>
                    <p>No encrypted files found</p>
                    <p class="text-sm mt-2">Upload and encrypt a file to see it here</p>
                </div>
            `;
            return;
        }
        filesContainer.innerHTML = '';

        for (const file of files) {
            // file.downloadUrl is already our proxy URL
            // Original Name logic:
            // Custom metadata is in file.customMetadata
            const metadata = file.customMetadata || {};
            const originalName = metadata.originalName || file.name.split('/').pop().replace('.encrypted', '');
            const uploaded = file.timeCreated ? new Date(file.timeCreated).toLocaleString() : '';
            const shareUrl = `${window.location.origin}/share.html?path=${encodeURIComponent(file.name)}`;

            filesContainer.innerHTML += `
                <div class="file-record bg-gray-700/50 p-4 rounded-lg mb-4">
                    <div class="flex justify-between items-center">
                        <h3 class="text-lg font-semibold text-blue-400">
                            ${originalName}
                            <span class="text-xs bg-blue-500/20 text-blue-300 px-2 py-1 rounded ml-2">Encrypted</span>
                        </h3>
                        <span class="text-sm text-gray-400">${(parseInt(file.size) / 1024 / 1024).toFixed(2)} MB</span>
                    </div>
                    <p class="text-sm text-gray-300 mt-2">Encrypted Name: ${file.name}</p>
                    <p class="text-sm text-gray-300">Uploaded: ${uploaded}</p>
                    <div class="mt-3 space-y-2">
                        <div class="flex gap-2">
                            <button onclick="copyToClipboard('${shareUrl}')" class="btn btn-secondary">
                                <i class="fas fa-copy"></i>
                            </button>
                            <button onclick="downloadAndDecrypt('${file.downloadUrl}', '${originalName}')" class="btn btn-primary">
                                <i class="fas fa-download"></i> Decrypt & Download
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }
    } catch (error) {
        console.error('Error fetching files:', error);
        const filesContainer = document.getElementById('filesContainer');
        if (filesContainer) {
            filesContainer.innerHTML = `
                <div class="text-center text-red-400 py-8">
                    <i class="fas fa-exclamation-circle text-4xl mb-4"></i>
                    <p>Error loading files</p>
                    <p class="text-sm mt-2">${error.message}</p>
                </div>
            `;
        }
    }
}

// Utility functions
function isValidEncryptedFile(arrayBuffer) {
    if (arrayBuffer.byteLength < 29) return false;
    const salt = new Uint8Array(arrayBuffer.slice(0, 16));
    const encryptedData = new Uint8Array(arrayBuffer.slice(16));
    if (salt.every(byte => byte === 0)) return false;
    if (encryptedData.length < 12) return false;
    return true;
}

function isFileEncrypted(fileName) {
    return fileName.toLowerCase().endsWith('.encrypted');
}

function getCleanFileName(fileName) {
    while (fileName.toLowerCase().includes('.encrypted')) {
        fileName = fileName.replace(/\.encrypted/i, '');
    }
    return fileName;
}

function cleanFileName(fileName) {
    while (fileName.toLowerCase().includes('.encrypted')) {
        fileName = fileName.replace(/\.encrypted/i, '');
    }
    fileName = fileName.replace(/\s*\(\d+\)/g, '');
    return fileName;
}

function getMimeType(extension) {
    const mimeTypes = {
        'txt': 'text/plain',
        'pdf': 'application/pdf',
        'doc': 'application/msword',
        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'xls': 'application/vnd.ms-excel',
        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'png': 'image/png',
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'gif': 'image/gif',
        'mp4': 'video/mp4',
        'mp3': 'audio/mpeg',
        'zip': 'application/zip',
        'json': 'application/json',
        'xml': 'application/xml',
        'html': 'text/html',
        'css': 'text/css',
        'js': 'text/javascript'
    };
    return mimeTypes[extension] || 'application/octet-stream';
}

function showShareLink(url) {
    const container = document.getElementById('shareLinkContainer');
    const linkElement = document.getElementById('shareLink');
    if (url && url.trim() !== '') {
        linkElement.textContent = url;
        linkElement.href = url;
        container.classList.add('visible');
        container.classList.add('success-animation');
        setTimeout(() => container.classList.remove('success-animation'), 500);
    } else {
        linkElement.textContent = '';
        linkElement.href = '#';
        container.classList.remove('visible');
    }
}

function getShareLink() {
    return document.getElementById('shareLink').href;
}

function copyShareLink() {
    const link = getShareLink();
    navigator.clipboard.writeText(link);
    alert('Link copied to clipboard!');
}

function shareViaGmail() {
    const link = getShareLink();
    const subject = encodeURIComponent('Secure File Shared With You');
    const body = encodeURIComponent(`Here is a secure file link: ${link}`);
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=&su=${subject}&body=${body}`, '_blank');
}

function shareViaWhatsApp() {
    const link = getShareLink();
    const text = encodeURIComponent(`Here is a secure file link: ${link}`);
    window.open(`https://wa.me/?text=${text}`, '_blank');
}

async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        alert('Link copied to clipboard!');
    } catch (err) {
        console.error('Failed to copy:', err);
        alert('Failed to copy link');
    }
}

// Password strength feedback
const passwordInput = document.getElementById('password');
const feedback = document.getElementById('passwordFeedback');
passwordInput.addEventListener('input', () => {
    const password = passwordInput.value;
    const rules = [
        { regex: /.{10,}/, message: "At least 10 characters" },
        { regex: /[A-Z]/, message: "At least one uppercase letter" },
        { regex: /[a-z]/, message: "At least one lowercase letter" },
        { regex: /[0-9]/, message: "At least one digit" },
        { regex: /[^A-Za-z0-9]/, message: "At least one special character" }
    ];
    const failed = rules.filter(rule => !rule.regex.test(password));
    if (failed.length === 0) {
        feedback.textContent = "✅ Strong password";
        feedback.classList.remove("text-red-400");
        feedback.classList.add("text-green-400");
    } else {
        feedback.textContent = "❌ " + failed.map(f => f.message).join(", ");
        feedback.classList.remove("text-green-400");
        feedback.classList.add("text-red-400");
    }
});

// Logout functionality
async function logout() {
    try {
        await window.auth.signOut();
        selectedFile = null;
        document.getElementById('password').value = '';
        document.getElementById('fileInput').value = '';
        const downloadLink = document.getElementById("downloadLink");
        if (downloadLink) {
            downloadLink.textContent = '';
            downloadLink.classList.add("hidden");
        }
        window.location.href = "auth.html";
    } catch (error) {
        console.error('Error signing out:', error);
        alert('Error signing out: ' + error.message);
    }
}

// Add auth state observer to handle file display
window.auth.onAuthStateChanged((user) => {
    if (user) {
        displayUserFiles();
    }
});

// Ensure files are displayed on page load if user is already authenticated
document.addEventListener('DOMContentLoaded', () => {
    const user = window.auth.currentUser;
    if (user) {
        displayUserFiles();
    }
});

// Button handlers
document.querySelector('button[onclick="encryptFile()"]').onclick = encryptFile;
document.querySelector('button[onclick="decryptFile()"]').onclick = decryptFile;
