const API_URL = '/api/inventory';
const LOGS_URL = '/api/inventory/logs';

const tableBody = document.getElementById('tableBody');
const itemForm = document.getElementById('itemForm');
const idInput = document.getElementById('itemId');
const kodeInput = document.getElementById('kodeBarang');
const namaInput = document.getElementById('namaBarang');
const kategoriInput = document.getElementById('kategori');
const stokInput = document.getElementById('stok');
const hargaInput = document.getElementById('harga');
const formTitle = document.getElementById('formTitle');
const btnSubmit = document.getElementById('btnSubmit');
const btnCancel = document.getElementById('btnCancel');
const searchInput = document.getElementById('searchInput');
const kategoriFilter = document.getElementById('kategoriFilter');
const kategoriList = document.getElementById('kategoriList');

let inventoryData = [];
let categoryChartInstance = null;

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
    kodeInput.value = `PRD-${year}-${randomNum}`;
}

// ==========================================
// EXPORT CSV
// ==========================================
function exportCSV() {
    if (inventoryData.length === 0) {
        alert("Tidak ada data untuk diekspor.");
        return;
    }
    
    // Header CSV
    let csvContent = "ID,Kode Barang,Nama Barang,Kategori,Stok,Harga Satuan\n";
    
    // Baris data
    inventoryData.forEach(item => {
        // Escape quotes jika ada koma di nama barang dsb
        const nama = `"${item.nama_barang.replace(/"/g, '""')}"`;
        const row = [item.id, item.kode_barang, nama, item.kategori, item.stok, item.harga];
        csvContent += row.join(",") + "\n";
    });

    // Create Blob and Download URL
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Data_Inventaris_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// ==========================================
// ANALYTICS & LOGS (CHART & HISTORY)
// ==========================================
function updateAnalytics(items) {
    // 1. Hitung kategori untuk Chart dan isi dropdown filter
    const categoryCounts = {};
    items.forEach(item => {
        categoryCounts[item.kategori] = (categoryCounts[item.kategori] || 0) + 1;
    });

    const labels = Object.keys(categoryCounts);
    const data = Object.values(categoryCounts);

    // Update Dropdown Filter Kategori & Datalist Autocomplete
    const currentFilterVal = kategoriFilter.value;
    kategoriFilter.innerHTML = '<option value="">Semua Kategori</option>';
    kategoriList.innerHTML = '';
    
    labels.forEach(cat => {
        kategoriFilter.innerHTML += `<option value="${cat}">${cat}</option>`;
        kategoriList.innerHTML += `<option value="${cat}">`;
    });
    kategoriFilter.value = currentFilterVal; // Restore filter selection if any

    // Render Chart
    const ctx = document.getElementById('categoryChart').getContext('2d');
    if (categoryChartInstance) {
        categoryChartInstance.destroy(); // Hancurkan chart lama sebelum buat baru
    }
    
    categoryChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: data,
                backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'],
                borderWidth: 0,
                hoverOffset: 4
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { position: 'bottom', labels: { color: '#94a3b8', font: { family: 'Inter', size: 10 } } }
            },
            cutout: '70%'
        }
    });

    // 2. Update Widget Statistik
    const totalItems = items.length;
    let totalValue = 0;
    let criticalStock = 0;

    items.forEach(item => {
        totalValue += (item.harga * item.stok);
        if (item.stok <= 10) criticalStock++;
    });

    document.getElementById('statTotalItem').textContent = totalItems;
    document.getElementById('statTotalValue').textContent = formatRupiah(totalValue);
    document.getElementById('statCritical').textContent = criticalStock;
}

async function fetchLogs() {
    try {
        const res = await fetch(LOGS_URL);
        if (!res.ok) return;
        const logs = await res.json();
        const logsContainer = document.getElementById('historyLogs');
        
        if (!logs || logs.length === 0) {
            logsContainer.innerHTML = '<div style="text-align:center; font-size: 0.8rem; color: var(--text-muted);">Belum ada riwayat aktivitas.</div>';
            return;
        }

        logsContainer.innerHTML = logs.map(log => {
            let typeClass = '';
            if (log.action === 'HAPUS') typeClass = 'log-danger';
            else if (log.action === 'UPDATE DATA') typeClass = 'log-warning';
            
            return `
                <div class="log-item ${typeClass}">
                    <strong>[${log.action}]</strong> ${log.item_name} (Qty: ${log.quantity})
                    <span class="log-time">${formatDate(log.timestamp)}</span>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error("Gagal mengambil log:", e);
    }
}

// ==========================================
// INVENTORY TABLE & CRUD LOGIC
// ==========================================
function renderTable(items) {
    if (!items || items.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="5"><div class="empty-state">Data inventaris kosong atau tidak ditemukan.</div></td></tr>';
        return;
    }

    tableBody.innerHTML = items.map(item => {
        const badgeClass = item.stok > 10 ? 'badge-stok-aman' : 'badge-stok-kritis';
        return `
            <tr>
                <td><strong style="color: #94a3b8;">${item.kode_barang}</strong></td>
                <td style="font-weight: 500;">
                    ${item.nama_barang}
                    <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.2rem;">${item.kategori}</div>
                </td>
                <td><span style="color: #6ee7b7; font-weight: 600;">${formatRupiah(item.harga)}</span></td>
                <td><span class="badge ${badgeClass}">${item.stok} Unit</span></td>
                <td>
                    <div class="actions">
                        <button onclick="editItem(${item.id}, '${item.kode_barang}', '${item.nama_barang}', '${item.kategori}', ${item.stok}, ${item.harga})" class="btn-edit">Edit</button>
                        <button onclick="deleteItem(${item.id})" class="btn-danger">Hapus</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

async function fetchItems() {
    try {
        const response = await fetch(API_URL);
        if (!response.ok) throw new Error('Network response error');
        inventoryData = await response.json();
        
        filterTable(); // Render according to current filters
        updateAnalytics(inventoryData);
        fetchLogs();
    } catch (error) {
        tableBody.innerHTML = `<tr><td colspan="5" style="color:#ef4444;text-align:center;">Gagal terhubung ke server. Pastikan Go Fiber berjalan.</td></tr>`;
    }
}

function filterTable() {
    const searchTerm = searchInput.value.toLowerCase();
    const catFilter = kategoriFilter.value;
    
    const filtered = inventoryData.filter(item => {
        const matchSearch = item.nama_barang.toLowerCase().includes(searchTerm) || 
                            item.kode_barang.toLowerCase().includes(searchTerm);
        const matchCat = catFilter === "" || item.kategori === catFilter;
        return matchSearch && matchCat;
    });
    
    renderTable(filtered);
}

searchInput.addEventListener('keyup', filterTable);

itemForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = idInput.value;
    const data = {
        kode_barang: kodeInput.value,
        nama_barang: namaInput.value,
        kategori: kategoriInput.value,
        stok: parseInt(stokInput.value),
        harga: parseInt(hargaInput.value)
    };

    try {
        btnSubmit.textContent = "Menyimpan...";
        const res = await fetch(id ? `${API_URL}/${id}` : API_URL, {
            method: id ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        if (res.ok) { 
            resetForm(); 
            fetchItems();
        } else {
            alert('Gagal menyimpan data.');
        }
    } catch (error) { 
        alert('Terjadi kesalahan koneksi.'); 
    } finally { 
        btnSubmit.textContent = id ? "Update Data" : "Simpan Data"; 
    }
});

async function deleteItem(id) {
    if (!confirm('Hapus item ini dari sistem? (Akan dicatat di Log)')) return;
    try {
        if ((await fetch(`${API_URL}/${id}`, { method: 'DELETE' })).ok) {
            fetchItems();
        } else {
            alert('Gagal menghapus data.');
        }
    } catch (error) {}
}

function editItem(id, kode, nama, kategori, stok, harga) {
    idInput.value = id; kodeInput.value = kode; namaInput.value = nama;
    kategoriInput.value = kategori; stokInput.value = stok; hargaInput.value = harga;
    
    formTitle.innerHTML = '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg> Edit Item';
    btnSubmit.textContent = "Update Data";
    btnCancel.style.display = "block";
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
    idInput.value = ''; kodeInput.value = ''; namaInput.value = ''; 
    kategoriInput.value = ''; stokInput.value = ''; hargaInput.value = '';
    
    formTitle.innerHTML = '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M20 14.66V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5.34"></path><polygon points="18 2 22 6 12 16 8 16 8 12 18 2"></polygon></svg> Tambah Item';
    btnSubmit.textContent = "Simpan Data";
    btnCancel.style.display = "none";
}

// Initialize
fetchItems();
