const API_URL = '/api/inventory';
const LOGS_URL = '/api/inventory/logs';
const SUPPLIERS_URL = '/api/suppliers';
const TRANSACTIONS_URL = '/api/transactions';
const USERS_URL = '/api/users';

// Global State
let inventoryData = [];
let suppliersData = [];
let categoryChartInstance = null;
let currentPage = 1;
let totalPages = 1;
const limit = 5;
let html5QrcodeScanner = null;
let currentUser = null;

// ==========================================
// AUTHENTICATION & INITIALIZATION
// ==========================================
function getAuthHeaders() {
    const token = localStorage.getItem('token');
    return { 'Authorization': `Bearer ${token}` };
}

function parseJwt(token) {
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
        return JSON.parse(jsonPayload);
    } catch (e) { return null; }
}

function checkAuth() {
    const token = localStorage.getItem('token');
    if (!token) {
        document.getElementById('loginScreen').classList.add('active');
        document.getElementById('appScreen').style.display = 'none';
        return false;
    }
    
    currentUser = parseJwt(token);
    if (!currentUser) {
        logout();
        return false;
    }

    document.getElementById('loginScreen').classList.remove('active');
    document.getElementById('appScreen').style.display = 'flex'; // Changed to flex for Sidebar Layout
    
    // UI role based adjustments
    document.getElementById('currentUserBadge').textContent = currentUser.role === 'admin' ? 'Admin' : 'Staff';
    if (currentUser.role === 'admin') {
        document.getElementById('menuUsers').style.display = 'flex';
    } else {
        document.getElementById('menuUsers').style.display = 'none';
    }
    
    return true;
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnLogin');
    const err = document.getElementById('loginError');
    const u = document.getElementById('loginUsername').value;
    const p = document.getElementById('loginPassword').value;

    btn.textContent = "Loading...";
    try {
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u, password: p })
        });
        const data = await res.json();
        
        if (res.ok) {
            localStorage.setItem('token', data.token);
            err.style.display = 'none';
            initApp();
        } else {
            err.textContent = data.message;
            err.style.display = 'block';
        }
    } catch (error) {
        err.textContent = "Server error!";
        err.style.display = 'block';
    } finally {
        btn.textContent = "Masuk";
    }
});

function logout() {
    localStorage.removeItem('token');
    checkAuth();
}

// ==========================================
// NAVIGATION (SIDEBAR)
// ==========================================
function switchMenu(menuId, el) {
    // Update active class on nav
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(n => n.classList.remove('active'));
    if (el) el.classList.add('active');

    // Hide all sections, show target
    document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
    document.getElementById(`sec-${menuId}`).classList.add('active');

    // Update title
    const titles = {
        'dashboard': 'Dashboard Utama',
        'inventory': 'Manajemen Inventaris',
        'transactions': 'Mutasi & Transaksi',
        'reports': 'Laporan Analitik',
        'users': 'Manajemen Pengguna'
    };
    document.getElementById('pageTitle').textContent = titles[menuId];

    // Fetch relevant data
    if (menuId === 'inventory') fetchItems();
    if (menuId === 'transactions') { fetchItems(); fetchTransactions(); }
    if (menuId === 'users' && currentUser.role === 'admin') fetchUsers();
}

// ==========================================
// UTILITY FUNCTIONS
// ==========================================
const formatRupiah = (number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(number);
};
const formatDate = (dateString) => {
    const d = new Date(dateString);
    return `${d.toLocaleDateString('id-ID')} ${d.toLocaleTimeString('id-ID', {hour: '2-digit', minute:'2-digit'})}`;
};
function generateCode() {
    const year = new Date().getFullYear();
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    document.getElementById('kodeBarang').value = `PRD-${year}-${randomNum}`;
}

// ==========================================
// MODALS
// ==========================================
function openModal(id) { document.getElementById(id).style.display = 'flex'; }
function closeModal(id) { document.getElementById(id).style.display = 'none'; }

function showQRCode(kode) {
    document.getElementById('qrKodeText').textContent = kode;
    new QRious({
        element: document.getElementById('qrCanvas'),
        value: kode,
        size: 200,
        background: 'white',
        foreground: 'black'
    });
    openModal('qrModal');
}

// ==========================================
// IMAGE PREVIEW
// ==========================================
function previewImage(input) {
    const preview = document.getElementById('imagePreview');
    const text = document.getElementById('imagePreviewText');
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            preview.src = e.target.result;
            preview.style.display = 'block';
            text.style.display = 'none';
        }
        reader.readAsDataURL(input.files[0]);
    }
}

// ==========================================
// SUPPLIERS CRUD
// ==========================================
async function fetchSuppliers() {
    try {
        const res = await fetch(SUPPLIERS_URL, { headers: getAuthHeaders() });
        if (!res.ok) return;
        suppliersData = await res.json();
        
        const tbody = document.getElementById('supplierTableBody');
        tbody.innerHTML = suppliersData.map(s => `
            <tr>
                <td>${s.nama}</td>
                <td>${s.kontak}</td>
                <td><button onclick="deleteSupplier(${s.id})" class="btn-danger" style="padding:0.2rem 0.5rem">Hapus</button></td>
            </tr>
        `).join('');

        const select = document.getElementById('supplierSelect');
        const currVal = select.value;
        select.innerHTML = '<option value="">-- Pilih Supplier --</option>' + 
            suppliersData.map(s => `<option value="${s.id}">${s.nama}</option>`).join('');
        select.value = currVal;
    } catch(e) {}
}

document.getElementById('supplierForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nama = document.getElementById('suppNama').value;
    const kontak = document.getElementById('suppKontak').value;
    try {
        await fetch(SUPPLIERS_URL, {
            method: 'POST',
            headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ nama, kontak, alamat: '' })
        });
        document.getElementById('suppNama').value = '';
        document.getElementById('suppKontak').value = '';
        fetchSuppliers();
    } catch(e) { alert("Gagal"); }
});

async function deleteSupplier(id) {
    if(!confirm('Hapus supplier ini?')) return;
    await fetch(`${SUPPLIERS_URL}/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
    fetchSuppliers();
}

function openSupplierModal() {
    fetchSuppliers();
    openModal('supplierModal');
}

// ==========================================
// MAIN INVENTORY CRUD & PAGINATION
// ==========================================
async function fetchItems() {
    const search = document.getElementById('searchInput') ? document.getElementById('searchInput').value : '';
    try {
        const res = await fetch(`${API_URL}?page=${currentPage}&limit=${limit}&search=${encodeURIComponent(search)}`, {
            headers: getAuthHeaders()
        });
        if (res.status === 401) return logout();
        if (!res.ok) throw new Error('Fetch failed');
        
        const responseData = await res.json();
        inventoryData = responseData.data;
        totalPages = responseData.total_pages || 1;
        
        renderTable(inventoryData);
        updatePaginationUI();
        updateAnalytics(inventoryData); 
        updateAlerts(inventoryData);
        populateTxSelect(inventoryData);
        fetchLogs();
    } catch (e) {
        if(document.getElementById('tableBody'))
            document.getElementById('tableBody').innerHTML = `<tr><td colspan="5" style="color:red;text-align:center;">Gagal terhubung ke server</td></tr>`;
    }
}

function changePage(delta) {
    const newPage = currentPage + delta;
    if (newPage >= 1 && newPage <= totalPages) {
        currentPage = newPage;
        fetchItems();
    }
}

function updatePaginationUI() {
    document.getElementById('pageInfo').textContent = `Halaman ${currentPage} dari ${totalPages}`;
    document.getElementById('btnPrevPage').disabled = currentPage === 1;
    document.getElementById('btnNextPage').disabled = currentPage === totalPages;
}

if(document.getElementById('searchInput')) {
    document.getElementById('searchInput').addEventListener('keyup', (e) => {
        currentPage = 1;
        fetchItems();
    });
}

function renderTable(items) {
    const tb = document.getElementById('tableBody');
    if(!tb) return;
    if (!items || items.length === 0) {
        tb.innerHTML = '<tr><td colspan="5"><div class="empty-state">Data tidak ditemukan.</div></td></tr>';
        return;
    }

    tb.innerHTML = items.map(item => {
        const badgeClass = item.stok > item.stok_minimum ? 'badge-stok-aman' : 'badge-stok-kritis';
        const imgSrc = item.image_url ? item.image_url : "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='50' height='50' fill='%2394a3b8'><rect width='50' height='50' fill='%231e293b'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='10'>No Img</text></svg>";
        
        return `
            <tr>
                <td><img src="${imgSrc}" class="item-thumbnail"></td>
                <td style="font-weight: 500;">
                    ${item.nama_barang}
                    <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.2rem;">
                        [${item.kode_barang}] - ${item.kategori}
                    </div>
                </td>
                <td><span style="color: #6ee7b7; font-weight: 600;">${formatRupiah(item.harga)}</span></td>
                <td><span class="badge ${badgeClass}">${item.stok}</span></td>
                <td>
                    <div class="actions">
                        <button onclick="showQRCode('${item.kode_barang}')" class="btn-qr" title="QR Code">
                            <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M2 2h4v4H2V2ZM1 1v6h6V1H1Zm2 2v2h2V3H3Zm0 8h4v4H3v-4Zm-1-1v6h6v-6H2Zm2 2v2h2v-2H4Zm7-9h4v4h-4V2Zm-1-1v6h6V1h-6Zm2 2v2h2V3h-2ZM9 9h2v2H9V9Zm3 0h2v2h-2V9Zm-3 3h2v2H9v-2Zm3 0h2v4h-2v-4Z"/></svg>
                        </button>
                        <button onclick="editItem(${item.id}, '${item.kode_barang}', '${item.nama_barang}', '${item.kategori}', ${item.stok}, ${item.stok_minimum}, ${item.harga}, ${item.supplier_id || ''})" class="btn-edit">Edit</button>
                        <button onclick="deleteItem(${item.id})" class="btn-danger">Hapus</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

document.getElementById('itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('itemId').value;
    const btnSubmit = document.getElementById('btnSubmit');
    
    const formData = new FormData();
    formData.append('kode_barang', document.getElementById('kodeBarang').value);
    formData.append('nama_barang', document.getElementById('namaBarang').value);
    formData.append('kategori', document.getElementById('kategori').value);
    formData.append('stok', document.getElementById('stok').value);
    formData.append('stok_minimum', document.getElementById('stokMinimum').value);
    formData.append('harga', document.getElementById('harga').value);
    formData.append('supplier_id', document.getElementById('supplierSelect').value);
    
    const fileInput = document.getElementById('itemImage');
    if (fileInput.files.length > 0) {
        formData.append('image', fileInput.files[0]);
    }

    try {
        btnSubmit.textContent = "Menyimpan...";
        const res = await fetch(id ? `${API_URL}/${id}` : API_URL, {
            method: id ? 'PUT' : 'POST',
            headers: getAuthHeaders(),
            body: formData
        });

        if (res.ok) { 
            resetForm(); 
            fetchItems();
        } else { alert('Gagal menyimpan data.'); }
    } catch (error) { alert('Terjadi kesalahan koneksi.'); } 
    finally { btnSubmit.textContent = id ? "Update Data" : "Simpan Data"; }
});

async function deleteItem(id) {
    if (!confirm('Hapus item ini?')) return;
    await fetch(`${API_URL}/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
    fetchItems();
}

function editItem(id, kode, nama, kategori, stok, stokMin, harga, supplier_id) {
    document.getElementById('itemId').value = id; 
    document.getElementById('kodeBarang').value = kode; 
    document.getElementById('namaBarang').value = nama;
    document.getElementById('kategori').value = kategori; 
    document.getElementById('stok').value = stok; 
    document.getElementById('stokMinimum').value = stokMin; 
    document.getElementById('harga').value = harga;
    document.getElementById('supplierSelect').value = supplier_id || '';
    
    document.getElementById('formTitle').innerHTML = 'Edit Item';
    document.getElementById('btnSubmit').textContent = "Update Data";
    document.getElementById('btnCancel').style.display = "block";
    document.getElementById('sec-inventory').scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
    document.getElementById('itemForm').reset();
    document.getElementById('itemId').value = '';
    document.getElementById('imagePreview').style.display = 'none';
    document.getElementById('imagePreviewText').style.display = 'block';
    
    document.getElementById('formTitle').innerHTML = 'Tambah Item';
    document.getElementById('btnSubmit').textContent = "Simpan Data";
    document.getElementById('btnCancel').style.display = "none";
}

// ==========================================
// TRANSACTIONS
// ==========================================
function populateTxSelect(items) {
    const select = document.getElementById('txItem');
    if(!select) return;
    const currVal = select.value;
    select.innerHTML = '<option value="">-- Pilih Barang --</option>' + 
        items.map(i => `<option value="${i.id}">[${i.kode_barang}] ${i.nama_barang} (Stok: ${i.stok})</option>`).join('');
    select.value = currVal;
}

document.getElementById('txForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnTxSubmit');
    const data = {
        inventory_id: parseInt(document.getElementById('txItem').value),
        tipe: document.getElementById('txTipe').value,
        quantity: parseInt(document.getElementById('txQty').value),
        keterangan: document.getElementById('txKeterangan').value
    };

    try {
        btn.textContent = "Menyimpan...";
        const res = await fetch(TRANSACTIONS_URL, {
            method: 'POST',
            headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        
        if (res.ok) {
            document.getElementById('txForm').reset();
            fetchTransactions();
            fetchItems(); // update stok
            alert("Transaksi berhasil dicatat!");
        } else {
            const err = await res.json();
            alert(err.message || "Gagal menyimpan transaksi");
        }
    } catch (e) {
        alert("Kesalahan koneksi.");
    } finally {
        btn.textContent = "Simpan Transaksi";
    }
});

async function fetchTransactions() {
    try {
        const res = await fetch(TRANSACTIONS_URL, { headers: getAuthHeaders() });
        if(!res.ok) return;
        const txs = await res.json();
        
        const tb = document.getElementById('txTableBody');
        if (!txs || txs.length === 0) {
            tb.innerHTML = '<tr><td colspan="6"><div class="empty-state">Belum ada transaksi.</div></td></tr>';
            return;
        }

        tb.innerHTML = txs.map(tx => {
            const badge = tx.tipe === 'IN' ? '<span class="badge badge-stok-aman">IN</span>' : '<span class="badge badge-stok-kritis">OUT</span>';
            return `
                <tr>
                    <td style="font-size:0.85rem">${formatDate(tx.timestamp)}</td>
                    <td><strong>${tx.item_name}</strong></td>
                    <td>${badge}</td>
                    <td>${tx.quantity}</td>
                    <td>${tx.keterangan}</td>
                    <td style="font-size:0.8rem; color:var(--text-muted)">${tx.username}</td>
                </tr>
            `;
        }).join('');
    } catch(e) {}
}

// ==========================================
// REPORTS
// ==========================================
document.getElementById('reportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const start = document.getElementById('repStartDate').value;
    const end = document.getElementById('repEndDate').value;
    
    try {
        const res = await fetch(`${TRANSACTIONS_URL}?start_date=${start}&end_date=${end}`, { headers: getAuthHeaders() });
        if(!res.ok) return;
        const txs = await res.json();
        
        const tb = document.getElementById('reportTableBody');
        if (!txs || txs.length === 0) {
            tb.innerHTML = '<tr><td colspan="6"><div class="empty-state">Tidak ada transaksi pada tanggal tersebut.</div></td></tr>';
            return;
        }

        tb.innerHTML = txs.map(tx => {
            const badge = tx.tipe === 'IN' ? '<span style="color:#6ee7b7">IN</span>' : '<span style="color:#fca5a5">OUT</span>';
            return `
                <tr>
                    <td style="font-size:0.85rem">${formatDate(tx.timestamp)}</td>
                    <td><strong>${tx.item_name}</strong></td>
                    <td>${badge}</td>
                    <td>${tx.quantity}</td>
                    <td>${tx.keterangan}</td>
                    <td style="font-size:0.8rem; color:var(--text-muted)">${tx.username}</td>
                </tr>
            `;
        }).join('');
    } catch(e) {}
});

function exportReportCSV() {
    // Get table rows
    const rows = document.querySelectorAll('#reportTableBody tr');
    if(rows.length === 0 || rows[0].innerText.includes("tanggal laporan") || rows[0].innerText.includes("Tidak ada transaksi")) {
        return alert("Tidak ada data laporan untuk diekspor.");
    }
    
    let csvContent = "Waktu,Barang,Tipe,Qty,Keterangan,User\n";
    rows.forEach(r => {
        const cols = r.querySelectorAll('td');
        if(cols.length > 0) {
            csvContent += `"${cols[0].innerText}","${cols[1].innerText}","${cols[2].innerText}","${cols[3].innerText}","${cols[4].innerText}","${cols[5].innerText}"\n`;
        }
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Laporan_Transaksi.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// ==========================================
// USERS CRUD
// ==========================================
async function fetchUsers() {
    try {
        const res = await fetch(USERS_URL, { headers: getAuthHeaders() });
        if(!res.ok) return;
        const users = await res.json();
        
        const tb = document.getElementById('usersTableBody');
        tb.innerHTML = users.map(u => `
            <tr>
                <td>${u.id}</td>
                <td><strong>${u.username}</strong></td>
                <td><span class="badge" style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.2)">${u.role}</span></td>
                <td>
                    ${u.username !== 'admin' ? `<button onclick="deleteUser(${u.id})" class="btn-danger">Hapus</button>` : '-'}
                </td>
            </tr>
        `).join('');
    } catch(e) {}
}

document.getElementById('userForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
        username: document.getElementById('regUsername').value,
        password: document.getElementById('regPassword').value,
        role: document.getElementById('regRole').value
    };

    try {
        const res = await fetch(USERS_URL, {
            method: 'POST',
            headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        
        if (res.ok) {
            document.getElementById('userForm').reset();
            fetchUsers();
        } else {
            const err = await res.json();
            alert(err.message || "Gagal menambah pengguna");
        }
    } catch(e) {}
});

async function deleteUser(id) {
    if(!confirm("Hapus pengguna ini?")) return;
    await fetch(`${USERS_URL}/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
    fetchUsers();
}

// ==========================================
// LOGS & CHARTS
// ==========================================
async function fetchLogs() {
    try {
        const res = await fetch(LOGS_URL, { headers: getAuthHeaders() });
        if (!res.ok) return;
        const logs = await res.json();
        const logsContainer = document.getElementById('historyLogs');
        
        if (!logs || logs.length === 0) {
            logsContainer.innerHTML = '<div style="text-align:center; font-size: 0.8rem; color: var(--text-muted);">Belum ada riwayat aktivitas.</div>';
            return;
        }

        logsContainer.innerHTML = logs.map(log => {
            let typeClass = log.action === 'HAPUS' ? 'log-danger' : log.action === 'UPDATE DATA' ? 'log-warning' : '';
            return `<div class="log-item ${typeClass}"><strong>[${log.action}]</strong> ${log.item_name} (Qty: ${log.quantity})<span class="log-time">${formatDate(log.timestamp)}</span></div>`;
        }).join('');
    } catch (e) {}
}

function updateAnalytics(items) {
    const categoryCounts = {};
    let totalValue = 0, criticalStock = 0;

    items.forEach(item => {
        categoryCounts[item.kategori] = (categoryCounts[item.kategori] || 0) + 1;
        totalValue += (item.harga * item.stok);
        if (item.stok <= item.stok_minimum) criticalStock++;
    });

    const labels = Object.keys(categoryCounts);
    const data = Object.values(categoryCounts);

    const ctx = document.getElementById('categoryChart').getContext('2d');
    if (categoryChartInstance) categoryChartInstance.destroy();
    
    categoryChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{ data: data, backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'], borderWidth: 0 }]
        },
        options: { plugins: { legend: { position: 'bottom', labels: { color: '#94a3b8', font: { size: 10 } } } }, cutout: '70%' }
    });

    document.getElementById('statTotalItem').textContent = items.length; // Per page for now
    document.getElementById('statTotalValue').textContent = formatRupiah(totalValue);
    document.getElementById('statCritical').textContent = criticalStock;
}

// ==========================================
// STOCK ALERTS & WA
// ==========================================
function updateAlerts(items) {
    const criticalItems = items.filter(i => i.stok <= i.stok_minimum);
    const badge = document.getElementById('alertBadge');
    
    if (criticalItems.length > 0) {
        badge.textContent = criticalItems.length;
        badge.style.display = 'block';
    } else {
        badge.style.display = 'none';
    }

    const tb = document.getElementById('alertTableBody');
    if(!tb) return;

    if (criticalItems.length === 0) {
        tb.innerHTML = '<tr><td colspan="4" style="text-align:center;">Stok semua barang aman.</td></tr>';
        return;
    }

    tb.innerHTML = criticalItems.map(item => {
        // Find supplier details
        let supp = null;
        if (item.supplier_id) {
            supp = suppliersData.find(s => s.id === item.supplier_id);
        }
        
        let actionBtn = '-';
        if (supp && supp.kontak) {
            // Clean contact number for WA
            let phone = supp.kontak.replace(/\D/g, '');
            if(phone.startsWith('0')) phone = '62' + phone.substring(1);
            
            const message = `Halo ${supp.nama}, kami ingin melakukan pemesanan ulang (restock) untuk barang *${item.nama_barang}* (${item.kode_barang}). Stok kami saat ini tersisa ${item.stok}.`;
            const waLink = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
            
            actionBtn = `<a href="${waLink}" target="_blank" class="btn-primary" style="display:inline-block; padding:0.4rem 0.8rem; text-decoration:none; font-size:0.8rem; background:#25D366;">WhatsApp</a>`;
        }

        return `
            <tr>
                <td><strong>${item.nama_barang}</strong><br><span style="font-size:0.75rem; color:var(--text-muted)">${item.kode_barang}</span></td>
                <td><span style="color:#fca5a5; font-weight:bold">${item.stok}</span> / ${item.stok_minimum}</td>
                <td style="font-size:0.85rem">${supp ? supp.nama : '<em>Tidak ada data</em>'}</td>
                <td>${actionBtn}</td>
            </tr>
        `;
    }).join('');
}

function openAlertModal() {
    openModal('alertModal');
}

// ==========================================
// QR SCANNER (WEBCAM)
// ==========================================
function openScanner() {
    openModal('scannerModal');
    
    if (html5QrcodeScanner) {
        html5QrcodeScanner.clear();
    }
    
    html5QrcodeScanner = new Html5QrcodeScanner("qr-reader", { fps: 10, qrbox: {width: 250, height: 250} }, false);
    html5QrcodeScanner.render(onScanSuccess, onScanFailure);
}

function closeScannerModal() {
    closeModal('scannerModal');
    if (html5QrcodeScanner) {
        html5QrcodeScanner.clear();
        html5QrcodeScanner = null;
    }
}

function onScanSuccess(decodedText, decodedResult) {
    // Found QR Code!
    closeScannerModal();
    
    // Switch to inventory or transactions?
    // Let's assume we search it in inventory
    switchMenu('inventory', document.querySelectorAll('.nav-item')[1]);
    document.getElementById('searchInput').value = decodedText;
    currentPage = 1;
    fetchItems();
    
    alert(`Mencari barang dengan kode: ${decodedText}`);
}

function onScanFailure(error) {
    // handle scan failure, usually better to ignore and keep scanning
}

function exportCSV() {
    if (inventoryData.length === 0) return alert("Tidak ada data.");
    let csvContent = "ID,Kode,Nama,Kategori,Stok,Harga\n" + 
        inventoryData.map(i => `${i.id},${i.kode_barang},"${i.nama_barang}",${i.kategori},${i.stok},${i.harga}`).join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Data_Inventaris.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// ==========================================
// BOOTSTRAP
// ==========================================
function initApp() {
    if (checkAuth()) {
        fetchSuppliers().then(() => fetchItems()); // fetch suppliers first for WA linking
    }
}
initApp();
