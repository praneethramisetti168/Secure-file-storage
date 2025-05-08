let selectedFile = null;

    // File selection
    document.getElementById("fileInput").addEventListener("change", (e) => {
      selectedFile = e.target.files[0];
    });
    

    // Function to upload encrypted file to Firebase Storage
    async function uploadToFirebase(encryptedBlob, fileName) {
        try {
            // Get the current user
            const user = window.auth.currentUser;
            if (!user) {
                alert("Please login first!");
                window.location.href = "auth.html";
                return;
            }

            console.log('Starting upload process...');
            console.log('File size:', encryptedBlob.size, 'bytes');

            // Create a reference to the file location in Firebase Storage
            const storageRef = window.storage.ref();
            const fileRef = storageRef.child(`users/${user.uid}/${fileName}.encrypted`);

            // Create metadata
            const metadata = {
                contentType: 'application/octet-stream',
                customMetadata: {
                    'uploadedBy': user.uid,
                    'originalName': fileName,
                    'timestamp': new Date().toISOString()
                }
            };

            console.log('Initiating upload to user folder:', `users/${user.uid}`);

            // Upload the file
            const uploadTask = fileRef.put(encryptedBlob, metadata);
            
            // Monitor upload progress
            uploadTask.on('state_changed', 
                (snapshot) => {
                    const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
                    console.log('Upload is ' + progress + '% done');
                    console.log('Current state:', snapshot.state);
                    
                    // Update UI with progress
                    const downloadLink = document.getElementById("downloadLink");
                    downloadLink.textContent = `Upload Progress: ${Math.round(progress)}%`;
                    downloadLink.classList.remove("hidden");
                },
                (error) => {
                    console.error('Upload failed:', error);
                    alert('Upload failed: ' + error.message);
                },
                () => {
                    console.log('Upload completed successfully!');
                    alert('File uploaded successfully!');
                }
            );
        } catch (error) {
            console.error('Error uploading file:', error);
            alert('Error uploading file: ' + error.message);
        }
    }

    // Generate a random salt
    function generateSalt() {
        const salt = new Uint8Array(16);
        window.crypto.getRandomValues(salt);
        return salt;
    }

    // Derive key using PBKDF2
    async function deriveKey(password, salt) {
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

        return key;
    }

    // Encrypt a chunk using AES-GCM
    async function encryptChunk(chunk, key) {
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        console.log('Encrypting chunk with IV:', {
            ivLength: iv.length,
            chunkSize: chunk.byteLength,
            ivHex: Array.from(iv).map(b => b.toString(16).padStart(2, '0')).join('')
        });

        const encrypted = await window.crypto.subtle.encrypt(
            {
                name: 'AES-GCM',
                iv: iv
            },
            key,
            chunk
        );

        // Combine IV and encrypted data
        const result = new Uint8Array(iv.length + encrypted.byteLength);
        result.set(iv, 0);
        result.set(new Uint8Array(encrypted), iv.length);
        
        console.log('Encrypted chunk result:', {
            totalSize: result.length,
            ivSize: iv.length,
            encryptedSize: encrypted.byteLength
        });
        
        return result;
    }

    // Decrypt a chunk using AES-GCM
    async function decryptChunk(encryptedChunk, key) {
        try {
            if (encryptedChunk.length <= 12) {
                console.error('Chunk too small:', {
                    length: encryptedChunk.length,
                    expectedMin: 12
                });
                throw new Error("Invalid chunk: too small");
            }

        const iv = encryptedChunk.slice(0, 12);
        const data = encryptedChunk.slice(12);

            console.log('Decrypting chunk:', {
                totalSize: encryptedChunk.length,
                ivSize: iv.length,
                dataSize: data.length,
                ivHex: Array.from(iv).map(b => b.toString(16).padStart(2, '0')).join('')
            });

            if (iv.length !== 12) {
                console.error('Invalid IV length:', {
                    actual: iv.length,
                    expected: 12
                });
                throw new Error("Invalid IV length");
            }

            try {
        const decrypted = await window.crypto.subtle.decrypt(
            {
                name: 'AES-GCM',
                iv: iv
            },
            key,
            data
        );
                
                console.log('Successfully decrypted chunk:', {
                    decryptedSize: decrypted.byteLength
                });

        return decrypted;
            } catch (error) {
                console.error('Decryption operation failed:', {
                    error: error.message,
                    errorName: error.name,
                    ivHex: Array.from(iv).map(b => b.toString(16).padStart(2, '0')).join(''),
                    dataSize: data.length
                });
                throw new Error("Invalid password or corrupted data");
            }
        } catch (error) {
            console.error("Error in decryptChunk:", error);
            throw error;
        }
    }

    // Encrypt file with improved security
    async function encryptFile() {
        try {
            console.log("Starting encryption process...");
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

            console.log("Selected file:", selectedFile.name, "Size:", selectedFile.size, "bytes");

            // Show progress
            const downloadLink = document.getElementById("downloadLink");
            downloadLink.textContent = "Encrypting file...";
            downloadLink.classList.remove("hidden");

            // Generate salt and derive key
            const salt = generateSalt();
            console.log("Salt generated");
            const key = await deriveKey(password, salt);
            console.log("Key derived from password");

            // Read file as array buffer
            const arrayBuffer = await selectedFile.arrayBuffer();
            console.log("File read as array buffer");
            
            // Split into chunks of 1MB
            const chunkSize = 1024 * 1024; // 1MB chunks
            const chunks = [];
            for (let i = 0; i < arrayBuffer.byteLength; i += chunkSize) {
                chunks.push(arrayBuffer.slice(i, i + chunkSize));
            }
            console.log("File split into", chunks.length, "chunks");

            // Encrypt each chunk
            const encryptedChunks = [];
            for (let i = 0; i < chunks.length; i++) {
                const encryptedChunk = await encryptChunk(chunks[i], key);
                encryptedChunks.push(encryptedChunk);
                
                // Update progress
                const progress = Math.round(((i + 1) / chunks.length) * 100);
                downloadLink.textContent = `Encrypting: ${progress}%`;
                console.log("Chunk", i + 1, "of", chunks.length, "encrypted");
            }

            // Combine salt and encrypted chunks
            const combinedData = new Uint8Array(salt.length + encryptedChunks.reduce((acc, chunk) => acc + chunk.length, 0));
            combinedData.set(salt, 0);
            let offset = salt.length;
            for (const chunk of encryptedChunks) {
                combinedData.set(chunk, offset);
                offset += chunk.length;
            }
            console.log("All chunks combined with salt");

            // Create blob from encrypted data
            const blob = new Blob([combinedData], { type: 'application/octet-stream' });
            console.log("Blob created, size:", blob.size, "bytes");
            
            // Upload the encrypted file
            console.log("Starting upload to Firebase...");
            await uploadToFirebase(blob, selectedFile.name);
            console.log("Upload completed");

            // Create local download link for verification
        const url = URL.createObjectURL(blob);
            downloadLink.href = url;
            downloadLink.download = selectedFile.name + ".encrypted";
            downloadLink.textContent = "Download Encrypted File";
            downloadLink.style.display = "block";
            downloadLink.onclick = () => {
                console.log("Download link clicked");
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            };

        } catch (error) {
            console.error('Error in encryption process:', error);
            alert('Error encrypting file: ' + error.message);
            
            const downloadLink = document.getElementById("downloadLink");
            downloadLink.textContent = "Error occurred";
            downloadLink.classList.remove("hidden");
        }
    }

    // Add these utility functions at the top level
    function isValidEncryptedFile(arrayBuffer) {
        // Check minimum size (16 bytes salt + 12 bytes IV + at least 1 byte data)
        if (arrayBuffer.byteLength < 29) {
            return false;
        }
        
        // Check if the file has valid salt and IV structure
        const salt = new Uint8Array(arrayBuffer.slice(0, 16));
        const encryptedData = new Uint8Array(arrayBuffer.slice(16));
        
        // Verify salt is not all zeros
        if (salt.every(byte => byte === 0)) {
            return false;
        }
        
        // Verify IV exists and is 12 bytes
        if (encryptedData.length < 12) {
            return false;
        }
        
        return true;
    }

    // Update the decryptFile function
    async function decryptFile() {
        try {
            console.log("Starting decryption process...");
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

            // Get clean filename without any .encrypted extensions
            const originalFileName = getCleanFileName(selectedFile.name);
            
            console.log('File to decrypt:', {
                originalName: originalFileName,
                size: selectedFile.size,
                type: selectedFile.type
            });

      const password = document.getElementById("password").value;
            if (password.length < 10) {
                alert("Please enter the encryption password (min 10 characters)");
        return;
      }

            // Show progress
            const downloadLink = document.getElementById("downloadLink");
            downloadLink.textContent = "Reading encrypted file...";
            downloadLink.classList.remove("hidden");

            try {
            // Read the encrypted file
            const arrayBuffer = await selectedFile.arrayBuffer();
                
                // Validate the file structure
                if (!isValidEncryptedFile(arrayBuffer)) {
                    throw new Error("Invalid encrypted file format. Please select a properly encrypted file.");
                }

                console.log("Read encrypted file:", {
                    size: arrayBuffer.byteLength,
                    first16Bytes: Array.from(new Uint8Array(arrayBuffer.slice(0, 16)))
                        .map(b => b.toString(16).padStart(2, '0')).join('')
                });
            
            // Extract salt and encrypted data
            const salt = new Uint8Array(arrayBuffer.slice(0, 16));
            const encryptedData = new Uint8Array(arrayBuffer.slice(16));

                console.log("Extracted salt and encrypted data:", {
                    saltSize: salt.length,
                    saltHex: Array.from(salt).map(b => b.toString(16).padStart(2, '0')).join(''),
                    encryptedSize: encryptedData.length
                });
            
            // Derive key
            const key = await deriveKey(password, salt);
                console.log("Derived key from password and salt");

                // Split into chunks and decrypt
            const chunks = [];
            let offset = 0;
                const chunkSize = 1024 * 1024 + 12; // 1MB + 12 bytes for IV

            while (offset < encryptedData.length) {
                    const currentChunkSize = Math.min(chunkSize, encryptedData.length - offset);
                    if (currentChunkSize <= 12) {
                        throw new Error("Invalid encrypted data format");
                    }
                    chunks.push(encryptedData.slice(offset, offset + currentChunkSize));
                    offset += currentChunkSize;
                }

                // Decrypt chunks
            const decryptedChunks = [];
            for (let i = 0; i < chunks.length; i++) {
                    try {
                        downloadLink.textContent = `Decrypting: ${Math.round(((i + 1) / chunks.length) * 100)}%`;
                const decryptedChunk = await decryptChunk(chunks[i], key);
                        decryptedChunks.push(new Uint8Array(decryptedChunk));
                    } catch (error) {
                        console.error(`Error decrypting chunk ${i + 1}:`, error);
                        throw new Error("Invalid password or corrupted file");
                    }
            }

            // Combine decrypted chunks
            const totalSize = decryptedChunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
            const combinedData = new Uint8Array(totalSize);
                let position = 0;
            for (const chunk of decryptedChunks) {
                    combinedData.set(chunk, position);
                    position += chunk.byteLength;
                }

                // Create and download the decrypted file
                const decryptedBlob = new Blob([combinedData], { 
                    type: getMimeType(originalFileName.split('.').pop().toLowerCase()) 
                });
                
                console.log('Preparing decrypted file:', {
                    name: originalFileName,
                    size: decryptedBlob.size,
                    type: decryptedBlob.type
                });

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
                console.error("Error during decryption:", error);
                throw error;
            }
        } catch (error) {
            console.error("Decryption failed:", error);
            alert("Decryption failed: " + error.message);
            
            const downloadLink = document.getElementById("downloadLink");
            downloadLink.textContent = "Decryption failed";
            downloadLink.classList.add("text-red-500");
            downloadLink.style.cursor = "not-allowed";
        }
    }

//Password (min)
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
        console.log('User signed out successfully');
        // Clear any sensitive data
        selectedFile = null;
        document.getElementById('password').value = '';
        document.getElementById('fileInput').value = '';
        
        // Clear any displayed file information
        const downloadLink = document.getElementById("downloadLink");
        if (downloadLink) {
            downloadLink.textContent = '';
            downloadLink.classList.add("hidden");
        }
        
        // Redirect to auth page
        window.location.href = "auth.html";
    } catch (error) {
        console.error('Error signing out:', error);
        alert('Error signing out: ' + error.message);
    }
}

// Function to track file download in MongoDB
async function trackFileDownload(fileName, originalFileName, fileSize) {
    try {
        console.log('Starting download tracking...');
        const user = window.auth.currentUser;
        if (!user) {
            console.error('No user logged in');
            return;
        }

        console.log('User authenticated, preparing download record...');
        const downloadData = {
            userId: user.uid,
            fileName: fileName,
            originalFileName: originalFileName,
            fileSize: fileSize,
            downloadIP: await getClientIP()
        };
        console.log('Download data:', downloadData);

        const response = await fetch('http://localhost:3000/api/track-download', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(downloadData)
        });

        const result = await response.json();
        
        if (!response.ok) {
            throw new Error(result.error || 'Failed to track download');
        }

        console.log('Download tracked successfully:', result);
        return result;
    } catch (error) {
        console.error('Error tracking download:', error);
        alert('Error tracking download: ' + error.message);
    }
}

// Test MongoDB connection
async function testMongoDBConnection() {
    try {
        console.log('Testing MongoDB connection...');
        const response = await fetch('http://localhost:3000/api/test-mongodb');
        const result = await response.json();
        
        if (!response.ok) {
            throw new Error(result.error || 'MongoDB test failed');
        }

        console.log('MongoDB connection test successful:', result);
        return true;
    } catch (error) {
        console.error('MongoDB connection test failed:', error);
        alert('MongoDB connection test failed: ' + error.message);
        return false;
    }
}

// Function to get client IP (you might want to use a more reliable method in production)
async function getClientIP() {
    try {
        const response = await fetch('https://api.ipify.org?format=json');
        const data = await response.json();
        return data.ip;
    } catch (error) {
        console.error('Error getting IP:', error);
        return 'unknown';
    }
}

// Modify the existing download functionality to include tracking
async function downloadFile() {
    try {
        // Test MongoDB connection first
        const isMongoDBConnected = await testMongoDBConnection();
        if (!isMongoDBConnected) {
            console.error('MongoDB connection test failed, proceeding without tracking');
        }

        // ... existing download code ...

        // After successful download, track it
        if (isMongoDBConnected) {
            await trackFileDownload(
                selectedFile.name,
                selectedFile.name,
                selectedFile.size
            );
        }

        // ... rest of the existing download code ...
    } catch (error) {
        console.error('Error in download process:', error);
        alert('Error downloading file: ' + error.message);
    }
}

// Function to display download history
async function displayDownloadHistory() {
    try {
        const user = window.auth.currentUser;
        if (!user) {
            console.error('No user logged in');
            return;
        }

        const response = await fetch(`http://localhost:3000/api/download-history/${user.uid}`);
        if (!response.ok) {
            throw new Error('Failed to fetch download history');
        }

        const downloads = await response.json();
        
        // Display the download history in your UI
        const historyContainer = document.getElementById('downloadHistory');
        if (historyContainer) {
            historyContainer.innerHTML = downloads.map(download => `
                <div class="download-record">
                    <p>File: ${download.originalFileName}</p>
                    <p>Downloaded: ${new Date(download.downloadDate).toLocaleString()}</p>
                    <p>Size: ${(download.fileSize / 1024 / 1024).toFixed(2)} MB</p>
                </div>
            `).join('');
        }
    } catch (error) {
        console.error('Error fetching download history:', error);
    }
}

// Function to display user's files
async function displayUserFiles() {
    try {
        // Wait for auth to be initialized
        if (!window.auth) {
            console.log('Waiting for auth to initialize...');
            return;
        }

        const user = window.auth.currentUser;
        if (!user) {
            console.log('No user logged in, waiting for auth state...');
            return;
        }

        console.log('Fetching files for user:', user.uid);
        const response = await fetch(`http://localhost:3000/api/files/${user.uid}`);
        if (!response.ok) {
            throw new Error('Failed to fetch files');
        }

        const files = await response.json();
        console.log('Received files:', files);
        
        // Display the files in your UI
        const filesContainer = document.getElementById('filesContainer');
        if (filesContainer) {
            if (!files || files.length === 0) {
                filesContainer.innerHTML = `
                    <div class="text-center text-gray-400 py-8">
                        <i class="fas fa-folder-open text-4xl mb-4"></i>
                        <p>No encrypted files found</p>
                        <p class="text-sm mt-2">Upload and encrypt a file to see it here</p>
                    </div>
                `;
                return;
            }

            filesContainer.innerHTML = files.map(file => {
                console.log('Processing file:', file);
                return `
                    <div class="file-record bg-gray-700/50 p-4 rounded-lg mb-4">
                        <div class="flex justify-between items-center">
                            <h3 class="text-lg font-semibold text-blue-400">
                                ${file.originalFileName}
                                <span class="text-xs bg-blue-500/20 text-blue-300 px-2 py-1 rounded ml-2">Encrypted</span>
                            </h3>
                            <span class="text-sm text-gray-400">${(file.fileSize / 1024 / 1024).toFixed(2)} MB</span>
                        </div>
                        <p class="text-sm text-gray-300 mt-2">Encrypted Name: ${file.fileName}</p>
                        <p class="text-sm text-gray-300">Uploaded: ${new Date(file.uploadDate).toLocaleString()}</p>
                        <p class="text-sm text-gray-300">Expires: ${new Date(file.expiryDate).toLocaleString()}</p>
                        <p class="text-sm text-gray-300">Downloads: ${file.downloadCount}</p>
                        <div class="mt-3 space-y-2">
                            <div class="flex gap-2">
                                <button onclick="downloadAndDecrypt('${file.downloadUrl}', '${file.originalFileName}')" 
                                    class="btn btn-primary flex-1">
                                    <i class="fas fa-download mr-2"></i>
                                    Download & Decrypt
                                </button>
                                <button onclick="copyToClipboard('${file.downloadUrl}')" 
                                    class="btn btn-secondary">
                                    <i class="fas fa-copy"></i>
                                </button>
                            </div>
                            <p class="text-xs text-gray-400">
                                Click "Download & Decrypt" to download and decrypt the file. You'll need the encryption password.
                            </p>
                        </div>
                    </div>
                `;
            }).join('');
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

// Function to copy text to clipboard
async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        alert('Link copied to clipboard!');
    } catch (err) {
        console.error('Failed to copy:', err);
        alert('Failed to copy link');
    }
}

// Function to clean filename by removing encrypted extensions
function cleanFileName(fileName) {
    // Remove all instances of .encrypted from the filename
    while (fileName.toLowerCase().includes('.encrypted')) {
        fileName = fileName.replace(/\.encrypted/i, '');
    }
    // Remove any (1), (2), etc. from the filename
    fileName = fileName.replace(/\s*\(\d+\)/g, '');
    return fileName;
}

// Function to download and decrypt a file
async function downloadAndDecrypt(downloadUrl, originalFileName) {
    try {
        // Get the password
        const password = document.getElementById("password").value;
        if (password.length < 10) {
            alert("Please enter the encryption password (min 10 characters)");
            return;
        }

        // Show progress
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Downloading encrypted file...";
        downloadLink.classList.remove("hidden");

        // Download the encrypted file
        console.log('Starting download from:', downloadUrl);
        const response = await fetch(downloadUrl, {
            headers: {
                'Accept': 'application/octet-stream'
            }
        });

        if (!response.ok) {
            throw new Error(`Failed to download file: ${response.status} ${response.statusText}`);
        }

        // Check if file is encrypted
        const isEncrypted = response.headers.get('X-File-Encrypted') === 'true';
        if (!isEncrypted) {
            throw new Error('File is not encrypted');
        }

        // Get original file type and name
        const originalType = response.headers.get('X-Original-Type');
        const originalName = response.headers.get('X-Original-Filename');
        console.log('File details:', {
            isEncrypted,
            originalType,
            originalName
        });

        const encryptedBlob = await response.blob();
        console.log('Downloaded encrypted file:', {
            size: encryptedBlob.size,
            type: encryptedBlob.type
        });

        // Convert blob to array buffer
        const arrayBuffer = await encryptedBlob.arrayBuffer();
        
        if (arrayBuffer.byteLength < 16) {
            throw new Error("Invalid encrypted file: file is too small");
        }
        
        // Extract salt and encrypted data
        const salt = new Uint8Array(arrayBuffer.slice(0, 16));
        const encryptedData = new Uint8Array(arrayBuffer.slice(16));
        
        console.log('File structure:', {
            totalSize: arrayBuffer.byteLength,
            saltSize: salt.length,
            encryptedDataSize: encryptedData.length,
            saltHex: Array.from(salt).map(b => b.toString(16).padStart(2, '0')).join('')
        });

        // Derive key
        const key = await deriveKey(password, salt);
        console.log('Key derived from password');

        // Split into chunks and decrypt
        const chunks = [];
        let offset = 0;
        const chunkSize = 1024 * 1024 + 12; // 1MB + 12 bytes for IV

        while (offset < encryptedData.length) {
            const currentChunkSize = Math.min(chunkSize, encryptedData.length - offset);
            if (currentChunkSize <= 12) {
                console.error('Invalid chunk size:', {
                    size: currentChunkSize,
                    offset: offset,
                    totalSize: encryptedData.length
                });
                throw new Error("Invalid encrypted data format");
            }
            chunks.push(encryptedData.slice(offset, offset + currentChunkSize));
            offset += currentChunkSize;
        }

        console.log(`Split into ${chunks.length} chunks for decryption:`, {
            chunkSizes: chunks.map(chunk => chunk.length)
        });

        // Decrypt chunks
        const decryptedChunks = [];
        for (let i = 0; i < chunks.length; i++) {
            try {
                downloadLink.textContent = `Decrypting: ${Math.round(((i + 1) / chunks.length) * 100)}%`;
                const chunk = chunks[i];
                
                console.log(`Processing chunk ${i + 1}/${chunks.length}:`, {
                    chunkSize: chunk.length,
                    ivHex: Array.from(chunk.slice(0, 12)).map(b => b.toString(16).padStart(2, '0')).join('')
                });

                const decryptedChunk = await decryptChunk(chunk, key);
                decryptedChunks.push(new Uint8Array(decryptedChunk));
                console.log(`Chunk ${i + 1}/${chunks.length} decrypted successfully:`, {
                    decryptedSize: decryptedChunk.byteLength
                });
            } catch (error) {
                console.error(`Error decrypting chunk ${i + 1}:`, error);
                throw new Error(`Failed to decrypt chunk ${i + 1}. Please verify your password is correct.`);
            }
        }

        // Combine decrypted chunks
        const totalSize = decryptedChunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
        const combinedData = new Uint8Array(totalSize);
        let position = 0;
        for (const chunk of decryptedChunks) {
            combinedData.set(chunk, position);
            position += chunk.byteLength;
        }

        console.log('Decryption completed, final size:', totalSize);

        // Get the correct original filename
        let finalFileName = originalName || originalFileName;
        finalFileName = cleanFileName(finalFileName);

        // Create and download the decrypted file
        const decryptedBlob = new Blob([combinedData], { 
            type: originalType || getMimeType(finalFileName.split('.').pop().toLowerCase()) 
        });
        const url = URL.createObjectURL(decryptedBlob);
        
        console.log('Preparing download:', {
            fileName: finalFileName,
            type: decryptedBlob.type,
            size: decryptedBlob.size
        });
        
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
        downloadLink.textContent = "Download failed";
        downloadLink.classList.add("text-red-500");
    }
}

// Modify the existing upload button click handler
document.querySelector('button[onclick="encryptFile()"]').onclick = uploadFile;

// Add auth state observer to handle file display
window.auth.onAuthStateChanged((user) => {
    if (user) {
        console.log('Auth state confirmed, displaying files for:', user.uid);
        displayUserFiles();
    }
});

// Modify the upload function to ensure proper encryption
async function uploadFile() {
    try {
        const user = window.auth.currentUser;
        if (!user) {
            alert("Please login first!");
            window.location.href = "auth.html";
            return;
        }

        if (!selectedFile) {
            alert("Please select a file first!");
            return;
        }

        if (isFileEncrypted(selectedFile.name)) {
            alert("This file appears to be already encrypted. Please select the original file.");
            return;
        }

        console.log('Starting upload for file:', {
            name: selectedFile.name,
            type: selectedFile.type,
            size: selectedFile.size,
            lastModified: new Date(selectedFile.lastModified).toISOString()
        });

        const password = document.getElementById("password").value;
        if (password.length < 10) {
            alert("Please enter a valid password (min 10 characters)");
            return;
        }

        // Show progress
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Encrypting file...";
        downloadLink.classList.remove("hidden");

        try {
            // Generate salt and derive key
            const salt = generateSalt();
            console.log('Generated salt');
            const key = await deriveKey(password, salt);
            console.log('Derived key from password');

            // Read file as array buffer
            const arrayBuffer = await selectedFile.arrayBuffer();
            console.log('File read as array buffer, size:', arrayBuffer.byteLength);
            
            // Split into chunks of 1MB
            const chunkSize = 1024 * 1024; // 1MB chunks
            const chunks = [];
            for (let i = 0; i < arrayBuffer.byteLength; i += chunkSize) {
                chunks.push(arrayBuffer.slice(i, i + chunkSize));
            }
            console.log('Split file into', chunks.length, 'chunks');

            // Encrypt each chunk
            const encryptedChunks = [];
            for (let i = 0; i < chunks.length; i++) {
                try {
                    const encryptedChunk = await encryptChunk(chunks[i], key);
                    encryptedChunks.push(encryptedChunk);
                    
                    // Update progress
                    const progress = Math.round(((i + 1) / chunks.length) * 100);
                    downloadLink.textContent = `Encrypting: ${progress}%`;
                    console.log(`Encrypted chunk ${i + 1}/${chunks.length}, size:`, encryptedChunk.length);
                } catch (encryptError) {
                    console.error(`Error encrypting chunk ${i + 1}:`, encryptError);
                    throw encryptError;
                }
            }

            // Combine salt and encrypted chunks
            const totalSize = salt.length + encryptedChunks.reduce((acc, chunk) => acc + chunk.length, 0);
            console.log('Preparing combined data, total size:', totalSize);
            
            const combinedData = new Uint8Array(totalSize);
            combinedData.set(salt, 0);
            let offset = salt.length;
            for (const chunk of encryptedChunks) {
                combinedData.set(chunk, offset);
                offset += chunk.length;
            }
            console.log('Combined encrypted data with salt, final size:', combinedData.length);

            // Create blob from encrypted data
            const encryptedBlob = new Blob([combinedData], { type: 'application/octet-stream' });
            console.log('Created encrypted blob, size:', encryptedBlob.size);

            // Create form data
            const formData = new FormData();
            formData.append('file', encryptedBlob, selectedFile.name + '.encrypted');
            formData.append('userId', user.uid);
            formData.append('originalFileName', selectedFile.name);

            console.log('Sending upload request...');
            const response = await fetch('http://localhost:3000/api/upload', {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                const errorText = await response.text();
                console.error('Upload failed:', {
                    status: response.status,
                    statusText: response.statusText,
                    responseText: errorText
                });
                throw new Error(`Upload failed: ${response.status} ${response.statusText}\n${errorText}`);
            }

            const result = await response.json();
            console.log('Upload successful:', result);

            // Show success message with shareable link
            downloadLink.href = result.downloadUrl;
            downloadLink.textContent = "Share Link: " + result.downloadUrl;
            downloadLink.classList.remove("hidden");

            // Show expiry date
            const expiryDate = new Date(result.expiryDate);
            alert(`File uploaded successfully!\nShareable link: ${result.downloadUrl}\nLink expires on: ${expiryDate.toLocaleString()}`);

            // Update file list
            await displayUserFiles();
        } catch (error) {
            console.error('Error during file processing:', error);
            throw error;
        }
    } catch (error) {
        console.error('Error uploading file:', error);
        alert('Error uploading file: ' + error.message);
        
        // Reset UI
        const downloadLink = document.getElementById("downloadLink");
        downloadLink.textContent = "Upload failed";
        downloadLink.classList.add("text-red-500");
    }
}

// Add this function at the top level
function isFileEncrypted(fileName) {
    return fileName.toLowerCase().endsWith('.encrypted');
}

function getCleanFileName(fileName) {
    // Remove any existing .encrypted extensions
    while (fileName.toLowerCase().includes('.encrypted')) {
        fileName = fileName.replace(/\.encrypted/i, '');
    }
    return fileName;
}

// Add MIME type helper function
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





  