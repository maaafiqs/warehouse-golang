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
}

type Supplier struct {
	ID     int    `json:"id"`
	Nama   string `json:"nama"`
	Kontak string `json:"kontak"`
	Alamat string `json:"alamat"`
}

type Inventory struct {
	ID         int            `json:"id"`
	KodeBarang string         `json:"kode_barang"`
	NamaBarang string         `json:"nama_barang"`
	Kategori   string         `json:"kategori"`
	Stok       int            `json:"stok"`
	Harga      int            `json:"harga"`
	SupplierID sql.NullInt64  `json:"-"`
	SuppIDJSON *int           `json:"supplier_id"`
	ImageURL   sql.NullString `json:"-"`
	ImgURLJSON string         `json:"image_url"`
}

type InventoryLog struct {
	ID        int    `json:"id"`
	Action    string `json:"action"`
	ItemName  string `json:"item_name"`
	Quantity  int    `json:"quantity"`
	Timestamp string `json:"timestamp"`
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
		password_hash VARCHAR(255) NOT NULL
	);`)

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
		harga INT NOT NULL DEFAULT 0,
		image_url VARCHAR(255) DEFAULT '',
		supplier_id INT DEFAULT NULL,
		FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
	);`)

	// Alter just in case running from old db
	db.Exec("ALTER TABLE inventory ADD COLUMN harga INT NOT NULL DEFAULT 0;")
	db.Exec("ALTER TABLE inventory ADD COLUMN image_url VARCHAR(255) DEFAULT '';")
	db.Exec("ALTER TABLE inventory ADD COLUMN supplier_id INT DEFAULT NULL;")

	// 4. Logs
	db.Exec(`CREATE TABLE IF NOT EXISTS inventory_logs (
		id INT AUTO_INCREMENT PRIMARY KEY,
		action VARCHAR(20) NOT NULL,
		item_name VARCHAR(100) NOT NULL,
		quantity INT NOT NULL,
		timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);`)

	// Insert Default Admin
	var count int
	db.QueryRow("SELECT COUNT(*) FROM users").Scan(&count)
	if count == 0 {
		hashed, _ := bcrypt.GenerateFromPassword([]byte("admin123"), bcrypt.DefaultCost)
		db.Exec("INSERT INTO users (username, password_hash) VALUES (?, ?)", "admin", string(hashed))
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
		err := db.QueryRow("SELECT id, username, password_hash FROM users WHERE username = ?", req.Username).Scan(&user.ID, &user.Username, &user.PasswordHash)
		if err != nil {
			return c.Status(401).JSON(fiber.Map{"message": "Username atau Password salah!"})
		}

		if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
			return c.Status(401).JSON(fiber.Map{"message": "Username atau Password salah!"})
		}

		// Create token
		token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"user_id": user.ID,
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
			SELECT id, kode_barang, nama_barang, kategori, stok, harga, image_url, supplier_id 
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
			if err := rows.Scan(&i.ID, &i.KodeBarang, &i.NamaBarang, &i.Kategori, &i.Stok, &i.Harga, &i.ImageURL, &i.SupplierID); err != nil {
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

		result, err := db.Exec(`INSERT INTO inventory (kode_barang, nama_barang, kategori, stok, harga, supplier_id, image_url) 
			VALUES (?, ?, ?, ?, ?, ?, ?)`, kode, nama, kategori, stok, harga, suppID, imageURL)
		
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

		db.Exec(`UPDATE inventory SET kode_barang = ?, nama_barang = ?, kategori = ?, stok = ?, harga = ?, supplier_id = ?, image_url = ? WHERE id = ?`,
			kode, nama, kategori, stok, harga, suppID, imageURL, id)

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

	log.Fatal(app.Listen(":8080"))
}
