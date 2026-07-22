package main

import (
	"database/sql"
	"fmt"
	"log"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/cors"
	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

var db *sql.DB
var jwtSecret = []byte("super-secret-key-enterprise")

// Models
type User struct {
	ID           int    `json:"id"`
	Username     string `json:"username"`
	PasswordHash string `json:"-"`
	Role         string `json:"role"`
}

type Supplier struct {
	ID     int    `json:"id"`
	Nama   string `json:"nama"`
	Kontak string `json:"kontak"`
	Alamat string `json:"alamat"`
}

type Inventory struct {
	ID          int            `json:"id"`
	KodeBarang  string         `json:"kode_barang"`
	NamaBarang  string         `json:"nama_barang"`
	Kategori    string         `json:"kategori"`
	Stok        int            `json:"stok"`
	StokMinimum int            `json:"stok_minimum"`
	Harga       int            `json:"harga"`
	SupplierID  sql.NullInt64  `json:"-"`
	SuppIDJSON  *int           `json:"supplier_id"`
	ImageURL    sql.NullString `json:"-"`
	ImgURLJSON  string         `json:"image_url"`
}

type InventoryLog struct {
	ID        int    `json:"id"`
	Action    string `json:"action"`
	ItemName  string `json:"item_name"`
	Quantity  int    `json:"quantity"`
	Timestamp string `json:"timestamp"`
}

type Transaction struct {
	ID          int     `json:"id"`
	InventoryID int     `json:"inventory_id"`
	ItemName    string  `json:"item_name"`
	Tipe        string  `json:"tipe"`
	Quantity    int     `json:"quantity"`
	Keterangan  string  `json:"keterangan"`
	Timestamp   string  `json:"timestamp"`
	UserID      *int    `json:"user_id"`
	Username    string  `json:"username"`
}

func initDatabase() {
	var err error
	dsn := "root:@tcp(127.0.0.1:3306)/belajar-golang"
	db, err = sql.Open("mysql", dsn)
	if err != nil {
		log.Fatal("Gagal koneksi ke database:", err)
	}

	err = db.Ping()
	if err != nil {
		log.Fatal("Database tidak merespon:", err)
	}

	// Buat direktori upload jika belum ada
	if err := os.MkdirAll("./public/uploads", 0755); err != nil {
		log.Fatal(err)
	}

	// 1. Users
	db.Exec(`CREATE TABLE IF NOT EXISTS users (
		id INT AUTO_INCREMENT PRIMARY KEY,
		username VARCHAR(50) NOT NULL UNIQUE,
		password_hash VARCHAR(255) NOT NULL,
		role VARCHAR(20) DEFAULT 'staff'
	);`)
	db.Exec("ALTER TABLE users ADD COLUMN role VARCHAR(20) DEFAULT 'staff';")

	// 2. Suppliers
	db.Exec(`CREATE TABLE IF NOT EXISTS suppliers (
		id INT AUTO_INCREMENT PRIMARY KEY,
		nama VARCHAR(100) NOT NULL,
		kontak VARCHAR(50),
		alamat TEXT
	);`)

	// 3. Inventory
	db.Exec(`CREATE TABLE IF NOT EXISTS inventory (
		id INT AUTO_INCREMENT PRIMARY KEY,
		kode_barang VARCHAR(50) NOT NULL,
		nama_barang VARCHAR(100) NOT NULL,
		kategori VARCHAR(50) NOT NULL,
		stok INT NOT NULL DEFAULT 0,
		stok_minimum INT NOT NULL DEFAULT 0,
		harga INT NOT NULL DEFAULT 0,
		image_url VARCHAR(255) DEFAULT '',
		supplier_id INT DEFAULT NULL,
		FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
	);`)

	// Alter just in case running from old db
	db.Exec("ALTER TABLE inventory ADD COLUMN harga INT NOT NULL DEFAULT 0;")
	db.Exec("ALTER TABLE inventory ADD COLUMN image_url VARCHAR(255) DEFAULT '';")
	db.Exec("ALTER TABLE inventory ADD COLUMN supplier_id INT DEFAULT NULL;")
	db.Exec("ALTER TABLE inventory ADD COLUMN stok_minimum INT NOT NULL DEFAULT 0;")

	// 4. Logs
	db.Exec(`CREATE TABLE IF NOT EXISTS inventory_logs (
		id INT AUTO_INCREMENT PRIMARY KEY,
		action VARCHAR(20) NOT NULL,
		item_name VARCHAR(100) NOT NULL,
		quantity INT NOT NULL,
		timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);`)

	// 5. Transactions
	db.Exec(`CREATE TABLE IF NOT EXISTS transactions (
		id INT AUTO_INCREMENT PRIMARY KEY,
		inventory_id INT,
		tipe VARCHAR(10) NOT NULL,
		quantity INT NOT NULL,
		keterangan TEXT,
		timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		user_id INT,
		FOREIGN KEY (inventory_id) REFERENCES inventory(id) ON DELETE CASCADE,
		FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
	);`)

	// Insert Default Admin
	var count int
	db.QueryRow("SELECT COUNT(*) FROM users").Scan(&count)
	if count == 0 {
		hashed, _ := bcrypt.GenerateFromPassword([]byte("admin123"), bcrypt.DefaultCost)
		db.Exec("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)", "admin", string(hashed), "admin")
		fmt.Println("User default dibuat: admin / admin123")
	}

	fmt.Println("Sistem Database Ultimate Enterprise siap digunakan.")
}

func recordLog(action, itemName string, quantity int) {
	db.Exec("INSERT INTO inventory_logs (action, item_name, quantity) VALUES (?, ?, ?)", action, itemName, quantity)
}

// Auth Middleware
func AuthRequired(c *fiber.Ctx) error {
	authHeader := c.Get("Authorization")
	if !strings.HasPrefix(authHeader, "Bearer ") {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"message": "Unauthorized, missing token"})
	}

	tokenStr := strings.TrimPrefix(authHeader, "Bearer ")
	token, err := jwt.Parse(tokenStr, func(t *jwt.Token) (interface{}, error) {
		return jwtSecret, nil
	})

	if err != nil || !token.Valid {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"message": "Unauthorized, invalid token"})
	}

	claims := token.Claims.(jwt.MapClaims)
	c.Locals("user_id", claims["user_id"])
	c.Locals("role", claims["role"])

	return c.Next()
}

func AdminRequired(c *fiber.Ctx) error {
	role := c.Locals("role")
	if role != "admin" {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"message": "Akses ditolak, butuh hak Admin"})
	}
	return c.Next()
}

func main() {
	initDatabase()
	defer db.Close()

	app := fiber.New()
	app.Use(cors.New())
	app.Static("/", "./public")

	// ====================
	// AUTHENTICATION
	// ====================
	app.Post("/api/login", func(c *fiber.Ctx) error {
		type LoginReq struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		req := new(LoginReq)
		if err := c.BodyParser(req); err != nil {
			return c.Status(400).SendString(err.Error())
		}

		var user User
		err := db.QueryRow("SELECT id, username, password_hash, role FROM users WHERE username = ?", req.Username).Scan(&user.ID, &user.Username, &user.PasswordHash, &user.Role)
		if err != nil {
			return c.Status(401).JSON(fiber.Map{"message": "Username atau Password salah!"})
		}

		if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
			return c.Status(401).JSON(fiber.Map{"message": "Username atau Password salah!"})
		}

		// Create token
		token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"user_id": user.ID,
			"role":    user.Role,
			"exp":     time.Now().Add(time.Hour * 24).Unix(),
		})

		tokenString, err := token.SignedString(jwtSecret)
		if err != nil {
			return c.Status(500).JSON(fiber.Map{"message": "Gagal generate token"})
		}


		return c.JSON(fiber.Map{
			"message": "Login sukses",
			"token":   tokenString,
		})
	})

	// Setup API group protected by JWT
	api := app.Group("/api", AuthRequired)

	// ====================
	// SUPPLIERS
	// ====================
	api.Get("/suppliers", func(c *fiber.Ctx) error {
		rows, err := db.Query("SELECT id, nama, kontak, alamat FROM suppliers ORDER BY nama ASC")
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var items []Supplier
		for rows.Next() {
			var s Supplier
			rows.Scan(&s.ID, &s.Nama, &s.Kontak, &s.Alamat)
			items = append(items, s)
		}
		if items == nil {
			items = []Supplier{}
		}
		return c.JSON(items)
	})

	api.Post("/suppliers", func(c *fiber.Ctx) error {
		s := new(Supplier)
		if err := c.BodyParser(s); err != nil {
			return c.Status(400).SendString(err.Error())
		}
		db.Exec("INSERT INTO suppliers (nama, kontak, alamat) VALUES (?, ?, ?)", s.Nama, s.Kontak, s.Alamat)
		return c.Status(201).JSON(fiber.Map{"message": "Supplier berhasil ditambah"})
	})

	api.Delete("/suppliers/:id", func(c *fiber.Ctx) error {
		db.Exec("DELETE FROM suppliers WHERE id = ?", c.Params("id"))
		return c.JSON(fiber.Map{"message": "Supplier berhasil dihapus"})
	})

	// ====================
	// INVENTORY
	// ====================
	// Paginasi & Pencarian
	api.Get("/inventory", func(c *fiber.Ctx) error {
		page, _ := strconv.Atoi(c.Query("page", "1"))
		limit, _ := strconv.Atoi(c.Query("limit", "1000")) // default large limit for backwards compatibility in UI
		search := c.Query("search", "")
		
		offset := (page - 1) * limit

		searchQuery := "%" + search + "%"
		
		// Get total count
		var total int
		db.QueryRow("SELECT COUNT(*) FROM inventory WHERE nama_barang LIKE ? OR kode_barang LIKE ?", searchQuery, searchQuery).Scan(&total)

		rows, err := db.Query(`
			SELECT id, kode_barang, nama_barang, kategori, stok, stok_minimum, harga, image_url, supplier_id 
			FROM inventory 
			WHERE nama_barang LIKE ? OR kode_barang LIKE ? 
			ORDER BY id DESC LIMIT ? OFFSET ?`, 
			searchQuery, searchQuery, limit, offset)
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var items []Inventory
		for rows.Next() {
			var i Inventory
			if err := rows.Scan(&i.ID, &i.KodeBarang, &i.NamaBarang, &i.Kategori, &i.Stok, &i.StokMinimum, &i.Harga, &i.ImageURL, &i.SupplierID); err != nil {
				return c.Status(500).SendString(err.Error())
			}
			
			if i.ImageURL.Valid {
				i.ImgURLJSON = i.ImageURL.String
			}
			if i.SupplierID.Valid {
				v := int(i.SupplierID.Int64)
				i.SuppIDJSON = &v
			}
			
			items = append(items, i)
		}
		if items == nil {
			items = []Inventory{}
		}
		
		return c.JSON(fiber.Map{
			"data": items,
			"total": total,
			"page": page,
			"total_pages": math.Ceil(float64(total) / float64(limit)),
		})
	})

	// Upload Multipart form
	api.Post("/inventory", func(c *fiber.Ctx) error {
		kode := c.FormValue("kode_barang")
		nama := c.FormValue("nama_barang")
		kategori := c.FormValue("kategori")
		stok, _ := strconv.Atoi(c.FormValue("stok"))
		stok_minimum, _ := strconv.Atoi(c.FormValue("stok_minimum"))
		harga, _ := strconv.Atoi(c.FormValue("harga"))
		supplierIDStr := c.FormValue("supplier_id")

		var suppID *int
		if supplierIDStr != "" {
			id, _ := strconv.Atoi(supplierIDStr)
			suppID = &id
		}

		// Handle file upload
		var imageURL string
		file, err := c.FormFile("image")
		if err == nil && file != nil {
			filename := fmt.Sprintf("%d_%s", time.Now().Unix(), file.Filename)
			if err := c.SaveFile(file, filepath.Join("./public/uploads", filename)); err == nil {
				imageURL = "/uploads/" + filename
			}
		}

		result, err := db.Exec(`INSERT INTO inventory (kode_barang, nama_barang, kategori, stok, stok_minimum, harga, supplier_id, image_url) 
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, kode, nama, kategori, stok, stok_minimum, harga, suppID, imageURL)
		
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		
		recordLog("TAMBAH BARU", nama, stok)
		lastID, _ := result.LastInsertId()
		
		return c.Status(201).JSON(fiber.Map{"message": "Data berhasil disimpan!", "id": lastID})
	})

	api.Put("/inventory/:id", func(c *fiber.Ctx) error {
		id := c.Params("id")
		kode := c.FormValue("kode_barang")
		nama := c.FormValue("nama_barang")
		kategori := c.FormValue("kategori")
		stok, _ := strconv.Atoi(c.FormValue("stok"))
		stok_minimum, _ := strconv.Atoi(c.FormValue("stok_minimum"))
		harga, _ := strconv.Atoi(c.FormValue("harga"))
		supplierIDStr := c.FormValue("supplier_id")

		var suppID *int
		if supplierIDStr != "" {
			sid, _ := strconv.Atoi(supplierIDStr)
			suppID = &sid
		}

		// Fetch existing image first
		var existingImg sql.NullString
		db.QueryRow("SELECT image_url FROM inventory WHERE id = ?", id).Scan(&existingImg)
		imageURL := existingImg.String

		file, err := c.FormFile("image")
		if err == nil && file != nil {
			filename := fmt.Sprintf("%d_%s", time.Now().Unix(), file.Filename)
			if err := c.SaveFile(file, filepath.Join("./public/uploads", filename)); err == nil {
				imageURL = "/uploads/" + filename
				// optionally delete old file, but we'll skip for simplicity
			}
		}

		db.Exec(`UPDATE inventory SET kode_barang = ?, nama_barang = ?, kategori = ?, stok = ?, stok_minimum = ?, harga = ?, supplier_id = ?, image_url = ? WHERE id = ?`,
			kode, nama, kategori, stok, stok_minimum, harga, suppID, imageURL, id)

		recordLog("UPDATE DATA", nama, stok)
		return c.JSON(fiber.Map{"message": "Data berhasil diupdate!"})
	})

	api.Delete("/inventory/:id", func(c *fiber.Ctx) error {
		id := c.Params("id")
		var itemName string
		var stok int
		db.QueryRow("SELECT nama_barang, stok FROM inventory WHERE id = ?", id).Scan(&itemName, &stok)
		db.Exec("DELETE FROM inventory WHERE id = ?", id)
		recordLog("HAPUS", itemName, stok)
		return c.JSON(fiber.Map{"message": "Data berhasil dihapus!"})
	})

	// ====================
	// LOGS
	// ====================
	api.Get("/inventory/logs", func(c *fiber.Ctx) error {
		rows, err := db.Query("SELECT id, action, item_name, quantity, timestamp FROM inventory_logs ORDER BY id DESC LIMIT 15")
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var logs []InventoryLog
		for rows.Next() {
			var l InventoryLog
			rows.Scan(&l.ID, &l.Action, &l.ItemName, &l.Quantity, &l.Timestamp)
			logs = append(logs, l)
		}
		if logs == nil {
			logs = []InventoryLog{}
		}
		return c.JSON(logs)
	})

	// ====================
	// USERS (Admin Only)
	// ====================
	api.Get("/users", AdminRequired, func(c *fiber.Ctx) error {
		rows, err := db.Query("SELECT id, username, role FROM users")
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var users []User
		for rows.Next() {
			var u User
			rows.Scan(&u.ID, &u.Username, &u.Role)
			users = append(users, u)
		}
		if users == nil {
			users = []User{}
		}
		return c.JSON(users)
	})

	api.Post("/users", AdminRequired, func(c *fiber.Ctx) error {
		type CreateUserReq struct {
			Username string `json:"username"`
			Password string `json:"password"`
			Role     string `json:"role"`
		}
		req := new(CreateUserReq)
		if err := c.BodyParser(req); err != nil {
			return c.Status(400).SendString(err.Error())
		}
		hashed, _ := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
		role := req.Role
		if role == "" {
			role = "staff"
		}
		_, err := db.Exec("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)", req.Username, string(hashed), role)
		if err != nil {
			return c.Status(500).JSON(fiber.Map{"message": "Gagal menambah user, mungkin username sudah ada"})
		}
		return c.Status(201).JSON(fiber.Map{"message": "User berhasil ditambah"})
	})

	api.Delete("/users/:id", AdminRequired, func(c *fiber.Ctx) error {
		id := c.Params("id")
		db.Exec("DELETE FROM users WHERE id = ?", id)
		return c.JSON(fiber.Map{"message": "User berhasil dihapus"})
	})

	// ====================
	// TRANSACTIONS
	// ====================
	api.Get("/transactions", func(c *fiber.Ctx) error {
		startDate := c.Query("start_date", "")
		endDate := c.Query("end_date", "")

		query := `SELECT t.id, t.inventory_id, i.nama_barang, t.tipe, t.quantity, t.keterangan, t.timestamp, t.user_id, COALESCE(u.username, 'Unknown') as username 
		          FROM transactions t
				  LEFT JOIN inventory i ON t.inventory_id = i.id
				  LEFT JOIN users u ON t.user_id = u.id`
		
		var rows *sql.Rows
		var err error

		if startDate != "" && endDate != "" {
			query += " WHERE DATE(t.timestamp) >= ? AND DATE(t.timestamp) <= ? ORDER BY t.timestamp DESC"
			rows, err = db.Query(query, startDate, endDate)
		} else {
			query += " ORDER BY t.timestamp DESC LIMIT 100"
			rows, err = db.Query(query)
		}

		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var txs []Transaction
		for rows.Next() {
			var tx Transaction
			var itemName sql.NullString
			if err := rows.Scan(&tx.ID, &tx.InventoryID, &itemName, &tx.Tipe, &tx.Quantity, &tx.Keterangan, &tx.Timestamp, &tx.UserID, &tx.Username); err == nil {
				tx.ItemName = itemName.String
				txs = append(txs, tx)
			}
		}
		if txs == nil {
			txs = []Transaction{}
		}
		return c.JSON(txs)
	})

	api.Post("/transactions", func(c *fiber.Ctx) error {
		type TxReq struct {
			InventoryID int    `json:"inventory_id"`
			Tipe        string `json:"tipe"` // IN or OUT
			Quantity    int    `json:"quantity"`
			Keterangan  string `json:"keterangan"`
		}
		req := new(TxReq)
		if err := c.BodyParser(req); err != nil {
			return c.Status(400).SendString(err.Error())
		}

		userID := c.Locals("user_id")

		tx, err := db.Begin()
		if err != nil {
			return c.Status(500).SendString("Database error")
		}

		var currentStok int
		var itemName string
		err = tx.QueryRow("SELECT stok, nama_barang FROM inventory WHERE id = ?", req.InventoryID).Scan(&currentStok, &itemName)
		if err != nil {
			tx.Rollback()
			return c.Status(404).SendString("Barang tidak ditemukan")
		}

		newStok := currentStok
		if req.Tipe == "IN" {
			newStok += req.Quantity
		} else if req.Tipe == "OUT" {
			newStok -= req.Quantity
			if newStok < 0 {
				tx.Rollback()
				return c.Status(400).JSON(fiber.Map{"message": "Stok tidak mencukupi!"})
			}
		} else {
			tx.Rollback()
			return c.Status(400).SendString("Tipe transaksi invalid")
		}

		_, err = tx.Exec("UPDATE inventory SET stok = ? WHERE id = ?", newStok, req.InventoryID)
		if err != nil {
			tx.Rollback()
			return c.Status(500).SendString("Gagal update stok")
		}

		_, err = tx.Exec("INSERT INTO transactions (inventory_id, tipe, quantity, keterangan, user_id) VALUES (?, ?, ?, ?, ?)", 
			req.InventoryID, req.Tipe, req.Quantity, req.Keterangan, userID)
		if err != nil {
			tx.Rollback()
			return c.Status(500).SendString("Gagal insert transaksi")
		}

		// Also record log for backwards compatibility with dashboard widget
		logAction := "STOK MASUK"
		if req.Tipe == "OUT" {
			logAction = "STOK KELUAR"
		}
		tx.Exec("INSERT INTO inventory_logs (action, item_name, quantity) VALUES (?, ?, ?)", logAction, itemName, req.Quantity)

		tx.Commit()
		return c.Status(201).JSON(fiber.Map{"message": "Transaksi berhasil disimpan"})
	})

	log.Fatal(app.Listen(":8080"))
}
