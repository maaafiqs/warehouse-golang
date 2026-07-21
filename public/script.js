const API_URL = '/api/inventory';
const LOGS_URL = '/api/inventory/logs';
const SUPPLIERS_URL = '/api/suppliers';

// Global State
let inventoryData = [];
let categoryChartInstance = null;
let currentPage = 1;
let totalPages = 1;
const limit = 5;

// ==========================================
// AUTHENTICATION & INITIALIZATION
// ==========================================
function getAuthHeaders() {
    const token = localStorage.getItem('token');
    return { 'Authorization': `Bearer ${token}` };
}

function checkAuth() {
    const token = localStorage.getItem('token');
    if (!token) {
        document.getElementById('loginScreen').classList.add('active');
        document.getElementById('appScreen').style.display = 'none';
        return false;
    }
    document.getElementById('loginScreen').classList.remove('active');
    document.getElementById('appScreen').style.display = 'block';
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
// QR CODE & MODALS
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
        const suppliers = await res.json();
        
        // Update Modal Table
        const tbody = document.getElementById('supplierTableBody');
        tbody.innerHTML = suppliers.map(s => `
            <tr>
                <td>${s.nama}</td>
                <td>${s.kontak}</td>
                <td><button onclick="deleteSupplier(${s.id})" class="btn-danger" style="padding:0.2rem 0.5rem">Hapus</button></td>
            </tr>
        `).join('');

        // Update Dropdown Form
        const select = document.getElementById('supplierSelect');
        const currVal = select.value;
        select.innerHTML = '<option value="">-- Pilih Supplier --</option>' + 
            suppliers.map(s => `<option value="${s.id}">${s.nama}</option>`).join('');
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
    const search = document.getElementById('searchInput').value;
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
        updateAnalytics(inventoryData); // Note: ideally analytics should pull all data, but we use page data for simplicity
        fetchLogs();
    } catch (e) {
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

document.getElementById('searchInput').addEventListener('keyup', (e) => {
    currentPage = 1;
    fetchItems();
});

function renderTable(items) {
    const tb = document.getElementById('tableBody');
    if (!items || items.length === 0) {
        tb.innerHTML = '<tr><td colspan="5"><div class="empty-state">Data tidak ditemukan.</div></td></tr>';
        return;
    }

    tb.innerHTML = items.map(item => {
        const badgeClass = item.stok > 10 ? 'badge-stok-aman' : 'badge-stok-kritis';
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
                        <button onclick="editItem(${item.id}, '${item.kode_barang}', '${item.nama_barang}', '${item.kategori}', ${item.stok}, ${item.harga}, ${item.supplier_id || ''})" class="btn-edit">Edit</button>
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
    
    // Gunakan FormData karena ada file upload
    const formData = new FormData();
    formData.append('kode_barang', document.getElementById('kodeBarang').value);
    formData.append('nama_barang', document.getElementById('namaBarang').value);
    formData.append('kategori', document.getElementById('kategori').value);
    formData.append('stok', document.getElementById('stok').value);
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
            body: formData // tidak perlu Content-Type khusus, browser otomatis atur multipart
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

function editItem(id, kode, nama, kategori, stok, harga, supplier_id) {
    document.getElementById('itemId').value = id; 
    document.getElementById('kodeBarang').value = kode; 
    document.getElementById('namaBarang').value = nama;
    document.getElementById('kategori').value = kategori; 
    document.getElementById('stok').value = stok; 
    document.getElementById('harga').value = harga;
    document.getElementById('supplierSelect').value = supplier_id || '';
    
    document.getElementById('formTitle').innerHTML = 'Edit Item';
    document.getElementById('btnSubmit').textContent = "Update Data";
    document.getElementById('btnCancel').style.display = "block";
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
        if (item.stok <= 10) criticalStock++;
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
        fetchItems();
        fetchSuppliers();
    }
}
initApp();
