package main

import (
	"database/sql"
	"fmt"
	"log"

	_ "github.com/go-sql-driver/mysql"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/cors"
)

type Inventory struct {
	ID         int    `json:"id"`
	KodeBarang string `json:"kode_barang"`
	NamaBarang string `json:"nama_barang"`
	Kategori   string `json:"kategori"`
	Stok       int    `json:"stok"`
	Harga      int    `json:"harga"`
}

type InventoryLog struct {
	ID        int    `json:"id"`
	Action    string `json:"action"`
	ItemName  string `json:"item_name"`
	Quantity  int    `json:"quantity"`
	Timestamp string `json:"timestamp"`
}

var db *sql.DB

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

	// 1. Buat tabel inventory jika belum ada
	createInventoryQuery := `
	CREATE TABLE IF NOT EXISTS inventory (
		id INT AUTO_INCREMENT PRIMARY KEY,
		kode_barang VARCHAR(50) NOT NULL,
		nama_barang VARCHAR(100) NOT NULL,
		kategori VARCHAR(50) NOT NULL,
		stok INT NOT NULL DEFAULT 0,
		harga INT NOT NULL DEFAULT 0
	);`
	_, err = db.Exec(createInventoryQuery)
	if err != nil {
		log.Println("Peringatan: Gagal membuat tabel inventory:", err)
	}
	db.Exec("ALTER TABLE inventory ADD COLUMN harga INT NOT NULL DEFAULT 0;") // Jika sblmnya belum ada

	// 2. Buat tabel inventory_logs jika belum ada
	createLogsQuery := `
	CREATE TABLE IF NOT EXISTS inventory_logs (
		id INT AUTO_INCREMENT PRIMARY KEY,
		action VARCHAR(20) NOT NULL,
		item_name VARCHAR(100) NOT NULL,
		quantity INT NOT NULL,
		timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);`
	_, err = db.Exec(createLogsQuery)
	if err != nil {
		log.Println("Peringatan: Gagal membuat tabel inventory_logs:", err)
	}

	fmt.Println("Sistem Database Enterprise siap digunakan.")
}

// Helper untuk mencatat log
func recordLog(action, itemName string, quantity int) {
	_, err := db.Exec("INSERT INTO inventory_logs (action, item_name, quantity) VALUES (?, ?, ?)", action, itemName, quantity)
	if err != nil {
		log.Println("Gagal mencatat log:", err)
	}
}

func main() {
	initDatabase()
	defer db.Close()

	app := fiber.New()
	app.Use(cors.New())
	app.Static("/", "./public")

	// GET All Inventory
	app.Get("/api/inventory", func(c *fiber.Ctx) error {
		rows, err := db.Query("SELECT id, kode_barang, nama_barang, kategori, stok, harga FROM inventory ORDER BY id DESC")
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var items []Inventory
		for rows.Next() {
			var i Inventory
			if err := rows.Scan(&i.ID, &i.KodeBarang, &i.NamaBarang, &i.Kategori, &i.Stok, &i.Harga); err != nil {
				return c.Status(500).SendString(err.Error())
			}
			items = append(items, i)
		}
		if items == nil {
			items = []Inventory{}
		}
		return c.JSON(items)
	})

	// GET Logs
	app.Get("/api/inventory/logs", func(c *fiber.Ctx) error {
		rows, err := db.Query("SELECT id, action, item_name, quantity, timestamp FROM inventory_logs ORDER BY id DESC LIMIT 15")
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}
		defer rows.Close()

		var logs []InventoryLog
		for rows.Next() {
			var l InventoryLog
			if err := rows.Scan(&l.ID, &l.Action, &l.ItemName, &l.Quantity, &l.Timestamp); err != nil {
				return c.Status(500).SendString(err.Error())
			}
			logs = append(logs, l)
		}
		if logs == nil {
			logs = []InventoryLog{}
		}
		return c.JSON(logs)
	})

	// POST
	app.Post("/api/inventory", func(c *fiber.Ctx) error {
		i := new(Inventory)
		if err := c.BodyParser(i); err != nil {
			return c.Status(400).SendString(err.Error())
		}

		query := "INSERT INTO inventory (kode_barang, nama_barang, kategori, stok, harga) VALUES (?, ?, ?, ?, ?)"
		result, err := db.Exec(query, i.KodeBarang, i.NamaBarang, i.Kategori, i.Stok, i.Harga)
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}

		lastID, _ := result.LastInsertId()
		i.ID = int(lastID)

		// Record Log
		recordLog("TAMBAH BARU", i.NamaBarang, i.Stok)

		return c.Status(201).JSON(fiber.Map{
			"message": "Data berhasil disimpan!",
			"data":    i,
		})
	})

	// GET By ID
	app.Get("/api/inventory/:id", func(c *fiber.Ctx) error {
		id := c.Params("id")
		row := db.QueryRow("SELECT id, kode_barang, nama_barang, kategori, stok, harga FROM inventory WHERE id = ?", id)
		
		var i Inventory
		if err := row.Scan(&i.ID, &i.KodeBarang, &i.NamaBarang, &i.Kategori, &i.Stok, &i.Harga); err != nil {
			if err == sql.ErrNoRows {
				return c.Status(404).JSON(fiber.Map{"message": "Data tidak ditemukan"})
			}
			return c.Status(500).SendString(err.Error())
		}
		return c.JSON(i)
	})

	// PUT
	app.Put("/api/inventory/:id", func(c *fiber.Ctx) error {
		id := c.Params("id")
		i := new(Inventory)
		if err := c.BodyParser(i); err != nil {
			return c.Status(400).SendString(err.Error())
		}

		query := "UPDATE inventory SET kode_barang = ?, nama_barang = ?, kategori = ?, stok = ?, harga = ? WHERE id = ?"
		result, err := db.Exec(query, i.KodeBarang, i.NamaBarang, i.Kategori, i.Stok, i.Harga, id)
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}

		rowsAffected, _ := result.RowsAffected()
		if rowsAffected == 0 {
			return c.Status(404).JSON(fiber.Map{"message": "Data tidak ditemukan atau tidak ada perubahan"})
		}

		// Record Log
		recordLog("UPDATE DATA", i.NamaBarang, i.Stok)

		return c.JSON(fiber.Map{"message": "Data berhasil diupdate!"})
	})

	// DELETE
	app.Delete("/api/inventory/:id", func(c *fiber.Ctx) error {
		id := c.Params("id")
		
		// Get item name before deleting for the log
		var itemName string
		var stok int
		err := db.QueryRow("SELECT nama_barang, stok FROM inventory WHERE id = ?", id).Scan(&itemName, &stok)
		if err != nil {
			itemName = fmt.Sprintf("ID: %s", id) // fallback
			stok = 0
		}

		query := "DELETE FROM inventory WHERE id = ?"
		result, err := db.Exec(query, id)
		if err != nil {
			return c.Status(500).SendString(err.Error())
		}

		rowsAffected, _ := result.RowsAffected()
		if rowsAffected == 0 {
			return c.Status(404).JSON(fiber.Map{"message": "Data tidak ditemukan"})
		}

		// Record Log
		recordLog("HAPUS", itemName, stok)

		return c.JSON(fiber.Map{"message": "Data berhasil dihapus!"})
	})

	log.Fatal(app.Listen(":8080"))
}
