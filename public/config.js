(function () {
    const PRODUCTION_API_BASE = 'https://secure-file-storage-backend-336346895906.asia-south1.run.app';
    const override = window.API_BASE;

    if (typeof override === 'string' && override.trim() !== '') {
        window.API_BASE = override.replace(/\/$/, '');
    } else {
        const host = window.location.hostname;
        const port = window.location.port;
        if (host === 'localhost' || host === '127.0.0.1') {
            window.API_BASE = port === '3000' ? window.location.origin : 'http://localhost:3000';
        } else {
            window.API_BASE = PRODUCTION_API_BASE;
        }
    }

    window.apiUrl = function (path) {
        return window.API_BASE ? `${window.API_BASE}${path}` : path;
    };
})();
